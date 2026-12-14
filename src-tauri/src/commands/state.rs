use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use crate::infrastructure::search_index::SearchIndex;

/// Proyecto abierto en esta ventana.
pub struct OpenProject {
    pub root: PathBuf,
    pub index: SearchIndex,
}

/// Estado gestionado por Tauri. `Arc` permite mover el acceso a un hilo
/// bloqueante (`spawn_blocking`) sin bloquear el hilo principal.
#[derive(Default)]
pub struct AppState {
    pub project: Arc<Mutex<Option<OpenProject>>>,
}

/// Bloquea el slot del proyecto. Un pánico previo no deja datos a medias
/// (el slot solo se asigna entero), así que se recupera el envenenamiento.
pub fn lock_project(slot: &Mutex<Option<OpenProject>>) -> MutexGuard<'_, Option<OpenProject>> {
    slot.lock().unwrap_or_else(PoisonError::into_inner)
}
