//! Comandos del explorador «Abrir proyecto»: listar carpetas y previsualizar
//! un proyecto sin abrirlo. No dependen del proyecto activo.

use std::path::PathBuf;

use crate::application::browse_service::{self, ProjectPeek};
use crate::application::error::{AppError, AppResult};
use crate::infrastructure::folder_browser::{self, FolderListing};
use crate::infrastructure::fs_repo::FsProjectRepo;

#[tauri::command]
pub async fn list_folder(path: String) -> AppResult<FolderListing> {
    run_blocking(move || folder_browser::list_folder(&PathBuf::from(path))).await
}

#[tauri::command]
pub async fn list_volumes() -> AppResult<Vec<String>> {
    run_blocking(|| Ok(folder_browser::volumes())).await
}

#[tauri::command]
pub async fn peek_project(path: String) -> AppResult<ProjectPeek> {
    run_blocking(move || browse_service::peek_project(&FsProjectRepo, &PathBuf::from(path))).await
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
