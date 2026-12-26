//! Puertos que la infraestructura implementa. Mantienen los casos de uso
//! libres de detalles de disco y de SQLite (y testeables con dobles).

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::error::AppResult;
use crate::domain::bible::{CharactersState, WorldState};
use crate::domain::binder::{BinderDocument, BinderNodeMeta, BinderTreeState};
use crate::domain::collections::CollectionsState;
use crate::domain::escaleta::EscaletaState;
use crate::domain::icons::SheetTemplatesState;
use crate::domain::media::MediaState;
use crate::domain::mentions::IgnoredMentions;
use crate::domain::plot::{PlotGridState, PlotLinesState};
use crate::domain::project::ProjectMeta;
use crate::domain::relations::RelationsState;
use crate::domain::snapshot::SnapshotMeta;
use crate::domain::snowflake::SnowflakeState;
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
    /// Celdas del Plot Grid, con las tramas de `plot_lines.json` en `lines`.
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
    /// Reescribe `project.json` (objetivos y registro de escritura).
    fn save_meta(&self, root: &Path, meta: &ProjectMeta) -> AppResult<()>;
    /// Copia los archivos editables (proyecto, binder y biblia) en
    /// `backups/<name>/`, para poder deshacer una conversión a mano.
    fn backup(&self, root: &Path, name: &str) -> AppResult<PathBuf>;
    fn load_contents(&self, root: &Path) -> AppResult<ProjectContents>;
    /// Huella barata del estado en disco para detectar cambios hechos fuera de la app.
    fn fingerprint(&self, root: &Path) -> AppResult<String>;

    fn load_tree(&self, root: &Path) -> AppResult<BinderTreeState>;
    fn save_tree(&self, root: &Path, tree: &BinderTreeState) -> AppResult<()>;
    fn load_taxonomy(&self, root: &Path) -> AppResult<BinderTaxonomy>;
    fn save_taxonomy(&self, root: &Path, taxonomy: &BinderTaxonomy) -> AppResult<()>;
    fn load_collections(&self, root: &Path) -> AppResult<CollectionsState>;
    fn save_collections(&self, root: &Path, collections: &CollectionsState) -> AppResult<()>;

    /// Tramas: `plots/plot_lines.json` (o, en proyectos antiguos, las de `grid.json`).
    fn load_plot_lines(&self, root: &Path) -> AppResult<PlotLinesState>;
    fn save_plot_lines(&self, root: &Path, lines: &PlotLinesState) -> AppResult<()>;
    /// Celdas trama × escena: `plots/plot_cells.json` (o, en proyectos antiguos,
    /// las de `grid.json`, que deja de leerse en cuanto se guarda).
    fn load_plot_grid(&self, root: &Path) -> AppResult<PlotGridState>;
    fn save_plot_grid(&self, root: &Path, grid: &PlotGridState) -> AppResult<()>;
    fn load_escaleta(&self, root: &Path) -> AppResult<EscaletaState>;
    fn save_escaleta(&self, root: &Path, escaleta: &EscaletaState) -> AppResult<()>;
    fn load_characters(&self, root: &Path) -> AppResult<CharactersState>;
    fn save_characters(&self, root: &Path, characters: &CharactersState) -> AppResult<()>;
    fn load_world(&self, root: &Path) -> AppResult<WorldState>;
    fn save_world(&self, root: &Path, world: &WorldState) -> AppResult<()>;
    /// Relaciones entre fichas (o, en proyectos antiguos, las de `world.json`).
    fn load_relations(&self, root: &Path) -> AppResult<RelationsState>;
    fn save_relations(&self, root: &Path, relations: &RelationsState) -> AppResult<()>;
    fn load_ignored_mentions(&self, root: &Path) -> AppResult<IgnoredMentions>;
    fn save_ignored_mentions(&self, root: &Path, ignored: &IgnoredMentions) -> AppResult<()>;
    fn load_templates(&self, root: &Path) -> AppResult<SheetTemplatesState>;
    fn save_templates(&self, root: &Path, templates: &SheetTemplatesState) -> AppResult<()>;
    fn load_media(&self, root: &Path) -> AppResult<MediaState>;
    fn save_media(&self, root: &Path, media: &MediaState) -> AppResult<()>;
    /// Guarda `media/<asset>`; si ya está, no hace nada (el nombre es su huella).
    fn write_image(&self, root: &Path, asset: &str, bytes: &[u8]) -> AppResult<()>;
    /// La imagen, o su miniatura (que se genera la primera vez).
    fn read_image(&self, root: &Path, asset: &str, thumbnail: bool) -> AppResult<Vec<u8>>;
    /// Borra la imagen y su miniatura; no falla si ya no existen.
    fn delete_image(&self, root: &Path, asset: &str) -> AppResult<()>;
    fn load_snowflake(&self, root: &Path) -> AppResult<SnowflakeState>;
    fn save_snowflake(&self, root: &Path, snowflake: &SnowflakeState) -> AppResult<()>;

    /// Cuerpo del documento sin frontmatter; vacío si el archivo no existe.
    fn read_document(&self, root: &Path, node_id: &str) -> AppResult<String>;
    fn write_document(&self, root: &Path, node: &BinderNodeMeta, body: &str) -> AppResult<()>;
    /// Borra el `.md` del nodo; no falla si ya no existe.
    fn delete_document(&self, root: &Path, node_id: &str) -> AppResult<()>;

    /// Guarda una instantánea nueva: primero el blob, después sus metadatos.
    /// Ambos son inmutables: falla si ya existe alguno de los dos.
    fn save_snapshot(&self, root: &Path, meta: &SnapshotMeta, body: &str) -> AppResult<()>;
    fn load_snapshot(&self, root: &Path, snapshot_id: &str) -> AppResult<SnapshotMeta>;
    /// Texto de la instantánea, verificado contra `meta.content_hash`.
    fn read_snapshot_body(&self, root: &Path, meta: &SnapshotMeta) -> AppResult<String>;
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
    /// Cuerpo Markdown de cada nodo con texto, tal como está en disco.
    fn documents(&self) -> AppResult<Vec<BinderDocument>>;
    fn word_counts(&self) -> AppResult<HashMap<String, u32>>;
    /// Registra la huella de disco tras un cambio que no afecta al contenido
    /// indexado (p. ej. `project.json`), para no reindexar en la próxima apertura.
    fn touch_fingerprint(&mut self, fingerprint: &str) -> AppResult<()>;
    /// Sustituye las tramas, celdas y escaleta indexadas (tras editarlas) y
    /// registra la huella de disco.
    fn sync_story(
        &mut self,
        plot_grid: &PlotGridState,
        escaleta: &EscaletaState,
        fingerprint: &str,
    ) -> AppResult<()>;
    /// Registra una instantánea recién creada y la huella de disco.
    fn insert_snapshot(&mut self, meta: &SnapshotMeta, fingerprint: &str) -> AppResult<()>;
    /// Instantáneas de un nodo, de la más reciente a la más antigua.
    fn list_snapshots(&self, node_id: &str) -> AppResult<Vec<SnapshotMeta>>;
    fn search(&self, query: &str, limit: usize) -> AppResult<Vec<SearchHit>>;
    fn matching_ids(&self, query: &str) -> AppResult<HashSet<String>>;
}
