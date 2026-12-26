//! Iconos personalizados: de una entrada del binder o de un tipo de ficha.
//!
//! El nombre pertenece al juego de iconos de la interfaz; si una versión no lo
//! conoce, dibuja el de siempre. Los tonos son del tema, no colores libres.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::bible::{CharacterRole, SheetType, WorldCategory};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_NAME_CHARS: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IconTone {
    Accent,
    Danger,
    Plum,
    Warn,
    Info,
    Rose,
    /// También cualquier tono que esta versión no conozca.
    #[serde(other)]
    Neutral,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeIcon {
    pub name: String,
    pub tone: IconTone,
}

impl NodeIcon {
    pub fn validate(&self) -> Result<(), DomainError> {
        let plain = self
            .name
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
        if plain && !self.name.is_empty() && self.name.len() <= MAX_NAME_CHARS {
            Ok(())
        } else {
            Err(DomainError::InvalidName(
                "el icono elegido no es válido".into(),
            ))
        }
    }
}

/// Iconos cambiados por el usuario; los que faltan son los de serie.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TypeIcons {
    pub characters: BTreeMap<CharacterRole, NodeIcon>,
    pub world: BTreeMap<WorldCategory, NodeIcon>,
}

/// Contenido de `bible/templates.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SheetTemplatesState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub icons: TypeIcons,
}

impl SheetTemplatesState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            icons: TypeIcons::default(),
        }
    }

    /// `None` vuelve al icono de serie.
    pub fn set_icon(
        &mut self,
        sheet_type: SheetType,
        icon: Option<NodeIcon>,
    ) -> Result<(), DomainError> {
        if let Some(icon) = &icon {
            icon.validate()?;
        }
        match sheet_type {
            SheetType::Character(role) => set_or_remove(&mut self.icons.characters, role, icon),
            SheetType::World(category) => set_or_remove(&mut self.icons.world, category, icon),
        }
        Ok(())
    }
}

fn set_or_remove<K: Ord>(map: &mut BTreeMap<K, NodeIcon>, key: K, icon: Option<NodeIcon>) {
    match icon {
        Some(icon) => {
            map.insert(key, icon);
        }
        None => {
            map.remove(&key);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::bible::{CharacterRole, WorldCategory};

    fn icon(name: &str) -> NodeIcon {
        NodeIcon {
            name: name.into(),
            tone: IconTone::Danger,
        }
    }

    #[test]
    fn only_plain_names_are_accepted() {
        assert!(icon("wand-sparkles").validate().is_ok());
        for bad in ["", "../x", "<svg>", "Skull", &"a".repeat(41)] {
            assert!(icon(bad).validate().is_err(), "{bad}");
        }
    }

    #[test]
    fn type_icons_are_set_and_removed_by_type() {
        let mut state = SheetTemplatesState::empty();
        let antagonist = SheetType::Character(CharacterRole::Antagonist);
        state.set_icon(antagonist, Some(icon("skull"))).unwrap();
        state
            .set_icon(SheetType::World(WorldCategory::Place), Some(icon("house")))
            .unwrap();
        assert_eq!(
            serde_json::to_value(&state.icons).unwrap(),
            serde_json::json!({
                "characters": { "antagonist": { "name": "skull", "tone": "danger" } },
                "world": { "place": { "name": "house", "tone": "danger" } }
            })
        );
        state.set_icon(antagonist, None).unwrap();
        assert!(state.icons.characters.is_empty());
        assert!(state.set_icon(antagonist, Some(icon("<b>"))).is_err());
    }
}
