// Lógica pura del binder: índices del árbol, filas visibles, selección y
// cálculo de destinos de arrastre. Sin React ni Tauri: se testea aislada.

import type { BinderNodeKind, BinderNodeMeta, BinderRole, BinderTreeState } from "../../types/backend";

/** Clave de `childrenOf` para el nivel superior. */
export const ROOT_KEY = "";

export interface BinderIndex {
  nodes: Record<string, BinderNodeMeta>;
  /** Hijos ordenados por `order` (y fecha de creación como desempate). */
  childrenOf: Record<string, string[]>;
  /** Todos los ids en orden visual (recorrido en profundidad). */
  displayOrder: string[];
  roots: Partial<Record<BinderRole, string>>;
}

export const EMPTY_INDEX: BinderIndex = { nodes: {}, childrenOf: {}, displayOrder: [], roots: {} };

export function parentKey(parentId: string | null): string {
  return parentId ?? ROOT_KEY;
}

export function indexTree(tree: BinderTreeState): BinderIndex {
  const nodes: Record<string, BinderNodeMeta> = {};
  const childrenOf: Record<string, string[]> = {};
  const roots: Partial<Record<BinderRole, string>> = {};

  for (const node of tree.nodes) {
    nodes[node.id] = node;
    (childrenOf[parentKey(node.parentId)] ??= []).push(node.id);
    if (node.role && node.parentId === null) roots[node.role] = node.id;
  }
  for (const ids of Object.values(childrenOf)) {
    ids.sort((a, b) => {
      const na = nodes[a]!;
      const nb = nodes[b]!;
      return na.order - nb.order || na.createdAt.localeCompare(nb.createdAt);
    });
  }

  const displayOrder: string[] = [];
  const visit = (key: string) => {
    for (const id of childrenOf[key] ?? []) {
      displayOrder.push(id);
      visit(id);
    }
  };
  visit(ROOT_KEY);
  return { nodes, childrenOf, displayOrder, roots };
}

export function childrenOf(index: BinderIndex, parentId: string | null): string[] {
  return index.childrenOf[parentKey(parentId)] ?? [];
}

/** Antepasados de `id`, de la raíz hacia abajo (sin incluir `id`). */
export function ancestorsOf(index: BinderIndex, id: string): string[] {
  const out: string[] = [];
  let current = index.nodes[id]?.parentId ?? null;
  const guard = new Set<string>();
  while (current && !guard.has(current)) {
    guard.add(current);
    out.unshift(current);
    current = index.nodes[current]?.parentId ?? null;
  }
  return out;
}

export function isSelfOrAncestor(index: BinderIndex, ancestor: string, id: string): boolean {
  return id === ancestor || ancestorsOf(index, id).includes(ancestor);
}

export function isInTrash(index: BinderIndex, id: string): boolean {
  const trash = index.roots.trash;
  return trash !== undefined && id !== trash && ancestorsOf(index, id).includes(trash);
}

export function rootRoleOf(index: BinderIndex, id: string): BinderRole | null {
  const top = ancestorsOf(index, id)[0] ?? id;
  return index.nodes[top]?.role ?? null;
}

/** Minúsculas y sin tildes, para filtrar sin importar acentos. */
export function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export interface VisibleRow {
  id: string;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Coincide con el filtro (cuando hay filtro); los antepasados se muestran atenuados. */
  matches: boolean;
}

/**
 * Filas visibles del árbol. Sin filtro respeta `expanded`; con filtro (título o
 * alias, `accepts` o ambos) muestra las coincidencias y sus antepasados, todo desplegado.
 */
export function visibleRows(
  index: BinderIndex,
  expanded: Record<string, boolean>,
  filter = "",
  accepts: ((id: string) => boolean) | null = null,
  aliasesOf: (id: string) => readonly string[] = () => [],
): VisibleRow[] {
  const query = fold(filter.trim());
  let include: Set<string> | null = null;
  let matched: Set<string> | null = null;

  if (query || accepts) {
    matched = new Set(
      index.displayOrder.filter(
        (id) => (!accepts || accepts(id)) && (!query || [index.nodes[id]!.title, ...aliasesOf(id)].some((name) => fold(name).includes(query))),
      ),
    );
    include = new Set(matched);
    for (const id of matched) for (const a of ancestorsOf(index, id)) include.add(a);
  }

  const rows: VisibleRow[] = [];
  const visit = (key: string, depth: number) => {
    for (const id of index.childrenOf[key] ?? []) {
      if (include && !include.has(id)) continue;
      const kids = index.childrenOf[id] ?? [];
      const hasChildren = include ? kids.some((k) => include.has(k)) : kids.length > 0;
      const isExpanded = include ? hasChildren : Boolean(expanded[id]) && hasChildren;
      rows.push({ id, depth, hasChildren, expanded: isExpanded, matches: matched ? matched.has(id) : true });
      if (isExpanded) visit(id, depth + 1);
    }
  };
  visit(ROOT_KEY, 0);
  return rows;
}

/** Ids entre `from` y `to` (ambos incluidos) según el orden dado. */
export function rangeBetween(ordered: string[], from: string, to: string): string[] {
  const a = ordered.indexOf(from);
  const b = ordered.indexOf(to);
  if (a === -1 || b === -1) return [to];
  const [start, end] = a <= b ? [a, b] : [b, a];
  return ordered.slice(start, end + 1);
}

/** Palabras de cada nodo sumando su texto y el de todos sus descendientes. */
export function aggregateWordCounts(
  index: BinderIndex,
  own: Record<string, number>,
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (let i = index.displayOrder.length - 1; i >= 0; i--) {
    const id = index.displayOrder[i]!;
    let sum = own[id] ?? 0;
    for (const child of index.childrenOf[id] ?? []) sum += totals[child] ?? 0;
    totals[id] = sum;
  }
  return totals;
}

// ------------------------------------------------------------ Arrastrar y soltar

export type DropPosition = "before" | "inside" | "after";

export interface DropTarget {
  parentId: string | null;
  /** Índice entre los hijos actuales de `parentId`, antes del movimiento. */
  position: number;
}

export function canDrag(index: BinderIndex, ids: string[]): boolean {
  return ids.length > 0 && ids.every((id) => index.nodes[id] && !index.nodes[id]!.role);
}

export function resolveDrop(
  index: BinderIndex,
  draggedIds: string[],
  targetId: string,
  position: DropPosition,
): DropTarget | null {
  const target = index.nodes[targetId];
  if (!target || !canDrag(index, draggedIds)) return null;

  const parentId = position === "inside" ? targetId : target.parentId;
  // Nada puede acabar dentro de sí mismo o de un descendiente suyo.
  if (parentId && draggedIds.some((id) => isSelfOrAncestor(index, id, parentId))) return null;

  if (position === "inside") {
    return { parentId, position: childrenOf(index, targetId).length };
  }
  const siblings = childrenOf(index, target.parentId);
  const at = siblings.indexOf(targetId);
  return { parentId, position: position === "before" ? at : at + 1 };
}

/** Zona de soltado según la altura relativa del puntero dentro de la fila (0..1). */
export function dropPositionFor(ratio: number, allowInside: boolean): DropPosition {
  if (!allowInside) return ratio < 0.5 ? "before" : "after";
  if (ratio < 0.25) return "before";
  if (ratio > 0.75) return "after";
  return "inside";
}

// ------------------------------------------------------------------ Creación

export const DEFAULT_TITLES: Record<BinderNodeKind, string> = {
  folder: "Nueva carpeta",
  chapter: "Nuevo capítulo",
  scene: "Nueva escena",
  character: "Nuevo personaje",
  location: "Nuevo lugar",
  note: "Nueva nota",
};

function isContainer(node: BinderNodeMeta): boolean {
  return node.kind === "folder" || node.kind === "chapter";
}

/** Tipo de nodo más probable al crear dentro de `parentId`. */
export function defaultChildKind(index: BinderIndex, parentId: string | null): BinderNodeKind {
  if (!parentId) return "folder";
  const parent = index.nodes[parentId];
  switch (rootRoleOf(index, parentId)) {
    case "manuscript":
      return parent?.kind === "chapter" ? "scene" : "chapter";
    case "characters":
      return "character";
    case "world":
      return "location";
    default:
      return "note";
  }
}

/**
 * Dónde crear un nodo nuevo a partir del nodo enfocado: dentro si es un
 * contenedor (carpeta, capítulo o raíz del sistema), justo detrás si no. Nunca
 * en la papelera: en ese caso, al final del Manuscrito.
 */
export function insertionPoint(index: BinderIndex, focusedId: string | null): DropTarget {
  const manuscript = index.roots.manuscript ?? null;
  const fallback = { parentId: manuscript, position: childrenOf(index, manuscript).length };
  const node = focusedId ? index.nodes[focusedId] : undefined;
  if (!node || node.role === "trash" || isInTrash(index, node.id)) return fallback;

  if (isContainer(node) || node.role) {
    return { parentId: node.id, position: childrenOf(index, node.id).length };
  }
  const siblings = childrenOf(index, node.parentId);
  return { parentId: node.parentId, position: siblings.indexOf(node.id) + 1 };
}
