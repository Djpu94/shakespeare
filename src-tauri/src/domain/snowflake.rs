//! Asistente del método Snowflake (`snowflake.json`).
//!
//! Pasos: 1) premisa en una frase, 2) resumen en un párrafo de cinco frases
//! (planteamiento, tres desastres, desenlace), 3) personajes (se editan en sus
//! fichas de la biblia), 4) sinopsis extendida (un párrafo por cada frase del
//! paso 2) y 5) lista de escenas, que se puede volcar al binder.

use serde::{Deserialize, Serialize};

use super::bible::clamp_text;
use super::binder::{is_safe_id, new_id};
use super::escaleta::{ActItem, BeatItem, EscaletaState, SequenceItem};
use super::project::{current_format_version, FORMAT_VERSION};

/// Frases del resumen en un párrafo.
pub const PARAGRAPH_SENTENCES: usize = 5;
pub const STEPS: u8 = 5;
const MAX_TITLE_CHARS: usize = 120;
const MAX_SCENES: usize = 500;

/// Nombre de cada frase del párrafo (y del beat que genera en la escaleta).
pub const SENTENCE_TITLES: [&str; PARAGRAPH_SENTENCES] = [
    "Planteamiento",
    "Primer desastre",
    "Segundo desastre",
    "Tercer desastre",
    "Desenlace",
];

/// Acto (0, 1, 2) de cada frase: el primer desastre cierra el acto I y el
/// tercero, el II.
pub const ACT_OF_SENTENCE: [usize; PARAGRAPH_SENTENCES] = [0, 0, 1, 1, 2];
const ACT_TITLES: [&str; 3] = ["Acto I", "Acto II", "Acto III"];
pub const OUTLINE_SEQUENCE_TITLE: &str = "Snowflake";

/// Escena de la lista del paso 5.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnowflakeScene {
    pub id: String,
    pub title: String,
    pub summary: String,
    /// Frase del párrafo (0–4) que desarrolla.
    pub sentence: Option<u8>,
    /// Personaje (nodo del binder) con el punto de vista.
    pub character_id: Option<String>,
    pub plot_line_id: Option<String>,
    /// Nodo del binder generado a partir de esta escena. Lo decide el backend.
    pub node_id: Option<String>,
    /// Sinopsis escrita en el nodo en la última generación: si el nodo la
    /// conserva, regenerar la actualiza; si se cambió en el binder, se respeta.
    pub synced_summary: String,
}

/// Lo que generó «Crear escaleta y trama principal», para actualizarlo (no
/// duplicarlo) al volver a generar.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnowflakeOutline {
    /// Secuencia «Snowflake» de cada acto.
    pub sequence_ids: Vec<String>,
    pub plot_line_id: Option<String>,
}

/// Contenido de `snowflake.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SnowflakeState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    /// Último paso visitado (1–5).
    pub step: u8,
    /// Paso 1: la novela en una frase.
    pub premise: String,
    /// Paso 2: cinco frases.
    pub paragraph: Vec<String>,
    /// Paso 4: un párrafo por cada frase del paso 2.
    pub expanded: Vec<String>,
    /// Paso 5.
    pub scenes: Vec<SnowflakeScene>,
    pub outline: SnowflakeOutline,
}

impl Default for SnowflakeState {
    fn default() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            step: 1,
            premise: String::new(),
            paragraph: vec![String::new(); PARAGRAPH_SENTENCES],
            expanded: vec![String::new(); PARAGRAPH_SENTENCES],
            scenes: Vec::new(),
            outline: SnowflakeOutline::default(),
        }
    }
}

fn fixed_len(mut texts: Vec<String>) -> Vec<String> {
    texts.resize(PARAGRAPH_SENTENCES, String::new());
    texts.into_iter().map(clamp_text).collect()
}

impl SnowflakeState {
    /// Lo que envía el editor, sobre lo que hay en disco: los campos de texto
    /// vienen del editor; lo generado (`node_id`, `outline`...) lo conserva el
    /// backend, para que un guardado con datos viejos no rompa los vínculos.
    pub fn merge_edit(self, edit: SnowflakeState) -> SnowflakeState {
        let previous = self;
        let mut seen = std::collections::HashSet::new();
        let scenes = edit
            .scenes
            .into_iter()
            .take(MAX_SCENES)
            .map(|scene| {
                let id = if is_safe_id(&scene.id) {
                    scene.id
                } else {
                    new_id()
                };
                let generated = previous.scenes.iter().find(|s| s.id == id);
                SnowflakeScene {
                    title: scene.title.trim().chars().take(MAX_TITLE_CHARS).collect(),
                    summary: clamp_text(scene.summary),
                    sentence: scene
                        .sentence
                        .filter(|s| usize::from(*s) < PARAGRAPH_SENTENCES),
                    node_id: generated.and_then(|g| g.node_id.clone()),
                    synced_summary: generated
                        .map(|g| g.synced_summary.clone())
                        .unwrap_or_default(),
                    id,
                    ..scene
                }
            })
            .filter(|scene| seen.insert(scene.id.clone()))
            .collect();
        SnowflakeState {
            format_version: FORMAT_VERSION,
            step: edit.step.clamp(1, STEPS),
            premise: clamp_text(edit.premise),
            paragraph: fixed_len(edit.paragraph),
            expanded: fixed_len(edit.expanded),
            scenes,
            outline: previous.outline,
        }
    }

    /// Normaliza un archivo leído de disco (editado a mano, versión antigua).
    pub fn normalized(self) -> SnowflakeState {
        self.clone().merge_edit(self)
    }

    /// Texto del beat de la frase `i`: el párrafo ampliado si lo hay; si no, la frase.
    fn beat_text(&self, i: usize) -> String {
        let expanded = self.expanded.get(i).map_or("", |s| s.trim());
        if expanded.is_empty() {
            self.paragraph.get(i).map_or("", |s| s.trim()).to_string()
        } else {
            expanded.to_string()
        }
    }

    /// Vuelca el párrafo (y las escenas generadas) a la escaleta: una secuencia
    /// «Snowflake» en cada uno de los tres primeros actos, con un beat por frase.
    /// Regenerar sustituye esos beats (conservando sus ids) y no toca nada más.
    /// Devuelve el número de beats.
    pub fn apply_to_escaleta(&mut self, escaleta: &mut EscaletaState) -> usize {
        escaleta.acts.sort_by_key(|a| a.order);
        while escaleta.acts.len() < ACT_TITLES.len() {
            let order = u32::try_from(escaleta.acts.len()).unwrap_or(u32::MAX);
            escaleta.acts.push(ActItem {
                id: new_id(),
                title: ACT_TITLES[escaleta.acts.len()].to_string(),
                order,
                ..ActItem::default()
            });
        }

        let mut sequence_ids = Vec::with_capacity(ACT_TITLES.len());
        let mut beats = 0;
        for act_index in 0..ACT_TITLES.len() {
            let wanted = self.outline.sequence_ids.get(act_index).cloned();
            // La secuencia generada, esté donde esté; si se borró, una nueva.
            let found = wanted.as_deref().and_then(|id| {
                escaleta.acts.iter().enumerate().find_map(|(a, act)| {
                    act.sequences
                        .iter()
                        .position(|s| s.id == id)
                        .map(|s| (a, s))
                })
            });
            let (a, s) = match found {
                Some(at) => at,
                None => {
                    let act = &mut escaleta.acts[act_index];
                    let order = act.sequences.iter().map(|s| s.order + 1).max().unwrap_or(0);
                    act.sequences.push(SequenceItem {
                        id: new_id(),
                        title: OUTLINE_SEQUENCE_TITLE.to_string(),
                        order,
                        ..SequenceItem::default()
                    });
                    (act_index, act.sequences.len() - 1)
                }
            };
            let sequence = &mut escaleta.acts[a].sequences[s];
            // Lo editado a mano en cada beat (objetivo, conflicto, punto de vista...)
            // se conserva; solo se regeneran título, texto y escenas.
            let old = std::mem::take(&mut sequence.beats);
            sequence.beats = (0..PARAGRAPH_SENTENCES)
                .filter(|i| ACT_OF_SENTENCE[*i] == act_index)
                .zip(0u32..)
                .map(|(sentence, order)| {
                    let previous = old
                        .get(order as usize)
                        .cloned()
                        .unwrap_or_else(|| BeatItem {
                            id: new_id(),
                            ..BeatItem::default()
                        });
                    BeatItem {
                        title: SENTENCE_TITLES[sentence].to_string(),
                        description: self.beat_text(sentence),
                        order,
                        linked_node_ids: self
                            .scenes
                            .iter()
                            .filter(|sc| sc.sentence == u8::try_from(sentence).ok())
                            .filter_map(|sc| sc.node_id.clone())
                            .collect(),
                        ..previous
                    }
                })
                .collect();
            beats += sequence.beats.len();
            sequence_ids.push(sequence.id.clone());
        }
        self.outline.sequence_ids = sequence_ids;
        beats
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(id: &str, sentence: Option<u8>, node: Option<&str>) -> SnowflakeScene {
        SnowflakeScene {
            id: id.into(),
            title: format!("Escena {id}"),
            sentence,
            node_id: node.map(String::from),
            ..SnowflakeScene::default()
        }
    }

    #[test]
    fn edits_keep_generated_links() {
        let disk = SnowflakeState {
            scenes: vec![SnowflakeScene {
                synced_summary: "antes".into(),
                ..scene("a", Some(0), Some("n1"))
            }],
            outline: SnowflakeOutline {
                plot_line_id: Some("t".into()),
                ..SnowflakeOutline::default()
            },
            ..SnowflakeState::default()
        };

        let edit = SnowflakeState {
            step: 9,
            premise: "Una frase".into(),
            paragraph: vec!["uno".into()],
            scenes: vec![
                // El editor no puede cambiar el vínculo con el binder.
                SnowflakeScene {
                    node_id: Some("otro".into()),
                    sentence: Some(7),
                    ..scene("a", Some(0), None)
                },
                scene("../x", None, None),
                scene("a", None, None),
            ],
            outline: SnowflakeOutline::default(),
            ..SnowflakeState::default()
        };
        let merged = disk.merge_edit(edit);
        assert_eq!(merged.step, STEPS);
        assert_eq!(merged.paragraph.len(), PARAGRAPH_SENTENCES);
        assert_eq!(merged.scenes.len(), 2);
        assert_eq!(merged.scenes[0].node_id.as_deref(), Some("n1"));
        assert_eq!(merged.scenes[0].synced_summary, "antes");
        assert_eq!(merged.scenes[0].sentence, None);
        assert_ne!(merged.scenes[1].id, "../x");
        assert_eq!(merged.outline.plot_line_id.as_deref(), Some("t"));
    }

    #[test]
    fn outline_creates_three_acts_and_updates_in_place() {
        let mut state = SnowflakeState {
            paragraph: vec![
                "Ana llega".into(),
                "Pierde el barco".into(),
                "La traicionan".into(),
                "Cae la ciudad".into(),
                "Vuelve a casa".into(),
            ],
            scenes: vec![scene("a", Some(1), Some("n1")), scene("b", Some(1), None)],
            ..SnowflakeState::default()
        };
        state.expanded[4] = "Vuelve a casa, cambiada.".into();
        let mut escaleta = EscaletaState::empty();
        assert_eq!(state.apply_to_escaleta(&mut escaleta), PARAGRAPH_SENTENCES);
        assert_eq!(escaleta.acts.len(), 3);
        let act1 = &escaleta.acts[0].sequences[0];
        assert_eq!(act1.title, OUTLINE_SEQUENCE_TITLE);
        assert_eq!(act1.beats[1].title, "Primer desastre");
        assert_eq!(act1.beats[1].linked_node_ids, vec!["n1".to_string()]);
        assert_eq!(
            escaleta.acts[2].sequences[0].beats[0].description,
            "Vuelve a casa, cambiada."
        );

        // Regenerar no duplica (mismas secuencias, mismos beats) ni borra lo editado.
        let beat_id = act1.beats[0].id.clone();
        escaleta.acts[0].sequences[0].beats[0].goal = "Mostrar la rutina".into();
        state.paragraph[0] = "Ana desembarca".into();
        state.apply_to_escaleta(&mut escaleta);
        assert_eq!(escaleta.acts[0].sequences.len(), 1);
        assert_eq!(escaleta.acts[0].sequences[0].beats[0].id, beat_id);
        assert_eq!(
            escaleta.acts[0].sequences[0].beats[0].description,
            "Ana desembarca"
        );
        assert_eq!(
            escaleta.acts[0].sequences[0].beats[0].goal,
            "Mostrar la rutina"
        );
    }

    #[test]
    fn missing_file_fields_default() {
        let state: SnowflakeState = serde_json::from_str(r#"{"premise":"p"}"#).unwrap();
        let state = state.normalized();
        assert_eq!(state.premise, "p");
        assert_eq!(state.paragraph.len(), PARAGRAPH_SENTENCES);
        assert_eq!(state.step, 1);
    }
}
