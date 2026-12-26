//! Relaciones entre fichas (`bible/relations.json`): un vínculo es un solo
//! registro y las dos fichas lo leen, cada una con su texto.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::bible::{is_bible_node, MAX_FIELD_CHARS};
use super::binder::BinderTreeState;
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_LABEL_CHARS: usize = 80;

/// «Mateo *aprende de* Isidro»; a la inversa, «Isidro *enseña a* Mateo».
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Relation {
    /// Vacío al crearla.
    pub id: String,
    pub from: String,
    pub to: String,
    pub label: String,
    /// Cómo se lee desde `to`.
    pub inverse: String,
    /// Lo que hay sin resolver entre los dos.
    pub tension: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelationsState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub relations: Vec<Relation>,
}

impl RelationsState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            relations: Vec::new(),
        }
    }

    pub fn upsert(
        &mut self,
        relation: Relation,
        tree: &BinderTreeState,
    ) -> Result<(), DomainError> {
        for end in [&relation.from, &relation.to] {
            tree.require(end)?;
        }
        if relation.from == relation.to
            || !is_bible_node(tree, &relation.from)
            || !is_bible_node(tree, &relation.to)
        {
            return Err(DomainError::InvalidReference(
                "una relación une dos fichas distintas".into(),
            ));
        }
        let clean = |text: String, max| text.trim().chars().take(max).collect();
        let mut relation = Relation {
            label: clean(relation.label, MAX_LABEL_CHARS),
            inverse: clean(relation.inverse, MAX_LABEL_CHARS),
            tension: clean(relation.tension, MAX_FIELD_CHARS),
            ..relation
        };
        if relation.id.is_empty() {
            relation.id = Uuid::new_v4().to_string();
            self.relations.push(relation);
        } else {
            let at = self.position(&relation.id)?;
            self.relations[at] = relation;
        }
        Ok(())
    }

    pub fn delete(&mut self, id: &str) -> Result<(), DomainError> {
        let at = self.position(id)?;
        self.relations.remove(at);
        Ok(())
    }

    fn position(&self, id: &str) -> Result<usize, DomainError> {
        self.relations
            .iter()
            .position(|r| r.id == id)
            .ok_or_else(|| DomainError::ItemNotFound("la relación".into()))
    }

    /// Quita las que apuntan a fichas que ya no existen.
    pub fn prune(&mut self, tree: &BinderTreeState) {
        self.relations
            .retain(|r| is_bible_node(tree, &r.from) && is_bible_node(tree, &r.to));
    }
}

#[cfg(test)]
mod tests {
    use chrono::Utc;

    use super::*;
    use crate::domain::binder::{BinderNodeKind, BinderRole};
    use crate::domain::binder_ops::{create_node, ensure_root};

    fn tree() -> (BinderTreeState, String, String) {
        let now = Utc::now();
        let mut tree = BinderTreeState {
            format_version: FORMAT_VERSION,
            nodes: Vec::new(),
        };
        let people = ensure_root(&mut tree, BinderRole::Characters, now);
        let mut add = |title| {
            let kind = BinderNodeKind::Character;
            create_node(&mut tree, Some(&people), kind, title, None, now).unwrap()
        };
        let (mateo, isidro) = (add("Mateo"), add("Isidro"));
        (tree, mateo, isidro)
    }

    #[test]
    fn a_relation_is_created_changed_and_deleted() {
        let (tree, mateo, isidro) = tree();
        let mut state = RelationsState::empty();
        let new = Relation {
            from: mateo.clone(),
            to: isidro.clone(),
            label: " aprende de ".into(),
            ..Relation::default()
        };
        state.upsert(new, &tree).unwrap();
        let saved = state.relations[0].clone();
        assert!(!saved.id.is_empty());
        assert_eq!(saved.label, "aprende de");

        let inverse = "enseña a".to_string();
        state
            .upsert(
                Relation {
                    inverse,
                    ..saved.clone()
                },
                &tree,
            )
            .unwrap();
        assert_eq!(state.relations.len(), 1);
        assert_eq!(state.relations[0].inverse, "enseña a");

        state.delete(&saved.id).unwrap();
        assert!(state.relations.is_empty());
        assert!(state.delete(&saved.id).is_err());
    }

    #[test]
    fn both_ends_must_be_different_sheets() {
        let (mut tree, mateo, isidro) = tree();
        let mut state = RelationsState::empty();
        let link = |from: &str, to: &str| Relation {
            from: from.into(),
            to: to.into(),
            ..Relation::default()
        };
        assert!(state.upsert(link(&mateo, &mateo), &tree).is_err());
        assert!(state.upsert(link(&mateo, "nadie"), &tree).is_err());
        // Un id desconocido no crea nada: la relación se borró mientras se editaba.
        let gone = Relation {
            id: "r".into(),
            ..link(&mateo, &isidro)
        };
        assert!(state.upsert(gone, &tree).is_err());
        state.upsert(link(&mateo, &isidro), &tree).unwrap();
        tree.nodes.retain(|n| n.id != isidro);
        state.prune(&tree);
        assert!(state.relations.is_empty());
    }
}
