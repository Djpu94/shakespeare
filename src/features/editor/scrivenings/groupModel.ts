// Lógica pura de los grupos de documentos (Scrivenings): qué documentos
// forman una selección del binder y en qué orden. Sin React ni TipTap.

import type { BinderIndex } from "../../binder/binderModel";

/**
 * Cómo muestra un panel un grupo de documentos:
 * - `single`: un documento cada vez;
 * - `scrivenings`: todos como un texto continuo;
 * - `corkboard`: tarjetas con la sinopsis;
 * - `outliner`: tabla con metadatos y objetivos.
 */
export type ViewMode = "single" | "scrivenings" | "corkboard" | "outliner";

export const VIEW_MODES: readonly ViewMode[] = ["single", "scrivenings", "corkboard", "outliner"];
export const isViewMode = (value: unknown): value is ViewMode => VIEW_MODES.includes(value as ViewMode);

/** Qué debe mostrar el editor para la selección actual del binder. */
export type SelectionTarget =
  | { type: "none" }
  | { type: "document"; nodeId: string }
  | {
      type: "group";
      /** Documentos (nunca carpetas) en el orden del binder. */
      nodeIds: string[];
      /** Nodos seleccionados en el binder (raíces de tarjetas y filas), en orden del binder. */
      items: string[];
      /** Carpeta o documento contenedor seleccionado; `null` = selección múltiple. */
      sourceId: string | null;
      /** Modo inicial obligado; sin él se usa la preferencia del usuario. */
      mode?: ViewMode;
      /** Documento con el que empieza el modo Single Document. */
      current: string | null;
    };

export const isDocumentNode = (index: BinderIndex, id: string): boolean => {
  const node = index.nodes[id];
  return node !== undefined && node.kind !== "folder";
};

/** `id` (si tiene texto) y todos sus descendientes con texto, en orden de lectura. */
export function documentsUnder(index: BinderIndex, id: string): string[] {
  const out: string[] = [];
  const visit = (current: string) => {
    if (isDocumentNode(index, current)) out.push(current);
    for (const child of index.childrenOf[current] ?? []) visit(child);
  };
  if (id in index.nodes) visit(id);
  return out;
}

/**
 * Traduce la selección del binder:
 * - un documento sin hijos → ese documento;
 * - un documento con hijos (capítulo) → grupo en Single Document, alternable a Scrivenings;
 * - una carpeta → grupo con sus documentos;
 * - varios nodos → grupo con todos ellos y sus descendientes, en orden del binder.
 */
export function resolveSelection(
  index: BinderIndex,
  selectedIds: readonly string[],
  focusedId: string | null,
): SelectionTarget {
  const valid = selectedIds.filter((id) => id in index.nodes);
  if (valid.length === 0) return { type: "none" };

  if (valid.length === 1) {
    const only = valid[0]!;
    const docs = documentsUnder(index, only);
    if (isDocumentNode(index, only)) {
      return docs.length === 1
        ? { type: "document", nodeId: only }
        : { type: "group", nodeIds: docs, items: [only], sourceId: only, mode: "single", current: only };
    }
    return { type: "group", nodeIds: docs, items: [only], sourceId: only, current: null };
  }

  const position = new Map(index.displayOrder.map((id, i) => [id, i]));
  const ordered = [...valid].sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
  const seen = new Set<string>();
  const nodeIds: string[] = [];
  for (const id of ordered) {
    for (const doc of documentsUnder(index, id)) {
      if (!seen.has(doc)) {
        seen.add(doc);
        nodeIds.push(doc);
      }
    }
  }
  const current = focusedId && seen.has(focusedId) ? focusedId : null;
  return { type: "group", nodeIds, items: ordered, sourceId: null, current };
}

/** Documentos de un grupo a partir de sus nodos seleccionados (para resincronizar tras cambios del binder). */
export function documentsOfItems(index: BinderIndex, items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const position = new Map(index.displayOrder.map((id, i) => [id, i]));
  const ordered = items.filter((id) => id in index.nodes).sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
  for (const id of ordered) {
    for (const doc of documentsUnder(index, id)) {
      if (!seen.has(doc)) {
        seen.add(doc);
        out.push(doc);
      }
    }
  }
  return out;
}

export function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
