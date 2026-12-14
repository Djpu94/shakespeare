import type { ActItem, BeatItem, EscaletaState, SequenceItem } from "../../types/backend";
import { localId } from "./storyModel";

export type EscaletaTemplate = "threeActs" | "saveTheCat";

export const ESCALETA_TEMPLATES: { value: EscaletaTemplate; label: string }[] = [
  { value: "threeActs", label: "Tres actos" },
  { value: "saveTheCat", label: "Save the Cat (15 beats)" },
];

type BeatSeed = [tag: string, title: string, description: string];

const beat = ([tag, title, description]: BeatSeed): BeatItem => ({
  id: localId(),
  title,
  description,
  order: 0,
  linkedNodeIds: [],
  tag,
  goal: "",
  conflict: "",
  outcome: "",
  povCharacterId: null,
});

const sequence = (title: string, description: string, beats: BeatSeed[]): SequenceItem => ({
  id: localId(),
  title,
  description,
  order: 0,
  beats: beats.map(beat),
});

const act = (title: string, description: string, sequences: SequenceItem[]): ActItem => ({
  id: localId(),
  title,
  description,
  order: 0,
  sequences,
});

/** Estructura inicial de una plantilla (ids nuevos en cada llamada). */
export function escaletaTemplate(template: EscaletaTemplate): ActItem[] {
  if (template === "threeActs") {
    return [
      act("Planteamiento", "Presenta el mundo, al protagonista y el conflicto.", []),
      act("Confrontación", "El protagonista persigue su objetivo y todo se complica.", []),
      act("Resolución", "El clímax y sus consecuencias.", []),
    ];
  }
  return [
    act("Planteamiento", "", [
      sequence("El mundo ordinario", "La vida del protagonista antes de que todo cambie.", [
        ["Opening Image", "Imagen inicial", "Una instantánea del protagonista y su mundo antes del viaje."],
        ["Theme Stated", "Tema expuesto", "Alguien plantea la pregunta o lección que la historia responderá."],
        ["Set-Up", "Planteamiento", "Lo que le falta al protagonista y lo que está en juego."],
        ["Catalyst", "Catalizador", "El suceso que rompe la rutina."],
        ["Debate", "Debate", "Dudas: ¿debe aceptar el reto?"],
      ]),
    ]),
    act("Confrontación", "", [
      sequence("El nuevo mundo", "El protagonista entra en un territorio desconocido.", [
        ["Break into Two", "Paso al segundo acto", "Decide actuar y deja atrás su mundo."],
        ["B Story", "Historia B", "Una relación que encarna el tema."],
        ["Fun and Games", "Diversión y juegos", "La promesa de la premisa: el nuevo mundo en acción."],
        ["Midpoint", "Punto medio", "Victoria o derrota aparente; suben las apuestas."],
      ]),
      sequence("Las fuerzas se cierran", "Todo se vuelve en contra del protagonista.", [
        ["Bad Guys Close In", "Los malos acechan", "Presión externa y dudas internas."],
        ["All Is Lost", "Todo está perdido", "El punto más bajo; algo (o alguien) muere."],
        ["Dark Night of the Soul", "Noche oscura del alma", "El protagonista toca fondo antes de entender."],
      ]),
    ]),
    act("Resolución", "", [
      sequence("La síntesis", "Lo aprendido en la historia B resuelve la A.", [
        ["Break into Three", "Paso al tercer acto", "Encuentra la solución."],
        ["Finale", "Final", "Aplica lo aprendido y se enfrenta al antagonista."],
        ["Final Image", "Imagen final", "El reflejo de la imagen inicial: cuánto ha cambiado."],
      ]),
    ]),
  ];
}

/** Peso de cada acto en la novela (tres actos: 25/50/25; si no, a partes iguales). */
export function actShares(count: number): number[] {
  if (count === 3) return [0.25, 0.5, 0.25];
  return Array.from({ length: count }, () => 1 / Math.max(count, 1));
}

/** Rango del acto en la novela («0% – 25%»). */
export function actRanges(count: number): [number, number][] {
  let start = 0;
  return actShares(count).map((share) => {
    const range: [number, number] = [start, start + share];
    start += share;
    return range;
  });
}

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
export const roman = (n: number) => ROMAN[n - 1] ?? String(n);

export const allBeats = (state: EscaletaState): BeatItem[] =>
  state.acts.flatMap((a) => a.sequences.flatMap((s) => s.beats));

/** Escenas enlazadas (sin repetir) de un conjunto de beats. */
export const linkedIds = (beats: readonly BeatItem[]): string[] => [
  ...new Set(beats.flatMap((b) => b.linkedNodeIds)),
];

/** Numera `order` según la posición, como lo guarda el backend. */
export function renumber(state: EscaletaState): EscaletaState {
  return {
    ...state,
    acts: state.acts.map((a, i) => ({
      ...a,
      order: i,
      sequences: a.sequences.map((s, j) => ({ ...s, order: j, beats: s.beats.map((b, k) => ({ ...b, order: k })) })),
    })),
  };
}

const mapActs = (state: EscaletaState, f: (act: ActItem) => ActItem | null): EscaletaState => ({
  ...state,
  acts: state.acts.map(f).filter((a): a is ActItem => a !== null),
});

const mapSequences = (state: EscaletaState, f: (seq: SequenceItem) => SequenceItem | null) =>
  mapActs(state, (a) => ({
    ...a,
    sequences: a.sequences.map(f).filter((s): s is SequenceItem => s !== null),
  }));

const mapBeats = (state: EscaletaState, f: (beat: BeatItem) => BeatItem | null) =>
  mapSequences(state, (s) => ({ ...s, beats: s.beats.map(f).filter((b): b is BeatItem => b !== null) }));

export const updateAct = (state: EscaletaState, id: string, patch: Partial<ActItem>) =>
  mapActs(state, (a) => (a.id === id ? { ...a, ...patch } : a));
export const updateSequence = (state: EscaletaState, id: string, patch: Partial<SequenceItem>) =>
  mapSequences(state, (s) => (s.id === id ? { ...s, ...patch } : s));
export const updateBeat = (state: EscaletaState, id: string, patch: Partial<BeatItem>) =>
  mapBeats(state, (b) => (b.id === id ? { ...b, ...patch } : b));

export const removeAct = (state: EscaletaState, id: string) => mapActs(state, (a) => (a.id === id ? null : a));
export const removeSequence = (state: EscaletaState, id: string) =>
  mapSequences(state, (s) => (s.id === id ? null : s));
export const removeBeat = (state: EscaletaState, id: string) => mapBeats(state, (b) => (b.id === id ? null : b));

export const addAct = (state: EscaletaState): EscaletaState => ({
  ...state,
  acts: [...state.acts, act(`Acto ${state.acts.length + 1}`, "", [])],
});

export const addSequence = (state: EscaletaState, actId: string) =>
  mapActs(state, (a) =>
    a.id === actId ? { ...a, sequences: [...a.sequences, sequence(`Secuencia ${a.sequences.length + 1}`, "", [])] } : a,
  );

export function addBeat(state: EscaletaState, sequenceId: string): { state: EscaletaState; beatId: string } {
  const created = beat(["", "Nuevo beat", ""]);
  return {
    state: mapSequences(state, (s) => (s.id === sequenceId ? { ...s, beats: [...s.beats, created] } : s)),
    beatId: created.id,
  };
}

/** Mueve el beat dentro de su secuencia. */
export const moveBeat = (state: EscaletaState, id: string, delta: -1 | 1) =>
  mapSequences(state, (s) => {
    const from = s.beats.findIndex((b) => b.id === id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= s.beats.length) return s;
    const beats = [...s.beats];
    [beats[from], beats[to]] = [beats[to]!, beats[from]!];
    return { ...s, beats };
  });

/** Familia del beat (para su color): presentación, escalada, giro o desenlace. */
export type BeatTone = "setup" | "escalation" | "twist" | "payoff" | "neutral";

const TONES: Record<string, BeatTone> = {
  "opening image": "setup",
  "theme stated": "setup",
  "set-up": "setup",
  setup: "setup",
  catalyst: "twist",
  debate: "escalation",
  "break into two": "twist",
  "b story": "setup",
  "fun and games": "escalation",
  midpoint: "twist",
  "bad guys close in": "escalation",
  escalation: "escalation",
  "all is lost": "twist",
  twist: "twist",
  "dark night of the soul": "escalation",
  "break into three": "twist",
  finale: "payoff",
  "final image": "payoff",
  payoff: "payoff",
};

export const beatTone = (tag: string): BeatTone => TONES[tag.trim().toLowerCase()] ?? "neutral";
