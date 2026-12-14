//! Casos de uso del editor: leer y guardar el texto de un nodo del binder.
//!
//! Guardar solo toca el `.md` del nodo (escritura atómica: frontmatter
//! regenerado desde `tree.json` + cuerpo Markdown) y su fila del índice
//! (`nodes_fts` y `word_count`). `tree.json` no se reescribe: el autoguardado
//! se dispara cada pocos cientos de milisegundos mientras se escribe.

use std::path::Path;

use chrono::{DateTime, NaiveDate, Utc};
use serde::Serialize;

use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use crate::domain::binder::{count_words, BinderDocument, BinderNodeMeta, BinderRole};
use crate::domain::error::DomainError;
use crate::domain::writing::{classify_change, record_words, NonTypedWords, WritingDay};

/// Texto de un documento tal como lo abre el editor.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentContent {
    pub node_id: String,
    /// Markdown sin frontmatter.
    pub body: String,
    pub word_count: u32,
}

/// Resultado de guardar: el recuento recalculado para actualizar el binder.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSaved {
    pub node_id: String,
    pub word_count: u32,
    pub saved_at: DateTime<Utc>,
    /// Palabras tras guardar menos palabras antes (negativo si se borró texto).
    pub word_delta: i64,
    /// Parte de `word_delta` tecleada (sin lo pegado ni lo movido): lo que
    /// cuenta para objetivos y rachas. 0 en guardados sin registro.
    pub typed_delta: i64,
    /// Actividad de hoy tras apuntar este guardado; `None` si no cambió el
    /// recuento o no se pudo actualizar `project.json` (el texto sí se guardó).
    pub today: Option<WritingDay>,
    /// El texto está a salvo en disco pero el índice no se pudo actualizar;
    /// se reconstruirá en la próxima apertura (la huella no coincidirá).
    pub index_warning: Option<String>,
}

pub fn load_document(
    store: &impl ProjectStore,
    root: &Path,
    node_id: &str,
) -> AppResult<DocumentContent> {
    let tree = store.load_tree(root)?;
    let node = require_text_node(tree.require(node_id)?)?;
    let body = store.read_document(root, &node.id)?;
    Ok(DocumentContent {
        node_id: node.id.clone(),
        word_count: count_words(&body),
        body,
    })
}

/// Guarda sin apuntar actividad de escritura (restaurar, tests).
pub fn save_document(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    body: &str,
) -> AppResult<DocumentSaved> {
    save(store, index, root, node_id, body, None)
}

/// Guardado del editor: además suma lo tecleado al día `today` del registro
/// de escritura (`project.json`). `non_typed` es lo que el editor sabe que se
/// pegó o movió desde el guardado anterior.
pub fn save_document_tracked(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    body: &str,
    today: NaiveDate,
    non_typed: NonTypedWords,
) -> AppResult<DocumentSaved> {
    save(store, index, root, node_id, body, Some((today, non_typed)))
}

fn save(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    body: &str,
    track: Option<(NaiveDate, NonTypedWords)>,
) -> AppResult<DocumentSaved> {
    // El árbol se lee en cada guardado: un nodo borrado mientras el editor
    // seguía abierto falla con `nodeNotFound` en vez de resucitar su `.md`.
    let tree = store.load_tree(root)?;
    let node = require_text_node(tree.require(node_id)?)?;

    let before = count_words(&store.read_document(root, &node.id)?);
    let document = BinderDocument {
        node_id: node.id.clone(),
        body: normalize_body(body),
    };
    store.write_document(root, node, &document.body)?;
    let now = Utc::now();
    let word_delta = i64::from(document.word_count()) - i64::from(before);

    let change = track.map(|(_, non_typed)| classify_change(word_delta, non_typed));
    let in_manuscript = tree
        .root_with_role(BinderRole::Manuscript)
        .is_some_and(|m| tree.is_self_or_ancestor(&m.id, &node.id));

    // Antes de calcular la huella: así el índice ya cuenta con `project.json`.
    let today = match (track, change) {
        (Some((date, _)), Some(change)) if change != Default::default() => {
            store.load_meta(root).ok().and_then(|mut meta| {
                let day = record_words(&mut meta.writing_log, date, change, in_manuscript, now);
                store.save_meta(root, &meta).ok().map(|_| day)
            })
        }
        _ => None,
    };

    let index_warning = store
        .fingerprint(root)
        .and_then(|fingerprint| index.update_document(node, &document, &fingerprint))
        .err()
        .map(|err| err.to_string());

    Ok(DocumentSaved {
        node_id: document.node_id.clone(),
        word_count: document.word_count(),
        saved_at: now,
        word_delta,
        typed_delta: change.map_or(0, |c| c.typed_net()),
        today,
        index_warning,
    })
}

pub(crate) fn require_text_node(node: &BinderNodeMeta) -> Result<&BinderNodeMeta, DomainError> {
    if node.kind.has_text() {
        Ok(node)
    } else {
        Err(DomainError::NotADocument(node.title.clone()))
    }
}

/// Saltos de línea `\n` y exactamente un salto final (o nada si está vacío),
/// para que el archivo no cambie solo por diferencias de plataforma.
fn normalize_body(body: &str) -> String {
    let body = body.replace("\r\n", "\n");
    let trimmed = body.trim_end();
    if trimmed.is_empty() {
        String::new()
    } else {
        format!("{trimmed}\n")
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::application::binder_service::{create_node, load_binder, search, trash_nodes};
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::BinderNodeKind;
    use crate::infrastructure::fs_repo::{document_path, index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    struct Fixture {
        _dir: tempfile::TempDir,
        root: PathBuf,
        index: SearchIndex,
        scene: String,
        folder: String,
    }

    fn fixture() -> Fixture {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&FsProjectRepo, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&FsProjectRepo, &mut index, &root).unwrap();
        let tree = FsProjectRepo.load_tree(&root).unwrap();
        let id_of = |kind| {
            tree.nodes
                .iter()
                .find(|n| n.kind == kind)
                .unwrap()
                .id
                .clone()
        };
        Fixture {
            scene: id_of(BinderNodeKind::Scene),
            folder: id_of(BinderNodeKind::Folder),
            _dir: dir,
            root,
            index,
        }
    }

    #[test]
    fn save_writes_frontmatter_and_markdown_and_updates_index() {
        let mut f = fixture();
        let body = "# El faro\r\n\r\nLa *luz* giraba sobre el mar.\r\n\r\n\r\n";
        let saved = save_document(&FsProjectRepo, &mut f.index, &f.root, &f.scene, body).unwrap();
        assert_eq!(saved.word_count, 8);
        assert_eq!(saved.index_warning, None);

        let raw = std::fs::read_to_string(document_path(&f.root, &f.scene)).unwrap();
        assert!(raw.starts_with(&format!("---\nid: {}\nkind: scene\n", f.scene)));
        assert!(raw.ends_with("\n---\n\n# El faro\n\nLa *luz* giraba sobre el mar.\n"));

        let loaded = load_document(&FsProjectRepo, &f.root, &f.scene).unwrap();
        assert_eq!(loaded.body, "# El faro\n\nLa *luz* giraba sobre el mar.\n");
        assert_eq!(loaded.word_count, 8);

        let binder = load_binder(&FsProjectRepo, &f.index, &f.root).unwrap();
        assert_eq!(binder.word_counts.get(&f.scene), Some(&8));
        assert_eq!(
            search(&f.index, "giraba", None).unwrap()[0].node_id,
            f.scene
        );
    }

    #[test]
    fn resaving_replaces_the_indexed_text() {
        let mut f = fixture();
        save_document(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            &f.scene,
            "ballena blanca",
        )
        .unwrap();
        save_document(&FsProjectRepo, &mut f.index, &f.root, &f.scene, "gaviota").unwrap();
        assert!(search(&f.index, "ballena", None).unwrap().is_empty());
        assert_eq!(search(&f.index, "gaviota", None).unwrap().len(), 1);
    }

    #[test]
    fn saving_keeps_the_index_fresh_for_the_next_open() {
        let mut f = fixture();
        save_document(&FsProjectRepo, &mut f.index, &f.root, &f.scene, "texto").unwrap();
        // La huella guardada coincide con el disco: abrir no reindexa.
        assert!(
            refresh_index_if_stale(&FsProjectRepo, &mut f.index, &f.root)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn folders_and_missing_nodes_are_rejected() {
        let mut f = fixture();
        let err = save_document(&FsProjectRepo, &mut f.index, &f.root, &f.folder, "x").unwrap_err();
        assert_eq!(err.kind(), "notADocument");
        assert!(!document_path(&f.root, &f.folder).exists());

        let err = load_document(&FsProjectRepo, &f.root, "no-existe").unwrap_err();
        assert_eq!(err.kind(), "nodeNotFound");
    }

    #[test]
    fn trashed_documents_stay_editable() {
        let mut f = fixture();
        let created = create_node(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            Some(&f.folder),
            BinderNodeKind::Note,
            "Idea",
            None,
        )
        .unwrap();
        let note = created.affected_ids[0].clone();
        trash_nodes(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            std::slice::from_ref(&note),
        )
        .unwrap();
        let saved =
            save_document(&FsProjectRepo, &mut f.index, &f.root, &note, "sigue viva").unwrap();
        assert_eq!(saved.word_count, 2);
    }

    #[test]
    fn tracked_saves_log_typed_words_per_day() {
        let mut f = fixture();
        let today = NaiveDate::from_ymd_opt(2026, 12, 14).unwrap();
        let mut save = |body: &str, non_typed: NonTypedWords| {
            save_document_tracked(
                &FsProjectRepo,
                &mut f.index,
                &f.root,
                &f.scene,
                body,
                today,
                non_typed,
            )
            .unwrap()
        };

        let saved = save("uno dos tres cuatro", NonTypedWords::default());
        assert_eq!((saved.word_delta, saved.typed_delta), (4, 4));
        let day = saved.today.unwrap();
        assert_eq!(day.words_added, 4);
        // La escena de un proyecto nuevo está en el manuscrito.
        assert_eq!(day.manuscript_added, 4);

        let saved = save("uno", NonTypedWords::default());
        assert_eq!(saved.typed_delta, -3);

        // Pegar no cuenta como escrito, pero queda apuntado aparte.
        let pasted = NonTypedWords {
            pasted: 5,
            ..NonTypedWords::default()
        };
        let saved = save("uno a b c d e y seis", pasted);
        assert_eq!((saved.word_delta, saved.typed_delta), (7, 2));

        let meta = FsProjectRepo.load_meta(&f.root).unwrap();
        assert_eq!(meta.writing_log.len(), 1);
        let day = &meta.writing_log[0];
        assert_eq!(
            (day.words_added, day.words_deleted, day.words_imported),
            (6, 3, 5)
        );
        assert_eq!(day.net_words(), 3);

        // Sin cambio de recuento no se reescribe project.json.
        let saved = save("uno b c d e f y siete", NonTypedWords::default());
        assert_eq!(saved.today, None);
        // Y la huella sigue al día: abrir no reindexa.
        assert!(
            refresh_index_if_stale(&FsProjectRepo, &mut f.index, &f.root)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn empty_body_is_stored_empty() {
        assert_eq!(normalize_body("  \r\n\n"), "");
        assert_eq!(normalize_body("hola"), "hola\n");
    }
}
