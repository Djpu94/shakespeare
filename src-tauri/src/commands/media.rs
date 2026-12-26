//! Imágenes: comandos IPC y el protocolo que las sirve a la interfaz.
//!
//! La interfaz no tiene acceso a archivos: pide `skmedia://localhost/<nombre>` y
//! aquí solo se lee la carpeta `media/` del proyecto abierto.

use std::fs;
use std::path::Path;
use std::sync::Arc;

use serde::Serialize;
use tauri::http::{header, Request, Response, StatusCode, Uri};
use tauri::{Manager, Runtime, State, UriSchemeContext, UriSchemeResponder};

use super::binder::with_project;
use super::state::{lock_project, AppState};
use crate::application::error::{AppError, AppResult};
use crate::application::media_service as service;
use crate::application::ports::ProjectStore;
use crate::application::story_service::{load_story, StoryBible};
use crate::domain::media::{ImageNotes, PreparedImage};
use crate::infrastructure::fs_repo::FsProjectRepo;
use crate::infrastructure::image_store::prepare_image;

const STORE: FsProjectRepo = FsProjectRepo;
pub const MEDIA_SCHEME: &str = "skmedia";
const MAX_SOURCE_BYTES: u64 = 60 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagesImported {
    pub story: StoryBible,
    /// Nombres en `media/`, en el orden elegido.
    pub assets: Vec<String>,
    pub failed: Vec<ImageFailure>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImageFailure {
    pub file_name: String,
    pub message: String,
}

/// Copia al proyecto las imágenes elegidas. Las que no se pueden leer se
/// devuelven en `failed` sin impedir las demás.
#[tauri::command]
pub async fn import_images(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> AppResult<ImagesImported> {
    // La conversión es lenta: se hace antes de ocupar el proyecto.
    let (images, failed) = tauri::async_runtime::spawn_blocking(move || {
        let (mut images, mut failed) = (Vec::new(), Vec::new());
        for path in paths.iter().map(Path::new) {
            match read_source(path) {
                Ok(image) => images.push(image),
                Err(error) => failed.push(ImageFailure {
                    file_name: path
                        .file_name()
                        .map(|n| n.to_string_lossy().into_owned())
                        .unwrap_or_default(),
                    message: error.to_string(),
                }),
            }
        }
        (images, failed)
    })
    .await
    .map_err(|err| AppError::Internal(format!("la tarea en segundo plano falló: {err}")))?;

    with_project(state, move |p| {
        if !images.is_empty() {
            service::add_images(&STORE, &mut p.index, &p.root, &images)?;
        }
        Ok(ImagesImported {
            story: load_story(&STORE, &p.root)?,
            assets: images.into_iter().map(|i| i.asset).collect(),
            failed,
        })
    })
    .await
}

fn read_source(path: &Path) -> AppResult<PreparedImage> {
    let meta = fs::metadata(path).map_err(|e| AppError::io(path, e))?;
    if meta.len() > MAX_SOURCE_BYTES {
        return Err(AppError::InvalidImage("pesa más de 60 MB".into()));
    }
    prepare_image(&fs::read(path).map_err(|e| AppError::io(path, e))?)
}

/// Pie de foto, crédito y texto alternativo.
#[tauri::command]
pub async fn update_image_notes(
    state: State<'_, AppState>,
    asset: String,
    notes: ImageNotes,
) -> AppResult<StoryBible> {
    with_project(state, move |p| {
        service::set_notes(&STORE, &mut p.index, &p.root, &asset, notes)?;
        load_story(&STORE, &p.root)
    })
    .await
}

/// Borra del disco las imágenes que ya no usa nadie.
#[tauri::command]
pub async fn remove_unused_images(state: State<'_, AppState>) -> AppResult<StoryBible> {
    with_project(state, |p| {
        service::remove_unused(&STORE, &mut p.index, &p.root)?;
        load_story(&STORE, &p.root)
    })
    .await
}

/// Atiende `skmedia://localhost/<nombre>[?thumb]`.
pub fn serve_image<R: Runtime>(
    ctx: UriSchemeContext<'_, R>,
    request: Request<Vec<u8>>,
    responder: UriSchemeResponder,
) {
    let slot = Arc::clone(&ctx.app_handle().state::<AppState>().project);
    tauri::async_runtime::spawn_blocking(move || {
        // El proyecto solo se bloquea para saber dónde está.
        let root = lock_project(&slot).as_ref().map(|p| p.root.clone());
        responder.respond(respond(root.as_deref(), request.uri()));
    });
}

fn respond(root: Option<&Path>, uri: &Uri) -> Response<Vec<u8>> {
    let asset = uri.path().trim_start_matches('/');
    let image = root.and_then(|root| {
        STORE
            .read_image(root, asset, uri.query() == Some("thumb"))
            .ok()
    });
    image_response(asset, image)
}

fn image_response(asset: &str, image: Option<Vec<u8>>) -> Response<Vec<u8>> {
    let Some(bytes) = image else {
        let mut response = Response::new(Vec::new());
        *response.status_mut() = StatusCode::NOT_FOUND;
        return response;
    };
    let mime = if asset.ends_with(".webp") {
        "image/webp"
    } else {
        "image/jpeg"
    };
    let mut response = Response::new(bytes);
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, header::HeaderValue::from_static(mime));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        header::HeaderValue::from_static("nosniff"),
    );
    // El nombre es la huella del contenido: nunca cambia.
    headers.insert(
        header::CACHE_CONTROL,
        header::HeaderValue::from_static("private, max-age=31536000, immutable"),
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_images_of_the_open_project_are_served() {
        let dir = tempfile::tempdir().unwrap();
        let mut png = Vec::new();
        image::RgbImage::from_pixel(700, 350, image::Rgb([200, 120, 40]))
            .write_to(&mut std::io::Cursor::new(&mut png), image::ImageFormat::Png)
            .unwrap();
        let photo = prepare_image(&png).unwrap();
        STORE
            .write_image(dir.path(), &photo.asset, &photo.bytes)
            .unwrap();
        fs::write(dir.path().join("project.json"), "{}").unwrap();
        let get = |root: Option<&Path>, path: &str| {
            respond(
                root,
                &format!("http://skmedia.localhost/{path}").parse().unwrap(),
            )
        };

        let full = get(Some(dir.path()), &photo.asset);
        assert_eq!(full.status(), StatusCode::OK);
        assert_eq!(full.headers()[header::CONTENT_TYPE], "image/jpeg");
        assert_eq!(full.body(), &photo.bytes);
        // La miniatura se genera, se guarda en caché y es más pequeña.
        let thumb = get(Some(dir.path()), &format!("{}?thumb", photo.asset));
        assert_eq!(image::load_from_memory(thumb.body()).unwrap().width(), 320);
        assert!(dir
            .path()
            .join(".cache/thumbs")
            .join(&photo.asset)
            .is_file());

        for bad in [
            "project.json",
            "../project.json",
            "..%2Fproject.json",
            "media.json",
            "",
        ] {
            assert_eq!(
                get(Some(dir.path()), bad).status(),
                StatusCode::NOT_FOUND,
                "{bad}"
            );
        }
        assert_eq!(get(None, &photo.asset).status(), StatusCode::NOT_FOUND);
    }
}
