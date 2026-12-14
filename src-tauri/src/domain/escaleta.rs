use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::bible::clamp_text;
use super::binder::{is_safe_id, new_id};
use super::project::{current_format_version, FORMAT_VERSION};

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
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
    /// Tipo de beat (p. ej. «Catalizador», «Punto medio»).
    #[serde(default)]
    pub tag: String,
    #[serde(default)]
    pub goal: String,
    #[serde(default)]
    pub conflict: String,
    #[serde(default)]
    pub outcome: String,
    /// Personaje con el punto de vista (nodo del binder).
    #[serde(default)]
    pub pov_character_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SequenceItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub order: u32,
    #[serde(default)]
    pub beats: Vec<BeatItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActItem {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: String,
    pub order: u32,
    #[serde(default)]
    pub sequences: Vec<SequenceItem>,
}

/// Contenido de `escaleta/escaleta.json`. Se guarda anidado
/// (actos > secuencias > beats) porque así se lee y edita a mano con facilidad.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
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
                ..ActItem::default()
            })
            .collect();
        Self {
            format_version: FORMAT_VERSION,
            acts,
        }
    }
}

const MAX_TITLE_CHARS: usize = 160;
const MAX_ITEMS: usize = 2_000;

impl EscaletaState {
    /// Normaliza lo que envía el editor: ids seguros y únicos (o nuevos),
    /// orden según la posición, textos acotados, escenas existentes y punto de
    /// vista solo si es un personaje.
    pub fn normalized(
        self,
        is_scene: impl Fn(&str) -> bool,
        is_character: impl Fn(&str) -> bool,
    ) -> EscaletaState {
        let mut seen = std::collections::HashSet::new();
        let mut fresh_id = |id: String| {
            if is_safe_id(&id) && seen.insert(id.clone()) {
                id
            } else {
                new_id()
            }
        };
        let title = |t: String| t.trim().chars().take(MAX_TITLE_CHARS).collect::<String>();
        let acts = self
            .acts
            .into_iter()
            .take(MAX_ITEMS)
            .zip(0u32..)
            .map(|(act, order)| ActItem {
                id: fresh_id(act.id),
                title: title(act.title),
                description: clamp_text(act.description),
                order,
                sequences: act
                    .sequences
                    .into_iter()
                    .take(MAX_ITEMS)
                    .zip(0u32..)
                    .map(|(sequence, order)| SequenceItem {
                        id: fresh_id(sequence.id),
                        title: title(sequence.title),
                        description: clamp_text(sequence.description),
                        order,
                        beats: sequence
                            .beats
                            .into_iter()
                            .take(MAX_ITEMS)
                            .zip(0u32..)
                            .map(|(beat, order)| {
                                let mut linked = std::collections::HashSet::new();
                                BeatItem {
                                    id: fresh_id(beat.id),
                                    title: title(beat.title),
                                    description: clamp_text(beat.description),
                                    order,
                                    linked_node_ids: beat
                                        .linked_node_ids
                                        .into_iter()
                                        .filter(|id| is_scene(id) && linked.insert(id.clone()))
                                        .collect(),
                                    tag: title(beat.tag),
                                    goal: clamp_text(beat.goal),
                                    conflict: clamp_text(beat.conflict),
                                    outcome: clamp_text(beat.outcome),
                                    pov_character_id: beat
                                        .pov_character_id
                                        .filter(|id| is_character(id)),
                                }
                            })
                            .collect(),
                    })
                    .collect(),
            })
            .collect();
        EscaletaState {
            format_version: FORMAT_VERSION,
            acts,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_ids_orders_and_links() {
        let edit = EscaletaState {
            format_version: FORMAT_VERSION,
            acts: vec![ActItem {
                id: "a".into(),
                title: "  Acto I ".into(),
                order: 7,
                sequences: vec![SequenceItem {
                    id: "a".into(), // repetido: id nuevo
                    title: "Mundo ordinario".into(),
                    beats: vec![
                        BeatItem {
                            id: "../x".into(),
                            title: "Imagen inicial".into(),
                            linked_node_ids: vec!["e1".into(), "e1".into(), "nada".into()],
                            pov_character_id: Some("e1".into()),
                            ..BeatItem::default()
                        },
                        BeatItem {
                            id: "b2".into(),
                            pov_character_id: Some("ana".into()),
                            ..BeatItem::default()
                        },
                    ],
                    ..SequenceItem::default()
                }],
                ..ActItem::default()
            }],
        };
        let state = edit.normalized(|id| id == "e1", |id| id == "ana");
        let act = &state.acts[0];
        assert_eq!(
            (act.id.as_str(), act.title.as_str(), act.order),
            ("a", "Acto I", 0)
        );
        assert_ne!(act.sequences[0].id, "a");
        let beats = &act.sequences[0].beats;
        assert_ne!(beats[0].id, "../x");
        assert_eq!(beats[0].linked_node_ids, vec!["e1".to_string()]);
        assert_eq!(beats[0].pov_character_id, None);
        assert_eq!(
            (beats[1].order, beats[1].pov_character_id.as_deref()),
            (1, Some("ana"))
        );
    }

    #[test]
    fn old_files_without_new_fields_load() {
        let state: EscaletaState = serde_json::from_str(
            r#"{"acts":[{"id":"a","title":"I","order":0,"sequences":[{"id":"s","title":"S","order":0,"beats":[{"id":"b","title":"B","order":0}]}]}]}"#,
        )
        .unwrap();
        assert_eq!(state.acts[0].sequences[0].beats[0].goal, "");
    }
}
