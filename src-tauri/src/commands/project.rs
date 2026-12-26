//! Comandos IPC del proyecto. Todo el trabajo de disco y SQLite se ejecuta en
//! `spawn_blocking` para no congelar la interfaz.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::State;

use super::state::{lock_project, AppState, OpenProject};
use crate::application::error::{AppError, AppResult};
use crate::application::ports::IndexStats;
use crate::application::{migration_service, project_service};
use crate::domain::project::ProjectMeta;
use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
use crate::infrastructure::search_index::SearchIndex;

/// Respuesta de `create_project` / `open_project` (ver `ProjectSummary` en `src/types/backend.ts`).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSummary {
    pub path: String,
    pub meta: ProjectMeta,
    /// `true` si se reconstruyó el índice al abrir (proyecto nuevo o cambiado fuera de la app).
    pub index_rebuilt: bool,
    pub index_stats: Option<IndexStats>,
    /// Carpeta con los originales si al abrir se convirtió desde un formato anterior.
    pub migration_backup: Option<String>,
}

/// Crea `<parentDir>/<title>.skakespeare/` y lo deja abierto.
#[tauri::command]
pub async fn create_project(
    state: State<'_, AppState>,
    parent_dir: String,
    title: String,
) -> AppResult<ProjectSummary> {
    let slot = Arc::clone(&state.project);
    run_blocking(move || {
        let (root, meta) =
            project_service::create_project(&FsProjectRepo, Path::new(&parent_dir), &title)?;
        activate(&slot, root, meta)
    })
    .await
}

/// Abre una carpeta `*.skakespeare` existente; reindexa si cambió en disco.
#[tauri::command]
pub async fn open_project(state: State<'_, AppState>, path: String) -> AppResult<ProjectSummary> {
    let slot = Arc::clone(&state.project);
    run_blocking(move || {
        let (root, meta) = project_service::open_project(&FsProjectRepo, Path::new(&path))?;
        let (meta, backup) = migration_service::migrate_project(&FsProjectRepo, &root, meta)?;
        let mut summary = activate(&slot, root, meta)?;
        summary.migration_backup = backup.map(|path| path.display().to_string());
        Ok(summary)
    })
    .await
}

/// Reconstrucción completa del índice del proyecto abierto desde sus archivos.
#[tauri::command]
pub async fn rebuild_project_index(state: State<'_, AppState>) -> AppResult<IndexStats> {
    let slot = Arc::clone(&state.project);
    run_blocking(move || {
        let mut guard = lock_project(&slot);
        let project = guard.as_mut().ok_or(AppError::NoProjectOpen)?;
        project_service::rebuild_index(&FsProjectRepo, &mut project.index, &project.root)
    })
    .await
}

/// Abre el índice, lo sincroniza y sustituye el proyecto activo.
/// El proyecto anterior (y su conexión SQLite) se libera al reemplazarlo.
fn activate(
    slot: &Mutex<Option<OpenProject>>,
    root: PathBuf,
    meta: ProjectMeta,
) -> AppResult<ProjectSummary> {
    let mut index = SearchIndex::open(&index_path(&root))?;
    let index_stats = project_service::refresh_index_if_stale(&FsProjectRepo, &mut index, &root)?;

    let summary = ProjectSummary {
        path: root.display().to_string(),
        meta,
        index_rebuilt: index_stats.is_some(),
        index_stats,
        migration_backup: None,
    };
    *lock_project(slot) = Some(OpenProject { root, index });
    Ok(summary)
}

async fn run_blocking<T, F>(task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce() -> AppResult<T> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|err| AppError::Internal(format!("la tarea en segundo plano falló: {err}")))?
}
