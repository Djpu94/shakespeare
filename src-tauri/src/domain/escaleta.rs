//! Escaleta (`escaleta/acts.json`): actos > secuencias > beats. Cada beat
//! enlaza escenas del binder por id (`linked_node_ids`).
//!
//! Las referencias a escenas, personajes o lugares que dejan de existir NO se
//! borran al leer: se conservan para que la interfaz las marque como huérfanas
//! (una escena en la papelera vuelve a estar enlazada si se restaura) y se
//! limpian solo a petición (`clean_orphans`).

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::bible::clamp_text;
use super::binder::{is_safe_id, new_id};
use super::error::DomainError;
use super::project::{current_format_version, FORMAT_VERSION};

const MAX_TITLE_CHARS: usize = 160;
const MAX_TAG_CHARS: usize = 60;
const MAX_ITEMS: usize = 2_000;
const MAX_ESTIMATED_WORDS: u32 = 1_000_000;

/// Plantilla estructural con la que se creó (o se recreó) la escaleta.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EscaletaTemplate {
    ThreeAct,
    SaveTheCat,
    HerosJourney,
    #[default]
    Custom,
}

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
    /// Tipo de beat (p. ej. «Catalyst», «Midpoint»).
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
    /// Lugar (ficha de mundo, nodo del binder).
    #[serde(default)]
    pub location_id: Option<String>,
    /// Tiempo narrativo («Día 3, noche», «Diez años antes»…).
    #[serde(default)]
    pub story_time: String,
    /// Extensión prevista; los minutos se derivan (lectura a 250 palabras/min).
    #[serde(default)]
    pub estimated_words: Option<u32>,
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
    /// Parte de la novela que debería ocupar (0–100). Sin fijar: se reparte lo
    /// que dejan los demás actos.
    #[serde(default)]
    pub target_share_percent: Option<u32>,
    #[serde(default)]
    pub sequences: Vec<SequenceItem>,
}

/// Contenido de `escaleta/acts.json`. Se guarda anidado (actos > secuencias >
/// beats) porque así se lee y edita a mano con facilidad.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EscaletaState {
    #[serde(default = "current_format_version")]
    pub format_version: u32,
    #[serde(default)]
    pub template: EscaletaTemplate,
    #[serde(default)]
    pub acts: Vec<ActItem>,
}

/// Nivel de la jerarquía.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EscaletaKind {
    Act,
    Sequence,
    Beat,
}

/// Campos editables de un elemento (el editor manda el elemento entero, sin
/// sus hijos: no hace falta distinguir «no tocar» de «vaciar»).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum EscaletaUpdate {
    #[serde(rename_all = "camelCase")]
    Act {
        id: String,
        title: String,
        #[serde(default)]
        description: String,
        #[serde(default)]
        target_share_percent: Option<u32>,
    },
    #[serde(rename_all = "camelCase")]
    Sequence {
        id: String,
        title: String,
        #[serde(default)]
        description: String,
    },
    #[serde(rename_all = "camelCase")]
    Beat {
        id: String,
        title: String,
        #[serde(default)]
        description: String,
        #[serde(default)]
        tag: String,
        #[serde(default)]
        goal: String,
        #[serde(default)]
        conflict: String,
        #[serde(default)]
        outcome: String,
        #[serde(default)]
        pov_character_id: Option<String>,
        #[serde(default)]
        location_id: Option<String>,
        #[serde(default)]
        story_time: String,
        #[serde(default)]
        estimated_words: Option<u32>,
    },
}

/// Qué existe en el proyecto (para validar referencias nuevas).
pub struct References<'a> {
    pub is_scene: &'a dyn Fn(&str) -> bool,
    pub is_character: &'a dyn Fn(&str) -> bool,
    pub is_location: &'a dyn Fn(&str) -> bool,
}

fn title_of(text: String) -> String {
    text.trim().chars().take(MAX_TITLE_CHARS).collect()
}

fn not_found(kind: EscaletaKind, id: &str) -> DomainError {
    let what = match kind {
        EscaletaKind::Act => "el acto",
        EscaletaKind::Sequence => "la secuencia",
        EscaletaKind::Beat => "el beat",
    };
    DomainError::ItemNotFound(format!("{what} {id}"))
}

fn renumber<T>(items: &mut [T], order: impl Fn(&mut T) -> &mut u32) {
    for (position, item) in (0u32..).zip(items.iter_mut()) {
        *order(item) = position;
    }
}

impl EscaletaState {
    pub fn empty() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            template: EscaletaTemplate::Custom,
            acts: Vec::new(),
        }
    }

    /// Escaleta de un proyecto nuevo: los tres actos con sus beats clásicos.
    pub fn three_act_template() -> Self {
        Self {
            format_version: FORMAT_VERSION,
            template: EscaletaTemplate::ThreeAct,
            acts: template_acts(EscaletaTemplate::ThreeAct, None),
        }
    }

    pub fn beats(&self) -> impl Iterator<Item = &BeatItem> {
        self.acts
            .iter()
            .flat_map(|a| a.sequences.iter())
            .flat_map(|s| s.beats.iter())
    }

    fn beats_mut(&mut self) -> impl Iterator<Item = &mut BeatItem> {
        self.acts
            .iter_mut()
            .flat_map(|a| a.sequences.iter_mut())
            .flat_map(|s| s.beats.iter_mut())
    }

    pub fn beat(&self, id: &str) -> Result<&BeatItem, DomainError> {
        self.beats()
            .find(|b| b.id == id)
            .ok_or_else(|| not_found(EscaletaKind::Beat, id))
    }

    fn beat_mut(&mut self, id: &str) -> Result<&mut BeatItem, DomainError> {
        self.beats_mut()
            .find(|b| b.id == id)
            .ok_or_else(|| not_found(EscaletaKind::Beat, id))
    }

    fn act_mut(&mut self, id: &str) -> Result<&mut ActItem, DomainError> {
        self.acts
            .iter_mut()
            .find(|a| a.id == id)
            .ok_or_else(|| not_found(EscaletaKind::Act, id))
    }

    fn sequence_mut(&mut self, id: &str) -> Result<&mut SequenceItem, DomainError> {
        self.acts
            .iter_mut()
            .flat_map(|a| a.sequences.iter_mut())
            .find(|s| s.id == id)
            .ok_or_else(|| not_found(EscaletaKind::Sequence, id))
    }

    /// Sustituye la estructura por la de una plantilla. `target_words` (el
    /// objetivo del manuscrito) reparte las palabras estimadas entre los beats.
    pub fn apply_template(&mut self, template: EscaletaTemplate, target_words: Option<u32>) {
        self.template = template;
        self.acts = template_acts(template, target_words);
    }

    /// Crea un elemento vacío dentro de `parent_id` (acto para una secuencia,
    /// secuencia para un beat; nada para un acto). Devuelve su id.
    pub fn create(
        &mut self,
        kind: EscaletaKind,
        parent_id: Option<&str>,
        position: Option<usize>,
        title: &str,
    ) -> Result<String, DomainError> {
        let id = new_id();
        let title = title_of(title.to_string());
        let insert = |len: usize| position.unwrap_or(len).min(len);
        match kind {
            EscaletaKind::Act => {
                let at = insert(self.acts.len());
                self.acts.insert(
                    at,
                    ActItem {
                        id: id.clone(),
                        title,
                        ..ActItem::default()
                    },
                );
                renumber(&mut self.acts, |a| &mut a.order);
            }
            EscaletaKind::Sequence => {
                let parent = parent_id.ok_or_else(|| not_found(EscaletaKind::Act, ""))?;
                let act = self.act_mut(parent)?;
                let at = insert(act.sequences.len());
                act.sequences.insert(
                    at,
                    SequenceItem {
                        id: id.clone(),
                        title,
                        ..SequenceItem::default()
                    },
                );
                renumber(&mut act.sequences, |s| &mut s.order);
            }
            EscaletaKind::Beat => {
                let parent = parent_id.ok_or_else(|| not_found(EscaletaKind::Sequence, ""))?;
                let sequence = self.sequence_mut(parent)?;
                let at = insert(sequence.beats.len());
                sequence.beats.insert(
                    at,
                    BeatItem {
                        id: id.clone(),
                        title,
                        ..BeatItem::default()
                    },
                );
                renumber(&mut sequence.beats, |b| &mut b.order);
            }
        }
        Ok(id)
    }

    /// Aplica los campos editados. Una referencia (punto de vista, lugar) solo
    /// se acepta si existe o si ya estaba (huérfana que el editor reenvía).
    pub fn update(&mut self, update: EscaletaUpdate, refs: &References) -> Result<(), DomainError> {
        match update {
            EscaletaUpdate::Act {
                id,
                title,
                description,
                target_share_percent,
            } => {
                let act = self.act_mut(&id)?;
                act.title = title_of(title);
                act.description = clamp_text(description);
                act.target_share_percent = target_share_percent.map(|p| p.min(100));
            }
            EscaletaUpdate::Sequence {
                id,
                title,
                description,
            } => {
                let sequence = self.sequence_mut(&id)?;
                sequence.title = title_of(title);
                sequence.description = clamp_text(description);
            }
            EscaletaUpdate::Beat {
                id,
                title,
                description,
                tag,
                goal,
                conflict,
                outcome,
                pov_character_id,
                location_id,
                story_time,
                estimated_words,
            } => {
                let beat = self.beat_mut(&id)?;
                let keep = |new: Option<String>,
                            old: &Option<String>,
                            valid: &dyn Fn(&str) -> bool,
                            what: &str| {
                    match new {
                        Some(id) if valid(&id) || old.as_deref() == Some(id.as_str()) => {
                            Ok(Some(id))
                        }
                        Some(id) => {
                            Err(DomainError::InvalidReference(format!("{id} no es {what}")))
                        }
                        None => Ok(None),
                    }
                };
                let pov = keep(
                    pov_character_id,
                    &beat.pov_character_id,
                    refs.is_character,
                    "un personaje",
                )?;
                let location = keep(location_id, &beat.location_id, refs.is_location, "un lugar")?;
                beat.title = title_of(title);
                beat.description = clamp_text(description);
                beat.tag = tag.trim().chars().take(MAX_TAG_CHARS).collect();
                beat.goal = clamp_text(goal);
                beat.conflict = clamp_text(conflict);
                beat.outcome = clamp_text(outcome);
                beat.pov_character_id = pov;
                beat.location_id = location;
                beat.story_time = title_of(story_time);
                beat.estimated_words = estimated_words
                    .filter(|w| *w > 0)
                    .map(|w| w.min(MAX_ESTIMATED_WORDS));
            }
        }
        Ok(())
    }

    /// Borra el elemento (con sus hijos).
    pub fn delete(&mut self, kind: EscaletaKind, id: &str) -> Result<(), DomainError> {
        let removed = match kind {
            EscaletaKind::Act => {
                let before = self.acts.len();
                self.acts.retain(|a| a.id != id);
                renumber(&mut self.acts, |a| &mut a.order);
                before != self.acts.len()
            }
            EscaletaKind::Sequence => self.acts.iter_mut().any(|act| {
                let before = act.sequences.len();
                act.sequences.retain(|s| s.id != id);
                renumber(&mut act.sequences, |s| &mut s.order);
                before != act.sequences.len()
            }),
            EscaletaKind::Beat => self
                .acts
                .iter_mut()
                .flat_map(|a| a.sequences.iter_mut())
                .any(|sequence| {
                    let before = sequence.beats.len();
                    sequence.beats.retain(|b| b.id != id);
                    renumber(&mut sequence.beats, |b| &mut b.order);
                    before != sequence.beats.len()
                }),
        };
        if removed {
            Ok(())
        } else {
            Err(not_found(kind, id))
        }
    }

    /// Mueve el elemento a `position` dentro de `parent_id` (otro acto para una
    /// secuencia, otra secuencia para un beat; los actos no tienen padre).
    pub fn move_item(
        &mut self,
        kind: EscaletaKind,
        id: &str,
        parent_id: Option<&str>,
        position: usize,
    ) -> Result<(), DomainError> {
        match kind {
            EscaletaKind::Act => {
                let from = self
                    .acts
                    .iter()
                    .position(|a| a.id == id)
                    .ok_or_else(|| not_found(kind, id))?;
                let act = self.acts.remove(from);
                let at = position.min(self.acts.len());
                self.acts.insert(at, act);
                renumber(&mut self.acts, |a| &mut a.order);
            }
            EscaletaKind::Sequence => {
                let target = parent_id.ok_or_else(|| not_found(EscaletaKind::Act, ""))?;
                self.act_mut(target)?;
                let mut taken = None;
                for act in &mut self.acts {
                    if let Some(i) = act.sequences.iter().position(|s| s.id == id) {
                        taken = Some(act.sequences.remove(i));
                        renumber(&mut act.sequences, |s| &mut s.order);
                    }
                }
                let sequence = taken.ok_or_else(|| not_found(kind, id))?;
                let act = self.act_mut(target)?;
                let at = position.min(act.sequences.len());
                act.sequences.insert(at, sequence);
                renumber(&mut act.sequences, |s| &mut s.order);
            }
            EscaletaKind::Beat => {
                let target = parent_id.ok_or_else(|| not_found(EscaletaKind::Sequence, ""))?;
                self.sequence_mut(target)?;
                let mut taken = None;
                for sequence in self.acts.iter_mut().flat_map(|a| a.sequences.iter_mut()) {
                    if let Some(i) = sequence.beats.iter().position(|b| b.id == id) {
                        taken = Some(sequence.beats.remove(i));
                        renumber(&mut sequence.beats, |b| &mut b.order);
                    }
                }
                let beat = taken.ok_or_else(|| not_found(kind, id))?;
                let sequence = self.sequence_mut(target)?;
                let at = position.min(sequence.beats.len());
                sequence.beats.insert(at, beat);
                renumber(&mut sequence.beats, |b| &mut b.order);
            }
        }
        Ok(())
    }

    /// Enlaza (o desenlaza) una escena con el beat. Devuelve si cambió algo.
    pub fn link(
        &mut self,
        beat_id: &str,
        node_id: &str,
        linked: bool,
    ) -> Result<bool, DomainError> {
        let beat = self.beat_mut(beat_id)?;
        let present = beat.linked_node_ids.iter().any(|id| id == node_id);
        match (present, linked) {
            (false, true) => beat.linked_node_ids.push(node_id.to_string()),
            (true, false) => beat.linked_node_ids.retain(|id| id != node_id),
            _ => return Ok(false),
        }
        Ok(true)
    }

    /// Quita las referencias huérfanas (escenas, personajes o lugares que ya no
    /// existen). Devuelve cuántas quitó.
    pub fn clean_orphans(&mut self, refs: &References) -> usize {
        let mut removed = 0;
        for beat in self.beats_mut() {
            let before = beat.linked_node_ids.len();
            beat.linked_node_ids.retain(|id| (refs.is_scene)(id));
            removed += before - beat.linked_node_ids.len();
            if beat
                .pov_character_id
                .as_deref()
                .is_some_and(|id| !(refs.is_character)(id))
            {
                beat.pov_character_id = None;
                removed += 1;
            }
            if beat
                .location_id
                .as_deref()
                .is_some_and(|id| !(refs.is_location)(id))
            {
                beat.location_id = None;
                removed += 1;
            }
        }
        removed
    }

    /// Normaliza lo leído de disco (editable a mano): ids seguros y únicos (o
    /// nuevos), orden según la posición, textos acotados y escenas sin repetir.
    /// Las referencias rotas se conservan (ver el comentario del módulo).
    pub fn normalized(self) -> EscaletaState {
        let mut seen = HashSet::new();
        let mut fresh_id = |id: String| {
            if is_safe_id(&id) && seen.insert(id.clone()) {
                id
            } else {
                new_id()
            }
        };
        let acts = self
            .acts
            .into_iter()
            .take(MAX_ITEMS)
            .zip(0u32..)
            .map(|(act, order)| ActItem {
                id: fresh_id(act.id),
                title: title_of(act.title),
                description: clamp_text(act.description),
                order,
                target_share_percent: act.target_share_percent.map(|p| p.min(100)),
                sequences: act
                    .sequences
                    .into_iter()
                    .take(MAX_ITEMS)
                    .zip(0u32..)
                    .map(|(sequence, order)| SequenceItem {
                        id: fresh_id(sequence.id),
                        title: title_of(sequence.title),
                        description: clamp_text(sequence.description),
                        order,
                        beats: sequence
                            .beats
                            .into_iter()
                            .take(MAX_ITEMS)
                            .zip(0u32..)
                            .map(|(beat, order)| {
                                let mut linked = HashSet::new();
                                BeatItem {
                                    id: fresh_id(beat.id),
                                    title: title_of(beat.title),
                                    description: clamp_text(beat.description),
                                    order,
                                    linked_node_ids: beat
                                        .linked_node_ids
                                        .into_iter()
                                        .filter(|id| is_safe_id(id) && linked.insert(id.clone()))
                                        .collect(),
                                    tag: beat.tag.trim().chars().take(MAX_TAG_CHARS).collect(),
                                    goal: clamp_text(beat.goal),
                                    conflict: clamp_text(beat.conflict),
                                    outcome: clamp_text(beat.outcome),
                                    pov_character_id: beat
                                        .pov_character_id
                                        .filter(|id| is_safe_id(id)),
                                    location_id: beat.location_id.filter(|id| is_safe_id(id)),
                                    story_time: title_of(beat.story_time),
                                    estimated_words: beat
                                        .estimated_words
                                        .filter(|w| *w > 0)
                                        .map(|w| w.min(MAX_ESTIMATED_WORDS)),
                                }
                            })
                            .collect(),
                    })
                    .collect(),
            })
            .collect();
        EscaletaState {
            format_version: FORMAT_VERSION,
            template: self.template,
            acts,
        }
    }
}

// ---------------------------------------------------------------------------
// Plantillas
// ---------------------------------------------------------------------------

/// (etiqueta, título, qué ocurre)
type BeatSeed = (&'static str, &'static str, &'static str);
/// (título, descripción, beats)
type SequenceSeed = (&'static str, &'static str, &'static [BeatSeed]);
/// (título, descripción, % de la novela, secuencias)
type ActSeed = (&'static str, &'static str, u32, &'static [SequenceSeed]);

const THREE_ACT: &[ActSeed] = &[
    (
        "Planteamiento",
        "Presenta el mundo, al protagonista y lo que está en juego.",
        25,
        &[(
            "El mundo del protagonista",
            "La normalidad que la historia va a romper.",
            &[
                (
                    "Hook",
                    "Gancho",
                    "Una imagen o situación que atrapa desde la primera página.",
                ),
                (
                    "Inciting Incident",
                    "Incidente incitador",
                    "El suceso que pone la historia en marcha.",
                ),
                (
                    "Plot Point 1",
                    "Primer punto de giro",
                    "El protagonista se compromete y no hay vuelta atrás.",
                ),
            ],
        )],
    ),
    (
        "Confrontación",
        "El protagonista persigue su objetivo y todo se complica.",
        50,
        &[
            (
                "Complicaciones",
                "Obstáculos crecientes hasta el punto medio.",
                &[
                    (
                        "Pinch Point 1",
                        "Primera presión",
                        "El antagonista muestra su fuerza.",
                    ),
                    (
                        "Midpoint",
                        "Punto medio",
                        "Una revelación cambia el sentido de la lucha.",
                    ),
                ],
            ),
            (
                "Hacia la crisis",
                "Todo se vuelve en contra del protagonista.",
                &[
                    (
                        "Pinch Point 2",
                        "Segunda presión",
                        "La amenaza aprieta más que nunca.",
                    ),
                    (
                        "Plot Point 2",
                        "Segundo punto de giro",
                        "El golpe que deja al protagonista sin salida aparente.",
                    ),
                ],
            ),
        ],
    ),
    (
        "Resolución",
        "El clímax y sus consecuencias.",
        25,
        &[(
            "Desenlace",
            "La confrontación final y el nuevo equilibrio.",
            &[
                ("Climax", "Clímax", "El enfrentamiento decisivo."),
                (
                    "Resolution",
                    "Resolución",
                    "Cómo queda el mundo (y el protagonista) después.",
                ),
            ],
        )],
    ),
];

const SAVE_THE_CAT: &[ActSeed] = &[
    (
        "Planteamiento",
        "",
        25,
        &[(
            "El mundo ordinario",
            "La vida del protagonista antes de que todo cambie.",
            &[
                (
                    "Opening Image",
                    "Imagen inicial",
                    "Una instantánea del protagonista y su mundo antes del viaje.",
                ),
                (
                    "Theme Stated",
                    "Tema expuesto",
                    "Alguien plantea la pregunta o lección que la historia responderá.",
                ),
                (
                    "Set-Up",
                    "Planteamiento",
                    "Lo que le falta al protagonista y lo que está en juego.",
                ),
                ("Catalyst", "Catalizador", "El suceso que rompe la rutina."),
                ("Debate", "Debate", "Dudas: ¿debe aceptar el reto?"),
            ],
        )],
    ),
    (
        "Confrontación",
        "",
        50,
        &[
            (
                "El nuevo mundo",
                "El protagonista entra en un territorio desconocido.",
                &[
                    (
                        "Break into Two",
                        "Paso al segundo acto",
                        "Decide actuar y deja atrás su mundo.",
                    ),
                    ("B Story", "Historia B", "Una relación que encarna el tema."),
                    (
                        "Fun and Games",
                        "Diversión y juegos",
                        "La promesa de la premisa: el nuevo mundo en acción.",
                    ),
                    (
                        "Midpoint",
                        "Punto medio",
                        "Victoria o derrota aparente; suben las apuestas.",
                    ),
                ],
            ),
            (
                "Las fuerzas se cierran",
                "Todo se vuelve en contra del protagonista.",
                &[
                    (
                        "Bad Guys Close In",
                        "Los malos acechan",
                        "Presión externa y dudas internas.",
                    ),
                    (
                        "All Is Lost",
                        "Todo está perdido",
                        "El punto más bajo; algo (o alguien) muere.",
                    ),
                    (
                        "Dark Night of the Soul",
                        "Noche oscura del alma",
                        "El protagonista toca fondo antes de entender.",
                    ),
                ],
            ),
        ],
    ),
    (
        "Resolución",
        "",
        25,
        &[(
            "La síntesis",
            "Lo aprendido en la historia B resuelve la A.",
            &[
                (
                    "Break into Three",
                    "Paso al tercer acto",
                    "Encuentra la solución.",
                ),
                (
                    "Finale",
                    "Final",
                    "Aplica lo aprendido y se enfrenta al antagonista.",
                ),
                (
                    "Final Image",
                    "Imagen final",
                    "El reflejo de la imagen inicial: cuánto ha cambiado.",
                ),
            ],
        )],
    ),
];

const HEROS_JOURNEY: &[ActSeed] = &[
    (
        "La partida",
        "El héroe deja su mundo.",
        25,
        &[(
            "El mundo ordinario",
            "De dónde parte el héroe.",
            &[
                (
                    "Ordinary World",
                    "El mundo ordinario",
                    "El héroe en su vida cotidiana, con su carencia.",
                ),
                (
                    "Call to Adventure",
                    "La llamada a la aventura",
                    "Un problema o una oportunidad lo interpela.",
                ),
                (
                    "Refusal of the Call",
                    "El rechazo de la llamada",
                    "Miedo o duda: se resiste.",
                ),
                (
                    "Meeting the Mentor",
                    "El encuentro con el mentor",
                    "Alguien le da consejo, valor o un objeto.",
                ),
                (
                    "Crossing the Threshold",
                    "El cruce del primer umbral",
                    "Entra en el mundo especial.",
                ),
            ],
        )],
    ),
    (
        "La iniciación",
        "Pruebas en el mundo especial.",
        50,
        &[(
            "El mundo especial",
            "Aprender las reglas del nuevo mundo.",
            &[
                (
                    "Tests, Allies, Enemies",
                    "Pruebas, aliados y enemigos",
                    "Descubre en quién confiar.",
                ),
                (
                    "Approach",
                    "La aproximación a la caverna",
                    "Se prepara para el gran desafío.",
                ),
                (
                    "Ordeal",
                    "La odisea",
                    "La prueba suprema: se enfrenta a la muerte (real o simbólica).",
                ),
                ("Reward", "La recompensa", "Obtiene lo que buscaba."),
            ],
        )],
    ),
    (
        "El regreso",
        "El héroe vuelve transformado.",
        25,
        &[(
            "La vuelta a casa",
            "Las consecuencias de la aventura.",
            &[
                (
                    "The Road Back",
                    "El camino de regreso",
                    "Hay que volver, y el peligro persigue.",
                ),
                (
                    "Resurrection",
                    "La resurrección",
                    "La prueba final demuestra su cambio.",
                ),
                (
                    "Return with the Elixir",
                    "El regreso con el elixir",
                    "Vuelve con algo que mejora su mundo.",
                ),
            ],
        )],
    ),
];

const CUSTOM: &[ActSeed] = &[("Acto I", "", 100, &[("Secuencia 1", "", &[])])];

fn template_acts(template: EscaletaTemplate, target_words: Option<u32>) -> Vec<ActItem> {
    let seeds = match template {
        EscaletaTemplate::ThreeAct => THREE_ACT,
        EscaletaTemplate::SaveTheCat => SAVE_THE_CAT,
        EscaletaTemplate::HerosJourney => HEROS_JOURNEY,
        EscaletaTemplate::Custom => CUSTOM,
    };
    (0u32..)
        .zip(seeds)
        .map(|(order, (title, description, share, sequences))| {
            let beats_in_act: usize = sequences.iter().map(|(_, _, b)| b.len()).sum();
            // Palabras previstas por beat: su parte del acto en el objetivo.
            let per_beat = target_words.filter(|_| beats_in_act > 0).map(|t| {
                let act_words = u64::from(t) * u64::from(*share) / 100;
                u32::try_from(act_words / beats_in_act as u64).unwrap_or(u32::MAX)
            });
            ActItem {
                id: new_id(),
                title: (*title).to_string(),
                description: (*description).to_string(),
                order,
                target_share_percent: Some(*share),
                sequences: (0u32..)
                    .zip(sequences.iter())
                    .map(|(order, (title, description, beats))| SequenceItem {
                        id: new_id(),
                        title: (*title).to_string(),
                        description: (*description).to_string(),
                        order,
                        beats: (0u32..)
                            .zip(beats.iter())
                            .map(|(order, (tag, title, description))| BeatItem {
                                id: new_id(),
                                title: (*title).to_string(),
                                description: (*description).to_string(),
                                order,
                                tag: (*tag).to_string(),
                                estimated_words: per_beat.filter(|w| *w > 0),
                                ..BeatItem::default()
                            })
                            .collect(),
                    })
                    .collect(),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refs() -> References<'static> {
        References {
            is_scene: &|id| id.starts_with('e'),
            is_character: &|id| id == "ana",
            is_location: &|id| id == "faro",
        }
    }

    fn count(state: &EscaletaState) -> usize {
        state.beats().count()
    }

    #[test]
    fn templates_have_their_beats_and_shares() {
        let mut state = EscaletaState::empty();
        state.apply_template(EscaletaTemplate::SaveTheCat, Some(60_000));
        assert_eq!(count(&state), 15);
        assert_eq!(state.template, EscaletaTemplate::SaveTheCat);
        let shares: Vec<_> = state.acts.iter().map(|a| a.target_share_percent).collect();
        assert_eq!(shares, vec![Some(25), Some(50), Some(25)]);
        // Acto I: 15 000 palabras entre 5 beats.
        assert_eq!(
            state.acts[0].sequences[0].beats[0].estimated_words,
            Some(3_000)
        );
        state.apply_template(EscaletaTemplate::HerosJourney, None);
        assert_eq!(count(&state), 12);
        assert_eq!(state.acts[0].sequences[0].beats[0].estimated_words, None);
        state.apply_template(EscaletaTemplate::Custom, None);
        assert_eq!((state.acts.len(), count(&state)), (1, 0));
        assert_eq!(count(&EscaletaState::three_act_template()), 9);
    }

    #[test]
    fn create_update_move_and_delete() {
        let mut state = EscaletaState::empty();
        let act = state
            .create(EscaletaKind::Act, None, None, " Acto I ")
            .unwrap();
        let s1 = state
            .create(EscaletaKind::Sequence, Some(&act), None, "S1")
            .unwrap();
        let s2 = state
            .create(EscaletaKind::Sequence, Some(&act), None, "S2")
            .unwrap();
        let b1 = state
            .create(EscaletaKind::Beat, Some(&s1), None, "B1")
            .unwrap();
        let b2 = state
            .create(EscaletaKind::Beat, Some(&s1), Some(0), "B2")
            .unwrap();
        assert_eq!(state.acts[0].title, "Acto I");
        let beats: Vec<_> = state.acts[0].sequences[0]
            .beats
            .iter()
            .map(|b| (&b.title, b.order))
            .collect();
        assert_eq!(beats, vec![(&"B2".to_string(), 0), (&"B1".to_string(), 1)]);
        assert!(state
            .create(EscaletaKind::Beat, Some(&act), None, "x")
            .is_err());

        let update = |pov: &str| EscaletaUpdate::Beat {
            id: b1.clone(),
            title: "Imagen inicial".into(),
            description: String::new(),
            tag: "Opening Image".into(),
            goal: "Mostrar la rutina".into(),
            conflict: String::new(),
            outcome: String::new(),
            pov_character_id: Some(pov.into()),
            location_id: Some("faro".into()),
            story_time: "Día 1".into(),
            estimated_words: Some(0),
        };
        state.update(update("ana"), &refs()).unwrap();
        let beat = state.beat(&b1).unwrap();
        assert_eq!(
            (beat.goal.as_str(), beat.estimated_words),
            ("Mostrar la rutina", None)
        );
        assert!(
            state.update(update("e1"), &refs()).is_err(),
            "e1 no es un personaje"
        );

        // Un beat a otra secuencia; la secuencia a otro sitio; luego se borra.
        state
            .move_item(EscaletaKind::Beat, &b1, Some(&s2), 0)
            .unwrap();
        assert_eq!(state.acts[0].sequences[1].beats[0].id, b1);
        assert_eq!(state.acts[0].sequences[0].beats[0].order, 0);
        state
            .move_item(EscaletaKind::Sequence, &s2, Some(&act), 0)
            .unwrap();
        assert_eq!(state.acts[0].sequences[0].id, s2);
        state.delete(EscaletaKind::Sequence, &s2).unwrap();
        assert!(state.beat(&b1).is_err());
        assert!(state.delete(EscaletaKind::Beat, &b2).is_ok());
        assert!(state.delete(EscaletaKind::Beat, &b2).is_err());
    }

    #[test]
    fn orphans_are_kept_until_cleaned() {
        let mut state = EscaletaState::empty();
        let act = state.create(EscaletaKind::Act, None, None, "A").unwrap();
        let seq = state
            .create(EscaletaKind::Sequence, Some(&act), None, "S")
            .unwrap();
        let beat = state
            .create(EscaletaKind::Beat, Some(&seq), None, "B")
            .unwrap();
        assert!(state.link(&beat, "e1", true).unwrap());
        assert!(!state.link(&beat, "e1", true).unwrap());
        state.link(&beat, "borrada", true).unwrap();
        state.beat_mut(&beat).unwrap().pov_character_id = Some("muerto".into());

        // Leer de disco no las borra…
        let state = state.normalized();
        assert_eq!(state.beat(&beat).unwrap().linked_node_ids.len(), 2);
        // …y el editor puede reenviar una huérfana que ya estaba.
        let mut state = state;
        let keep = EscaletaUpdate::Beat {
            id: beat.clone(),
            title: "B".into(),
            description: String::new(),
            tag: String::new(),
            goal: String::new(),
            conflict: String::new(),
            outcome: String::new(),
            pov_character_id: Some("muerto".into()),
            location_id: None,
            story_time: String::new(),
            estimated_words: None,
        };
        state.update(keep, &refs()).unwrap();
        assert_eq!(state.clean_orphans(&refs()), 2);
        let cleaned = state.beat(&beat).unwrap();
        assert_eq!(cleaned.linked_node_ids, vec!["e1".to_string()]);
        assert_eq!(cleaned.pov_character_id, None);
    }

    #[test]
    fn old_files_without_new_fields_load() {
        let state: EscaletaState = serde_json::from_str(
            r#"{"acts":[{"id":"a","title":"I","order":0,"sequences":[{"id":"s","title":"S","order":0,"beats":[{"id":"b","title":"B","order":0}]}]}]}"#,
        )
        .unwrap();
        let beat = &state.acts[0].sequences[0].beats[0];
        assert_eq!((beat.goal.as_str(), beat.location_id.as_ref()), ("", None));
        assert_eq!(state.template, EscaletaTemplate::Custom);
        assert_eq!(state.acts[0].target_share_percent, None);
    }

    #[test]
    fn normalizes_ids_and_order() {
        let edit = EscaletaState {
            format_version: FORMAT_VERSION,
            template: EscaletaTemplate::Custom,
            acts: vec![ActItem {
                id: "a".into(),
                title: "  Acto I ".into(),
                order: 7,
                target_share_percent: Some(300),
                sequences: vec![SequenceItem {
                    id: "a".into(), // repetido: id nuevo
                    beats: vec![BeatItem {
                        id: "../x".into(),
                        linked_node_ids: vec!["e1".into(), "e1".into(), "../mal".into()],
                        ..BeatItem::default()
                    }],
                    ..SequenceItem::default()
                }],
                ..ActItem::default()
            }],
        };
        let state = edit.normalized();
        let act = &state.acts[0];
        assert_eq!(
            (act.id.as_str(), act.title.as_str(), act.order),
            ("a", "Acto I", 0)
        );
        assert_eq!(act.target_share_percent, Some(100));
        assert_ne!(act.sequences[0].id, "a");
        let beat = &act.sequences[0].beats[0];
        assert_ne!(beat.id, "../x");
        assert_eq!(beat.linked_node_ids, vec!["e1".to_string()]);
    }
}
