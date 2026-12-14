//! Comandos IPC del binder. Todos trabajan sobre el proyecto abierto, en un hilo
//! bloqueante y con el proyecto bloqueado durante la operación (las mutaciones
//! se serializan: no hay escrituras concurrentes sobre `tree.json`).

use std::sync::Arc;

use tauri::State;

use super::state::{lock_project, AppState, OpenProject};
use crate::application::binder_service::{self as service, BinderMutation, BinderSnapshot};
use crate::application::error::{AppError, AppResult};
use crate::application::ports::SearchHit;
use crate::domain::binder::BinderNodeKind;
use crate::domain::binder_ops::MetadataPatch;
use crate::domain::collections::CollectionInput;
use crate::domain::taxonomy::{TaxonomyItemInput, TaxonomyKind};
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

pub(super) async fn with_project<T, F>(state: State<'_, AppState>, task: F) -> AppResult<T>
where
    T: Send + 'static,
    F: FnOnce(&mut OpenProject) -> AppResult<T> + Send + 'static,
{
    let slot = Arc::clone(&state.project);
    tauri::async_runtime::spawn_blocking(move || {
        let mut guard = lock_project(&slot);
        let project = guard.as_mut().ok_or(AppError::NoProjectOpen)?;
        task(project)
    })
    .await
    .map_err(|err| AppError::Internal(format!("la tarea en segundo plano falló: {err}")))?
}

#[tauri::command]
pub async fn get_binder(state: State<'_, AppState>) -> AppResult<BinderSnapshot> {
    with_project(state, |p| service::load_binder(&STORE, &p.index, &p.root)).await
}

#[tauri::command]
pub async fn create_binder_node(
    state: State<'_, AppState>,
    parent_id: Option<String>,
    kind: BinderNodeKind,
    title: String,
    position: Option<usize>,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::create_node(
            &STORE,
            &mut p.index,
            &p.root,
            parent_id.as_deref(),
            kind,
            &title,
            position,
        )
    })
    .await
}

#[tauri::command]
pub async fn rename_binder_node(
    state: State<'_, AppState>,
    node_id: String,
    title: String,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::rename_node(&STORE, &mut p.index, &p.root, &node_id, &title)
    })
    .await
}

/// Mueve o reordena uno o varios nodos. `position` es el índice entre los hijos
/// actuales de `targetParentId` (`null` = nivel superior) antes del movimiento.
#[tauri::command]
pub async fn move_binder_node(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
    target_parent_id: Option<String>,
    position: usize,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::move_nodes(
            &STORE,
            &mut p.index,
            &p.root,
            &node_ids,
            target_parent_id.as_deref(),
            position,
        )
    })
    .await
}

#[tauri::command]
pub async fn duplicate_binder_nodes(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::duplicate_nodes(&STORE, &mut p.index, &p.root, &node_ids)
    })
    .await
}

#[tauri::command]
pub async fn trash_binder_nodes(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::trash_nodes(&STORE, &mut p.index, &p.root, &node_ids)
    })
    .await
}

#[tauri::command]
pub async fn restore_binder_nodes(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::restore_nodes(&STORE, &mut p.index, &p.root, &node_ids)
    })
    .await
}

/// Borrado definitivo; solo admite nodos que ya están en la papelera.
#[tauri::command]
pub async fn delete_binder_nodes(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::delete_nodes(&STORE, &mut p.index, &p.root, &node_ids)
    })
    .await
}

#[tauri::command]
pub async fn update_binder_metadata(
    state: State<'_, AppState>,
    node_ids: Vec<String>,
    patch: MetadataPatch,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::update_metadata(&STORE, &mut p.index, &p.root, &node_ids, &patch)
    })
    .await
}

#[tauri::command]
pub async fn upsert_taxonomy_item(
    state: State<'_, AppState>,
    kind: TaxonomyKind,
    item: TaxonomyItemInput,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::upsert_taxonomy_item(&STORE, &mut p.index, &p.root, kind, item)
    })
    .await
}

#[tauri::command]
pub async fn delete_taxonomy_item(
    state: State<'_, AppState>,
    kind: TaxonomyKind,
    item_id: String,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::delete_taxonomy_item(&STORE, &mut p.index, &p.root, kind, &item_id)
    })
    .await
}

#[tauri::command]
pub async fn upsert_collection(
    state: State<'_, AppState>,
    collection: CollectionInput,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::upsert_collection(&STORE, &mut p.index, &p.root, collection)
    })
    .await
}

#[tauri::command]
pub async fn delete_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> AppResult<BinderMutation> {
    with_project(state, move |p| {
        service::delete_collection(&STORE, &mut p.index, &p.root, &collection_id)
    })
    .await
}

#[tauri::command]
pub async fn resolve_collection(
    state: State<'_, AppState>,
    collection_id: String,
) -> AppResult<Vec<String>> {
    with_project(state, move |p| {
        service::resolve_collection_ids(&STORE, &p.index, &p.root, &collection_id)
    })
    .await
}

/// Búsqueda FTS5 en título, sinopsis y texto. La consulta se sanea en el backend.
#[tauri::command]
pub async fn search_binder(
    state: State<'_, AppState>,
    query: String,
    limit: Option<usize>,
) -> AppResult<Vec<SearchHit>> {
    with_project(state, move |p| service::search(&p.index, &query, limit)).await
}
