//! Puertos que la infraestructura implementa. Mantienen los casos de uso
//! libres de detalles de disco y de SQLite (y testeables con dobles).

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde::Serialize;

use super::error::AppResult;
use crate::domain::binder::{BinderDocument, BinderNodeMeta, BinderTreeState};
use crate::domain::collections::CollectionsState;
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::PlotGridState;
use crate::domain::project::ProjectMeta;
use crate::domain::snapshot::SnapshotMeta;
use crate::domain::taxonomy::BinderTaxonomy;

/// Todo lo que hay en disco y es relevante para el índice.
#[derive(Debug, Clone)]
pub struct ProjectContents {
    pub meta: ProjectMeta,
    pub tree: BinderTreeState,
    pub taxonomy: BinderTaxonomy,
    pub collections: CollectionsState,
    /// Un cuerpo por cada nodo con texto (`kind.has_text()`).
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

/// Resultado de búsqueda de texto completo.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub node_id: String,
    pub title: String,
    /// Fragmento del texto; los términos encontrados van entre
    /// `SNIPPET_START` y `SNIPPET_END`.
    pub snippet: String,
    pub in_trash: bool,
    /// Relevancia BM25 (más negativo = más relevante).
    pub rank: f64,
}

/// Marcadores de resaltado en `SearchHit::snippet` (caracteres de uso privado,
/// para que el frontend resalte sin interpretar HTML).
pub const SNIPPET_START: char = '\u{E000}';
pub const SNIPPET_END: char = '\u{E001}';

/// Fuente de verdad: los archivos del proyecto.
pub trait ProjectStore {
    /// Crea la carpeta del proyecto con su estructura inicial. Falla si ya existe.
    fn create(&self, root: &Path, contents: &ProjectContents) -> AppResult<()>;
    fn load_meta(&self, root: &Path) -> AppResult<ProjectMeta>;
    fn load_contents(&self, root: &Path) -> AppResult<ProjectContents>;
    /// Huella barata del estado en disco para detectar cambios hechos fuera de la app.
    fn fingerprint(&self, root: &Path) -> AppResult<String>;

    fn load_tree(&self, root: &Path) -> AppResult<BinderTreeState>;
    fn save_tree(&self, root: &Path, tree: &BinderTreeState) -> AppResult<()>;
    fn load_taxonomy(&self, root: &Path) -> AppResult<BinderTaxonomy>;
    fn save_taxonomy(&self, root: &Path, taxonomy: &BinderTaxonomy) -> AppResult<()>;
    fn load_collections(&self, root: &Path) -> AppResult<CollectionsState>;
    fn save_collections(&self, root: &Path, collections: &CollectionsState) -> AppResult<()>;

    /// Cuerpo del documento sin frontmatter; vacío si el archivo no existe.
    fn read_document(&self, root: &Path, node_id: &str) -> AppResult<String>;
    fn write_document(&self, root: &Path, node: &BinderNodeMeta, body: &str) -> AppResult<()>;
    /// Borra el `.md` del nodo; no falla si ya no existe.
    fn delete_document(&self, root: &Path, node_id: &str) -> AppResult<()>;
}

/// Caché derivada (SQLite): siempre reconstruible desde `ProjectStore`.
pub trait ProjectIndex {
    fn stored_fingerprint(&self) -> AppResult<Option<String>>;
    /// Sustituye por completo el contenido del índice. `warnings` y `duration_ms`
    /// los completa el caso de uso.
    fn rebuild(&mut self, contents: &ProjectContents, fingerprint: &str) -> AppResult<IndexStats>;
    /// Sincroniza de forma incremental `nodes_index` y `nodes_fts` con el árbol:
    /// inserta, actualiza y borra filas. `documents` trae el cuerpo de los nodos
    /// cuyo texto cambió (creados o duplicados); el resto conserva el indexado.
    fn sync_binder(
        &mut self,
        tree: &BinderTreeState,
        documents: &[BinderDocument],
        fingerprint: &str,
    ) -> AppResult<()>;
    /// Reindexa el texto de un solo documento (FTS y `word_count`) tras
    /// guardarlo, sin recorrer el árbol: es la operación del autoguardado.
    fn update_document(
        &mut self,
        node: &BinderNodeMeta,
        document: &BinderDocument,
        fingerprint: &str,
    ) -> AppResult<()>;
    fn word_counts(&self) -> AppResult<HashMap<String, u32>>;
    fn search(&self, query: &str, limit: usize) -> AppResult<Vec<SearchHit>>;
    fn matching_ids(&self, query: &str) -> AppResult<HashSet<String>>;
}
