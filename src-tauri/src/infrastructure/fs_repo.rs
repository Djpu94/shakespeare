//! Repositorio del proyecto en disco (fuente de verdad).
//!
//! ```text
//! mi-novela.skakespeare/
//! ├── project.json               ProjectMeta
//! ├── .gitignore                 ignora .cache/
//! ├── binder/
//! │   ├── tree.json              BinderTreeState (lista plana)
//! │   ├── taxonomy.json          BinderTaxonomy (labels, estados, keywords)
//! │   ├── collections.json       CollectionsState
//! │   └── docs/<nodeId>.md       cuerpo Markdown + frontmatter informativo
//! ├── bible/characters.json      CharactersState (fichas por nodo del binder)
//! ├── bible/world.json           WorldState
//! ├── bible/relations.json       RelationsState (vínculos entre fichas)
//! ├── bible/mentions.json        IgnoredMentions (detecciones descartadas)
//! ├── bible/templates.json       SheetTemplatesState (iconos por rol y categoría)
//! ├── media/media.json           MediaState (medidas, pie de foto, crédito)
//! ├── media/<sha256>.jpg|webp    imágenes importadas
//! ├── plots/plot_lines.json      PlotLinesState (tramas)
//! ├── plots/plot_cells.json      celdas trama × escena (clave `nodeId::lineId`)
//! ├── escaleta/acts.json         EscaletaState
//! ├── snowflake.json             SnowflakeState (asistente Snowflake)
//! ├── snapshots/<id>.json         SnapshotMeta (inmutable)
//! ├── snapshots/blobs/<id>.md    texto de la instantánea (inmutable, solo lectura)
//! ├── backups/<nombre>/          copia previa a una conversión de formato
//! └── .cache/index.sqlite        índice derivado, desechable (y thumbs/, miniaturas)
//! ```

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use super::atomic_write::{write_atomic, write_immutable, TMP_SUFFIX};
use super::image_store::make_thumbnail;
use crate::application::error::{AppError, AppResult};
use crate::application::ports::{ProjectContents, ProjectStore};
use crate::domain::bible::{CharactersState, WorldState};
use crate::domain::binder::{is_safe_id, BinderDocument, BinderNodeMeta, BinderTreeState};
use crate::domain::collections::CollectionsState;
use crate::domain::error::DomainError;
use crate::domain::escaleta::EscaletaState;
use crate::domain::icons::SheetTemplatesState;
use crate::domain::media::{is_asset_name, MediaState};
use crate::domain::mentions::IgnoredMentions;
use crate::domain::plot::{PlotCellsFile, PlotGridState, PlotLinesState};
use crate::domain::project::{ensure_format_version, ProjectMeta};
use crate::domain::relations::{Relation, RelationsState};
use crate::domain::snapshot::{content_hash, SnapshotMeta};
use crate::domain::snowflake::SnowflakeState;
use crate::domain::taxonomy::BinderTaxonomy;

pub const PROJECT_FILE: &str = "project.json";
pub const BINDER_DIR: &str = "binder";
pub const TREE_FILE: &str = "tree.json";
pub const TAXONOMY_FILE: &str = "taxonomy.json";
pub const COLLECTIONS_FILE: &str = "collections.json";
pub const DOCS_DIR: &str = "docs";
pub const PLOTS_DIR: &str = "plots";
/// Formato anterior de las celdas (y, antes, de las tramas): solo se lee para migrar.
pub const PLOT_GRID_FILE: &str = "grid.json";
pub const PLOT_CELLS_FILE: &str = "plot_cells.json";
pub const PLOT_LINES_FILE: &str = "plot_lines.json";
pub const BIBLE_DIR: &str = "bible";
pub const CHARACTERS_FILE: &str = "characters.json";
pub const WORLD_FILE: &str = "world.json";
pub const RELATIONS_FILE: &str = "relations.json";
pub const MENTIONS_FILE: &str = "mentions.json";
pub const TEMPLATES_FILE: &str = "templates.json";
pub const MEDIA_DIR: &str = "media";
pub const MEDIA_FILE: &str = "media.json";
const THUMBS_DIR: &str = "thumbs";
pub const SNOWFLAKE_FILE: &str = "snowflake.json";
pub const ESCALETA_DIR: &str = "escaleta";
pub const ESCALETA_FILE: &str = "escaleta.json";
pub const ESCALETA_ACTS_FILE: &str = "acts.json";
pub const SNAPSHOTS_DIR: &str = "snapshots";
pub const BLOBS_DIR: &str = "blobs";
pub const BACKUPS_DIR: &str = "backups";
pub const CACHE_DIR: &str = ".cache";
pub const INDEX_FILE: &str = "index.sqlite";

/// Carpetas que nunca forman parte de la fuente de verdad.
const IGNORED_DIRS: [&str; 3] = [CACHE_DIR, BACKUPS_DIR, ".git"];

pub fn index_path(root: &Path) -> PathBuf {
    root.join(CACHE_DIR).join(INDEX_FILE)
}

pub fn document_path(root: &Path, node_id: &str) -> PathBuf {
    root.join(BINDER_DIR)
        .join(DOCS_DIR)
        .join(format!("{node_id}.md"))
}

pub fn snapshot_meta_path(root: &Path, snapshot_id: &str) -> PathBuf {
    root.join(SNAPSHOTS_DIR).join(format!("{snapshot_id}.json"))
}

pub fn snapshot_blob_path(root: &Path, snapshot_id: &str) -> PathBuf {
    root.join(SNAPSHOTS_DIR)
        .join(BLOBS_DIR)
        .join(format!("{snapshot_id}.md"))
}

fn tree_path(root: &Path) -> PathBuf {
    root.join(BINDER_DIR).join(TREE_FILE)
}

fn taxonomy_path(root: &Path) -> PathBuf {
    root.join(BINDER_DIR).join(TAXONOMY_FILE)
}

fn collections_path(root: &Path) -> PathBuf {
    root.join(BINDER_DIR).join(COLLECTIONS_FILE)
}

fn plot_grid_path(root: &Path) -> PathBuf {
    root.join(PLOTS_DIR).join(PLOT_GRID_FILE)
}

fn plot_cells_path(root: &Path) -> PathBuf {
    root.join(PLOTS_DIR).join(PLOT_CELLS_FILE)
}

fn plot_lines_path(root: &Path) -> PathBuf {
    root.join(PLOTS_DIR).join(PLOT_LINES_FILE)
}

fn characters_path(root: &Path) -> PathBuf {
    root.join(BIBLE_DIR).join(CHARACTERS_FILE)
}

fn world_path(root: &Path) -> PathBuf {
    root.join(BIBLE_DIR).join(WORLD_FILE)
}

fn relations_path(root: &Path) -> PathBuf {
    root.join(BIBLE_DIR).join(RELATIONS_FILE)
}

fn mentions_path(root: &Path) -> PathBuf {
    root.join(BIBLE_DIR).join(MENTIONS_FILE)
}

fn templates_path(root: &Path) -> PathBuf {
    root.join(BIBLE_DIR).join(TEMPLATES_FILE)
}

/// Ruta de una imagen; rechaza cualquier nombre que no sea una huella.
fn checked_image_path(root: &Path, asset: &str) -> AppResult<PathBuf> {
    if is_asset_name(asset) {
        Ok(root.join(MEDIA_DIR).join(asset))
    } else {
        Err(DomainError::ItemNotFound("la imagen".into()).into())
    }
}

fn thumbnail_path(root: &Path, asset: &str) -> PathBuf {
    root.join(CACHE_DIR).join(THUMBS_DIR).join(asset)
}

fn escaleta_path(root: &Path) -> PathBuf {
    root.join(ESCALETA_DIR).join(ESCALETA_ACTS_FILE)
}

/// Ubicación anterior de la escaleta; solo se lee si aún no existe `acts.json`.
fn legacy_escaleta_path(root: &Path) -> PathBuf {
    root.join(ESCALETA_DIR).join(ESCALETA_FILE)
}

/// Defensa en profundidad: aunque el árbol ya valida los ids, nunca se construye
/// una ruta de documento con un id que pueda salir de `binder/docs/`.
fn checked_document_path(root: &Path, node_id: &str) -> AppResult<PathBuf> {
    if is_safe_id(node_id) {
        Ok(document_path(root, node_id))
    } else {
        Err(AppError::Internal(format!(
            "id de documento no válido: {node_id}"
        )))
    }
}

fn require_safe_snapshot_id(snapshot_id: &str) -> AppResult<()> {
    if is_safe_id(snapshot_id) {
        Ok(())
    } else {
        Err(DomainError::ItemNotFound(format!("la instantánea {snapshot_id}")).into())
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct FsProjectRepo;

impl ProjectStore for FsProjectRepo {
    fn create(&self, root: &Path, contents: &ProjectContents) -> AppResult<()> {
        // `create_dir` (no `_all`) falla si la carpeta ya existe: evita pisar otro proyecto
        // incluso si aparece entre la comprobación previa y este punto.
        fs::create_dir(root).map_err(|err| match err.kind() {
            io::ErrorKind::AlreadyExists => AppError::ProjectAlreadyExists(root.to_path_buf()),
            _ => AppError::io(root, err),
        })?;

        let result = write_skeleton(self, root, contents);
        if result.is_err() {
            // La carpeta la acabamos de crear nosotros: no dejar un proyecto a medias.
            let _ = fs::remove_dir_all(root);
        }
        result
    }

    fn load_meta(&self, root: &Path) -> AppResult<ProjectMeta> {
        let path = root.join(PROJECT_FILE);
        if !path.is_file() {
            return Err(AppError::NotAProject(root.to_path_buf()));
        }
        let meta: ProjectMeta = read_json(&path)?;
        ensure_format_version(meta.format_version)?;
        Ok(meta)
    }

    fn save_meta(&self, root: &Path, meta: &ProjectMeta) -> AppResult<()> {
        write_json(&root.join(PROJECT_FILE), meta)
    }

    fn backup(&self, root: &Path, name: &str) -> AppResult<PathBuf> {
        let target = root.join(BACKUPS_DIR).join(name);
        fs::create_dir_all(&target).map_err(|e| AppError::io(&target, e))?;
        copy_file(&root.join(PROJECT_FILE), &target.join(PROJECT_FILE))?;
        for dir in [BINDER_DIR, BIBLE_DIR] {
            let source = root.join(dir);
            if source.is_dir() {
                copy_dir(&source, &target.join(dir))?;
            }
        }
        Ok(target)
    }

    fn load_contents(&self, root: &Path) -> AppResult<ProjectContents> {
        let meta = self.load_meta(root)?;
        let mut warnings = Vec::new();

        let tree = self.load_tree(root)?;
        let taxonomy = self.load_taxonomy(root)?;
        let collections = self.load_collections(root)?;

        let documents = tree
            .nodes
            .iter()
            .filter(|node| node.kind.has_text())
            .map(|node| load_document(root, node, &mut warnings))
            .collect::<AppResult<Vec<_>>>()?;

        let mut plot_grid = self.load_plot_grid(root)?;
        plot_grid.lines = self.load_plot_lines(root)?.lines;
        let escaleta = self.load_escaleta(root)?;

        let snapshots = load_snapshot_metas(root, &mut warnings)?;

        Ok(ProjectContents {
            meta,
            tree,
            taxonomy,
            collections,
            documents,
            plot_grid,
            escaleta,
            snapshots,
            warnings,
        })
    }

    fn fingerprint(&self, root: &Path) -> AppResult<String> {
        let mut acc = Fingerprint::default();
        let root_meta = fs::metadata(root).map_err(|e| AppError::io(root, e))?;
        acc.observe_mtime(&root_meta);
        walk(root, &mut acc)?;
        Ok(format!(
            "{}:{}:{}",
            acc.files, acc.bytes, acc.latest_mtime_nanos
        ))
    }

    fn load_plot_lines(&self, root: &Path) -> AppResult<PlotLinesState> {
        let path = plot_lines_path(root);
        if path.is_file() {
            let lines: PlotLinesState = read_json(&path)?;
            ensure_format_version(lines.format_version)?;
            return Ok(lines);
        }
        // Proyectos anteriores a `plot_lines.json`: las tramas estaban en grid.json.
        let grid = read_json_or(&plot_grid_path(root), PlotGridState::empty)?;
        ensure_format_version(grid.format_version)?;
        Ok(PlotLinesState {
            format_version: grid.format_version,
            lines: grid.lines,
        })
    }

    fn save_plot_lines(&self, root: &Path, lines: &PlotLinesState) -> AppResult<()> {
        write_json_creating_dir(&plot_lines_path(root), lines)
    }

    fn load_plot_grid(&self, root: &Path) -> AppResult<PlotGridState> {
        let path = plot_cells_path(root);
        if path.is_file() {
            let file: PlotCellsFile = read_json(&path)?;
            ensure_format_version(file.format_version)?;
            return Ok(PlotGridState::from_file(file));
        }
        // Proyectos anteriores a `plot_cells.json`: celdas (y tramas) en grid.json.
        let grid = read_json_or(&plot_grid_path(root), PlotGridState::empty)?;
        ensure_format_version(grid.format_version)?;
        Ok(grid)
    }

    fn save_plot_grid(&self, root: &Path, grid: &PlotGridState) -> AppResult<()> {
        // Solo `plot_lines.json` es la fuente de las tramas. Se escribe antes que
        // grid.json, que deja de contenerlas (si no, se perderían al migrar).
        if !plot_lines_path(root).is_file() {
            let lines = self.load_plot_lines(root)?;
            self.save_plot_lines(root, &lines)?;
        }
        // Un grid.json antiguo se deja como está: con plot_cells.json ya no se lee.
        write_json_creating_dir(&plot_cells_path(root), &grid.to_file())
    }

    fn load_escaleta(&self, root: &Path) -> AppResult<EscaletaState> {
        let path = escaleta_path(root);
        let legacy = legacy_escaleta_path(root);
        let source = if !path.exists() && legacy.exists() {
            legacy
        } else {
            path
        };
        let escaleta = read_json_or(&source, EscaletaState::empty)?;
        ensure_format_version(escaleta.format_version)?;
        Ok(escaleta)
    }

    fn save_escaleta(&self, root: &Path, escaleta: &EscaletaState) -> AppResult<()> {
        // Un escaleta.json antiguo se conserva: con acts.json ya no se lee.
        write_json_creating_dir(&escaleta_path(root), escaleta)
    }

    fn load_characters(&self, root: &Path) -> AppResult<CharactersState> {
        let state = read_json_or(&characters_path(root), CharactersState::empty)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_characters(&self, root: &Path, characters: &CharactersState) -> AppResult<()> {
        write_json_creating_dir(&characters_path(root), characters)
    }

    fn load_world(&self, root: &Path) -> AppResult<WorldState> {
        let state = read_json_or(&world_path(root), WorldState::empty)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_world(&self, root: &Path, world: &WorldState) -> AppResult<()> {
        // `world.json` guardaba las relaciones: se llevan a su archivo antes de
        // reescribirlo sin ellas.
        if !relations_path(root).exists() {
            let relations = self.load_relations(root)?;
            if !relations.relations.is_empty() {
                self.save_relations(root, &relations)?;
            }
        }
        write_json_creating_dir(&world_path(root), world)
    }

    fn load_relations(&self, root: &Path) -> AppResult<RelationsState> {
        let path = relations_path(root);
        if !path.exists() {
            return legacy_relations(root);
        }
        let state: RelationsState = read_json(&path)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_relations(&self, root: &Path, relations: &RelationsState) -> AppResult<()> {
        write_json_creating_dir(&relations_path(root), relations)
    }

    fn load_ignored_mentions(&self, root: &Path) -> AppResult<IgnoredMentions> {
        let state = read_json_or(&mentions_path(root), IgnoredMentions::empty)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_ignored_mentions(&self, root: &Path, ignored: &IgnoredMentions) -> AppResult<()> {
        write_json_creating_dir(&mentions_path(root), ignored)
    }

    fn load_templates(&self, root: &Path) -> AppResult<SheetTemplatesState> {
        let state = read_json_or(&templates_path(root), SheetTemplatesState::empty)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_templates(&self, root: &Path, templates: &SheetTemplatesState) -> AppResult<()> {
        write_json_creating_dir(&templates_path(root), templates)
    }

    fn load_media(&self, root: &Path) -> AppResult<MediaState> {
        let path = root.join(MEDIA_DIR).join(MEDIA_FILE);
        let state = read_json_or(&path, MediaState::empty)?;
        ensure_format_version(state.format_version)?;
        Ok(state)
    }

    fn save_media(&self, root: &Path, media: &MediaState) -> AppResult<()> {
        write_json_creating_dir(&root.join(MEDIA_DIR).join(MEDIA_FILE), media)
    }

    fn write_image(&self, root: &Path, asset: &str, bytes: &[u8]) -> AppResult<()> {
        let path = checked_image_path(root, asset)?;
        if path.is_file() {
            return Ok(());
        }
        write_creating_dir(&path, bytes)
    }

    fn read_image(&self, root: &Path, asset: &str, thumbnail: bool) -> AppResult<Vec<u8>> {
        let path = checked_image_path(root, asset)?;
        let read = |path: &Path| fs::read(path).map_err(|e| AppError::io(path, e));
        if !thumbnail {
            return read(&path);
        }
        let cached = thumbnail_path(root, asset);
        if let Ok(bytes) = fs::read(&cached) {
            return Ok(bytes);
        }
        let bytes = make_thumbnail(&read(&path)?)?;
        // Es caché: si no se puede guardar, se volverá a generar.
        let _ = write_creating_dir(&cached, &bytes);
        Ok(bytes)
    }

    fn delete_image(&self, root: &Path, asset: &str) -> AppResult<()> {
        for path in [
            checked_image_path(root, asset)?,
            thumbnail_path(root, asset),
        ] {
            match fs::remove_file(&path) {
                Err(err) if err.kind() != io::ErrorKind::NotFound => {
                    return Err(AppError::io(&path, err));
                }
                _ => {}
            }
        }
        Ok(())
    }

    fn load_snowflake(&self, root: &Path) -> AppResult<SnowflakeState> {
        let state: SnowflakeState =
            read_json_or(&root.join(SNOWFLAKE_FILE), SnowflakeState::default)?;
        ensure_format_version(state.format_version)?;
        Ok(state.normalized())
    }

    fn save_snowflake(&self, root: &Path, snowflake: &SnowflakeState) -> AppResult<()> {
        write_json(&root.join(SNOWFLAKE_FILE), snowflake)
    }

    fn load_tree(&self, root: &Path) -> AppResult<BinderTreeState> {
        let tree: BinderTreeState = read_json(&tree_path(root))?;
        ensure_format_version(tree.format_version)?;
        tree.validate()?;
        Ok(tree)
    }

    fn save_tree(&self, root: &Path, tree: &BinderTreeState) -> AppResult<()> {
        tree.validate()?;
        write_json(&tree_path(root), tree)
    }

    fn load_taxonomy(&self, root: &Path) -> AppResult<BinderTaxonomy> {
        let taxonomy = read_json_or(&taxonomy_path(root), BinderTaxonomy::empty)?;
        ensure_format_version(taxonomy.format_version)?;
        Ok(taxonomy)
    }

    fn save_taxonomy(&self, root: &Path, taxonomy: &BinderTaxonomy) -> AppResult<()> {
        write_json(&taxonomy_path(root), taxonomy)
    }

    fn load_collections(&self, root: &Path) -> AppResult<CollectionsState> {
        let collections = read_json_or(&collections_path(root), CollectionsState::empty)?;
        ensure_format_version(collections.format_version)?;
        Ok(collections)
    }

    fn save_collections(&self, root: &Path, collections: &CollectionsState) -> AppResult<()> {
        write_json(&collections_path(root), collections)
    }

    fn read_document(&self, root: &Path, node_id: &str) -> AppResult<String> {
        let path = checked_document_path(root, node_id)?;
        match fs::read(&path) {
            Ok(bytes) => Ok(strip_frontmatter(&String::from_utf8_lossy(&bytes)).to_string()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(String::new()),
            Err(err) => Err(AppError::io(&path, err)),
        }
    }

    fn write_document(&self, root: &Path, node: &BinderNodeMeta, body: &str) -> AppResult<()> {
        let path = checked_document_path(root, &node.id)?;
        write_text(&path, &render_document(node, body))
    }

    fn delete_document(&self, root: &Path, node_id: &str) -> AppResult<()> {
        let path = checked_document_path(root, node_id)?;
        match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(err) => Err(AppError::io(&path, err)),
        }
    }

    fn save_snapshot(&self, root: &Path, meta: &SnapshotMeta, body: &str) -> AppResult<()> {
        require_safe_snapshot_id(&meta.id)?;
        if !is_safe_id(&meta.node_id) || meta.content_hash != content_hash(body) {
            return Err(AppError::Internal(format!(
                "metadatos de instantánea incoherentes: {}",
                meta.id
            )));
        }
        let blobs = root.join(SNAPSHOTS_DIR).join(BLOBS_DIR);
        fs::create_dir_all(&blobs).map_err(|e| AppError::io(&blobs, e))?;

        // El blob primero: unos metadatos nunca apuntan a un blob inexistente.
        // Un blob sin metadatos (corte entre ambos pasos) simplemente se ignora.
        let blob = snapshot_blob_path(root, &meta.id);
        write_immutable(&blob, body.as_bytes()).map_err(|e| AppError::io(&blob, e))?;

        let meta_path = snapshot_meta_path(root, &meta.id);
        let mut json =
            serde_json::to_vec_pretty(meta).map_err(|e| AppError::json(&meta_path, e))?;
        json.push(b'\n');
        write_immutable(&meta_path, &json).map_err(|e| AppError::io(&meta_path, e))
    }

    fn load_snapshot(&self, root: &Path, snapshot_id: &str) -> AppResult<SnapshotMeta> {
        require_safe_snapshot_id(snapshot_id)?;
        let path = snapshot_meta_path(root, snapshot_id);
        if !path.is_file() {
            return Err(DomainError::ItemNotFound(format!("la instantánea {snapshot_id}")).into());
        }
        let meta: SnapshotMeta = read_json(&path)?;
        if meta.id != snapshot_id {
            return Err(AppError::SnapshotCorrupted(snapshot_id.to_string()));
        }
        Ok(meta)
    }

    fn read_snapshot_body(&self, root: &Path, meta: &SnapshotMeta) -> AppResult<String> {
        require_safe_snapshot_id(&meta.id)?;
        let path = snapshot_blob_path(root, &meta.id);
        let corrupted = || AppError::SnapshotCorrupted(meta.id.clone());
        let bytes = match fs::read(&path) {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == io::ErrorKind::NotFound => return Err(corrupted()),
            Err(err) => return Err(AppError::io(&path, err)),
        };
        let body = String::from_utf8(bytes).map_err(|_| corrupted())?;
        if content_hash(&body) != meta.content_hash {
            return Err(corrupted());
        }
        Ok(body)
    }
}

/// Relaciones que `world.json` guardaba dentro de cada ficha.
fn legacy_relations(root: &Path) -> AppResult<RelationsState> {
    #[derive(Default, Deserialize)]
    #[serde(rename_all = "camelCase", default)]
    struct Link {
        target_id: String,
        label: String,
    }
    #[derive(Default, Deserialize)]
    #[serde(rename_all = "camelCase", default)]
    struct Entry {
        node_id: String,
        relations: Vec<Link>,
    }
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct World {
        entries: Vec<Entry>,
    }
    let world: World = read_json_or(&world_path(root), World::default)?;
    let mut state = RelationsState::empty();
    for entry in world.entries {
        for link in entry.relations {
            state.relations.push(Relation {
                // Siempre el mismo mientras no se guarde el archivo nuevo.
                id: format!("{}_{}", entry.node_id, link.target_id),
                from: entry.node_id.clone(),
                to: link.target_id,
                label: link.label,
                ..Relation::default()
            });
        }
    }
    Ok(state)
}

fn write_skeleton(repo: &FsProjectRepo, root: &Path, contents: &ProjectContents) -> AppResult<()> {
    for dir in [
        root.join(BINDER_DIR).join(DOCS_DIR),
        root.join(PLOTS_DIR),
        root.join(ESCALETA_DIR),
        root.join(SNAPSHOTS_DIR).join(BLOBS_DIR),
        root.join(CACHE_DIR),
    ] {
        fs::create_dir_all(&dir).map_err(|e| AppError::io(&dir, e))?;
    }

    write_text(&root.join(".gitignore"), &format!("{CACHE_DIR}/\n"))?;
    write_json(&root.join(PROJECT_FILE), &contents.meta)?;
    repo.save_plot_lines(
        root,
        &PlotLinesState {
            format_version: contents.plot_grid.format_version,
            lines: contents.plot_grid.lines.clone(),
        },
    )?;
    repo.save_plot_grid(root, &contents.plot_grid)?;
    write_json(&escaleta_path(root), &contents.escaleta)?;
    repo.save_taxonomy(root, &contents.taxonomy)?;
    repo.save_collections(root, &contents.collections)?;

    // Documentos antes que el árbol: tree.json nunca apunta a un .md inexistente.
    let nodes: HashMap<&str, &BinderNodeMeta> = contents
        .tree
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), n))
        .collect();
    for doc in &contents.documents {
        let node = nodes.get(doc.node_id.as_str()).ok_or_else(|| {
            AppError::Internal(format!("documento sin nodo en el árbol: {}", doc.node_id))
        })?;
        repo.write_document(root, node, &doc.body)?;
    }
    repo.save_tree(root, &contents.tree)
}

fn load_document(
    root: &Path,
    node: &BinderNodeMeta,
    warnings: &mut Vec<String>,
) -> AppResult<BinderDocument> {
    let path = document_path(root, &node.id);
    let body = match fs::read(&path) {
        // Tolerante con codificaciones rotas: mejor indexar algo que bloquear el proyecto.
        Ok(bytes) => strip_frontmatter(&String::from_utf8_lossy(&bytes)).to_string(),
        Err(err) if err.kind() == io::ErrorKind::NotFound => {
            warnings.push(format!(
                "falta el archivo del documento «{}» ({})",
                node.title,
                path.display()
            ));
            String::new()
        }
        Err(err) => return Err(AppError::io(&path, err)),
    };
    Ok(BinderDocument {
        node_id: node.id.clone(),
        body,
    })
}

fn load_snapshot_metas(root: &Path, warnings: &mut Vec<String>) -> AppResult<Vec<SnapshotMeta>> {
    let dir = root.join(SNAPSHOTS_DIR);
    let entries = match fs::read_dir(&dir) {
        Ok(entries) => entries,
        Err(err) if err.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => return Err(AppError::io(&dir, err)),
    };

    let mut snapshots = Vec::new();
    for entry in entries {
        let path = entry.map_err(|e| AppError::io(&dir, e))?.path();
        if path.extension().is_some_and(|ext| ext == "json") {
            match read_json::<SnapshotMeta>(&path) {
                Ok(meta) => snapshots.push(meta),
                Err(err) => warnings.push(format!("instantánea ignorada: {err}")),
            }
        }
    }
    snapshots.sort_by_key(|s| s.created_at);
    Ok(snapshots)
}

/// Markdown con frontmatter YAML. El frontmatter es informativo para quien abra el
/// archivo a mano; la fuente de verdad de los metadatos es `binder/tree.json`.
pub fn render_document(node: &BinderNodeMeta, body: &str) -> String {
    // Un string JSON es un escalar YAML válido: escapa `:` y comillas del título.
    let title = serde_json::to_string(&node.title).unwrap_or_else(|_| "\"\"".into());
    format!(
        "---\nid: {}\nkind: {}\ntitle: {title}\n---\n\n{body}",
        node.id,
        node.kind.as_str()
    )
}

/// Devuelve el cuerpo sin el bloque `---` inicial. Si el bloque no se cierra,
/// se considera que no hay frontmatter.
pub fn strip_frontmatter(raw: &str) -> &str {
    let raw = raw.strip_prefix('\u{feff}').unwrap_or(raw);
    let Some(rest) = raw
        .strip_prefix("---")
        .and_then(|r| r.strip_prefix("\r\n").or_else(|| r.strip_prefix('\n')))
    else {
        return raw;
    };

    let mut offset = 0;
    for line in rest.split_inclusive('\n') {
        offset += line.len();
        if line.trim_end_matches(&['\r', '\n'][..]) == "---" {
            return rest[offset..].trim_start_matches(&['\r', '\n'][..]);
        }
    }
    raw
}

fn copy_file(from: &Path, to: &Path) -> AppResult<()> {
    fs::copy(from, to)
        .map(|_| ())
        .map_err(|e| AppError::io(from, e))
}

/// Copia recursiva de archivos y carpetas normales (sin seguir enlaces).
fn copy_dir(from: &Path, to: &Path) -> AppResult<()> {
    fs::create_dir_all(to).map_err(|e| AppError::io(to, e))?;
    for entry in fs::read_dir(from).map_err(|e| AppError::io(from, e))? {
        let entry = entry.map_err(|e| AppError::io(from, e))?;
        let kind = entry.file_type().map_err(|e| AppError::io(from, e))?;
        let target = to.join(entry.file_name());
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            copy_file(&entry.path(), &target)?;
        }
    }
    Ok(())
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|e| AppError::json(path, e))?;
    bytes.push(b'\n');
    write_atomic(path, &bytes).map_err(|e| AppError::io(path, e))
}

fn write_creating_dir(path: &Path, bytes: &[u8]) -> AppResult<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| AppError::io(dir, e))?;
    }
    write_atomic(path, bytes).map_err(|e| AppError::io(path, e))
}

/// `write_json` en una carpeta que quizá aún no existe (proyectos antiguos).
fn write_json_creating_dir<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| AppError::io(dir, e))?;
    }
    write_json(path, value)
}

fn write_text(path: &Path, text: &str) -> AppResult<()> {
    write_atomic(path, text.as_bytes()).map_err(|e| AppError::io(path, e))
}

fn read_json<T: DeserializeOwned>(path: &Path) -> AppResult<T> {
    let bytes = fs::read(path).map_err(|e| AppError::io(path, e))?;
    serde_json::from_slice(&bytes).map_err(|e| AppError::json(path, e))
}

/// Como `read_json`, pero un archivo ausente equivale al valor por defecto.
fn read_json_or<T: DeserializeOwned>(path: &Path, default: impl FnOnce() -> T) -> AppResult<T> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|e| AppError::json(path, e)),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(default()),
        Err(err) => Err(AppError::io(path, err)),
    }
}

/// Nº de archivos, bytes totales y mtime más reciente (archivos y carpetas, para
/// detectar renombrados y borrados). Barato: solo lee metadatos.
#[derive(Default)]
struct Fingerprint {
    files: u64,
    bytes: u64,
    latest_mtime_nanos: u128,
}

impl Fingerprint {
    fn observe_mtime(&mut self, meta: &fs::Metadata) {
        let nanos = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map_or(0, |d| d.as_nanos());
        self.latest_mtime_nanos = self.latest_mtime_nanos.max(nanos);
    }
}

fn walk(dir: &Path, acc: &mut Fingerprint) -> AppResult<()> {
    let entries = fs::read_dir(dir).map_err(|e| AppError::io(dir, e))?;
    for entry in entries {
        let entry = entry.map_err(|e| AppError::io(dir, e))?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if IGNORED_DIRS.iter().any(|ignored| *ignored == name) || name.ends_with(TMP_SUFFIX) {
            continue;
        }
        // `DirEntry::metadata` no sigue enlaces simbólicos: no se escapa del proyecto.
        let meta = match entry.metadata() {
            Ok(meta) => meta,
            Err(err) if err.kind() == io::ErrorKind::NotFound => continue, // borrado durante el recorrido
            Err(err) => return Err(AppError::io(&entry.path(), err)),
        };
        acc.observe_mtime(&meta);
        if meta.is_dir() {
            walk(&entry.path(), acc)?;
        } else if meta.is_file() {
            acc.files += 1;
            acc.bytes += meta.len();
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::binder::BinderNodeKind;

    #[test]
    fn strips_frontmatter_in_lf_and_crlf() {
        assert_eq!(strip_frontmatter("---\nid: a\n---\n\nHola"), "Hola");
        assert_eq!(
            strip_frontmatter("\u{feff}---\r\nid: a\r\n---\r\n\r\nHola"),
            "Hola"
        );
    }

    #[test]
    fn keeps_text_without_or_with_unclosed_frontmatter() {
        assert_eq!(strip_frontmatter("Hola\n---\nmundo"), "Hola\n---\nmundo");
        assert_eq!(strip_frontmatter("---\nid: a\nHola"), "---\nid: a\nHola");
    }

    #[test]
    fn rendered_document_round_trips() {
        let node = BinderNodeMeta::new(
            BinderNodeKind::Scene,
            "Capítulo: \"uno\"",
            None,
            0,
            chrono::Utc::now(),
        );
        let rendered = render_document(&node, "Texto del capítulo.\n");
        assert!(rendered.contains(r#"title: "Capítulo: \"uno\"""#));
        assert!(rendered.contains("kind: scene"));
        assert_eq!(strip_frontmatter(&rendered), "Texto del capítulo.\n");
    }

    #[test]
    fn document_paths_reject_unsafe_ids() {
        let dir = tempfile::tempdir().unwrap();
        assert!(FsProjectRepo
            .read_document(dir.path(), "../../secreto")
            .is_err());
        assert!(FsProjectRepo.delete_document(dir.path(), "..\\x").is_err());
        assert_eq!(
            FsProjectRepo
                .read_document(dir.path(), "no-existe")
                .unwrap(),
            ""
        );
    }

    #[test]
    fn escaleta_moves_from_legacy_file_to_acts_json() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        std::fs::create_dir_all(root.join(ESCALETA_DIR)).unwrap();
        std::fs::write(
            legacy_escaleta_path(root),
            r#"{"formatVersion":1,"acts":[{"id":"a","title":"Viejo","order":0,"sequences":[]}]}"#,
        )
        .unwrap();
        let legacy = FsProjectRepo.load_escaleta(root).unwrap();
        assert_eq!(legacy.acts[0].title, "Viejo");

        let mut edited = legacy;
        edited.acts[0].title = "Nuevo".into();
        FsProjectRepo.save_escaleta(root, &edited).unwrap();
        assert!(escaleta_path(root).exists());
        assert_eq!(
            FsProjectRepo.load_escaleta(root).unwrap().acts[0].title,
            "Nuevo"
        );
    }
}
