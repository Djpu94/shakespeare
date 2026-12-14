//! Puertos que la infraestructura implementa. Mantienen los casos de uso
//! libres de detalles de disco y de SQLite (y testeables con dobles).

use std::path::Path;

use serde::Serialize;

use super::error::AppResult;
use crate::domain::binder::{BinderDocument, BinderTreeState};
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::PlotGridState;
use crate::domain::project::ProjectMeta;
use crate::domain::snapshot::SnapshotMeta;

/// Todo lo que hay en disco y es relevante para el índice.
#[derive(Debug, Clone)]
pub struct ProjectContents {
    pub meta: ProjectMeta,
    pub tree: BinderTreeState,
    /// Un cuerpo por cada nodo `Document` del árbol.
    pub documents: Vec<BinderDocument>,
    pub plot_grid: PlotGridState,
    pub escaleta: EscaletaState,
    pub snapshots: Vec<SnapshotMeta>,
    /// Problemas tolerados al leer (archivo de documento ausente, snapshot ilegible...).
    pub warnings: Vec<String>,
}

/// Resultado de reconstruir el índice; viaja al frontend.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub nodes: usize,
    pub documents: usize,
    pub plot_lines: usize,
    pub plot_cells: usize,
    pub acts: usize,
    pub sequences: usize,
    pub beats: usize,
    pub snapshots: usize,
    pub warnings: Vec<String>,
    pub duration_ms: u64,
}

/// Fuente de verdad: los archivos del proyecto.
pub trait ProjectStore {
    /// Crea la carpeta del proyecto con su estructura inicial. Falla si ya existe.
    fn create(&self, root: &Path, contents: &ProjectContents) -> AppResult<()>;
    fn load_meta(&self, root: &Path) -> AppResult<ProjectMeta>;
    fn load_contents(&self, root: &Path) -> AppResult<ProjectContents>;
    /// Huella barata del estado en disco para detectar cambios hechos fuera de la app.
    fn fingerprint(&self, root: &Path) -> AppResult<String>;
}

/// Caché derivada (SQLite): siempre reconstruible desde `ProjectStore`.
pub trait ProjectIndex {
    fn stored_fingerprint(&self) -> AppResult<Option<String>>;
    /// Sustituye por completo el contenido del índice. `warnings` y `duration_ms`
    /// los completa el caso de uso.
    fn rebuild(&mut self, contents: &ProjectContents, fingerprint: &str) -> AppResult<IndexStats>;
}
