//! Comandos IPC de objetivos y estadísticas de escritura.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::error::AppResult;
use crate::application::writing_service::{self as service, WritingStats};
use crate::domain::writing::ProjectTargets;
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

fn today() -> chrono::NaiveDate {
    chrono::Local::now().date_naive()
}

#[tauri::command]
pub async fn get_writing_stats(state: State<'_, AppState>) -> AppResult<WritingStats> {
    with_project(state, move |p| {
        service::load_stats(&STORE, &p.root, today())
    })
    .await
}

/// Sustituye los objetivos del proyecto (0 o `null` = sin objetivo).
#[tauri::command]
pub async fn update_project_targets(
    state: State<'_, AppState>,
    targets: ProjectTargets,
) -> AppResult<WritingStats> {
    with_project(state, move |p| {
        service::update_targets(&STORE, &mut p.index, &p.root, targets, today())
    })
    .await
}
