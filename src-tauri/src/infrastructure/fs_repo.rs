//! Repositorio del proyecto en disco (fuente de verdad).
//!
//! ```text
//! mi-novela.skakespeare/
//! ├── project.json             ProjectMeta
//! ├── .gitignore               ignora .cache/
//! ├── binder/
//! │   ├── tree.json            BinderTreeState (lista plana)
//! │   └── docs/<nodeId>.md     cuerpo Markdown + frontmatter informativo
//! ├── plots/grid.json          PlotGridState
//! ├── escaleta/escaleta.json   EscaletaState
//! ├── snapshots/<id>.json|.md  SnapshotMeta + texto
//! └── .cache/index.sqlite      índice derivado, desechable
//! ```

use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::de::DeserializeOwned;
use serde::Serialize;

use super::atomic_write::{write_atomic, TMP_SUFFIX};
use crate::application::error::{AppError, AppResult};
use crate::application::ports::{ProjectContents, ProjectStore};
use crate::domain::binder::{BinderDocument, BinderNodeKind, BinderNodeMeta, BinderTreeState};
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::PlotGridState;
use crate::domain::project::{ensure_format_version, ProjectMeta};
use crate::domain::snapshot::SnapshotMeta;

pub const PROJECT_FILE: &str = "project.json";
pub const BINDER_DIR: &str = "binder";
pub const TREE_FILE: &str = "tree.json";
pub const DOCS_DIR: &str = "docs";
pub const PLOTS_DIR: &str = "plots";
pub const PLOT_GRID_FILE: &str = "grid.json";
pub const ESCALETA_DIR: &str = "escaleta";
pub const ESCALETA_FILE: &str = "escaleta.json";
pub const SNAPSHOTS_DIR: &str = "snapshots";
pub const CACHE_DIR: &str = ".cache";
pub const INDEX_FILE: &str = "index.sqlite";

/// Carpetas que nunca forman parte de la fuente de verdad.
const IGNORED_DIRS: [&str; 2] = [CACHE_DIR, ".git"];

pub fn index_path(root: &Path) -> PathBuf {
    root.join(CACHE_DIR).join(INDEX_FILE)
}

pub fn document_path(root: &Path, node_id: &str) -> PathBuf {
    root.join(BINDER_DIR).join(DOCS_DIR).join(format!("{node_id}.md"))
}

fn tree_path(root: &Path) -> PathBuf {
    root.join(BINDER_DIR).join(TREE_FILE)
}

fn plot_grid_path(root: &Path) -> PathBuf {
    root.join(PLOTS_DIR).join(PLOT_GRID_FILE)
}

fn escaleta_path(root: &Path) -> PathBuf {
    root.join(ESCALETA_DIR).join(ESCALETA_FILE)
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

        let result = write_skeleton(root, contents);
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

    fn load_contents(&self, root: &Path) -> AppResult<ProjectContents> {
        let meta = self.load_meta(root)?;
        let mut warnings = Vec::new();

        let tree: BinderTreeState = read_json(&tree_path(root))?;
        ensure_format_version(tree.format_version)?;
        tree.validate()?;

        let documents = tree
            .nodes
            .iter()
            .filter(|node| node.kind == BinderNodeKind::Document)
            .map(|node| load_document(root, node, &mut warnings))
            .collect::<AppResult<Vec<_>>>()?;

        let plot_grid = read_json_or(&plot_grid_path(root), PlotGridState::empty)?;
        ensure_format_version(plot_grid.format_version)?;

        let escaleta = read_json_or(&escaleta_path(root), EscaletaState::empty)?;
        ensure_format_version(escaleta.format_version)?;

        let snapshots = load_snapshot_metas(root, &mut warnings)?;

        Ok(ProjectContents { meta, tree, documents, plot_grid, escaleta, snapshots, warnings })
    }

    fn fingerprint(&self, root: &Path) -> AppResult<String> {
        let mut acc = Fingerprint::default();
        let root_meta = fs::metadata(root).map_err(|e| AppError::io(root, e))?;
        acc.observe_mtime(&root_meta);
        walk(root, &mut acc)?;
        Ok(format!("{}:{}:{}", acc.files, acc.bytes, acc.latest_mtime_nanos))
    }
}

fn write_skeleton(root: &Path, contents: &ProjectContents) -> AppResult<()> {
    for dir in [
        root.join(BINDER_DIR).join(DOCS_DIR),
        root.join(PLOTS_DIR),
        root.join(ESCALETA_DIR),
        root.join(SNAPSHOTS_DIR),
        root.join(CACHE_DIR),
    ] {
        fs::create_dir_all(&dir).map_err(|e| AppError::io(&dir, e))?;
    }

    write_text(&root.join(".gitignore"), &format!("{CACHE_DIR}/\n"))?;
    write_json(&root.join(PROJECT_FILE), &contents.meta)?;
    write_json(&tree_path(root), &contents.tree)?;
    write_json(&plot_grid_path(root), &contents.plot_grid)?;
    write_json(&escaleta_path(root), &contents.escaleta)?;

    let nodes: HashMap<&str, &BinderNodeMeta> =
        contents.tree.nodes.iter().map(|n| (n.id.as_str(), n)).collect();
    for doc in &contents.documents {
        let node = nodes.get(doc.node_id.as_str()).ok_or_else(|| {
            AppError::Internal(format!("documento sin nodo en el árbol: {}", doc.node_id))
        })?;
        write_text(&document_path(root, &doc.node_id), &render_document(node, &doc.body))?;
    }
    Ok(())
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
    Ok(BinderDocument { node_id: node.id.clone(), body })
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
    snapshots.sort_by(|a, b| a.created_at.cmp(&b.created_at));
    Ok(snapshots)
}

/// Markdown con frontmatter YAML. El frontmatter es informativo para quien abra el
/// archivo a mano; la fuente de verdad de los metadatos es `binder/tree.json`.
pub fn render_document(node: &BinderNodeMeta, body: &str) -> String {
    // Un string JSON es un escalar YAML válido: escapa `:` y comillas del título.
    let title = serde_json::to_string(&node.title).unwrap_or_else(|_| "\"\"".into());
    format!("---\nid: {}\ntitle: {title}\n---\n\n{body}", node.id)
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

fn write_json<T: Serialize>(path: &Path, value: &T) -> AppResult<()> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|e| AppError::json(path, e))?;
    bytes.push(b'\n');
    write_atomic(path, &bytes).map_err(|e| AppError::io(path, e))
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

    #[test]
    fn strips_frontmatter_in_lf_and_crlf() {
        assert_eq!(strip_frontmatter("---\nid: a\n---\n\nHola"), "Hola");
        assert_eq!(strip_frontmatter("\u{feff}---\r\nid: a\r\n---\r\n\r\nHola"), "Hola");
    }

    #[test]
    fn keeps_text_without_or_with_unclosed_frontmatter() {
        assert_eq!(strip_frontmatter("Hola\n---\nmundo"), "Hola\n---\nmundo");
        assert_eq!(strip_frontmatter("---\nid: a\nHola"), "---\nid: a\nHola");
    }

    #[test]
    fn rendered_document_round_trips() {
        let node = BinderNodeMeta::new(
            BinderNodeKind::Document,
            "Capítulo: \"uno\"",
            None,
            0,
            chrono::Utc::now(),
        );
        let rendered = render_document(&node, "Texto del capítulo.\n");
        assert!(rendered.contains(r#"title: "Capítulo: \"uno\"""#));
        assert_eq!(strip_frontmatter(&rendered), "Texto del capítulo.\n");
    }
}
