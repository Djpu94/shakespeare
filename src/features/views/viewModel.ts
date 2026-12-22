// Lógica pura de Corkboard y Outliner: qué tarjetas y filas se muestran,
// cómo se ordenan y su progreso frente al objetivo. Sin React.

import type { BinderNodeMeta, TaxonomyItem } from "../../types/backend";
import { childrenOf, type BinderIndex } from "../binder/binderModel";

/**
 * Tarjetas del Corkboard: los hijos del nodo seleccionado o, con varios
 * seleccionados, los propios nodos (en orden del binder).
 */
export function cardIds(index: BinderIndex, items: readonly string[]): string[] {
  const valid = items.filter((id) => id in index.nodes);
  if (valid.length === 1) return childrenOf(index, valid[0]!);
  const position = new Map(index.displayOrder.map((id, i) => [id, i]));
  return valid.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
}

/** Contenedor donde se crean tarjetas nuevas; `null` con una selección múltiple. */
export function cardContainer(index: BinderIndex, items: readonly string[]): string | null {
  const valid = items.filter((id) => id in index.nodes);
  return valid.length === 1 ? valid[0]! : null;
}

/** Escenas (documentos sin hijos) que cuelgan de un nodo, en orden de lectura. */
export function sceneIds(index: BinderIndex, root: string): string[] {
  return childrenOf(index, root).flatMap((id) => {
    if (childrenOf(index, id).length > 0) return sceneIds(index, id);
    return index.nodes[id]?.kind === "folder" ? [] : [id];
  });
}

export type ColumnId = "synopsis" | "words" | "target" | "progress" | "label" | "status" | "keywords" | "modified";
export type SortKey = "title" | ColumnId;

export interface SortState {
  key: SortKey;
  dir: 1 | -1;
}

export interface OutlineRow {
  id: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
}

export interface Metrics {
  /** Palabras del nodo y sus descendientes. */
  words: number;
  target: number | null;
  /** `words / target`; `null` sin objetivo. */
  ratio: number | null;
}

export function metricsOf(node: BinderNodeMeta, totals: Record<string, number>): Metrics {
  const words = totals[node.id] ?? 0;
  const target = node.targetWords && node.targetWords > 0 ? node.targetWords : null;
  return { words, target, ratio: target ? words / target : null };
}

export interface SortContext {
  totals: Record<string, number>;
  labels: readonly TaxonomyItem[];
  statuses: readonly TaxonomyItem[];
  keywords: readonly TaxonomyItem[];
}

const collator = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function sortValue(node: BinderNodeMeta, key: SortKey, ctx: SortContext): string | number | null {
  const name = (items: readonly TaxonomyItem[], id: string | null) => items.find((t) => t.id === id)?.name ?? null;
  switch (key) {
    case "title":
      return node.title;
    case "synopsis":
      return node.synopsis.trim() || null;
    case "words":
      return ctx.totals[node.id] ?? 0;
    case "target":
      return node.targetWords ?? null;
    case "progress":
      return metricsOf(node, ctx.totals).ratio;
    case "label":
      return name(ctx.labels, node.labelId);
    case "status":
      // Por el orden definido de los estados (Borrador → Final), no alfabético.
      return node.statusId ? ctx.statuses.findIndex((s) => s.id === node.statusId) : null;
    case "keywords":
      return node.keywordIds.map((id) => name(ctx.keywords, id) ?? "").sort(collator.compare).join(", ") || null;
    case "modified":
      return node.updatedAt;
  }
}

/** Comparador estable; los valores vacíos van siempre al final. */
export function compareBy(sort: SortState, ctx: SortContext) {
  return (a: BinderNodeMeta, b: BinderNodeMeta): number => {
    const va = sortValue(a, sort.key, ctx);
    const vb = sortValue(b, sort.key, ctx);
    if (va === null && vb === null) return 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    const diff = typeof va === "number" && typeof vb === "number" ? va - vb : collator.compare(String(va), String(vb));
    return diff * sort.dir;
  };
}

/**
 * Filas del Outliner. Sin orden: el árbol bajo las raíces, respetando lo
 * plegado. Con orden: lista plana de todos los nodos, ordenada.
 */
export function outlineRows(
  index: BinderIndex,
  roots: readonly string[],
  collapsed: ReadonlySet<string>,
  sort: SortState | null,
  ctx: SortContext,
): OutlineRow[] {
  if (sort) {
    const all: BinderNodeMeta[] = [];
    const visit = (id: string) => {
      all.push(index.nodes[id]!);
      for (const child of childrenOf(index, id)) visit(child);
    };
    for (const id of roots) if (id in index.nodes) visit(id);
    const compare = compareBy(sort, ctx);
    // Desempate por el orden del binder: la ordenación es estable.
    const position = new Map(index.displayOrder.map((id, i) => [id, i]));
    all.sort((a, b) => compare(a, b) || (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0));
    return all.map((n) => ({ id: n.id, depth: 0, hasChildren: false, expanded: false }));
  }

  const rows: OutlineRow[] = [];
  const visit = (id: string, depth: number) => {
    const kids = childrenOf(index, id);
    const expanded = kids.length > 0 && !collapsed.has(id);
    rows.push({ id, depth, hasChildren: kids.length > 0, expanded });
    if (expanded) for (const child of kids) visit(child, depth + 1);
  };
  for (const id of roots) if (id in index.nodes) visit(id, 0);
  return rows;
}

/** Ventana de filas visibles para la virtualización (con margen arriba y abajo). */
export function visibleWindow(
  rowCount: number,
  rowHeight: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 6,
): { start: number; end: number } {
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(rowCount, Math.ceil((scrollTop + viewportHeight) / rowHeight) + overscan);
  return { start, end };
}
