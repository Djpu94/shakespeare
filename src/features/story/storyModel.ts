// Lógica pura de la biblia, las tramas y el Snowflake. Sin React ni Tauri.
//
// Los nombres nunca se copian: se leen del índice del binder por id, así que
// renombrar un personaje, lugar o escena se ve en todas las vistas.

import type {
  BinderNodeKind,
  BinderRole,
  CharacterRole,
  CharacterSheet,
  PlotCategory,
  PlotLine,
  PlotLineInput,
  SheetMedia,
  SnowflakeScene,
  WorldCategory,
  WorldEntry,
} from "../../types/backend";
import { isInTrash, isSelfOrAncestor, type BinderIndex } from "../binder/binderModel";

export const CHARACTER_ROLES: { value: CharacterRole; label: string }[] = [
  { value: "protagonist", label: "Protagonista" },
  { value: "antagonist", label: "Antagonista" },
  { value: "secondary", label: "Secundario" },
  { value: "minor", label: "Episódico" },
  { value: "other", label: "Otro" },
];

export const WORLD_CATEGORIES: { value: WorldCategory; label: string }[] = [
  { value: "place", label: "Lugar" },
  { value: "culture", label: "Cultura" },
  { value: "organization", label: "Organización" },
  { value: "system", label: "Magia / tecnología" },
  { value: "history", label: "Historia" },
  { value: "object", label: "Objeto" },
  { value: "other", label: "Otro" },
];

export const PLOT_CATEGORIES: { value: PlotCategory; label: string }[] = [
  { value: "main", label: "Principal" },
  { value: "subplot", label: "Secundaria" },
  { value: "characterArc", label: "Arco de personaje" },
  { value: "theme", label: "Temática" },
];

export const labelOf = <T extends string>(options: { value: T; label: string }[], value: T) =>
  options.find((o) => o.value === value)?.label ?? value;

/** Frases del resumen en un párrafo (paso 2 del Snowflake). */
export const SENTENCE_TITLES = ["Planteamiento", "Primer desastre", "Segundo desastre", "Tercer desastre", "Desenlace"];

export const SNOWFLAKE_STEPS = [
  { step: 1, title: "Premisa", hint: "La novela en una sola frase (gancho): quién, qué quiere y qué se lo impide." },
  { step: 2, title: "Párrafo", hint: "Cinco frases: planteamiento, tres desastres y desenlace." },
  { step: 3, title: "Personajes", hint: "Para cada personaje: motivación, meta, conflicto, arco y una frase." },
  { step: 4, title: "Sinopsis", hint: "Cada frase del párrafo se expande a un párrafo propio." },
  { step: 5, title: "Escenas", hint: "Lista de escenas; con un clic se crean en el binder y en la escaleta." },
] as const;

export const emptyMedia = (): SheetMedia => ({ images: [], portrait: null, pins: [] });

export function emptyCharacter(nodeId: string): CharacterSheet {
  return {
    nodeId,
    role: "secondary",
    aliases: [],
    fields: {},
    sceneIds: [],
    plotLineIds: [],
    media: emptyMedia(),
  };
}

export function emptyWorldEntry(nodeId: string): WorldEntry {
  return { nodeId, category: "place", aliases: [], fields: {}, rules: "", relations: [], sceneIds: [], media: emptyMedia() };
}

export function emptySnowflakeScene(id: string, sentence: number | null = null): SnowflakeScene {
  return {
    id,
    title: "",
    summary: "",
    sentence,
    characterId: null,
    plotLineId: null,
    nodeId: null,
    syncedSummary: "",
  };
}

export function plotInput(line: PlotLine): PlotLineInput {
  const { order: _order, ...rest } = line;
  return rest;
}

/** Documentos (no carpetas) bajo la raíz `role`, fuera de la papelera y en orden del binder. */
export function nodesUnder(index: BinderIndex, role: BinderRole, kinds?: readonly BinderNodeKind[]): string[] {
  const root = index.roots[role];
  if (!root) return [];
  return index.displayOrder.filter((id) => {
    const node = index.nodes[id];
    return (
      node !== undefined &&
      id !== root &&
      node.kind !== "folder" &&
      (!kinds || kinds.includes(node.kind)) &&
      isSelfOrAncestor(index, root, id) &&
      !isInTrash(index, id)
    );
  });
}

/** Personajes: nodos `character` (o cualquier documento) bajo «Personajes». */
export const characterIds = (index: BinderIndex) => nodesUnder(index, "characters");

/** Fichas de mundo: documentos bajo «Mundo». */
export const worldIds = (index: BinderIndex) => nodesUnder(index, "world");

/** Escenas y capítulos del manuscrito en orden de lectura. */
export const manuscriptScenes = (index: BinderIndex) => nodesUnder(index, "manuscript", ["scene", "chapter"]);

/** Carpetas y capítulos del manuscrito donde se pueden generar escenas (la raíz primero). */
export function sceneContainers(index: BinderIndex): string[] {
  const root = index.roots.manuscript;
  if (!root) return [];
  return [
    root,
    ...index.displayOrder.filter((id) => {
      const node = index.nodes[id];
      return (
        node !== undefined &&
        id !== root &&
        (node.kind === "folder" || node.kind === "chapter") &&
        isSelfOrAncestor(index, root, id) &&
        !isInTrash(index, id)
      );
    }),
  ];
}

export const titleOf = (index: BinderIndex, id: string | null | undefined) =>
  (id && index.nodes[id]?.title) || "(eliminado)";

/** Relaciones que otras fichas de mundo tienen hacia `nodeId` (vista inversa). */
export function incomingRelations(world: readonly WorldEntry[], nodeId: string): { fromId: string; label: string }[] {
  return world.flatMap((entry) =>
    entry.relations.filter((r) => r.targetId === nodeId).map((r) => ({ fromId: entry.nodeId, label: r.label })),
  );
}

/** Lista con `id` añadido o quitado, sin duplicados. */
export function toggleId(ids: readonly string[], id: string, on: boolean): string[] {
  const without = ids.filter((x) => x !== id);
  return on ? [...without, id] : without;
}

let counter = 0;
/** Id local para escenas nuevas del Snowflake (el backend lo conserva si es seguro). */
export function localId(): string {
  counter += 1;
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `sf-${Date.now().toString(36)}-${counter}`;
}
