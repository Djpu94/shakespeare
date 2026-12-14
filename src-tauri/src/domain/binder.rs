use std::collections::{HashMap, HashSet};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::error::DomainError;
use super::project::current_format_version;

const MAX_ID_LEN: usize = 64;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum BinderNodeKind {
    Folder,
    Document,
}

impl BinderNodeKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Folder => "folder",
            Self::Document => "document",
        }
    }
}

/// Metadatos de un nodo del binder. `tree.json` guarda una lista plana
/// (`parentId` + `order`) en lugar de un árbol anidado: diffs más limpios en disco
/// y estado normalizado directo para Zustand.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderNodeMeta {
    pub id: String,
    #[serde(default)]
    pub parent_id: Option<String>,
    pub kind: BinderNodeKind,
    pub title: String,
    /// Posición entre hermanos (0 = primero).
    pub order: u32,
    #[serde(default)]
    pub synopsis: String,
    #[serde(default)]
    pub status: Option<String>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default = "default_true")]
    pub include_in_compile: bool,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn default_true() -> bool {
    true
}

impl BinderNodeMeta {
    pub fn new(
        kind: BinderNodeKind,
        title: &str,
        parent_id: Option<String>,
        order: u32,
        now: DateTime<Utc>,
    ) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            parent_id,
            kind,
            title: title.to_string(),
            order,
            synopsis: String::new(),
            status: None,
            label: None,
            include_in_compile: true,
            created_at: now,
            updated_at: now,
        }
    }
}

/// Contenido de `binder/tree.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderTreeState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub nodes: Vec<BinderNodeMeta>,
}

impl BinderTreeState {
    /// Comprueba invariantes antes de escribir o indexar:
    /// ids seguros como nombre de archivo y únicos, padres existentes y sin ciclos.
    pub fn validate(&self) -> Result<(), DomainError> {
        let mut ids = HashSet::with_capacity(self.nodes.len());
        for node in &self.nodes {
            if !is_safe_id(&node.id) {
                return Err(DomainError::InvalidBinderTree(format!(
                    "id de nodo no válido: «{}»",
                    node.id
                )));
            }
            if !ids.insert(node.id.as_str()) {
                return Err(DomainError::InvalidBinderTree(format!("id duplicado: {}", node.id)));
            }
        }

        let parents: HashMap<&str, Option<&str>> = self
            .nodes
            .iter()
            .map(|n| (n.id.as_str(), n.parent_id.as_deref()))
            .collect();

        for node in &self.nodes {
            let mut current = node.parent_id.as_deref();
            let mut steps = 0;
            while let Some(parent) = current {
                if parent == node.id {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "ciclo detectado en el nodo {}",
                        node.id
                    )));
                }
                current = *parents.get(parent).ok_or_else(|| {
                    DomainError::InvalidBinderTree(format!(
                        "el nodo {} apunta a un padre inexistente ({parent})",
                        node.id
                    ))
                })?;
                steps += 1;
                if steps > self.nodes.len() {
                    return Err(DomainError::InvalidBinderTree(format!(
                        "ciclo detectado sobre el nodo {}",
                        node.id
                    )));
                }
            }
        }
        Ok(())
    }
}

/// Un id se usa como nombre de archivo (`binder/docs/<id>.md`): solo se admiten
/// `[A-Za-z0-9_-]` para impedir rutas como `../../etc`.
pub fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_ID_LEN
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

/// Cuerpo Markdown de un documento del binder (sin frontmatter).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BinderDocument {
    pub node_id: String,
    pub body: String,
}

impl BinderDocument {
    pub fn word_count(&self) -> u32 {
        u32::try_from(self.body.split_whitespace().count()).unwrap_or(u32::MAX)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: &str, parent: Option<&str>) -> BinderNodeMeta {
        let mut n = BinderNodeMeta::new(BinderNodeKind::Folder, id, parent.map(Into::into), 0, Utc::now());
        n.id = id.into();
        n
    }

    fn tree(nodes: Vec<BinderNodeMeta>) -> BinderTreeState {
        BinderTreeState { format_version: 1, nodes }
    }

    #[test]
    fn valid_tree_passes() {
        assert!(tree(vec![node("a", None), node("b", Some("a")), node("c", Some("b"))])
            .validate()
            .is_ok());
    }

    #[test]
    fn rejects_duplicates_missing_parents_cycles_and_unsafe_ids() {
        assert!(tree(vec![node("a", None), node("a", None)]).validate().is_err());
        assert!(tree(vec![node("a", Some("x"))]).validate().is_err());
        assert!(tree(vec![node("a", Some("b")), node("b", Some("a"))]).validate().is_err());
        assert!(tree(vec![node("a", Some("a"))]).validate().is_err());
        assert!(tree(vec![node("../evil", None)]).validate().is_err());
    }

    #[test]
    fn counts_words() {
        let doc = BinderDocument { node_id: "a".into(), body: "Érase una\nvez  un\tcuento.".into() };
        assert_eq!(doc.word_count(), 5);
    }
}
