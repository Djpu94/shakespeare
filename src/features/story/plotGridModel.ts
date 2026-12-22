import type { PlotCell, PlotCellRole, PlotLine } from "../../types/backend";
import { parentKey, ROOT_KEY, type BinderIndex } from "../binder/binderModel";
import { manuscriptScenes, titleOf } from "./storyModel";

/** Clave de una celda, la misma que en `plots/plot_cells.json`. */
export const cellKey = (nodeId: string, lineId: string) => `${nodeId}::${lineId}`;

export const MIN_INTENSITY = 1;
export const MAX_INTENSITY = 5;
export const DEFAULT_INTENSITY = 3;
export const MAX_CELL_SUMMARY = 280;

export interface RoleInfo {
  value: PlotCellRole;
  label: string;
  /** Clases de la píldora (borde, fondo y texto). */
  pill: string;
}

/** Papeles en orden dramático. Los colores son sutiles: el de la trama manda. */
export const PLOT_ROLES: readonly RoleInfo[] = [
  { value: "setup", label: "Planteamiento", pill: "border-info/40 bg-info-soft text-info-ink" },
  { value: "escalation", label: "Escalada", pill: "border-warn-line bg-warn-soft text-warn-ink" },
  { value: "midpoint", label: "Punto medio", pill: "border-plum/40 bg-plum-soft text-plum-ink" },
  { value: "twist", label: "Giro", pill: "border-rose/40 bg-rose-soft text-rose-ink" },
  { value: "crisis", label: "Crisis", pill: "border-danger-line bg-danger-soft text-danger-ink" },
  { value: "payoff", label: "Resolución", pill: "border-accent-line bg-accent-soft text-accent-strong" },
  { value: "mention", label: "Mención", pill: "border-line bg-surface-2 text-ink-muted" },
  { value: "none", label: "Sin participación", pill: "border-dashed border-line text-ink-muted/70" },
];

const ROLE_BY_VALUE = new Map(PLOT_ROLES.map((r) => [r.value, r]));
export const roleInfo = (role: PlotCellRole): RoleInfo => ROLE_BY_VALUE.get(role) ?? PLOT_ROLES[6]!;

/** La trama está presente en la escena (cuenta para huecos y cobertura). */
export const isActive = (cell: PlotCell | undefined): cell is PlotCell => cell !== undefined && cell.role !== "none";

export function emptyCell(lineId: string, nodeId: string): PlotCell {
  return { lineId, nodeId, role: "mention", summary: "", intensity: DEFAULT_INTENSITY, characterIds: [] };
}

/** Lo mismo que hace el backend al guardar (para mostrarlo antes de confirmar). */
export function normalizeCell(cell: PlotCell): PlotCell | null {
  const summary = cell.summary.trim().slice(0, MAX_CELL_SUMMARY);
  if (cell.role === "none" && !summary) return null;
  const intensity = cell.intensity
    ? Math.min(MAX_INTENSITY, Math.max(MIN_INTENSITY, Math.round(cell.intensity)))
    : DEFAULT_INTENSITY;
  return { ...cell, summary, intensity, characterIds: [...new Set(cell.characterIds)] };
}

/** Aplica una edición a la lista de celdas (crea, sustituye o quita). */
export function applyCellEdit(cells: readonly PlotCell[], edit: PlotCell): PlotCell[] {
  const next = normalizeCell(edit);
  const at = cells.findIndex((c) => c.lineId === edit.lineId && c.nodeId === edit.nodeId);
  if (at === -1) return next ? [...cells, next] : [...cells];
  const out = [...cells];
  if (next) out[at] = next;
  else out.splice(at, 1);
  return out;
}

export const indexCells = (cells: readonly PlotCell[]) => new Map(cells.map((c) => [cellKey(c.nodeId, c.lineId), c]));

/** Filas: escenas y capítulos del manuscrito en orden de lectura (el del binder). */
export const plotRows = manuscriptScenes;

// ---------------------------------------------------------------------------
// Alertas de coherencia
// ---------------------------------------------------------------------------

export type PlotGridAlertKind =
  /** La trama supera `maxGapScenes` sin aparecer. */
  | "gap"
  /** Escena sin ninguna trama activa. */
  | "idleScene"
  /** La trama no tiene (o no alcanza) su resolución. */
  | "unresolved"
  /** Sigue apareciendo después de su escena de resolución. */
  | "afterResolution"
  /** Aún no aparece en ninguna escena. */
  | "notStarted";

export interface PlotGridAlert {
  id: string;
  kind: PlotGridAlertKind;
  severity: "warning" | "info";
  lineId: string | null;
  /** Escena a la que llevar al usuario (la primera del hueco, la sin trama…). */
  nodeId: string | null;
  /** Escenas afectadas (el hueco entero), para resaltarlas en la cuadrícula. */
  nodeIds: string[];
  message: string;
}

const scenes = (n: number) => (n === 1 ? "1 escena" : `${n} escenas`);

/**
 * Revisa la cuadrícula: huecos por encima de `maxGapScenes`, escenas sin
 * ninguna trama activa y tramas sin resolución. Puro y lineal en filas × tramas.
 */
export function plotGridAlerts(
  lines: readonly PlotLine[],
  cells: ReadonlyMap<string, PlotCell>,
  rows: readonly string[],
  index: BinderIndex,
): PlotGridAlert[] {
  const alerts: PlotGridAlert[] = [];
  const title = (id: string | null) => titleOf(index, id);

  for (const line of lines) {
    const name = `«${line.title}»`;
    const positions = rows.flatMap((id, i) => (isActive(cells.get(cellKey(id, line.id))) ? [i] : []));
    const resolvedBy = positions.find((i) => cells.get(cellKey(rows[i]!, line.id))?.role === "payoff");

    if (positions.length === 0) {
      alerts.push({
        id: `notStarted:${line.id}`,
        kind: "notStarted",
        severity: "info",
        lineId: line.id,
        nodeId: null,
        nodeIds: [],
        message: `${name} aún no aparece en ninguna escena.`,
      });
      continue;
    }

    const max = line.maxGapScenes;
    if (max) {
      const gap = (from: number, to: number) => rows.slice(from, to);
      for (let k = 1; k < positions.length; k++) {
        const before = positions[k - 1]!;
        const after = positions[k]!;
        const length = after - before - 1;
        if (length > max) {
          alerts.push({
            id: `gap:${line.id}:${rows[before]}`,
            kind: "gap",
            severity: "warning",
            lineId: line.id,
            nodeId: rows[before + 1]!,
            nodeIds: gap(before + 1, after),
            message: `${name}: ${scenes(length)} sin aparecer entre «${title(rows[before]!)}» y «${title(rows[after]!)}» (máximo ${max}).`,
          });
        }
      }
      // Tras su última aparición, si aún no se ha resuelto.
      const last = positions.at(-1)!;
      const trailing = rows.length - last - 1;
      if (trailing > max && resolvedBy === undefined) {
        alerts.push({
          id: `gap:${line.id}:end`,
          kind: "gap",
          severity: "warning",
          lineId: line.id,
          nodeId: rows[last + 1]!,
          nodeIds: gap(last + 1, rows.length),
          message: `${name} lleva ${scenes(trailing)} sin aparecer desde «${title(rows[last]!)}» (máximo ${max}).`,
        });
      }
    }

    const target = line.resolutionNodeId;
    if (target) {
      const at = rows.indexOf(target);
      if (at === -1) {
        alerts.push({
          id: `unresolved:${line.id}:gone`,
          kind: "unresolved",
          severity: "warning",
          lineId: line.id,
          nodeId: null,
          nodeIds: [],
          message: `La escena de resolución de ${name} ya no está en el manuscrito.`,
        });
      } else {
        if (!isActive(cells.get(cellKey(target, line.id)))) {
          alerts.push({
            id: `unresolved:${line.id}`,
            kind: "unresolved",
            severity: "warning",
            lineId: line.id,
            nodeId: target,
            nodeIds: [target],
            message: `${name} no aparece en su escena de resolución, «${title(target)}».`,
          });
        }
        const late = positions.filter((i) => i > at).map((i) => rows[i]!);
        if (late.length > 0) {
          alerts.push({
            id: `afterResolution:${line.id}`,
            kind: "afterResolution",
            severity: "info",
            lineId: line.id,
            nodeId: late[0]!,
            nodeIds: late,
            message: `${name} sigue apareciendo después de su resolución («${title(target)}»).`,
          });
        }
      }
    } else if (resolvedBy === undefined) {
      alerts.push({
        id: `unresolved:${line.id}`,
        kind: "unresolved",
        severity: "warning",
        lineId: line.id,
        nodeId: null,
        nodeIds: [],
        message: `${name} no tiene resolución: marca una celda como «Resolución» o fija su escena de resolución.`,
      });
    }
  }

  if (lines.length > 0) {
    for (const id of rows) {
      if (index.nodes[id]?.kind !== "scene") continue;
      if (lines.some((l) => isActive(cells.get(cellKey(id, l.id))))) continue;
      alerts.push({
        id: `idleScene:${id}`,
        kind: "idleScene",
        severity: "warning",
        lineId: null,
        nodeId: id,
        nodeIds: [id],
        message: `«${title(id)}» no hace avanzar ninguna trama.`,
      });
    }
  }
  return alerts;
}

// ---------------------------------------------------------------------------
// Reordenar filas
// ---------------------------------------------------------------------------

/**
 * Orden de lectura tras mover la fila `id` un puesto (`delta`) entre las filas
 * de su mismo capítulo o carpeta, con sus escenas hijas. `null` si no puede
 * moverse más en esa dirección. Coincide con lo que aplica el backend.
 */
export function rowsAfterMove(index: BinderIndex, rows: readonly string[], id: string, delta: -1 | 1): string[] | null {
  const node = index.nodes[id];
  if (!node) return null;
  const isRow = new Set(rows);
  const key = parentKey(node.parentId);
  const siblings = index.childrenOf[key] ?? [];
  const rowSiblings = siblings.filter((s) => isRow.has(s));
  const at = rowSiblings.indexOf(id);
  const other = rowSiblings[at + delta];
  if (at === -1 || other === undefined) return null;

  const swapped = siblings.map((s) => (s === id ? other : s === other ? id : s));
  const out: string[] = [];
  const visit = (k: string) => {
    for (const child of k === key ? swapped : (index.childrenOf[k] ?? [])) {
      if (isRow.has(child)) out.push(child);
      visit(child);
    }
  };
  visit(ROOT_KEY);
  return out;
}

/** Contraste mínimo del texto blanco sobre la cabecera de una trama (texto grande, WCAG AA). */
const MIN_CONTRAST = 3;

/** El color de una trama oscurecido lo justo para que se lea texto blanco encima. */
export function solidTone(color: string | null): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color ?? "")?.[1];
  if (!hex) return "#1f4d3a";
  let rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminance = () =>
    rgb
      .map((v) => v / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
      .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  while (1.05 / (luminance() + 0.05) < MIN_CONTRAST) rgb = rgb.map((v) => v * 0.97);
  return `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
}
