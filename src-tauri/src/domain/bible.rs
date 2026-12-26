//! Biblia de la historia: fichas de personajes (`bible/characters.json`) y de
//! mundo (`bible/world.json`).
//!
//! Cada ficha cuelga de un nodo del binder (`node_id`) y **no guarda nombre**:
//! el nombre es el título del nodo. Las demás referencias (escenas, tramas,
//! relaciones) también son ids, así que renombrar algo se ve en todas partes
//! sin reescribir nada.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use super::binder::{BinderNodeKind, BinderRole, BinderTreeState};
use super::error::DomainError;
use super::media::SheetMedia;
use super::project::{current_format_version, FORMAT_VERSION};
use super::sheet_fields::{absorb_legacy, clean_fields, prune_refs, SheetFields};

/// Longitud máxima de cada campo de texto (caracteres): evita archivos absurdos.
pub const MAX_FIELD_CHARS: usize = 20_000;
const MAX_LABEL_CHARS: usize = 80;
const MAX_ALIASES: usize = 30;

/// Campos del formato 1 que ahora viven en el nodo: la frase es la sinopsis y
/// las notas, su documento.
pub const LEGACY_SUMMARY: &str = "summary";
pub const LEGACY_NOTES: &str = "notes";

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default, Serialize, Deserialize)]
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
#[serde(rename_all = "camelCase", from = "CharacterSheetFile")]
pub struct CharacterSheet {
    pub node_id: String,
    pub role: CharacterRole,
    /// Otros nombres por los que se le conoce.
    pub aliases: Vec<String>,
    /// Campos de la plantilla del rol (y los que quedan de roles anteriores).
    pub fields: SheetFields,
    /// Escenas (nodos del binder) en las que aparece.
    pub scene_ids: Vec<String>,
    /// Tramas (`PlotLine.id`) en las que participa.
    pub plot_line_ids: Vec<String>,
    pub media: SheetMedia,
}

/// La ficha tal como puede estar en disco: también entiende el formato 1, con
/// un texto fijo por campo, para que nada se pierda se lea donde se lea.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct CharacterSheetFile {
    node_id: String,
    role: CharacterRole,
    aliases: Vec<String>,
    fields: SheetFields,
    scene_ids: Vec<String>,
    plot_line_ids: Vec<String>,
    media: SheetMedia,
    motivation: Option<String>,
    goal: Option<String>,
    conflict: Option<String>,
    arc: Option<String>,
    summary: Option<String>,
    notes: Option<String>,
}

impl From<CharacterSheetFile> for CharacterSheet {
    fn from(file: CharacterSheetFile) -> Self {
        let mut fields = file.fields;
        absorb_legacy(
            &mut fields,
            [
                ("motivation", file.motivation),
                ("goal", file.goal),
                ("conflict", file.conflict),
                ("arc", file.arc),
                (LEGACY_SUMMARY, file.summary),
                (LEGACY_NOTES, file.notes),
            ],
        );
        Self {
            node_id: file.node_id,
            role: file.role,
            aliases: file.aliases,
            fields,
            scene_ids: file.scene_ids,
            plot_line_ids: file.plot_line_ids,
            media: file.media,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Default, Serialize, Deserialize)]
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

/// Tipo de ficha: rol de un personaje o categoría de un elemento del mundo.
/// En JSON: `{ "type": "character", "value": "antagonist" }`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "camelCase")]
pub enum SheetType {
    Character(CharacterRole),
    World(WorldCategory),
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
#[serde(rename_all = "camelCase", from = "WorldEntryFile")]
pub struct WorldEntry {
    pub node_id: String,
    pub category: WorldCategory,
    /// Otros nombres por los que se conoce.
    pub aliases: Vec<String>,
    /// Campos de la plantilla de la categoría (y los de categorías anteriores).
    pub fields: SheetFields,
    /// Reglas que la historia no puede romper.
    pub rules: String,
    pub relations: Vec<WorldRelation>,
    pub scene_ids: Vec<String>,
    pub media: SheetMedia,
}

/// Como `CharacterSheetFile`: entiende también el formato 1.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct WorldEntryFile {
    node_id: String,
    category: WorldCategory,
    aliases: Vec<String>,
    fields: SheetFields,
    rules: String,
    relations: Vec<WorldRelation>,
    scene_ids: Vec<String>,
    media: SheetMedia,
    description: Option<String>,
}

impl From<WorldEntryFile> for WorldEntry {
    fn from(file: WorldEntryFile) -> Self {
        let mut fields = file.fields;
        absorb_legacy(&mut fields, [("description", file.description)]);
        Self {
            node_id: file.node_id,
            category: file.category,
            aliases: file.aliases,
            fields,
            rules: file.rules,
            relations: file.relations,
            scene_ids: file.scene_ids,
            media: file.media,
        }
    }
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
            aliases: clean_aliases(sheet.aliases),
            fields: clean_fields(sheet.fields, |id| {
                id != sheet.node_id && is_bible_node(tree, id)
            }),
            scene_ids: scene_refs(tree, sheet.scene_ids),
            media: sheet.media.cleaned(|id| is_bible_node(tree, id)),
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
            prune_refs(&mut sheet.fields, |id| is_bible_node(tree, id));
            sheet.media.prune(|id| is_bible_node(tree, id));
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
            aliases: clean_aliases(entry.aliases),
            fields: clean_fields(entry.fields, |id| {
                id != entry.node_id && is_bible_node(tree, id)
            }),
            rules: clamp_text(entry.rules),
            relations,
            scene_ids: scene_refs(tree, entry.scene_ids),
            media: entry.media.cleaned(|id| is_bible_node(tree, id)),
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
            prune_refs(&mut entry.fields, |id| is_bible_node(tree, id));
            entry.media.prune(|id| is_bible_node(tree, id));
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

/// Lo que las colecciones miran de una ficha.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SheetFacts {
    pub sheet_type: SheetType,
    pub aliases: Vec<String>,
}

/// Tipo y alias de la ficha de cada nodo de la biblia. Sin ficha guardada cuenta el tipo
/// por defecto, que es el que enseña la interfaz.
pub fn sheet_facts(
    tree: &BinderTreeState,
    characters: &CharactersState,
    world: &WorldState,
) -> HashMap<String, SheetFacts> {
    let character = |id: &str| {
        let sheet = characters.characters.iter().find(|c| c.node_id == id);
        SheetFacts {
            sheet_type: SheetType::Character(sheet.map(|c| c.role).unwrap_or_default()),
            aliases: sheet.map(|c| c.aliases.clone()).unwrap_or_default(),
        }
    };
    let place = |id: &str| {
        let entry = world.entries.iter().find(|e| e.node_id == id);
        SheetFacts {
            sheet_type: SheetType::World(entry.map(|e| e.category).unwrap_or_default()),
            aliases: entry.map(|e| e.aliases.clone()).unwrap_or_default(),
        }
    };
    tree.nodes
        .iter()
        .filter(|node| !is_folder(node.kind))
        .filter_map(|node| {
            // Manda la carpeta raíz; fuera de ellas, el tipo del nodo.
            let id = node.id.as_str();
            let facts = if under_root(tree, id, BinderRole::Characters) {
                character(id)
            } else if under_root(tree, id, BinderRole::World) {
                place(id)
            } else {
                match node.kind {
                    BinderNodeKind::Character => character(id),
                    BinderNodeKind::Location => place(id),
                    _ => return None,
                }
            };
            Some((node.id.clone(), facts))
        })
        .collect()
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

/// Alias recortados, sin vacíos ni repetidos.
fn clean_aliases(aliases: Vec<String>) -> Vec<String> {
    let trimmed = aliases
        .iter()
        .map(|a| a.trim().chars().take(MAX_LABEL_CHARS).collect())
        .collect();
    let mut aliases = dedupe(trimmed, |a| !a.is_empty());
    aliases.truncate(MAX_ALIASES);
    aliases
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
    use crate::domain::sheet_fields::{FieldValue, NodeRef};

    fn to(node_id: &str) -> FieldValue {
        FieldValue::Ref(NodeRef {
            node_id: node_id.into(),
        })
    }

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
                    aliases: vec![" Anita ".into(), "Anita".into(), " ".into()],
                    fields: [
                        ("goal".to_string(), FieldValue::Text("Volver a casa".into())),
                        ("home".to_string(), to(&w.city)),
                        ("self".to_string(), to(&w.hero)),
                    ]
                    .into(),
                    scene_ids: vec![w.scene.clone(), w.scene.clone(), "fantasma".into()],
                    plot_line_ids: vec!["t1".into(), "t9".into()],
                    ..CharacterSheet::default()
                },
                &w.tree,
                &lines,
            )
            .unwrap();
        assert_eq!(saved.scene_ids, vec![w.scene.clone()]);
        assert_eq!(saved.aliases, vec!["Anita".to_string()]);
        assert_eq!(saved.fields.keys().collect::<Vec<_>>(), ["goal", "home"]);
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
            fields: [("home".to_string(), to(&w.city))].into(),
            ..CharacterSheet::default()
        };
        chars.upsert(sheet, &w.tree, &lines).unwrap();

        w.tree.nodes.retain(|n| n.id != w.scene && n.id != w.city);
        assert!(chars.prune(&w.tree, &HashSet::new()));
        assert!(chars.characters[0].scene_ids.is_empty());
        assert!(chars.characters[0].plot_line_ids.is_empty());
        assert!(chars.characters[0].fields.is_empty());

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
        assert_eq!(
            state.characters[0].fields["goal"],
            FieldValue::Text("g".into())
        );
    }
}
