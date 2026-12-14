use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::project::{current_format_version, FORMAT_VERSION};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeatItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub order: u32,
    /// Nodos del binder (escenas) que materializan este beat.
    #[serde(default)]
    pub linked_node_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequenceItem {
    pub id: String,
    pub title: String,
    pub order: u32,
    #[serde(default)]
    pub beats: Vec<BeatItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActItem {
    pub id: String,
    pub title: String,
    pub order: u32,
    #[serde(default)]
    pub sequences: Vec<SequenceItem>,
}

/// Contenido de `escaleta/escaleta.json`. Se guarda anidado
/// (actos > secuencias > beats) porque así se lee y edita a mano con facilidad.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EscaletaState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub acts: Vec<ActItem>,
}

impl EscaletaState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            acts: Vec::new(),
        }
    }

    /// Plantilla inicial de tres actos vacíos.
    pub fn three_act_template() -> Self {
        let acts = ["Acto I", "Acto II", "Acto III"]
            .into_iter()
            .zip(0u32..)
            .map(|(title, order)| ActItem {
                id: Uuid::new_v4().to_string(),
                title: title.to_string(),
                order,
                sequences: Vec::new(),
            })
            .collect();
        Self {
            format_version: FORMAT_VERSION,
            acts,
        }
    }
}
