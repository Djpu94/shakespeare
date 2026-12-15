//! Comandos IPC de compilación. La lectura del proyecto se hace con el
//! proyecto bloqueado (instantánea coherente, sin autoguardados a medias); la
//! maquetación y la escritura del archivo, después y sin bloquearlo.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::compile_service::{self as service, CompileResult};
use crate::application::error::{AppError, AppResult};
use crate::exporter::config::CompileConfig;
use crate::exporter::CompilePreview;
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

async fn blocking<T, F>(task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::Internal(format!("la tarea en segundo plano falló: {err}")))?
}

/// Configuración inicial (layouts por defecto y título del proyecto).
#[tauri::command]
pub async fn get_compile_defaults(state: State<'_, AppState>) -> AppResult<CompileConfig> {
    with_project(state, |p| service::defaults(&STORE, &p.root)).await
}

/// Estructura resultante y documento HTML de muestra, sin escribir nada.
#[tauri::command]
pub async fn preview_compile(
    state: State<'_, AppState>,
    config: CompileConfig,
) -> AppResult<CompilePreview> {
    let input = with_project(state, move |p| {
        service::gather(&STORE, &p.index, &p.root, config)
    })
    .await?;
    blocking(move || Ok(service::preview(&input))).await
}

/// Compila y guarda en `output_path` (elegido por el usuario en el diálogo
/// nativo). Rechaza rutas dentro del proyecto o con otra extensión.
#[tauri::command]
pub async fn run_compile(
    state: State<'_, AppState>,
    config: CompileConfig,
    output_path: String,
) -> AppResult<CompileResult> {
    let input = with_project(state, move |p| {
        service::gather(&STORE, &p.index, &p.root, config)
    })
    .await?;
    blocking(move || service::export(&input, std::path::Path::new(&output_path))).await
}
