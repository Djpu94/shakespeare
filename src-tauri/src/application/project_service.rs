//! Casos de uso del proyecto: crear, abrir y mantener el índice sincronizado.

use std::path::{Path, PathBuf};
use std::time::Instant;

use chrono::{DateTime, Utc};

use super::error::{AppError, AppResult};
use super::ports::{IndexStats, ProjectContents, ProjectIndex, ProjectStore};
use crate::domain::binder::{
    BinderDocument, BinderNodeKind, BinderNodeMeta, BinderRole, BinderTreeState,
};
use crate::domain::collections::CollectionsState;
use crate::domain::escaleta::EscaletaState;
use crate::domain::plot::PlotGridState;
use crate::domain::project::{project_folder_name, ProjectMeta, FORMAT_VERSION, PROJECT_EXTENSION};
use crate::domain::taxonomy::BinderTaxonomy;

/// Contenido inicial de un proyecto nuevo: las carpetas del sistema
/// (Manuscrito, Personajes, Mundo, Investigación, Plantillas, Papelera), un
/// capítulo con una escena vacía, la taxonomía por defecto y una escaleta de
/// tres actos.
pub fn seed_contents(title: &str, now: DateTime<Utc>) -> ProjectContents {
    let mut nodes: Vec<BinderNodeMeta> = BinderRole::ALL
        .iter()
        .zip(0u32..)
        .map(|(role, order)| BinderNodeMeta::system_root(*role, order, now))
        .collect();
    let manuscript_id = nodes[0].id.clone();
    let chapter = BinderNodeMeta::new(
        BinderNodeKind::Chapter,
        "Capítulo 1",
        Some(manuscript_id),
        0,
        now,
    );
    let scene = BinderNodeMeta::new(
        BinderNodeKind::Scene,
        "Escena 1",
        Some(chapter.id.clone()),
        0,
        now,
    );
    let documents = [&chapter, &scene]
        .iter()
        .map(|n| BinderDocument {
            node_id: n.id.clone(),
            body: String::new(),
        })
        .collect();
    nodes.push(chapter);
    nodes.push(scene);

    ProjectContents {
        meta: ProjectMeta::new(title, now),
        tree: BinderTreeState {
            format_version: FORMAT_VERSION,
            nodes,
        },
        taxonomy: BinderTaxonomy::default_seed(),
        collections: CollectionsState::empty(),
        documents,
        plot_grid: PlotGridState::empty(),
        escaleta: EscaletaState::three_act_template(),
        snapshots: Vec::new(),
        warnings: Vec::new(),
    }
}

/// Crea `<parent_dir>/<título>.skakespeare/`. Devuelve la ruta raíz y sus metadatos.
pub fn create_project(
    store: &impl ProjectStore,
    parent_dir: &Path,
    title: &str,
) -> AppResult<(PathBuf, ProjectMeta)> {
    if !parent_dir.is_dir() {
        return Err(AppError::DirectoryNotFound(parent_dir.to_path_buf()));
    }
    let root = parent_dir.join(project_folder_name(title)?);
    if root.exists() {
        return Err(AppError::ProjectAlreadyExists(root));
    }

    let contents = seed_contents(title, Utc::now());
    contents.tree.validate()?;
    store.create(&root, &contents)?;
    Ok((root, contents.meta))
}

/// Valida que `path` sea una carpeta `*.skakespeare` con `project.json` legible.
pub fn open_project(store: &impl ProjectStore, path: &Path) -> AppResult<(PathBuf, ProjectMeta)> {
    if !path.is_dir() {
        return Err(AppError::DirectoryNotFound(path.to_path_buf()));
    }
    let has_extension = path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case(PROJECT_EXTENSION));
    if !has_extension {
        return Err(AppError::NotAProject(path.to_path_buf()));
    }
    let meta = store.load_meta(path)?;
    Ok((path.to_path_buf(), meta))
}

/// Reconstruye el índice solo si los archivos cambiaron desde la última vez
/// (o si el índice es nuevo). Devuelve `None` si estaba al día.
pub fn refresh_index_if_stale(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<Option<IndexStats>> {
    let fingerprint = store.fingerprint(root)?;
    if index.stored_fingerprint()?.as_deref() == Some(fingerprint.as_str()) {
        return Ok(None);
    }
    rebuild_with_fingerprint(store, index, root, &fingerprint).map(Some)
}

/// Reconstrucción completa e incondicional del índice desde disco.
pub fn rebuild_index(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<IndexStats> {
    let fingerprint = store.fingerprint(root)?;
    rebuild_with_fingerprint(store, index, root, &fingerprint)
}

fn rebuild_with_fingerprint(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    fingerprint: &str,
) -> AppResult<IndexStats> {
    let started = Instant::now();
    let contents = store.load_contents(root)?;
    let mut stats = index.rebuild(&contents, fingerprint)?;
    stats.warnings = contents.warnings;
    stats.duration_ms = u64::try_from(started.elapsed().as_millis()).unwrap_or(u64::MAX);
    Ok(stats)
}

#[cfg(test)]
mod tests {
    use std::fs;

    use super::*;
    use crate::infrastructure::atomic_write::write_atomic;
    use crate::infrastructure::fs_repo::{document_path, index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    fn scene_id(root: &Path) -> String {
        let contents = FsProjectRepo.load_contents(root).unwrap();
        contents
            .tree
            .nodes
            .iter()
            .find(|n| n.kind == BinderNodeKind::Scene)
            .unwrap()
            .id
            .clone()
    }

    #[test]
    fn create_writes_expected_layout() {
        let dir = tempfile::tempdir().unwrap();
        let (root, meta) = create_project(&FsProjectRepo, dir.path(), "Mi novela").unwrap();

        assert_eq!(root.file_name().unwrap(), "Mi novela.skakespeare");
        assert_eq!(meta.title, "Mi novela");
        for rel in [
            "project.json",
            "binder/tree.json",
            "binder/taxonomy.json",
            "binder/collections.json",
            "plots/plot_cells.json",
            "escaleta/escaleta.json",
            "snapshots",
            ".cache",
        ] {
            assert!(root.join(rel).exists(), "falta {rel}");
        }
        assert!(document_path(&root, &scene_id(&root)).is_file());

        let again = create_project(&FsProjectRepo, dir.path(), "Mi novela");
        assert!(matches!(again, Err(AppError::ProjectAlreadyExists(_))));
    }

    #[test]
    fn open_rejects_folders_that_are_not_projects() {
        let dir = tempfile::tempdir().unwrap();
        assert!(matches!(
            open_project(&FsProjectRepo, dir.path()),
            Err(AppError::NotAProject(_))
        ));
        let fake = dir.path().join("vacío.skakespeare");
        fs::create_dir(&fake).unwrap();
        assert!(matches!(
            open_project(&FsProjectRepo, &fake),
            Err(AppError::NotAProject(_))
        ));
    }

    #[test]
    fn index_is_rebuilt_from_disk_and_searchable_without_accents() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        let scene = scene_id(&root);

        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        let first = refresh_index_if_stale(&FsProjectRepo, &mut index, &root).unwrap();
        let stats = first.expect("un índice nuevo debe construirse");
        // 6 carpetas del sistema + capítulo + escena.
        assert_eq!((stats.nodes, stats.documents, stats.acts), (8, 2, 3));

        // Sin cambios en disco: no se reconstruye.
        assert!(refresh_index_if_stale(&FsProjectRepo, &mut index, &root)
            .unwrap()
            .is_none());

        // Edición externa del Markdown: se detecta y se reindexa.
        write_atomic(
            &document_path(&root, &scene),
            "---\nid: x\n---\n\nLa canción del faro sonaba al amanecer.\n".as_bytes(),
        )
        .unwrap();
        assert!(refresh_index_if_stale(&FsProjectRepo, &mut index, &root)
            .unwrap()
            .is_some());

        let (hit, words): (String, u32) = index
            .connection()
            .query_row(
                "SELECT nodes_fts.node_id, n.word_count
                 FROM nodes_fts JOIN nodes_index n ON n.id = nodes_fts.node_id
                 WHERE nodes_fts MATCH 'cancion'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .unwrap();
        assert_eq!(hit, scene);
        assert_eq!(words, 7);
    }

    #[test]
    fn corrupt_index_is_recreated() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        fs::write(index_path(&root), b"esto no es una base de datos SQLite").unwrap();

        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        let stats = rebuild_index(&FsProjectRepo, &mut index, &root).unwrap();
        assert_eq!(stats.nodes, 8);
    }

    #[test]
    fn missing_document_file_is_a_warning_not_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        fs::remove_file(document_path(&root, &scene_id(&root))).unwrap();

        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        let stats = rebuild_index(&FsProjectRepo, &mut index, &root).unwrap();
        assert_eq!(stats.documents, 2);
        assert_eq!(stats.warnings.len(), 1);
    }
}
