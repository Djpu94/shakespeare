//! Casos de uso de las instantáneas: crear, listar, comparar y restaurar.
//!
//! Reglas:
//! - Una instantánea copia el texto del documento **tal como está en disco**;
//!   el frontend guarda lo pendiente del editor antes de pedirla.
//! - Los blobs y sus metadatos son inmutables: se crean una vez y nunca se
//!   reescriben ni se borran (ni siquiera al borrar el nodo).
//! - Restaurar nunca pierde texto: si el borrador actual no está ya guardado
//!   en alguna instantánea del documento, antes se crea una de seguridad.

use std::path::Path;

use chrono::{Local, Utc};
use serde::Serialize;

use super::document_service::{require_text_node, save_document, DocumentContent};
use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use crate::domain::binder::count_words;
use crate::domain::mentions::strip_mentions;
use crate::domain::snapshot::{
    content_hash, new_snapshot_id, normalize_label, SnapshotKind, SnapshotMeta,
};
use crate::domain::text_diff::{diff_lines, DiffLine};

/// Comparación de una instantánea (antes) con el borrador actual (después).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotDiffResult {
    pub snapshot: SnapshotMeta,
    /// Líneas que tiene el borrador y no la instantánea.
    pub added_lines: u32,
    /// Líneas que tenía la instantánea y ya no están en el borrador.
    pub removed_lines: u32,
    pub lines: Vec<DiffLine>,
    pub current_word_count: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotRestoreResult {
    /// El documento tal como queda tras restaurar.
    pub document: DocumentContent,
    /// Instantánea que conserva el borrador anterior: la de seguridad recién
    /// creada o una existente con el mismo texto. `None` si el borrador ya era
    /// idéntico a lo restaurado (no había nada que perder).
    pub safety_snapshot: Option<SnapshotMeta>,
    /// Instantáneas del documento después de restaurar.
    pub snapshots: Vec<SnapshotMeta>,
}

pub fn create_snapshot(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    label: Option<&str>,
) -> AppResult<SnapshotMeta> {
    let label = normalize_label(label)?;
    let tree = store.load_tree(root)?;
    let node = require_text_node(tree.require(node_id)?)?;
    let body = store.read_document(root, &node.id)?;
    write_snapshot(
        store,
        index,
        root,
        &node.id,
        &body,
        label,
        SnapshotKind::Manual,
    )
}

pub fn list_snapshots(index: &impl ProjectIndex, node_id: &str) -> AppResult<Vec<SnapshotMeta>> {
    index.list_snapshots(node_id)
}

pub fn diff_snapshot(
    store: &impl ProjectStore,
    root: &Path,
    snapshot_id: &str,
) -> AppResult<SnapshotDiffResult> {
    let snapshot = store.load_snapshot(root, snapshot_id)?;
    let old = store.read_snapshot_body(root, &snapshot)?;
    let tree = store.load_tree(root)?;
    let node = require_text_node(tree.require(&snapshot.node_id)?)?;
    let current = store.read_document(root, &node.id)?;

    let diff = diff_lines(&strip_mentions(&old), &strip_mentions(&current));
    Ok(SnapshotDiffResult {
        snapshot,
        added_lines: diff.added_lines,
        removed_lines: diff.removed_lines,
        lines: diff.lines,
        current_word_count: count_words(&current),
    })
}

pub fn restore_snapshot(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    snapshot_id: &str,
) -> AppResult<SnapshotRestoreResult> {
    let target = store.load_snapshot(root, snapshot_id)?;
    // Verifica el hash antes de tocar nada: nunca se restaura un blob dañado.
    let restored_body = store.read_snapshot_body(root, &target)?;
    let tree = store.load_tree(root)?;
    let node = require_text_node(tree.require(&target.node_id)?)?;
    let current = store.read_document(root, &node.id)?;

    let safety_snapshot = if current == restored_body {
        None
    } else {
        let current_hash = content_hash(&current);
        let existing = index
            .list_snapshots(&node.id)?
            .into_iter()
            .find(|s| s.content_hash == current_hash);
        match existing {
            Some(existing) => Some(existing),
            None => Some(write_snapshot(
                store,
                index,
                root,
                &node.id,
                &current,
                Some(safety_label(&target)),
                SnapshotKind::Safety,
            )?),
        }
    };

    // Solo después de asegurar el borrador se sobrescribe el documento.
    if current != restored_body {
        save_document(store, index, root, &node.id, &restored_body)?;
    }
    let body = store.read_document(root, &node.id)?;
    Ok(SnapshotRestoreResult {
        document: DocumentContent {
            node_id: node.id.clone(),
            word_count: count_words(&body),
            body,
        },
        safety_snapshot,
        snapshots: index.list_snapshots(&node.id)?,
    })
}

fn write_snapshot(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    body: &str,
    label: Option<String>,
    kind: SnapshotKind,
) -> AppResult<SnapshotMeta> {
    let now = Utc::now();
    let meta = SnapshotMeta {
        id: new_snapshot_id(now),
        node_id: node_id.to_string(),
        created_at: now,
        label,
        word_count: count_words(body),
        kind,
        content_hash: content_hash(body),
    };
    store.save_snapshot(root, &meta, body)?;
    // La instantánea ya está a salvo en disco. Si el índice falla, la huella
    // no coincidirá y la próxima apertura lo reconstruye con ella incluida.
    let indexed = store
        .fingerprint(root)
        .and_then(|fingerprint| index.insert_snapshot(&meta, &fingerprint));
    if let Err(err) = indexed {
        eprintln!("skakespeare: instantánea {} sin indexar: {err}", meta.id);
    }
    Ok(meta)
}

fn safety_label(target: &SnapshotMeta) -> String {
    let what = target.label.clone().unwrap_or_else(|| {
        target
            .created_at
            .with_timezone(&Local)
            .format("%d/%m/%Y %H:%M")
            .to_string()
    });
    let label = format!("Antes de restaurar «{what}»");
    // La etiqueta del destino ya cabe en el límite, pero el prefijo suma.
    label
        .chars()
        .take(crate::domain::snapshot::MAX_LABEL_CHARS)
        .collect()
}

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::PathBuf;

    use super::*;
    use crate::application::binder_service::delete_nodes;
    use crate::application::binder_service::trash_nodes;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::BinderNodeKind;
    use crate::domain::text_diff::DiffLineKind;
    use crate::infrastructure::fs_repo::{
        index_path, snapshot_blob_path, snapshot_meta_path, FsProjectRepo,
    };
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    struct Fixture {
        _dir: tempfile::TempDir,
        root: PathBuf,
        index: SearchIndex,
        scene: String,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        let tree = REPO.load_tree(&root).unwrap();
        let scene = tree
            .nodes
            .iter()
            .find(|n| n.kind == BinderNodeKind::Scene)
            .unwrap()
            .id
            .clone();
        Fixture {
            _dir: dir,
            root,
            index,
            scene,
        }
    }

    fn write(f: &mut Fixture, body: &str) {
        save_document(&REPO, &mut f.index, &f.root, &f.scene, body).unwrap();
    }

    fn snap(f: &mut Fixture, label: Option<&str>) -> SnapshotMeta {
        create_snapshot(&REPO, &mut f.index, &f.root, &f.scene, label).unwrap()
    }

    fn body(f: &Fixture) -> String {
        REPO.read_document(&f.root, &f.scene).unwrap()
    }

    #[test]
    fn creates_immutable_blob_and_metadata() {
        let mut f = fixture();
        write(&mut f, "Primera versión de la escena.");
        let meta = snap(&mut f, Some("  Antes de reescribir "));

        assert_eq!(meta.label.as_deref(), Some("Antes de reescribir"));
        assert_eq!(meta.kind, SnapshotKind::Manual);
        assert_eq!(meta.word_count, 5);
        let blob = snapshot_blob_path(&f.root, &meta.id);
        assert_eq!(
            fs::read_to_string(&blob).unwrap(),
            "Primera versión de la escena.\n"
        );
        assert!(fs::metadata(&blob).unwrap().permissions().readonly());
        assert!(fs::metadata(snapshot_meta_path(&f.root, &meta.id))
            .unwrap()
            .permissions()
            .readonly());

        // Inmutable: no se puede volver a escribir con el mismo id.
        assert!(REPO.save_snapshot(&f.root, &meta, "otro texto").is_err());
        assert!(REPO
            .save_snapshot(
                &f.root,
                &SnapshotMeta {
                    content_hash: content_hash("otro texto"),
                    ..meta.clone()
                },
                "otro texto"
            )
            .is_err());
        assert_eq!(
            REPO.read_snapshot_body(&f.root, &meta).unwrap(),
            "Primera versión de la escena.\n"
        );
    }

    #[test]
    fn lists_snapshots_of_a_document_newest_first() {
        let mut f = fixture();
        write(&mut f, "uno");
        let first = snap(&mut f, Some("uno"));
        write(&mut f, "dos");
        let second = snap(&mut f, None);

        let listed = list_snapshots(&f.index, &f.scene).unwrap();
        assert_eq!(
            listed.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(),
            [second.id.as_str(), first.id.as_str()]
        );
        assert!(list_snapshots(&f.index, "otro-nodo").unwrap().is_empty());
    }

    #[test]
    fn listing_survives_an_index_rebuild() {
        let mut f = fixture();
        write(&mut f, "texto");
        let meta = snap(&mut f, Some("hito"));
        drop(f.index);
        fs::remove_file(index_path(&f.root)).unwrap();

        let mut index = SearchIndex::open(&index_path(&f.root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &f.root).unwrap();
        assert_eq!(list_snapshots(&index, &f.scene).unwrap(), [meta]);
        f.index = index;
    }

    #[test]
    fn diff_compares_snapshot_against_current_draft() {
        let mut f = fixture();
        write(&mut f, "Uno.\n\nDos.\n\nTres.");
        let meta = snap(&mut f, None);
        write(&mut f, "Uno.\n\nTres y medio.\n\nCuatro.");

        let diff = diff_snapshot(&REPO, &f.root, &meta.id).unwrap();
        assert_eq!(diff.snapshot.id, meta.id);
        assert!(diff.added_lines >= 2 && diff.removed_lines >= 2);
        assert!(diff
            .lines
            .iter()
            .any(|l| l.kind == DiffLineKind::Added && l.text == "Cuatro."));
        assert!(diff
            .lines
            .iter()
            .any(|l| l.kind == DiffLineKind::Removed && l.text == "Dos."));
        assert_eq!(diff.current_word_count, 5);
    }

    #[test]
    fn restore_first_saves_the_current_draft() {
        let mut f = fixture();
        write(&mut f, "Versión antigua.");
        let old = snap(&mut f, Some("v1"));
        write(&mut f, "Versión nueva que no tiene instantánea.");

        let result = restore_snapshot(&REPO, &mut f.index, &f.root, &old.id).unwrap();
        assert_eq!(body(&f), "Versión antigua.\n");
        assert_eq!(result.document.body, "Versión antigua.\n");

        let safety = result.safety_snapshot.unwrap();
        assert_eq!(safety.kind, SnapshotKind::Safety);
        assert_eq!(safety.label.as_deref(), Some("Antes de restaurar «v1»"));
        assert_eq!(
            REPO.read_snapshot_body(&f.root, &safety).unwrap(),
            "Versión nueva que no tiene instantánea.\n"
        );
        assert_eq!(result.snapshots.len(), 2);
        // El índice refleja el texto restaurado.
        let counts = f.index.word_counts().unwrap();
        assert_eq!(counts.get(&f.scene), Some(&2));
    }

    #[test]
    fn restore_reuses_an_existing_snapshot_of_the_draft() {
        let mut f = fixture();
        write(&mut f, "A");
        let a = snap(&mut f, None);
        write(&mut f, "B");
        let b = snap(&mut f, None);

        let result = restore_snapshot(&REPO, &mut f.index, &f.root, &a.id).unwrap();
        assert_eq!(result.safety_snapshot.unwrap().id, b.id);
        assert_eq!(result.snapshots.len(), 2, "no se duplica la copia de B");
    }

    #[test]
    fn restoring_the_same_text_is_a_no_op() {
        let mut f = fixture();
        write(&mut f, "Igual");
        let meta = snap(&mut f, None);
        let result = restore_snapshot(&REPO, &mut f.index, &f.root, &meta.id).unwrap();
        assert_eq!(result.safety_snapshot, None);
        assert_eq!(result.snapshots.len(), 1);
    }

    #[test]
    fn tampered_blobs_are_never_restored() {
        let mut f = fixture();
        write(&mut f, "Original");
        let meta = snap(&mut f, None);
        write(&mut f, "Borrador");

        let blob = snapshot_blob_path(&f.root, &meta.id);
        let mut permissions = fs::metadata(&blob).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        permissions.set_readonly(false);
        fs::set_permissions(&blob, permissions).unwrap();
        fs::write(&blob, "Manipulado").unwrap();

        let err = restore_snapshot(&REPO, &mut f.index, &f.root, &meta.id).unwrap_err();
        assert_eq!(err.kind(), "snapshotCorrupted");
        assert_eq!(body(&f), "Borrador\n", "el borrador queda intacto");
        assert_eq!(
            diff_snapshot(&REPO, &f.root, &meta.id).unwrap_err().kind(),
            "snapshotCorrupted"
        );
    }

    #[test]
    fn rejects_folders_unknown_ids_and_unsafe_ids() {
        let mut f = fixture();
        let tree = REPO.load_tree(&f.root).unwrap();
        let folder = tree
            .nodes
            .iter()
            .find(|n| n.kind == BinderNodeKind::Folder)
            .unwrap()
            .id
            .clone();
        let err = create_snapshot(&REPO, &mut f.index, &f.root, &folder, None).unwrap_err();
        assert_eq!(err.kind(), "notADocument");
        assert_eq!(
            diff_snapshot(&REPO, &f.root, "no-existe")
                .unwrap_err()
                .kind(),
            "itemNotFound"
        );
        assert_eq!(
            restore_snapshot(&REPO, &mut f.index, &f.root, "../../tree")
                .unwrap_err()
                .kind(),
            "itemNotFound"
        );
    }

    #[test]
    fn snapshots_outlive_their_node() {
        let mut f = fixture();
        write(&mut f, "Escena descartada");
        let meta = snap(&mut f, None);
        let ids = vec![f.scene.clone()];
        trash_nodes(&REPO, &mut f.index, &f.root, &ids).unwrap();
        delete_nodes(&REPO, &mut f.index, &f.root, &ids).unwrap();

        assert!(snapshot_blob_path(&f.root, &meta.id).is_file());
        assert_eq!(
            REPO.read_snapshot_body(&f.root, &meta).unwrap(),
            "Escena descartada\n"
        );
        // Sin nodo no hay borrador con el que comparar ni al que restaurar.
        assert_eq!(
            restore_snapshot(&REPO, &mut f.index, &f.root, &meta.id)
                .unwrap_err()
                .kind(),
            "nodeNotFound"
        );
    }
}
