//! Casos de uso del binder. Cada mutación sigue el mismo patrón:
//!
//! 1. lee el estado actual de disco (fuente de verdad),
//! 2. aplica la operación pura del dominio,
//! 3. escribe primero los `.md` nuevos y después `tree.json` (atómico), de modo
//!    que el árbol nunca apunte a un archivo inexistente; los `.md` borrados se
//!    eliminan *después* de escribir el árbol,
//! 4. sincroniza `nodes_index` / `nodes_fts` de forma incremental y guarda la
//!    huella de disco para que la próxima apertura no reindexe sin motivo.

use std::collections::HashMap;
use std::path::Path;

use chrono::Utc;
use serde::Serialize;

use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore, SearchHit};
use crate::domain::bible::sheet_facts;
use crate::domain::binder::{BinderDocument, BinderNodeKind, BinderTreeState};
use crate::domain::binder_ops::{self, MetadataPatch};
use crate::domain::collections::{resolve_collection, CollectionInput, CollectionsState};
use crate::domain::taxonomy::{BinderTaxonomy, TaxonomyItemInput, TaxonomyKind};

pub const DEFAULT_SEARCH_LIMIT: usize = 50;
pub const MAX_SEARCH_LIMIT: usize = 500;

/// Estado completo del binder que consume el frontend.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderSnapshot {
    pub tree: BinderTreeState,
    pub taxonomy: BinderTaxonomy,
    pub collections: CollectionsState,
    /// Palabras por nodo según el índice (solo nodos con texto propio).
    pub word_counts: HashMap<String, u32>,
}

/// Respuesta de toda mutación: el binder resultante y los ids afectados
/// (creados, movidos, duplicados...) para que la UI los seleccione.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderMutation {
    pub binder: BinderSnapshot,
    pub affected_ids: Vec<String>,
}

pub fn load_binder(
    store: &impl ProjectStore,
    index: &impl ProjectIndex,
    root: &Path,
) -> AppResult<BinderSnapshot> {
    Ok(BinderSnapshot {
        tree: store.load_tree(root)?,
        taxonomy: store.load_taxonomy(root)?,
        collections: store.load_collections(root)?,
        word_counts: index.word_counts()?,
    })
}

pub fn create_node(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    parent_id: Option<&str>,
    kind: BinderNodeKind,
    title: &str,
    position: Option<usize>,
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let id = binder_ops::create_node(&mut tree, parent_id, kind, title, position, Utc::now())?;

    let mut documents = Vec::new();
    if kind.has_text() {
        let node = tree.require(&id)?;
        store.write_document(root, node, "")?;
        documents.push(BinderDocument {
            node_id: id.clone(),
            body: String::new(),
        });
    }
    commit_tree(store, index, root, &tree, &documents, &[])?;
    finish(store, &*index, root, vec![id])
}

pub fn rename_node(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    title: &str,
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    binder_ops::rename_node(&mut tree, node_id, title, Utc::now())?;

    // El frontmatter del .md repite el título: se reescribe conservando el cuerpo.
    let node = tree.require(node_id)?;
    if node.kind.has_text() {
        let body = store.read_document(root, node_id)?;
        store.write_document(root, node, &body)?;
    }
    commit_tree(store, index, root, &tree, &[], &[])?;
    finish(store, &*index, root, vec![node_id.to_string()])
}

pub fn move_nodes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
    target_parent_id: Option<&str>,
    position: usize,
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let moved =
        binder_ops::move_nodes(&mut tree, node_ids, target_parent_id, position, Utc::now())?;
    commit_tree(store, index, root, &tree, &[], &[])?;
    finish(store, &*index, root, moved)
}

pub fn duplicate_nodes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let duplication = binder_ops::duplicate_nodes(&mut tree, node_ids, Utc::now())?;

    let mut documents = Vec::new();
    for (original, copy) in &duplication.copies {
        let node = tree.require(copy)?;
        if node.kind.has_text() {
            let body = store.read_document(root, original)?;
            store.write_document(root, node, &body)?;
            documents.push(BinderDocument {
                node_id: copy.clone(),
                body,
            });
        }
    }
    commit_tree(store, index, root, &tree, &documents, &[])?;
    finish(store, &*index, root, duplication.top_level_ids)
}

pub fn trash_nodes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let trashed = binder_ops::trash_nodes(&mut tree, node_ids, Utc::now())?;
    commit_tree(store, index, root, &tree, &[], &[])?;
    finish(store, &*index, root, trashed)
}

pub fn restore_nodes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let restored = binder_ops::restore_nodes(&mut tree, node_ids, Utc::now())?;
    commit_tree(store, index, root, &tree, &[], &[])?;
    finish(store, &*index, root, restored)
}

/// Borrado definitivo (solo desde la papelera): árbol, colecciones manuales,
/// archivos `.md` e índice.
pub fn delete_nodes(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let removed = binder_ops::delete_nodes(&mut tree, node_ids)?;

    let mut collections = store.load_collections(root)?;
    if collections.forget_nodes(&removed) {
        store.save_collections(root, &collections)?;
    }
    commit_tree(store, index, root, &tree, &[], &removed)?;
    finish(store, &*index, root, Vec::new())
}

pub fn update_metadata(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_ids: &[String],
    patch: &MetadataPatch,
) -> AppResult<BinderMutation> {
    let mut tree = store.load_tree(root)?;
    let taxonomy = store.load_taxonomy(root)?;
    binder_ops::apply_metadata(&mut tree, &taxonomy, node_ids, patch, Utc::now())?;
    commit_tree(store, index, root, &tree, &[], &[])?;
    finish(store, &*index, root, node_ids.to_vec())
}

pub fn upsert_taxonomy_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    kind: TaxonomyKind,
    item: TaxonomyItemInput,
) -> AppResult<BinderMutation> {
    let mut taxonomy = store.load_taxonomy(root)?;
    let id = taxonomy.upsert(kind, item)?;
    store.save_taxonomy(root, &taxonomy)?;
    refresh_fingerprint(store, index, root)?;
    finish(store, &*index, root, vec![id])
}

/// Borra un label, estado o keyword y lo quita de todos los nodos.
pub fn delete_taxonomy_item(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    kind: TaxonomyKind,
    item_id: &str,
) -> AppResult<BinderMutation> {
    let mut taxonomy = store.load_taxonomy(root)?;
    let mut tree = store.load_tree(root)?;
    let touched = taxonomy.delete(kind, item_id, &mut tree)?;
    // El árbol primero: si falla, la taxonomía sigue conteniendo el elemento
    // y no quedan nodos apuntando a un id inexistente.
    if touched > 0 {
        commit_tree(store, index, root, &tree, &[], &[])?;
    }
    store.save_taxonomy(root, &taxonomy)?;
    refresh_fingerprint(store, index, root)?;
    finish(store, &*index, root, Vec::new())
}

pub fn upsert_collection(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    input: CollectionInput,
) -> AppResult<BinderMutation> {
    let tree = store.load_tree(root)?;
    let mut collections = store.load_collections(root)?;
    let id = collections.upsert(input, &tree)?;
    store.save_collections(root, &collections)?;
    refresh_fingerprint(store, index, root)?;
    finish(store, &*index, root, vec![id])
}

pub fn delete_collection(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    collection_id: &str,
) -> AppResult<BinderMutation> {
    let mut collections = store.load_collections(root)?;
    collections.delete(collection_id)?;
    store.save_collections(root, &collections)?;
    refresh_fingerprint(store, index, root)?;
    finish(store, &*index, root, Vec::new())
}

/// Ids de los nodos de una colección (manual o inteligente) en orden de visualización.
pub fn resolve_collection_ids(
    store: &impl ProjectStore,
    index: &impl ProjectIndex,
    root: &Path,
    collection_id: &str,
) -> AppResult<Vec<String>> {
    let tree = store.load_tree(root)?;
    let collections = store.load_collections(root)?;
    let collection = collections.require(collection_id)?;

    let mut text_hits = HashMap::new();
    for query in collection.definition.text_queries() {
        text_hits.insert(query.to_string(), index.matching_ids(query)?);
    }
    let sheets = if collection.definition.needs_sheets() {
        sheet_facts(
            &tree,
            &store.load_characters(root)?,
            &store.load_world(root)?,
        )
    } else {
        HashMap::new()
    };
    Ok(resolve_collection(&tree, collection, &text_hits, &sheets))
}

pub fn search(
    index: &impl ProjectIndex,
    query: &str,
    limit: Option<usize>,
) -> AppResult<Vec<SearchHit>> {
    let limit = limit
        .unwrap_or(DEFAULT_SEARCH_LIMIT)
        .clamp(1, MAX_SEARCH_LIMIT);
    index.search(query, limit)
}

/// Escribe `tree.json`, borra los `.md` de `removed` y sincroniza el índice.
pub(super) fn commit_tree(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    tree: &BinderTreeState,
    documents: &[BinderDocument],
    removed: &[String],
) -> AppResult<()> {
    store.save_tree(root, tree)?;
    for node_id in removed {
        store.delete_document(root, node_id)?;
    }
    let fingerprint = store.fingerprint(root)?;
    index.sync_binder(tree, documents, &fingerprint)
}

/// Tras cambios que no afectan al árbol (taxonomía, colecciones): el índice no
/// cambia, pero la huella de disco sí.
fn refresh_fingerprint(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
) -> AppResult<()> {
    let tree = store.load_tree(root)?;
    let fingerprint = store.fingerprint(root)?;
    index.sync_binder(&tree, &[], &fingerprint)
}

fn finish(
    store: &impl ProjectStore,
    index: &impl ProjectIndex,
    root: &Path,
    affected_ids: Vec<String>,
) -> AppResult<BinderMutation> {
    Ok(BinderMutation {
        binder: load_binder(store, index, root)?,
        affected_ids,
    })
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use super::*;
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::BinderRole;
    use crate::domain::collections::{CollectionDefinition, MatchMode, SmartCondition, SmartRule};
    use crate::infrastructure::fs_repo::{document_path, index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    struct Fixture {
        _dir: tempfile::TempDir,
        root: PathBuf,
        index: SearchIndex,
        chapter: String,
        scene: String,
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
        let (chapter, scene) = (id_of(BinderNodeKind::Chapter), id_of(BinderNodeKind::Scene));
        Fixture {
            _dir: dir,
            root,
            index,
            chapter,
            scene,
        }
    }

    fn indexed_title(index: &SearchIndex, id: &str) -> Option<String> {
        index
            .connection()
            .query_row("SELECT title FROM nodes_index WHERE id = ?1", [id], |r| {
                r.get(0)
            })
            .ok()
    }

    #[test]
    fn create_rename_and_move_keep_disk_and_index_in_sync() {
        let mut f = fixture();
        let created = create_node(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            Some(&f.chapter),
            BinderNodeKind::Scene,
            "Escena 2",
            Some(0),
        )
        .unwrap();
        let new_id = created.affected_ids[0].clone();
        assert!(document_path(&f.root, &new_id).is_file());
        assert_eq!(
            indexed_title(&f.index, &new_id).as_deref(),
            Some("Escena 2")
        );

        rename_node(&FsProjectRepo, &mut f.index, &f.root, &new_id, "El faro").unwrap();
        assert_eq!(indexed_title(&f.index, &new_id).as_deref(), Some("El faro"));
        assert_eq!(search(&f.index, "faro", None).unwrap()[0].node_id, new_id);

        let moved = move_nodes(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            std::slice::from_ref(&new_id),
            Some(&f.chapter),
            2,
        )
        .unwrap();
        let order = moved.binder.tree.children_ids(Some(&f.chapter));
        assert_eq!(order, [f.scene.clone(), new_id.clone()]);

        let position: i64 = f
            .index
            .connection()
            .query_row(
                "SELECT position FROM nodes_index WHERE id = ?1",
                [&new_id],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(position, 1);

        // Sin cambios externos: la huella guardada coincide y no hay reindexado.
        assert!(
            refresh_index_if_stale(&FsProjectRepo, &mut f.index, &f.root)
                .unwrap()
                .is_none()
        );
    }

    #[test]
    fn duplicate_copies_text_and_indexes_it() {
        let mut f = fixture();
        let scene = FsProjectRepo
            .load_tree(&f.root)
            .unwrap()
            .require(&f.scene)
            .unwrap()
            .clone();
        FsProjectRepo
            .write_document(&f.root, &scene, "Niebla sobre el puerto")
            .unwrap();
        rebuild_for_test(&mut f);

        let dup =
            duplicate_nodes(&FsProjectRepo, &mut f.index, &f.root, &[f.scene.clone()]).unwrap();
        let copy = &dup.affected_ids[0];
        assert_eq!(
            FsProjectRepo.read_document(&f.root, copy).unwrap(),
            "Niebla sobre el puerto"
        );
        assert_eq!(dup.binder.word_counts.get(copy), Some(&4));
        assert_eq!(search(&f.index, "niebla", None).unwrap().len(), 2);
    }

    #[test]
    fn trash_then_delete_removes_files_rows_and_collection_entries() {
        let mut f = fixture();
        let collection = upsert_collection(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            CollectionInput {
                id: None,
                name: "Revisar".into(),
                color: None,
                definition: CollectionDefinition::Manual {
                    node_ids: vec![f.scene.clone()],
                },
            },
        )
        .unwrap()
        .affected_ids[0]
            .clone();

        let trashed =
            trash_nodes(&FsProjectRepo, &mut f.index, &f.root, &[f.chapter.clone()]).unwrap();
        let trash = trashed
            .binder
            .tree
            .root_with_role(BinderRole::Trash)
            .unwrap()
            .id
            .clone();
        assert!(trashed
            .binder
            .tree
            .children_ids(Some(&trash))
            .contains(&f.chapter));
        let in_trash: bool = f
            .index
            .connection()
            .query_row(
                "SELECT in_trash FROM nodes_index WHERE id = ?1",
                [&f.scene],
                |r| r.get(0),
            )
            .unwrap();
        assert!(in_trash);

        let deleted =
            delete_nodes(&FsProjectRepo, &mut f.index, &f.root, &[f.chapter.clone()]).unwrap();
        assert!(deleted.binder.tree.get(&f.scene).is_none());
        assert!(!document_path(&f.root, &f.scene).exists());
        assert!(indexed_title(&f.index, &f.scene).is_none());
        let ids = resolve_collection_ids(&FsProjectRepo, &f.index, &f.root, &collection).unwrap();
        assert!(ids.is_empty());
    }

    #[test]
    fn taxonomy_and_smart_collections() {
        let mut f = fixture();
        let keyword = upsert_taxonomy_item(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            TaxonomyKind::Keyword,
            TaxonomyItemInput {
                id: None,
                name: "Noche".into(),
                color: Some("#123".into()),
            },
        )
        .unwrap()
        .affected_ids[0]
            .clone();

        let patch = MetadataPatch {
            add_keyword_ids: vec![keyword.clone()],
            ..Default::default()
        };
        update_metadata(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            &[f.scene.clone()],
            &patch,
        )
        .unwrap();

        let smart = upsert_collection(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            CollectionInput {
                id: None,
                name: "Escenas nocturnas".into(),
                color: None,
                definition: CollectionDefinition::Smart {
                    match_mode: MatchMode::All,
                    conditions: vec![SmartCondition {
                        negate: false,
                        rule: SmartRule::Keyword(keyword.clone()),
                    }],
                },
            },
        )
        .unwrap()
        .affected_ids[0]
            .clone();
        assert_eq!(
            resolve_collection_ids(&FsProjectRepo, &f.index, &f.root, &smart).unwrap(),
            [f.scene.clone()]
        );

        let after = delete_taxonomy_item(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            TaxonomyKind::Keyword,
            &keyword,
        )
        .unwrap();
        assert!(after
            .binder
            .tree
            .get(&f.scene)
            .unwrap()
            .keyword_ids
            .is_empty());
        assert!(
            resolve_collection_ids(&FsProjectRepo, &f.index, &f.root, &smart)
                .unwrap()
                .is_empty()
        );
    }

    fn rebuild_for_test(f: &mut Fixture) {
        crate::application::project_service::rebuild_index(&FsProjectRepo, &mut f.index, &f.root)
            .unwrap();
    }

    #[test]
    fn a_collection_by_role_follows_the_sheets() {
        use crate::application::story_service::save_character;
        use crate::domain::bible::{CharacterRole, CharacterSheet, SheetType};

        let mut f = fixture();
        let tree = FsProjectRepo.load_tree(&f.root).unwrap();
        let parent = tree
            .root_with_role(BinderRole::Characters)
            .unwrap()
            .id
            .clone();
        let mut create = |title| {
            create_node(
                &FsProjectRepo,
                &mut f.index,
                &f.root,
                Some(&parent),
                BinderNodeKind::Character,
                title,
                None,
            )
            .unwrap()
            .affected_ids[0]
                .clone()
        };
        let oria = create("Oria");
        let sin_ficha = create("Cartero");
        let by_role = |f: &mut Fixture, role| {
            let input = CollectionInput {
                id: None,
                name: "Por rol".into(),
                color: None,
                definition: CollectionDefinition::Smart {
                    match_mode: MatchMode::All,
                    conditions: vec![SmartCondition {
                        negate: false,
                        rule: SmartRule::SheetType(vec![SheetType::Character(role)]),
                    }],
                },
            };
            let id = upsert_collection(&FsProjectRepo, &mut f.index, &f.root, input)
                .unwrap()
                .affected_ids[0]
                .clone();
            resolve_collection_ids(&FsProjectRepo, &f.index, &f.root, &id).unwrap()
        };
        save_character(
            &FsProjectRepo,
            &mut f.index,
            &f.root,
            CharacterSheet {
                node_id: oria.clone(),
                role: CharacterRole::Antagonist,
                aliases: vec!["La Sombra".into()],
                ..CharacterSheet::default()
            },
        )
        .unwrap();
        assert_eq!(
            by_role(&mut f, CharacterRole::Antagonist),
            std::slice::from_ref(&oria)
        );
        // El título de una colección busca también en los alias, como el filtro.
        let input = CollectionInput {
            id: None,
            name: "Sombra".into(),
            color: None,
            definition: CollectionDefinition::Smart {
                match_mode: MatchMode::All,
                conditions: vec![SmartCondition {
                    negate: false,
                    rule: SmartRule::TitleContains("sombra".into()),
                }],
            },
        };
        let by_alias = upsert_collection(&FsProjectRepo, &mut f.index, &f.root, input)
            .unwrap()
            .affected_ids[0]
            .clone();
        assert_eq!(
            resolve_collection_ids(&FsProjectRepo, &f.index, &f.root, &by_alias).unwrap(),
            [oria]
        );
        // Sin ficha todavía: cuenta con el rol que enseña la interfaz.
        assert_eq!(by_role(&mut f, CharacterRole::Secondary), [sin_ficha]);
    }
}
