//! Colecciones del binder (`binder/collections.json`): manuales (lista de ids)
//! o inteligentes (reglas evaluadas sobre el árbol y la búsqueda de texto).

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::bible::{SheetFacts, SheetType};
use super::binder::{new_id, BinderNodeKind, BinderNodeMeta, BinderTreeState};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_NAME_CHARS: usize = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MatchMode {
    /// Todas las reglas (Y).
    All,
    /// Alguna regla (O).
    Any,
}

/// Regla de una colección inteligente. En JSON: `{ "field": "kind", "value": "scene" }`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "field", content = "value", rename_all = "camelCase")]
pub enum SmartRule {
    Kind(BinderNodeKind),
    /// `null` = sin etiqueta.
    Label(Option<String>),
    /// `null` = sin estado.
    Status(Option<String>),
    Keyword(String),
    /// Subcadena del título, sin distinguir mayúsculas ni tildes.
    TitleContains(String),
    /// Búsqueda de texto completo (FTS5) en título, sinopsis y cuerpo.
    TextMatches(String),
    /// Descendiente (a cualquier profundidad) del nodo indicado.
    DescendantOf(String),
    IncludeInCompile(bool),
    /// Cualquiera de estos roles de personaje o categorías del mundo.
    SheetType(Vec<SheetType>),
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SmartCondition {
    #[serde(default)]
    pub negate: bool,
    pub rule: SmartRule,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum CollectionDefinition {
    Manual {
        node_ids: Vec<String>,
    },
    Smart {
        match_mode: MatchMode,
        conditions: Vec<SmartCondition>,
    },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BinderCollection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    pub definition: CollectionDefinition,
}

/// Datos para crear (`id` ausente) o reemplazar (`id` presente) una colección.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionInput {
    #[serde(default)]
    pub id: Option<String>,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    pub definition: CollectionDefinition,
}

/// Contenido de `binder/collections.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CollectionsState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub collections: Vec<BinderCollection>,
}

impl CollectionsState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            collections: Vec::new(),
        }
    }

    pub fn require(&self, id: &str) -> Result<&BinderCollection, DomainError> {
        self.collections
            .iter()
            .find(|c| c.id == id)
            .ok_or_else(|| DomainError::ItemNotFound(format!("la colección {id}")))
    }

    /// Crea o reemplaza una colección. En las manuales se descartan ids
    /// inexistentes y duplicados. Devuelve el id.
    pub fn upsert(
        &mut self,
        input: CollectionInput,
        tree: &BinderTreeState,
    ) -> Result<String, DomainError> {
        let name = input.name.trim().to_string();
        if name.is_empty() || name.chars().count() > MAX_NAME_CHARS {
            return Err(DomainError::InvalidName(format!(
                "el nombre de la colección debe tener entre 1 y {MAX_NAME_CHARS} caracteres"
            )));
        }
        let definition = match input.definition {
            CollectionDefinition::Manual { node_ids } => {
                let mut seen = HashSet::new();
                let node_ids = node_ids
                    .into_iter()
                    .filter(|id| tree.get(id).is_some() && seen.insert(id.clone()))
                    .collect();
                CollectionDefinition::Manual { node_ids }
            }
            smart @ CollectionDefinition::Smart { .. } => smart,
        };

        match input.id {
            Some(id) => {
                let existing = self
                    .collections
                    .iter_mut()
                    .find(|c| c.id == id)
                    .ok_or_else(|| DomainError::ItemNotFound(format!("la colección {id}")))?;
                existing.name = name;
                existing.color = input.color;
                existing.definition = definition;
                Ok(id)
            }
            None => {
                let id = new_id();
                self.collections.push(BinderCollection {
                    id: id.clone(),
                    name,
                    color: input.color,
                    definition,
                });
                Ok(id)
            }
        }
    }

    pub fn delete(&mut self, id: &str) -> Result<(), DomainError> {
        self.require(id)?;
        self.collections.retain(|c| c.id != id);
        Ok(())
    }

    /// Quita nodos eliminados de las colecciones manuales. Devuelve `true` si cambió algo.
    pub fn forget_nodes(&mut self, removed: &[String]) -> bool {
        let removed: HashSet<&str> = removed.iter().map(String::as_str).collect();
        let mut changed = false;
        for collection in &mut self.collections {
            if let CollectionDefinition::Manual { node_ids } = &mut collection.definition {
                let before = node_ids.len();
                node_ids.retain(|id| !removed.contains(id.as_str()));
                changed |= node_ids.len() != before;
            }
        }
        changed
    }
}

impl CollectionDefinition {
    /// ¿Hace falta leer las fichas para resolverla?
    pub fn needs_sheets(&self) -> bool {
        matches!(self, Self::Smart { conditions, .. }
            if conditions.iter().any(|c| matches!(c.rule, SmartRule::SheetType(_) | SmartRule::TitleContains(_))))
    }

    /// Consultas de texto completo que necesita esta colección.
    pub fn text_queries(&self) -> Vec<&str> {
        match self {
            Self::Manual { .. } => Vec::new(),
            Self::Smart { conditions, .. } => conditions
                .iter()
                .filter_map(|c| match &c.rule {
                    SmartRule::TextMatches(q) => Some(q.as_str()),
                    _ => None,
                })
                .collect(),
        }
    }
}

/// Ids de los nodos de la colección. Las manuales conservan su orden; las
/// inteligentes siguen el orden visual del binder y nunca incluyen carpetas del
/// sistema ni la papelera. `text_hits` contiene, por cada consulta de
/// `text_queries()`, los ids que devuelve la búsqueda FTS, y `sheets`, el tipo y
/// los alias de la ficha de cada nodo (vacío si `needs_sheets()` es falso).
pub fn resolve_collection(
    tree: &BinderTreeState,
    collection: &BinderCollection,
    text_hits: &HashMap<String, HashSet<String>>,
    sheets: &HashMap<String, SheetFacts>,
) -> Vec<String> {
    match &collection.definition {
        CollectionDefinition::Manual { node_ids } => node_ids
            .iter()
            .filter(|id| tree.get(id).is_some())
            .cloned()
            .collect(),
        CollectionDefinition::Smart {
            match_mode,
            conditions,
        } => {
            if conditions.is_empty() {
                return Vec::new();
            }
            tree.display_order()
                .into_iter()
                .filter(|id| {
                    let Some(node) = tree.get(id) else {
                        return false;
                    };
                    if node.role.is_some() || tree.is_in_trash(id) {
                        return false;
                    }
                    let mut results = conditions
                        .iter()
                        .map(|c| matches(tree, node, c, text_hits, sheets));
                    match match_mode {
                        MatchMode::All => results.all(|ok| ok),
                        MatchMode::Any => results.any(|ok| ok),
                    }
                })
                .collect()
        }
    }
}

fn matches(
    tree: &BinderTreeState,
    node: &BinderNodeMeta,
    condition: &SmartCondition,
    text_hits: &HashMap<String, HashSet<String>>,
    sheets: &HashMap<String, SheetFacts>,
) -> bool {
    let hit = match &condition.rule {
        SmartRule::Kind(kind) => node.kind == *kind,
        SmartRule::Label(label) => node.label_id == *label,
        SmartRule::Status(status) => node.status_id == *status,
        SmartRule::Keyword(keyword) => node.keyword_ids.contains(keyword),
        // También los alias: «la Sombra» encuentra a Oria.
        SmartRule::TitleContains(text) => {
            let text = fold(text);
            fold(&node.title).contains(&text)
                || sheets
                    .get(&node.id)
                    .is_some_and(|s| s.aliases.iter().any(|a| fold(a).contains(&text)))
        }
        SmartRule::TextMatches(query) => text_hits
            .get(query)
            .is_some_and(|ids| ids.contains(&node.id)),
        SmartRule::DescendantOf(ancestor) => {
            node.id != *ancestor && tree.is_self_or_ancestor(ancestor, &node.id)
        }
        SmartRule::IncludeInCompile(value) => node.include_in_compile == *value,
        SmartRule::SheetType(types) => sheets
            .get(&node.id)
            .is_some_and(|s| types.contains(&s.sheet_type)),
    };
    hit != condition.negate
}

/// Minúsculas y sin tildes comunes del español/portugués/francés, para
/// comparaciones tolerantes.
pub fn fold(text: &str) -> String {
    text.chars()
        .flat_map(char::to_lowercase)
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ä' | 'ã' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            other => other,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::binder::BinderRole;
    use crate::domain::binder_ops::{create_node, ensure_root, trash_nodes};
    use chrono::Utc;

    fn cond(rule: SmartRule) -> SmartCondition {
        SmartCondition {
            negate: false,
            rule,
        }
    }

    fn smart(mode: MatchMode, conditions: Vec<SmartCondition>) -> BinderCollection {
        BinderCollection {
            id: "c".into(),
            name: "c".into(),
            color: None,
            definition: CollectionDefinition::Smart {
                match_mode: mode,
                conditions,
            },
        }
    }

    #[test]
    fn json_shape_is_stable() {
        let json = serde_json::to_value(smart(
            MatchMode::All,
            vec![SmartCondition {
                negate: true,
                rule: SmartRule::Label(None),
            }],
        ))
        .unwrap();
        assert_eq!(
            json["definition"],
            serde_json::json!({
                "type": "smart",
                "matchMode": "all",
                "conditions": [{ "negate": true, "rule": { "field": "label", "value": null } }]
            })
        );
    }

    #[test]
    fn smart_collections_filter_by_rules_and_skip_trash() {
        let now = Utc::now();
        let mut tree = BinderTreeState {
            format_version: 1,
            nodes: Vec::new(),
        };
        let manuscript = ensure_root(&mut tree, BinderRole::Manuscript, now);
        let cap = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Chapter,
            "Capítulo",
            None,
            now,
        )
        .unwrap();
        let e1 = create_node(
            &mut tree,
            Some(&cap),
            BinderNodeKind::Scene,
            "Canción del faro",
            None,
            now,
        )
        .unwrap();
        let e2 = create_node(
            &mut tree,
            Some(&cap),
            BinderNodeKind::Scene,
            "Huida",
            None,
            now,
        )
        .unwrap();
        let e3 = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Scene,
            "Epílogo",
            None,
            now,
        )
        .unwrap();
        tree.require_mut(&e2).unwrap().label_id = Some("L".into());
        trash_nodes(&mut tree, std::slice::from_ref(&e3), now).unwrap();

        let none = HashMap::new();
        let scenes = smart(
            MatchMode::All,
            vec![cond(SmartRule::Kind(BinderNodeKind::Scene))],
        );
        assert_eq!(
            resolve_collection(&tree, &scenes, &none, &HashMap::new()),
            [e1.clone(), e2.clone()]
        );

        let unlabeled_scenes = smart(
            MatchMode::All,
            vec![
                cond(SmartRule::Kind(BinderNodeKind::Scene)),
                cond(SmartRule::Label(None)),
            ],
        );
        assert_eq!(
            resolve_collection(&tree, &unlabeled_scenes, &none, &HashMap::new()),
            std::slice::from_ref(&e1)
        );

        let title = smart(
            MatchMode::Any,
            vec![cond(SmartRule::TitleContains("CANCION".into()))],
        );
        assert_eq!(
            resolve_collection(&tree, &title, &none, &HashMap::new()),
            std::slice::from_ref(&e1)
        );

        let not_in_cap = smart(
            MatchMode::All,
            vec![SmartCondition {
                negate: true,
                rule: SmartRule::DescendantOf(cap.clone()),
            }],
        );
        assert_eq!(
            resolve_collection(&tree, &not_in_cap, &none, &HashMap::new()),
            std::slice::from_ref(&cap)
        );

        let text = smart(
            MatchMode::All,
            vec![cond(SmartRule::TextMatches("faro".into()))],
        );
        let hits = HashMap::from([("faro".to_string(), HashSet::from([e1.clone(), e3]))]);
        assert_eq!(
            resolve_collection(&tree, &text, &hits, &HashMap::new()),
            [e1]
        );
    }

    #[test]
    fn manual_collections_drop_unknown_and_deleted_nodes() {
        let now = Utc::now();
        let mut tree = BinderTreeState {
            format_version: 1,
            nodes: Vec::new(),
        };
        let manuscript = ensure_root(&mut tree, BinderRole::Manuscript, now);
        let a = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Scene,
            "A",
            None,
            now,
        )
        .unwrap();

        let mut state = CollectionsState::empty();
        let id = state
            .upsert(
                CollectionInput {
                    id: None,
                    name: "Repasar".into(),
                    color: None,
                    definition: CollectionDefinition::Manual {
                        node_ids: vec![a.clone(), "fantasma".into(), a.clone()],
                    },
                },
                &tree,
            )
            .unwrap();
        let collection = state.require(&id).unwrap().clone();
        assert_eq!(
            resolve_collection(&tree, &collection, &HashMap::new(), &HashMap::new()),
            std::slice::from_ref(&a)
        );

        assert!(state.forget_nodes(&[a]));
        assert!(!state.forget_nodes(&["otro".into()]));
    }
}
