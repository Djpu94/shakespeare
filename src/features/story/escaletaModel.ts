import type {
  ActItem,
  BeatItem,
  EscaletaKind,
  EscaletaState,
  EscaletaTemplate,
  EscaletaUpdate,
  SequenceItem,
} from "../../types/backend";
import { isInTrash, type BinderIndex } from "../binder/binderModel";

export const ESCALETA_TEMPLATES: { value: EscaletaTemplate; label: string; hint: string }[] = [
  { value: "three_act", label: "Tres actos", hint: "9 beats: gancho, puntos de giro, clímax" },
  { value: "save_the_cat", label: "Save the Cat", hint: "15 beats de Blake Snyder" },
  { value: "heros_journey", label: "Viaje del héroe", hint: "12 etapas de Vogler" },
  { value: "custom", label: "Personalizada", hint: "Un acto vacío para empezar de cero" },
];

export const templateLabel = (template: EscaletaTemplate) =>
  ESCALETA_TEMPLATES.find((t) => t.value === template)?.label ?? template;

/** Palabras por minuto de lectura (para las estimaciones). */
export const WORDS_PER_MINUTE = 250;
export const minutesOf = (words: number) => Math.max(1, Math.round(words / WORDS_PER_MINUTE));

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
export const roman = (n: number) => ROMAN[n - 1] ?? String(n);

export const allBeats = (state: EscaletaState): BeatItem[] =>
  state.acts.flatMap((a) => a.sequences.flatMap((s) => s.beats));

/** Escenas enlazadas (sin repetir) de un conjunto de beats. */
export const linkedIds = (beats: readonly BeatItem[]): string[] => [...new Set(beats.flatMap((b) => b.linkedNodeIds))];

/** Beats que enlazan la escena, en orden de la escaleta. */
export const beatsForNode = (state: EscaletaState, nodeId: string): BeatItem[] =>
  allBeats(state).filter((b) => b.linkedNodeIds.includes(nodeId));

/** Ubicación del beat: acto (1-based) y secuencia. */
export function beatPath(state: EscaletaState, beatId: string): { act: number; sequence: SequenceItem } | null {
  for (const [i, act] of state.acts.entries()) {
    for (const sequence of act.sequences) {
      if (sequence.beats.some((b) => b.id === beatId)) return { act: i + 1, sequence };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Referencias: el binder puede borrar o mover escenas sin avisar a la escaleta.
// ---------------------------------------------------------------------------

/** `ok`: escena viva; `trashed`: en la papelera; `missing`: borrada del proyecto. */
export type LinkStatus = "ok" | "trashed" | "missing";

export function linkStatus(index: BinderIndex, nodeId: string): LinkStatus {
  if (!index.nodes[nodeId]) return "missing";
  return isInTrash(index, nodeId) ? "trashed" : "ok";
}

export const LINK_STATUS_LABEL: Record<Exclude<LinkStatus, "ok">, string> = {
  trashed: "En la papelera",
  missing: "Escena eliminada",
};

/** Referencias rotas (escenas, punto de vista o lugar) de toda la escaleta. */
export function orphanCount(state: EscaletaState, index: BinderIndex): number {
  const gone = (id: string | null) => id !== null && linkStatus(index, id) !== "ok";
  return allBeats(state).reduce(
    (n, b) =>
      n + b.linkedNodeIds.filter((id) => gone(id)).length + Number(gone(b.povCharacterId)) + Number(gone(b.locationId)),
    0,
  );
}

// ---------------------------------------------------------------------------
// Métricas por acto
// ---------------------------------------------------------------------------

/** Peso de cada acto (en %): el fijado o, si no, lo que queda a partes iguales. */
export function actShares(acts: readonly ActItem[]): number[] {
  const fixed = acts.reduce((n, a) => n + (a.targetSharePercent ?? 0), 0);
  const free = acts.filter((a) => a.targetSharePercent === null).length;
  const rest = free > 0 ? Math.max(0, 100 - fixed) / free : 0;
  return acts.map((a) => a.targetSharePercent ?? rest);
}

export interface ActMetrics {
  /** % de la novela que le toca. */
  share: number;
  /** Rango acumulado en la novela, en %. */
  range: [number, number];
  /** Palabras que le tocan del objetivo del manuscrito. */
  targetWords: number | null;
  /** Suma de las palabras estimadas de sus beats. */
  estimatedWords: number;
  /** Palabras ya escritas en sus escenas vivas. */
  writtenWords: number;
  beats: number;
  /** Beats con alguna escena viva con texto. */
  developed: number;
}

export function actMetrics(
  state: EscaletaState,
  target: number | null,
  totals: Readonly<Record<string, number>>,
  index: BinderIndex,
): ActMetrics[] {
  const shares = actShares(state.acts);
  let start = 0;
  const live = (id: string) => linkStatus(index, id) === "ok";
  return state.acts.map((act, i) => {
    const share = shares[i]!;
    const beats = act.sequences.flatMap((s) => s.beats);
    const range: [number, number] = [start, start + share];
    start += share;
    return {
      share,
      range,
      targetWords: target ? Math.round((target * share) / 100) : null,
      estimatedWords: beats.reduce((n, b) => n + (b.estimatedWords ?? 0), 0),
      writtenWords: linkedIds(beats)
        .filter(live)
        .reduce((n, id) => n + (totals[id] ?? 0), 0),
      beats: beats.length,
      developed: beats.filter((b) => b.linkedNodeIds.some((id) => live(id) && (totals[id] ?? 0) > 0)).length,
    };
  });
}

/**
 * Lo que lleva una secuencia: palabras de sus escenas vivas, estimadas y estado
 * (el más atrasado de sus escenas; `null` si alguna no lo tiene o no hay escenas).
 */
export function sequenceMetrics(
  sequence: SequenceItem,
  totals: Readonly<Record<string, number>>,
  index: BinderIndex,
  statuses: readonly { id: string }[],
): { words: number; estimated: number; statusId: string | null } {
  const scenes = linkedIds(sequence.beats).filter((id) => linkStatus(index, id) === "ok");
  const ranks = scenes.map((id) => statuses.findIndex((s) => s.id === index.nodes[id]?.statusId));
  return {
    words: scenes.reduce((n, id) => n + (totals[id] ?? 0), 0),
    estimated: sequence.beats.reduce((n, b) => n + (b.estimatedWords ?? 0), 0),
    statusId: statuses[Math.min(...ranks)]?.id ?? null,
  };
}

/** Estimado frente al objetivo: `under`/`over` si se desvía más de un 15 %. */
export function estimateFit(estimated: number, target: number | null): "none" | "under" | "ok" | "over" {
  if (!target || estimated === 0) return "none";
  const ratio = estimated / target;
  if (ratio < 0.85) return "under";
  if (ratio > 1.15) return "over";
  return "ok";
}

// ---------------------------------------------------------------------------
// Ediciones
// ---------------------------------------------------------------------------

export function actUpdate(act: ActItem): EscaletaUpdate {
  return {
    kind: "act",
    id: act.id,
    title: act.title,
    description: act.description,
    targetSharePercent: act.targetSharePercent,
  };
}

export function sequenceUpdate(sequence: SequenceItem): EscaletaUpdate {
  return { kind: "sequence", id: sequence.id, title: sequence.title, description: sequence.description };
}

export function beatUpdate(beat: BeatItem): EscaletaUpdate {
  const { order: _order, linkedNodeIds: _links, ...fields } = beat;
  return { kind: "beat", ...fields };
}

/** Aplica una edición (la misma que hará el backend) para verla al instante. */
export function applyEscaletaUpdate(state: EscaletaState, update: EscaletaUpdate): EscaletaState {
  const { kind: _kind, ...fields } = update;
  switch (update.kind) {
    case "act":
      return { ...state, acts: state.acts.map((a) => (a.id === update.id ? { ...a, ...fields } : a)) };
    case "sequence":
      return {
        ...state,
        acts: state.acts.map((a) => ({
          ...a,
          sequences: a.sequences.map((s) => (s.id === update.id ? { ...s, ...fields } : s)),
        })),
      };
    case "beat":
      return {
        ...state,
        acts: state.acts.map((a) => ({
          ...a,
          sequences: a.sequences.map((s) => ({
            ...s,
            beats: s.beats.map((b) => (b.id === update.id ? { ...b, ...fields } : b)),
          })),
        })),
      };
  }
}

/** Destino de «subir/bajar»: cruza al contenedor vecino si está en el borde. */
export interface MoveTarget {
  kind: EscaletaKind;
  id: string;
  parentId: string | null;
  position: number;
}

export function moveTarget(state: EscaletaState, kind: EscaletaKind, id: string, delta: -1 | 1): MoveTarget | null {
  if (kind === "act") {
    const from = state.acts.findIndex((a) => a.id === id);
    const to = from + delta;
    if (from === -1 || to < 0 || to >= state.acts.length) return null;
    return { kind, id, parentId: null, position: to };
  }
  // Contenedores en orden (actos para una secuencia, secuencias para un beat).
  const containers: { id: string; children: string[] }[] =
    kind === "sequence"
      ? state.acts.map((a) => ({ id: a.id, children: a.sequences.map((s) => s.id) }))
      : state.acts.flatMap((a) => a.sequences.map((s) => ({ id: s.id, children: s.beats.map((b) => b.id) })));
  const c = containers.findIndex((x) => x.children.includes(id));
  if (c === -1) return null;
  const container = containers[c]!;
  const at = container.children.indexOf(id);
  if (delta === -1 && at > 0) return { kind, id, parentId: container.id, position: at - 1 };
  if (delta === 1 && at < container.children.length - 1) return { kind, id, parentId: container.id, position: at + 1 };
  const neighbour = containers[c + delta];
  if (!neighbour) return null;
  return { kind, id, parentId: neighbour.id, position: delta === -1 ? neighbour.children.length : 0 };
}

// ---------------------------------------------------------------------------
// Color de las etiquetas
// ---------------------------------------------------------------------------

/** Familia del beat (para su color): presentación, escalada, giro o desenlace. */
export type BeatTone = "setup" | "escalation" | "twist" | "payoff" | "neutral";

const TONES: Record<string, BeatTone> = {
  // Save the Cat
  "opening image": "setup",
  "theme stated": "setup",
  "set-up": "setup",
  catalyst: "twist",
  debate: "escalation",
  "break into two": "twist",
  "b story": "setup",
  "fun and games": "escalation",
  midpoint: "twist",
  "bad guys close in": "escalation",
  "all is lost": "twist",
  "dark night of the soul": "escalation",
  "break into three": "twist",
  finale: "payoff",
  "final image": "payoff",
  // Tres actos
  hook: "setup",
  "inciting incident": "twist",
  "plot point 1": "twist",
  "pinch point 1": "escalation",
  "pinch point 2": "escalation",
  "plot point 2": "twist",
  climax: "payoff",
  resolution: "payoff",
  // Viaje del héroe
  "ordinary world": "setup",
  "call to adventure": "twist",
  "refusal of the call": "escalation",
  "meeting the mentor": "setup",
  "crossing the threshold": "twist",
  "tests, allies, enemies": "escalation",
  approach: "escalation",
  ordeal: "twist",
  reward: "payoff",
  "the road back": "escalation",
  resurrection: "twist",
  "return with the elixir": "payoff",
  // Genéricas
  setup: "setup",
  escalation: "escalation",
  twist: "twist",
  payoff: "payoff",
};

export const beatTone = (tag: string): BeatTone => TONES[tag.trim().toLowerCase()] ?? "neutral";
