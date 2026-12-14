//! Biblia de la historia: fichas de personajes (`bible/characters.json`) y de
//! mundo (`bible/world.json`).
//!
//! Cada ficha cuelga de un nodo del binder (`node_id`) y **no guarda nombre**:
//! el nombre es el título del nodo. Las demás referencias (escenas, tramas,
//! relaciones) también son ids, así que renombrar algo se ve en todas partes
//! sin reescribir nada.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::binder::{BinderNodeKind, BinderRole, BinderTreeState};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

/// Longitud máxima de cada campo de texto (caracteres): evita archivos absurdos.
pub const MAX_FIELD_CHARS: usize = 20_000;
const MAX_LABEL_CHARS: usize = 80;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CharacterRole {
    Protagonist,
    Antagonist,
    #[default]
    Secondary,
    Minor,
    Other,
}

/// Ficha de personaje.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CharacterSheet {
    pub node_id: String,
    pub role: CharacterRole,
    /// Qué le empuja (motivación abstracta).
    pub motivation: String,
    /// Qué quiere conseguir (meta concreta).
    pub goal: String,
    /// Qué se lo impide.
    pub conflict: String,
    /// Cómo cambia (epifanía / arco).
    pub arc: String,
    /// Resumen en una frase (Snowflake, paso 3).
    pub summary: String,
    pub notes: String,
    /// Escenas (nodos del binder) en las que aparece.
    pub scene_ids: Vec<String>,
    /// Tramas (`PlotLine.id`) en las que participa.
    pub plot_line_ids: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WorldCategory {
    #[default]
    Place,
    Culture,
    Organization,
    /// Sistemas de magia, tecnología, ciencia...
    System,
    History,
    Object,
    Other,
}

/// Relación dirigida de una ficha con otro elemento de la biblia
/// (personaje o ficha de mundo), p. ej. «capital de», «gobernada por».
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldRelation {
    pub target_id: String,
    #[serde(default)]
    pub label: String,
}

/// Ficha de mundo: lugar, cultura, sistema, historia...
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WorldEntry {
    pub node_id: String,
    pub category: WorldCategory,
    pub description: String,
    /// Reglas que la historia no puede romper.
    pub rules: String,
    pub relations: Vec<WorldRelation>,
    pub scene_ids: Vec<String>,
}

/// Contenido de `bible/characters.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CharactersState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub characters: Vec<CharacterSheet>,
}

impl CharactersState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            characters: Vec::new(),
        }
    }

    /// La ficha del personaje, creándola vacía si aún no existe.
    pub fn entry(&mut self, node_id: &str) -> &mut CharacterSheet {
        let at = match self.characters.iter().position(|c| c.node_id == node_id) {
            Some(at) => at,
            None => {
                self.characters.push(CharacterSheet {
                    node_id: node_id.to_string(),
                    ..CharacterSheet::default()
                });
                self.characters.len() - 1
            }
        };
        &mut self.characters[at]
    }

    /// Crea o sustituye la ficha, ya validada contra el árbol y las tramas.
    pub fn upsert(
        &mut self,
        sheet: CharacterSheet,
        tree: &BinderTreeState,
        plot_line_ids: &HashSet<&str>,
    ) -> Result<CharacterSheet, DomainError> {
        require_bible_node(tree, &sheet.node_id, BinderRole::Characters)?;
        let sheet = CharacterSheet {
            motivation: clamp_text(sheet.motivation),
            goal: clamp_text(sheet.goal),
            conflict: clamp_text(sheet.conflict),
            arc: clamp_text(sheet.arc),
            summary: clamp_text(sheet.summary),
            notes: clamp_text(sheet.notes),
            scene_ids: scene_refs(tree, sheet.scene_ids),
            plot_line_ids: dedupe(sheet.plot_line_ids, |id| plot_line_ids.contains(id)),
            ..sheet
        };
        *self.entry(&sheet.node_id) = sheet.clone();
        Ok(sheet)
    }

    /// Quita fichas de nodos que ya no existen y referencias rotas. Devuelve
    /// si cambió algo.
    pub fn prune(&mut self, tree: &BinderTreeState, plot_line_ids: &HashSet<&str>) -> bool {
        let before = self.clone();
        self.characters
            .retain(|c| tree.get(&c.node_id).is_some_and(|n| !is_folder(n.kind)));
        for sheet in &mut self.characters {
            sheet.scene_ids = scene_refs(tree, std::mem::take(&mut sheet.scene_ids));
            sheet
                .plot_line_ids
                .retain(|id| plot_line_ids.contains(id.as_str()));
        }
        *self != before
    }
}

/// Contenido de `bible/world.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub entries: Vec<WorldEntry>,
}

impl WorldState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            entries: Vec::new(),
        }
    }

    pub fn upsert(
        &mut self,
        entry: WorldEntry,
        tree: &BinderTreeState,
    ) -> Result<WorldEntry, DomainError> {
        require_bible_node(tree, &entry.node_id, BinderRole::World)?;
        let mut seen = HashSet::new();
        let relations = entry
            .relations
            .into_iter()
            .filter(|r| {
                r.target_id != entry.node_id
                    && is_bible_node(tree, &r.target_id)
                    && seen.insert(r.target_id.clone())
            })
            .map(|r| WorldRelation {
                label: r.label.trim().chars().take(MAX_LABEL_CHARS).collect(),
                ..r
            })
            .collect();
        let entry = WorldEntry {
            description: clamp_text(entry.description),
            rules: clamp_text(entry.rules),
            relations,
            scene_ids: scene_refs(tree, entry.scene_ids),
            ..entry
        };
        match self.entries.iter_mut().find(|e| e.node_id == entry.node_id) {
            Some(existing) => *existing = entry.clone(),
            None => self.entries.push(entry.clone()),
        }
        Ok(entry)
    }

    /// La ficha del elemento de mundo, creándola vacía si aún no existe.
    pub fn entry(&mut self, node_id: &str) -> &mut WorldEntry {
        let at = match self.entries.iter().position(|e| e.node_id == node_id) {
            Some(at) => at,
            None => {
                self.entries.push(WorldEntry {
                    node_id: node_id.to_string(),
                    ..WorldEntry::default()
                });
                self.entries.len() - 1
            }
        };
        &mut self.entries[at]
    }

    pub fn prune(&mut self, tree: &BinderTreeState) -> bool {
        let before = self.clone();
        self.entries
            .retain(|e| tree.get(&e.node_id).is_some_and(|n| !is_folder(n.kind)));
        for entry in &mut self.entries {
            entry.scene_ids = scene_refs(tree, std::mem::take(&mut entry.scene_ids));
            entry
                .relations
                .retain(|r| is_bible_node(tree, &r.target_id));
        }
        *self != before
    }
}

fn is_folder(kind: BinderNodeKind) -> bool {
    kind == BinderNodeKind::Folder
}

/// ¿El nodo (no carpeta) está bajo la raíz `role`?
fn under_root(tree: &BinderTreeState, node_id: &str, role: BinderRole) -> bool {
    tree.root_with_role(role)
        .is_some_and(|root| root.id != node_id && tree.is_self_or_ancestor(&root.id, node_id))
}

/// Personaje (nodo `character`, o cualquier documento bajo «Personajes») o
/// ficha de mundo (cualquier documento bajo «Mundo», o nodo `location`).
fn is_bible_node(tree: &BinderTreeState, node_id: &str) -> bool {
    tree.get(node_id).is_some_and(|node| {
        !is_folder(node.kind)
            && (matches!(
                node.kind,
                BinderNodeKind::Character | BinderNodeKind::Location
            ) || under_root(tree, node_id, BinderRole::Characters)
                || under_root(tree, node_id, BinderRole::World))
    })
}

/// Nodo que puede tener ficha de personaje.
pub fn is_character_node(tree: &BinderTreeState, node_id: &str) -> bool {
    require_bible_node(tree, node_id, BinderRole::Characters).is_ok()
}

/// Nodo que puede tener ficha de mundo (lugar, cultura...).
pub fn is_world_node(tree: &BinderTreeState, node_id: &str) -> bool {
    require_bible_node(tree, node_id, BinderRole::World).is_ok()
}

fn require_bible_node(
    tree: &BinderTreeState,
    node_id: &str,
    role: BinderRole,
) -> Result<(), DomainError> {
    let node = tree.require(node_id)?;
    let expected_kind = match role {
        BinderRole::Characters => BinderNodeKind::Character,
        _ => BinderNodeKind::Location,
    };
    if !is_folder(node.kind) && (node.kind == expected_kind || under_root(tree, node_id, role)) {
        Ok(())
    } else {
        let what = match role {
            BinderRole::Characters => "un personaje",
            _ => "un elemento del mundo",
        };
        Err(DomainError::InvalidReference(format!(
            "«{}» no es {what}",
            node.title
        )))
    }
}

/// Escenas existentes con texto propio, sin duplicados y en el orden dado.
pub fn scene_refs(tree: &BinderTreeState, ids: Vec<String>) -> Vec<String> {
    dedupe(ids, |id| {
        tree.get(id)
            .is_some_and(|n| matches!(n.kind, BinderNodeKind::Scene | BinderNodeKind::Chapter))
    })
}

fn dedupe(ids: Vec<String>, keep: impl Fn(&str) -> bool) -> Vec<String> {
    let mut seen = HashSet::new();
    ids.into_iter()
        .filter(|id| keep(id) && seen.insert(id.clone()))
        .collect()
}

pub fn clamp_text(text: String) -> String {
    if text.chars().count() <= MAX_FIELD_CHARS {
        text
    } else {
        text.chars().take(MAX_FIELD_CHARS).collect()
    }
}

#[cfg(test)]
mod tests {
    use chrono::Utc;

    use super::*;
    use crate::domain::binder_ops::{create_node, ensure_root};

    struct World {
        tree: BinderTreeState,
        hero: String,
        city: String,
        scene: String,
    }

    fn world() -> World {
        let now = Utc::now();
        let mut tree = BinderTreeState {
            format_version: FORMAT_VERSION,
            nodes: Vec::new(),
        };
        let manuscript = ensure_root(&mut tree, BinderRole::Manuscript, now);
        let characters = ensure_root(&mut tree, BinderRole::Characters, now);
        let places = ensure_root(&mut tree, BinderRole::World, now);
        let hero = create_node(
            &mut tree,
            Some(&characters),
            BinderNodeKind::Character,
            "Ana",
            None,
            now,
        )
        .unwrap();
        let city = create_node(
            &mut tree,
            Some(&places),
            BinderNodeKind::Location,
            "Puerto",
            None,
            now,
        )
        .unwrap();
        let scene = create_node(
            &mut tree,
            Some(&manuscript),
            BinderNodeKind::Scene,
            "Llegada",
            None,
            now,
        )
        .unwrap();
        World {
            tree,
            hero,
            city,
            scene,
        }
    }

    #[test]
    fn character_sheet_keeps_valid_refs_only() {
        let w = world();
        let mut state = CharactersState::empty();
        let lines: HashSet<&str> = ["t1"].into();
        let saved = state
            .upsert(
                CharacterSheet {
                    node_id: w.hero.clone(),
                    goal: "Volver a casa".into(),
                    scene_ids: vec![w.scene.clone(), w.scene.clone(), "fantasma".into()],
                    plot_line_ids: vec!["t1".into(), "t9".into()],
                    ..CharacterSheet::default()
                },
                &w.tree,
                &lines,
            )
            .unwrap();
        assert_eq!(saved.scene_ids, vec![w.scene.clone()]);
        assert_eq!(saved.plot_line_ids, vec!["t1".to_string()]);
        assert_eq!(state.characters.len(), 1);

        // Una escena no es un personaje.
        let err = state.upsert(
            CharacterSheet {
                node_id: w.scene.clone(),
                ..CharacterSheet::default()
            },
            &w.tree,
            &lines,
        );
        assert!(err.is_err());
    }

    #[test]
    fn world_relations_point_to_bible_nodes() {
        let w = world();
        let mut state = WorldState::empty();
        let saved = state
            .upsert(
                WorldEntry {
                    node_id: w.city.clone(),
                    category: WorldCategory::Place,
                    relations: vec![
                        WorldRelation {
                            target_id: w.hero.clone(),
                            label: " cuna de ".into(),
                        },
                        WorldRelation {
                            target_id: w.city.clone(),
                            label: "sí misma".into(),
                        },
                        WorldRelation {
                            target_id: w.scene.clone(),
                            label: "escena".into(),
                        },
                    ],
                    ..WorldEntry::default()
                },
                &w.tree,
            )
            .unwrap();
        assert_eq!(
            saved.relations,
            vec![WorldRelation {
                target_id: w.hero.clone(),
                label: "cuna de".into()
            }]
        );
    }

    #[test]
    fn prune_drops_deleted_nodes_and_lines() {
        let mut w = world();
        let mut chars = CharactersState::empty();
        let lines: HashSet<&str> = ["t1"].into();
        let sheet = CharacterSheet {
            node_id: w.hero.clone(),
            scene_ids: vec![w.scene.clone()],
            plot_line_ids: vec!["t1".into()],
            ..CharacterSheet::default()
        };
        chars.upsert(sheet, &w.tree, &lines).unwrap();

        w.tree.nodes.retain(|n| n.id != w.scene);
        assert!(chars.prune(&w.tree, &HashSet::new()));
        assert!(chars.characters[0].scene_ids.is_empty());
        assert!(chars.characters[0].plot_line_ids.is_empty());

        w.tree.nodes.retain(|n| n.id != w.hero);
        assert!(chars.prune(&w.tree, &HashSet::new()));
        assert!(chars.characters.is_empty());
        assert!(!chars.prune(&w.tree, &HashSet::new()));
    }

    #[test]
    fn old_or_partial_files_load_with_defaults() {
        let state: CharactersState =
            serde_json::from_str(r#"{"characters":[{"nodeId":"x","goal":"g"}]}"#).unwrap();
        assert_eq!(state.format_version, FORMAT_VERSION);
        assert_eq!(state.characters[0].role, CharacterRole::Secondary);
        assert_eq!(state.characters[0].goal, "g");
    }
}
