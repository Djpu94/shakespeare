//! Mutaciones puras del árbol del binder. Ninguna toca disco: el caso de uso
//! decide qué escribir a partir del resultado.

use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Deserializer};

use super::binder::{
    new_id, normalize_title, BinderNodeKind, BinderNodeMeta, BinderRole, BinderTreeState,
};
use super::error::DomainError;
use super::icons::NodeIcon;
use super::taxonomy::BinderTaxonomy;

/// Crea un nodo bajo `parent_id` (`None` = nivel superior) en `position`
/// (por defecto, al final). Devuelve el id nuevo.
pub fn create_node(
    tree: &mut BinderTreeState,
    parent_id: Option<&str>,
    kind: BinderNodeKind,
    title: &str,
    position: Option<usize>,
    now: DateTime<Utc>,
) -> Result<String, DomainError> {
    let title = normalize_title(title)?;
    if let Some(parent) = parent_id {
        let parent_node = tree.require(parent)?;
        if parent_node.role == Some(BinderRole::Trash) || tree.is_in_trash(parent) {
            return Err(DomainError::InvalidMove(
                "no se pueden crear elementos en la papelera".into(),
            ));
        }
    }

    let node = BinderNodeMeta::new(kind, &title, parent_id.map(String::from), 0, now);
    let id = node.id.clone();
    let mut siblings = tree.children_ids(parent_id);
    let at = position.unwrap_or(siblings.len()).min(siblings.len());
    siblings.insert(at, id.clone());
    tree.nodes.push(node);
    assign_order(tree, &siblings);
    Ok(id)
}

pub fn rename_node(
    tree: &mut BinderTreeState,
    id: &str,
    title: &str,
    now: DateTime<Utc>,
) -> Result<(), DomainError> {
    let title = normalize_title(title)?;
    let node = tree.require_mut(id)?;
    if node.title != title {
        node.title = title;
        node.updated_at = now;
    }
    Ok(())
}

/// Mueve los nodos seleccionados bajo `target` en `position`.
///
/// `position` es el índice en la lista de hijos de `target` tal como se ve
/// *antes* de mover (lo que calcula una UI de arrastrar y soltar). Si se
/// seleccionan un nodo y su descendiente, solo se mueve el antepasado. Los nodos
/// conservan su orden visual relativo. Devuelve los ids movidos.
pub fn move_nodes(
    tree: &mut BinderTreeState,
    ids: &[String],
    target: Option<&str>,
    position: usize,
    now: DateTime<Utc>,
) -> Result<Vec<String>, DomainError> {
    if let Some(target_id) = target {
        tree.require(target_id)?;
    }
    let selection = top_level_selection(tree, ids)?;
    for id in &selection {
        ensure_not_protected(tree, id)?;
        if let Some(target_id) = target {
            if tree.is_self_or_ancestor(id, target_id) {
                return Err(DomainError::InvalidMove(
                    "no se puede mover un elemento dentro de sí mismo".into(),
                ));
            }
        }
    }

    let trash_id = tree.root_with_role(BinderRole::Trash).map(|n| n.id.clone());
    let target_in_trash = match target {
        Some(t) => trash_id.as_deref() == Some(t) || tree.is_in_trash(t),
        None => false,
    };
    let previous: Vec<(String, Option<String>, bool)> = selection
        .iter()
        .map(|id| {
            let parent = tree.get(id).and_then(|n| n.parent_id.clone());
            (id.clone(), parent, tree.is_in_trash(id))
        })
        .collect();

    let current = tree.children_ids(target);
    let insert_at = current
        .iter()
        .take(position)
        .filter(|id| !selection.contains(id))
        .count();
    let mut new_children: Vec<String> = current
        .into_iter()
        .filter(|id| !selection.contains(id))
        .collect();
    new_children.splice(insert_at..insert_at, selection.iter().cloned());

    for (id, old_parent, was_in_trash) in &previous {
        let node = tree.require_mut(id)?;
        node.parent_id = target.map(String::from);
        node.updated_at = now;
        if !target_in_trash {
            node.trashed_from = None;
        } else if !was_in_trash {
            node.trashed_from = old_parent.clone();
        }
    }
    assign_order(tree, &new_children);

    let old_parents: HashSet<Option<String>> =
        previous.into_iter().map(|(_, parent, _)| parent).collect();
    for parent in old_parents {
        if parent.as_deref() != target {
            renumber_children(tree, parent.as_deref());
        }
    }
    Ok(selection)
}

/// Resultado de duplicar: ids nuevos de los nodos de nivel superior (para
/// seleccionarlos) y pares (original, copia) de todos los nodos copiados.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Duplication {
    pub top_level_ids: Vec<String>,
    pub copies: Vec<(String, String)>,
}

/// Duplica cada nodo seleccionado con todo su subárbol, justo detrás del original.
pub fn duplicate_nodes(
    tree: &mut BinderTreeState,
    ids: &[String],
    now: DateTime<Utc>,
) -> Result<Duplication, DomainError> {
    let selection = top_level_selection(tree, ids)?;
    for id in &selection {
        ensure_not_protected(tree, id)?;
    }

    let mut result = Duplication {
        top_level_ids: Vec::new(),
        copies: Vec::new(),
    };
    for original_id in selection {
        let subtree = tree.subtree_ids(&original_id);
        let mapping: HashMap<String, String> =
            subtree.iter().map(|id| (id.clone(), new_id())).collect();

        let mut clones = Vec::with_capacity(subtree.len());
        for old_id in &subtree {
            let mut copy = tree.require(old_id)?.clone();
            copy.id = mapping[old_id].clone();
            if old_id == &original_id {
                copy.title = copy_title(&copy.title);
            } else {
                copy.parent_id = copy.parent_id.as_ref().map(|p| mapping[p].clone());
            }
            copy.created_at = now;
            copy.updated_at = now;
            clones.push(copy);
            result
                .copies
                .push((old_id.clone(), mapping[old_id].clone()));
        }

        let parent = tree.require(&original_id)?.parent_id.clone();
        let new_top = mapping[&original_id].clone();
        tree.nodes.extend(clones);

        let mut siblings: Vec<String> = tree
            .children_ids(parent.as_deref())
            .into_iter()
            .filter(|id| id != &new_top)
            .collect();
        let at = siblings
            .iter()
            .position(|id| id == &original_id)
            .map_or(siblings.len(), |i| i + 1);
        siblings.insert(at, new_top.clone());
        assign_order(tree, &siblings);
        result.top_level_ids.push(new_top);
    }
    Ok(result)
}

/// Envía los nodos a la papelera (la crea si el proyecto no la tiene).
/// Devuelve los ids movidos; los que ya estaban en la papelera se ignoran.
pub fn trash_nodes(
    tree: &mut BinderTreeState,
    ids: &[String],
    now: DateTime<Utc>,
) -> Result<Vec<String>, DomainError> {
    let trash_id = ensure_root(tree, BinderRole::Trash, now);
    let to_trash: Vec<String> = top_level_selection(tree, ids)?
        .into_iter()
        .filter(|id| !tree.is_in_trash(id))
        .collect();
    if to_trash.is_empty() {
        return Ok(Vec::new());
    }
    move_nodes(tree, &to_trash, Some(&trash_id), usize::MAX, now)
}

/// Saca nodos de la papelera: vuelven a su padre original si sigue existiendo
/// fuera de la papelera; si no, al final del Manuscrito.
pub fn restore_nodes(
    tree: &mut BinderTreeState,
    ids: &[String],
    now: DateTime<Utc>,
) -> Result<Vec<String>, DomainError> {
    let selection = top_level_selection(tree, ids)?;
    for id in &selection {
        if !tree.is_in_trash(id) {
            return Err(DomainError::NotInTrash(tree.require(id)?.title.clone()));
        }
    }

    for id in &selection {
        let original = tree.require(id)?.trashed_from.clone();
        let destination = match original {
            Some(parent)
                if tree.get(&parent).is_some()
                    && !tree.is_in_trash(&parent)
                    && tree
                        .root_with_role(BinderRole::Trash)
                        .map(|t| t.id.as_str())
                        != Some(parent.as_str()) =>
            {
                Some(parent)
            }
            _ => Some(ensure_root(tree, BinderRole::Manuscript, now)),
        };
        move_nodes(
            tree,
            std::slice::from_ref(id),
            destination.as_deref(),
            usize::MAX,
            now,
        )?;
    }
    Ok(selection)
}

/// Elimina definitivamente nodos que ya están en la papelera, con su subárbol.
/// Devuelve todos los ids eliminados (para borrar sus archivos).
pub fn delete_nodes(
    tree: &mut BinderTreeState,
    ids: &[String],
) -> Result<Vec<String>, DomainError> {
    let selection = top_level_selection(tree, ids)?;
    for id in &selection {
        if !tree.is_in_trash(id) {
            return Err(DomainError::NotInTrash(tree.require(id)?.title.clone()));
        }
    }

    let mut removed = Vec::new();
    let mut parents = HashSet::new();
    for id in &selection {
        parents.insert(tree.require(id)?.parent_id.clone());
        removed.extend(tree.subtree_ids(id));
    }
    let removed_set: HashSet<&str> = removed.iter().map(String::as_str).collect();
    tree.nodes.retain(|n| !removed_set.contains(n.id.as_str()));
    for parent in parents {
        renumber_children(tree, parent.as_deref());
    }
    Ok(removed)
}

/// Cambios de metadatos aplicables a varios nodos a la vez. Un campo ausente
/// no se toca; `labelId: null` / `statusId: null` lo vacían.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MetadataPatch {
    #[serde(deserialize_with = "double_option")]
    pub label_id: Option<Option<String>>,
    #[serde(deserialize_with = "double_option")]
    pub status_id: Option<Option<String>>,
    pub add_keyword_ids: Vec<String>,
    pub remove_keyword_ids: Vec<String>,
    pub include_in_compile: Option<bool>,
    pub synopsis: Option<String>,
    /// `targetWords: null` (o 0) quita el objetivo.
    #[serde(deserialize_with = "double_option")]
    pub target_words: Option<Option<u32>>,
    /// `icon: null` vuelve al icono de su tipo.
    #[serde(deserialize_with = "double_option")]
    pub icon: Option<Option<NodeIcon>>,
}

/// Distingue "campo ausente" (`None`) de "campo a null" (`Some(None)`).
fn double_option<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

pub fn apply_metadata(
    tree: &mut BinderTreeState,
    taxonomy: &BinderTaxonomy,
    ids: &[String],
    patch: &MetadataPatch,
    now: DateTime<Utc>,
) -> Result<(), DomainError> {
    if let Some(Some(label)) = &patch.label_id {
        taxonomy.require_label(label)?;
    }
    if let Some(Some(status)) = &patch.status_id {
        taxonomy.require_status(status)?;
    }
    if let Some(Some(icon)) = &patch.icon {
        icon.validate()?;
    }
    for keyword in &patch.add_keyword_ids {
        taxonomy.require_keyword(keyword)?;
    }
    for id in ids {
        tree.require(id)?;
    }

    for id in ids {
        let node = tree.require_mut(id)?;
        if let Some(label) = &patch.label_id {
            node.label_id = label.clone();
        }
        if let Some(status) = &patch.status_id {
            node.status_id = status.clone();
        }
        for keyword in &patch.add_keyword_ids {
            if !node.keyword_ids.contains(keyword) {
                node.keyword_ids.push(keyword.clone());
            }
        }
        node.keyword_ids
            .retain(|k| !patch.remove_keyword_ids.contains(k));
        if let Some(include) = patch.include_in_compile {
            node.include_in_compile = include;
        }
        if let Some(synopsis) = &patch.synopsis {
            node.synopsis = synopsis.clone();
        }
        if let Some(target) = patch.target_words {
            node.target_words = target.filter(|words| *words > 0);
        }
        if let Some(icon) = &patch.icon {
            node.icon = icon.clone();
        }
        node.updated_at = now;
    }
    Ok(())
}

/// Devuelve el id de la carpeta del sistema con ese rol, creándola al final del
/// nivel superior si falta (proyectos antiguos o editados a mano).
pub fn ensure_root(tree: &mut BinderTreeState, role: BinderRole, now: DateTime<Utc>) -> String {
    if let Some(existing) = tree.root_with_role(role) {
        return existing.id.clone();
    }
    let order = u32::try_from(tree.children_ids(None).len()).unwrap_or(u32::MAX);
    let node = BinderNodeMeta::system_root(role, order, now);
    let id = node.id.clone();
    tree.nodes.push(node);
    id
}

/// Ids existentes, sin duplicados, sin los que ya tienen un antepasado
/// seleccionado, en orden visual.
fn top_level_selection(tree: &BinderTreeState, ids: &[String]) -> Result<Vec<String>, DomainError> {
    let requested: HashSet<&str> = ids.iter().map(String::as_str).collect();
    for id in &requested {
        tree.require(id)?;
    }
    Ok(tree
        .display_order()
        .into_iter()
        .filter(|id| requested.contains(id.as_str()))
        .filter(|id| {
            let mut parent = tree.get(id).and_then(|n| n.parent_id.as_deref());
            while let Some(p) = parent {
                if requested.contains(p) {
                    return false;
                }
                parent = tree.get(p).and_then(|n| n.parent_id.as_deref());
            }
            true
        })
        .collect())
}

fn ensure_not_protected(tree: &BinderTreeState, id: &str) -> Result<(), DomainError> {
    let node = tree.require(id)?;
    if node.role.is_some() {
        return Err(DomainError::ProtectedNode(node.title.clone()));
    }
    Ok(())
}

fn copy_title(title: &str) -> String {
    let candidate = format!("{title} (copia)");
    if candidate.chars().count() > super::binder::MAX_TITLE_CHARS {
        title.to_string()
    } else {
        candidate
    }
}

/// Asigna `order` 0..n según la posición en `ids` (todos hijos del mismo padre).
fn assign_order(tree: &mut BinderTreeState, ids: &[String]) {
    let positions: HashMap<&str, u32> = ids
        .iter()
        .enumerate()
        .map(|(i, id)| (id.as_str(), u32::try_from(i).unwrap_or(u32::MAX)))
        .collect();
    for node in &mut tree.nodes {
        if let Some(order) = positions.get(node.id.as_str()) {
            node.order = *order;
        }
    }
}

fn renumber_children(tree: &mut BinderTreeState, parent: Option<&str>) {
    let children = tree.children_ids(parent);
    assign_order(tree, &children);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::taxonomy::{TaxonomyItemInput, TaxonomyKind};

    /// Manuscrito > [Cap 1 > [E1, E2], Cap 2] ; Personajes ; Papelera
    fn sample() -> (BinderTreeState, HashMap<&'static str, String>) {
        let now = Utc::now();
        let mut tree = BinderTreeState {
            format_version: 1,
            nodes: Vec::new(),
        };
        let manuscript = ensure_root(&mut tree, BinderRole::Manuscript, now);
        let characters = ensure_root(&mut tree, BinderRole::Characters, now);
        let trash = ensure_root(&mut tree, BinderRole::Trash, now);
        let c1 = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Chapter,
            "Cap 1",
            None,
            now,
        )
        .unwrap();
        let c2 = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Chapter,
            "Cap 2",
            None,
            now,
        )
        .unwrap();
        let e1 = create_node(&mut tree, Some(&c1), BinderNodeKind::Scene, "E1", None, now).unwrap();
        let e2 = create_node(&mut tree, Some(&c1), BinderNodeKind::Scene, "E2", None, now).unwrap();
        let ids = HashMap::from([
            ("manuscript", manuscript),
            ("characters", characters),
            ("trash", trash),
            ("c1", c1),
            ("c2", c2),
            ("e1", e1),
            ("e2", e2),
        ]);
        tree.validate().unwrap();
        (tree, ids)
    }

    fn titles(tree: &BinderTreeState, parent: &str) -> Vec<String> {
        tree.children_ids(Some(parent))
            .iter()
            .map(|id| tree.get(id).unwrap().title.clone())
            .collect()
    }

    #[test]
    fn create_inserts_at_position_and_rejects_trash() {
        let (mut tree, ids) = sample();
        create_node(
            &mut tree,
            Some(&ids["c1"]),
            BinderNodeKind::Scene,
            " E0 ",
            Some(0),
            Utc::now(),
        )
        .unwrap();
        assert_eq!(titles(&tree, &ids["c1"]), ["E0", "E1", "E2"]);
        assert!(create_node(
            &mut tree,
            Some(&ids["trash"]),
            BinderNodeKind::Scene,
            "x",
            None,
            Utc::now()
        )
        .is_err());
        assert!(create_node(
            &mut tree,
            Some(&ids["c1"]),
            BinderNodeKind::Scene,
            "  ",
            None,
            Utc::now()
        )
        .is_err());
    }

    #[test]
    fn move_reorders_within_parent_using_pre_move_index() {
        let (mut tree, ids) = sample();
        // E1 al final de Cap 1: índice 2 en la lista [E1, E2] previa al movimiento.
        move_nodes(
            &mut tree,
            &[ids["e1"].clone()],
            Some(&ids["c1"]),
            2,
            Utc::now(),
        )
        .unwrap();
        assert_eq!(titles(&tree, &ids["c1"]), ["E2", "E1"]);
        tree.validate().unwrap();
    }

    #[test]
    fn move_across_parents_keeps_visual_order_and_renumbers_source() {
        let (mut tree, ids) = sample();
        let selection = [ids["e2"].clone(), ids["e1"].clone()];
        move_nodes(&mut tree, &selection, Some(&ids["c2"]), 0, Utc::now()).unwrap();
        assert_eq!(titles(&tree, &ids["c2"]), ["E1", "E2"]);
        assert!(tree.children_ids(Some(&ids["c1"])).is_empty());
    }

    #[test]
    fn move_rejects_cycles_and_system_roots() {
        let (mut tree, ids) = sample();
        let err = move_nodes(
            &mut tree,
            &[ids["c1"].clone()],
            Some(&ids["e1"]),
            0,
            Utc::now(),
        );
        assert!(matches!(err, Err(DomainError::InvalidMove(_))));
        let err = move_nodes(
            &mut tree,
            &[ids["manuscript"].clone()],
            Some(&ids["characters"]),
            0,
            Utc::now(),
        );
        assert!(matches!(err, Err(DomainError::ProtectedNode(_))));
    }

    #[test]
    fn selecting_parent_and_child_moves_only_parent() {
        let (mut tree, ids) = sample();
        let moved = move_nodes(
            &mut tree,
            &[ids["e1"].clone(), ids["c1"].clone()],
            Some(&ids["characters"]),
            0,
            Utc::now(),
        )
        .unwrap();
        assert_eq!(moved, [ids["c1"].clone()]);
        assert_eq!(
            tree.get(&ids["e1"]).unwrap().parent_id.as_deref(),
            Some(ids["c1"].as_str())
        );
    }

    #[test]
    fn duplicate_copies_subtree_after_original() {
        let (mut tree, ids) = sample();
        let dup = duplicate_nodes(&mut tree, &[ids["c1"].clone()], Utc::now()).unwrap();
        assert_eq!(
            titles(&tree, &ids["manuscript"]),
            ["Cap 1", "Cap 1 (copia)", "Cap 2"]
        );
        assert_eq!(dup.copies.len(), 3);
        assert_eq!(titles(&tree, &dup.top_level_ids[0]), ["E1", "E2"]);
        tree.validate().unwrap();
    }

    #[test]
    fn trash_restore_and_delete_round_trip() {
        let (mut tree, ids) = sample();
        trash_nodes(&mut tree, &[ids["e1"].clone()], Utc::now()).unwrap();
        assert!(tree.is_in_trash(&ids["e1"]));
        assert_eq!(
            tree.get(&ids["e1"]).unwrap().trashed_from.as_deref(),
            Some(ids["c1"].as_str())
        );

        restore_nodes(&mut tree, &[ids["e1"].clone()], Utc::now()).unwrap();
        assert_eq!(titles(&tree, &ids["c1"]), ["E2", "E1"]);
        assert!(tree.get(&ids["e1"]).unwrap().trashed_from.is_none());

        assert!(matches!(
            delete_nodes(&mut tree, &[ids["c1"].clone()]),
            Err(DomainError::NotInTrash(_))
        ));
        trash_nodes(&mut tree, &[ids["c1"].clone()], Utc::now()).unwrap();
        let removed = delete_nodes(&mut tree, &[ids["c1"].clone()]).unwrap();
        assert_eq!(removed.len(), 3);
        assert!(tree.get(&ids["e2"]).is_none());
        tree.validate().unwrap();
    }

    #[test]
    fn restore_falls_back_to_manuscript_when_parent_is_gone() {
        let (mut tree, ids) = sample();
        trash_nodes(&mut tree, &[ids["e1"].clone()], Utc::now()).unwrap();
        trash_nodes(&mut tree, &[ids["c1"].clone()], Utc::now()).unwrap();
        delete_nodes(&mut tree, &[ids["c1"].clone()]).unwrap();
        restore_nodes(&mut tree, &[ids["e1"].clone()], Utc::now()).unwrap();
        assert_eq!(titles(&tree, &ids["manuscript"]), ["Cap 2", "E1"]);
    }

    #[test]
    fn metadata_patch_sets_and_clears_the_icon() {
        let (mut tree, ids) = sample();
        let mut patch = |json: &str| {
            let patch: MetadataPatch = serde_json::from_str(json).unwrap();
            let id = &ids["e1"];
            let result = apply_metadata(
                &mut tree,
                &BinderTaxonomy::empty(),
                std::slice::from_ref(id),
                &patch,
                Utc::now(),
            );
            result.map(|()| tree.get(id).unwrap().icon.clone().map(|i| i.name))
        };
        let ship = r#"{"icon":{"name":"ship","tone":"info"}}"#;
        assert_eq!(patch(ship).unwrap().as_deref(), Some("ship"));
        // Otro cambio no lo toca, y uno no válido se rechaza.
        assert_eq!(
            patch(r#"{"synopsis":"x"}"#).unwrap().as_deref(),
            Some("ship")
        );
        assert!(patch(r#"{"icon":{"name":"<svg>","tone":"info"}}"#).is_err());
        assert_eq!(patch(r#"{"icon":null}"#).unwrap(), None);
    }

    #[test]
    fn metadata_patch_validates_taxonomy_and_supports_clearing() {
        let (mut tree, ids) = sample();
        let mut taxonomy = BinderTaxonomy::default_seed();
        let label = taxonomy
            .upsert(
                TaxonomyKind::Label,
                TaxonomyItemInput {
                    id: None,
                    name: "Flashback".into(),
                    color: None,
                },
            )
            .unwrap();
        let keyword = taxonomy
            .upsert(
                TaxonomyKind::Keyword,
                TaxonomyItemInput {
                    id: None,
                    name: "Noche".into(),
                    color: None,
                },
            )
            .unwrap();
        let targets = [ids["e1"].clone(), ids["e2"].clone()];

        let patch: MetadataPatch = serde_json::from_value(
            serde_json::json!({ "labelId": label, "addKeywordIds": [keyword] }),
        )
        .unwrap();
        apply_metadata(&mut tree, &taxonomy, &targets, &patch, Utc::now()).unwrap();
        assert_eq!(
            tree.get(&ids["e2"]).unwrap().label_id.as_deref(),
            Some(label.as_str())
        );

        let clear: MetadataPatch =
            serde_json::from_value(serde_json::json!({ "labelId": null })).unwrap();
        assert_eq!(clear.label_id, Some(None));
        apply_metadata(&mut tree, &taxonomy, &targets, &clear, Utc::now()).unwrap();
        assert!(tree.get(&ids["e1"]).unwrap().label_id.is_none());
        assert_eq!(tree.get(&ids["e1"]).unwrap().keyword_ids, [keyword]);

        let bad: MetadataPatch =
            serde_json::from_value(serde_json::json!({ "statusId": "nope" })).unwrap();
        assert!(apply_metadata(&mut tree, &taxonomy, &targets, &bad, Utc::now()).is_err());
    }
}
