//! Comandos IPC del editor. Comparten el bloqueo del proyecto con el binder:
//! un guardado nunca se intercala con una mutación del árbol.

use tauri::State;

use super::binder::with_project;
use super::state::AppState;
use crate::application::document_service::{self as service, DocumentContent, DocumentSaved};
use crate::application::error::AppResult;
use crate::domain::writing::NonTypedWords;
use crate::infrastructure::fs_repo::FsProjectRepo;

const STORE: FsProjectRepo = FsProjectRepo;

#[tauri::command]
pub async fn get_binder_document(
    state: State<'_, AppState>,
    node_id: String,
) -> AppResult<DocumentContent> {
    with_project(state, move |p| {
        service::load_document(&STORE, &p.root, &node_id)
    })
    .await
}

/// Guarda el cuerpo Markdown (sin frontmatter) de forma atómica y recalcula
/// `word_count` y el texto indexado del nodo.
#[tauri::command]
pub async fn save_binder_document(
    state: State<'_, AppState>,
    node_id: String,
    body: String,
    non_typed: Option<NonTypedWords>,
) -> AppResult<DocumentSaved> {
    with_project(state, move |p| {
        // El día es la fecha local del equipo.
        let today = chrono::Local::now().date_naive();
        service::save_document_tracked(
            &STORE,
            &mut p.index,
            &p.root,
            &node_id,
            &body,
            today,
            non_typed.unwrap_or_default(),
        )
    })
    .await
}
