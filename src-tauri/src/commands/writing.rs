//! Comandos IPC de objetivos y estadísticas de escritura.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::error::AppResult;
use crate::application::writing_service::{self as service, WritingStats};
use crate::domain::writing::{ProjectTargets, WritingDay};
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

/// Tiempo activo (medido en el frontend, con pausa por inactividad) del día local.
#[tauri::command]
pub async fn record_writing_time(
    state: State<'_, AppState>,
    active_seconds: u32,
    new_session: bool,
) -> AppResult<WritingDay> {
    with_project(state, move |p| {
        service::record_activity(
            &STORE,
            &mut p.index,
            &p.root,
            today(),
            active_seconds,
            new_session,
        )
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
