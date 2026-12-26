//! Menciones de fichas en los documentos. Se calculan al pedirlas, del texto
//! indexado y los nombres actuales: no hay nada que pueda quedarse desfasado.

use std::path::Path;

use serde::Serialize;

use super::error::AppResult;
use super::ports::{ProjectIndex, ProjectStore};
use super::story_service::touch;
use crate::domain::bible::sheet_facts;
use crate::domain::mentions::{find_mentions, Mention, Names};

/// Fichas nombradas en un documento.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMentions {
    pub node_id: String,
    pub mentions: Vec<Mention>,
    /// Fichas cuya detección se ha descartado aquí.
    pub ignored: Vec<String>,
}

/// Documentos (fuera de la papelera) que nombran alguna ficha, en orden del árbol.
pub fn load_mentions(
    store: &impl ProjectStore,
    index: &impl ProjectIndex,
    root: &Path,
) -> AppResult<Vec<DocumentMentions>> {
    let tree = store.load_tree(root)?;
    let mut sheets = sheet_facts(
        &tree,
        &store.load_characters(root)?,
        &store.load_world(root)?,
    );
    sheets.retain(|id, _| !tree.is_in_trash(id));
    let mut names = Names::default();
    // Primero los nombres: un alias no le quita el suyo a otra ficha.
    for node in tree.nodes.iter().filter(|n| sheets.contains_key(&n.id)) {
        names.add(&node.title, &node.id);
    }
    for node in &tree.nodes {
        for alias in sheets.get(&node.id).iter().flat_map(|s| &s.aliases) {
            names.add(alias, &node.id);
        }
    }
    let ignored = store.load_ignored_mentions(root)?;
    let mut found: Vec<DocumentMentions> = index
        .documents()?
        .into_iter()
        .filter(|doc| tree.get(&doc.node_id).is_some() && !tree.is_in_trash(&doc.node_id))
        .filter_map(|doc| {
            let mut mentions = find_mentions(&doc.body, &names, |id| sheets.contains_key(id));
            // Una ficha no se menciona a sí misma en su documento.
            mentions.retain(|m| m.target_id != doc.node_id);
            let ignored = mentions
                .iter()
                .filter(|m| m.detected > 0 && ignored.contains(&doc.node_id, &m.target_id))
                .map(|m| m.target_id.clone())
                .collect();
            (!mentions.is_empty()).then_some(DocumentMentions {
                node_id: doc.node_id,
                mentions,
                ignored,
            })
        })
        .collect();
    found.sort_by_cached_key(|d| tree.nodes.iter().position(|n| n.id == d.node_id));
    Ok(found)
}

/// Descarta (o vuelve a proponer) los nombres detectados de una ficha en un documento.
pub fn ignore_mention(
    store: &impl ProjectStore,
    index: &mut impl ProjectIndex,
    root: &Path,
    node_id: &str,
    target_id: &str,
    ignored: bool,
) -> AppResult<Vec<DocumentMentions>> {
    let tree = store.load_tree(root)?;
    tree.require(node_id)?;
    tree.require(target_id)?;
    let mut state = store.load_ignored_mentions(root)?;
    state.set(node_id, target_id, ignored);
    store.save_ignored_mentions(root, &state)?;
    touch(store, index, root)?;
    load_mentions(store, &*index, root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::application::binder_service::{create_node, search, trash_nodes};
    use crate::application::document_service::{load_document, save_document};
    use crate::application::project_service::{create_project, refresh_index_if_stale};
    use crate::domain::binder::{BinderNodeKind, BinderRole};
    use crate::infrastructure::fs_repo::{index_path, FsProjectRepo};
    use crate::infrastructure::search_index::SearchIndex;

    const REPO: FsProjectRepo = FsProjectRepo;

    #[test]
    fn mentions_follow_the_text_the_names_and_the_trash() {
        let dir = tempfile::tempdir().unwrap();
        let (root, _) = create_project(&REPO, dir.path(), "Novela").unwrap();
        let mut index = SearchIndex::open(&index_path(&root)).unwrap();
        refresh_index_if_stale(&REPO, &mut index, &root).unwrap();
        let tree = REPO.load_tree(&root).unwrap();
        let add = |index: &mut SearchIndex, role, kind, title| {
            let parent = tree.root_with_role(role).unwrap().id.clone();
            create_node(&REPO, index, &root, Some(&parent), kind, title, None)
                .unwrap()
                .affected_ids[0]
                .clone()
        };
        let (people, person) = (BinderRole::Characters, BinderNodeKind::Character);
        let mateo = add(&mut index, people, person, "Mateo");
        let isidro = add(&mut index, people, person, "Isidro");
        let scene = add(
            &mut index,
            BinderRole::Manuscript,
            BinderNodeKind::Scene,
            "Uno",
        );
        let body = format!("[Mateo](sk:{mateo}) subió. Isidro no.");
        save_document(&REPO, &mut index, &root, &scene, &body).unwrap();
        assert_eq!(load_document(&REPO, &root, &scene).unwrap().word_count, 4);
        // Ni la búsqueda ni sus fragmentos ven el enlace.
        assert!(search(&index, &mateo, None).unwrap().is_empty());
        assert!(!search(&index, "subió", None).unwrap()[0]
            .snippet
            .contains("sk:"));

        let of_scene = |index: &SearchIndex| {
            let all = load_mentions(&REPO, index, &root).unwrap();
            all.into_iter().find(|d| d.node_id == scene).unwrap()
        };
        let found = of_scene(&index);
        let summary: Vec<_> = found
            .mentions
            .iter()
            .map(|m| (m.target_id.as_str(), m.linked, m.detected))
            .collect();
        assert_eq!(summary, [(mateo.as_str(), 1, 0), (isidro.as_str(), 0, 1)]);
        assert!(found.ignored.is_empty());

        ignore_mention(&REPO, &mut index, &root, &scene, &isidro, true).unwrap();
        assert_eq!(of_scene(&index).ignored, std::slice::from_ref(&isidro));
        ignore_mention(&REPO, &mut index, &root, &scene, &isidro, false).unwrap();
        assert!(of_scene(&index).ignored.is_empty());

        trash_nodes(&REPO, &mut index, &root, &[mateo]).unwrap();
        let left: Vec<_> = of_scene(&index).mentions;
        assert_eq!(left.len(), 1);
        assert_eq!(left[0].target_id, isidro);
        // Reconstruir el índice desde disco da lo mismo.
        let before = load_mentions(&REPO, &index, &root).unwrap();
        let contents = REPO.load_contents(&root).unwrap();
        index.rebuild(&contents, "x").unwrap();
        assert_eq!(load_mentions(&REPO, &index, &root).unwrap(), before);
    }
}
