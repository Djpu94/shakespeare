//! Comandos IPC de instantáneas. Comparten el bloqueo del proyecto con el
//! binder y el editor: restaurar nunca se intercala con un guardado.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::error::AppResult;
use crate::application::snapshot_service::{
    self as service, SnapshotDiffResult, SnapshotRestoreResult,
};
use crate::domain::snapshot::SnapshotMeta;
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

/// Copia inmutable del texto actual (en disco) del documento.
#[tauri::command]
pub async fn create_snapshot(
    state: State<'_, AppState>,
    node_id: String,
    label: Option<String>,
) -> AppResult<SnapshotMeta> {
    with_project(state, move |p| {
        service::create_snapshot(&STORE, &mut p.index, &p.root, &node_id, label.as_deref())
    })
    .await
}

/// Instantáneas del documento, de la más reciente a la más antigua.
#[tauri::command]
pub async fn list_snapshots(
    state: State<'_, AppState>,
    node_id: String,
) -> AppResult<Vec<SnapshotMeta>> {
    with_project(state, move |p| service::list_snapshots(&p.index, &node_id)).await
}

/// Restaura la instantánea; antes guarda el borrador actual en otra (de seguridad).
#[tauri::command]
pub async fn restore_snapshot(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> AppResult<SnapshotRestoreResult> {
    with_project(state, move |p| {
        service::restore_snapshot(&STORE, &mut p.index, &p.root, &snapshot_id)
    })
    .await
}

/// Diferencias por líneas entre la instantánea y el borrador actual.
#[tauri::command]
pub async fn diff_snapshot(
    state: State<'_, AppState>,
    snapshot_id: String,
) -> AppResult<SnapshotDiffResult> {
    with_project(state, move |p| {
        service::diff_snapshot(&STORE, &p.root, &snapshot_id)
    })
    .await
}
