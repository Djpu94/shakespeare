import { AlertTriangle, ArrowDown, ArrowUp, ExternalLink, Info, Plus, Table2, X } from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";

import type { BinderNodeMeta, PlotCell, PlotLine } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { formatNumber } from "../../stats/statsModel";
import {
  cellKey,
  emptyCell,
  indexCells,
  isActive,
  MAX_INTENSITY,
  plotGridAlerts,
  plotRows,
  roleInfo,
  rowsAfterMove,
  type PlotGridAlert,
} from "../plotGridModel";
import { characterIds, labelOf, PLOT_CATEGORIES, titleOf } from "../storyModel";
import { escaletaOf, plotCellsOf, plotLinesOf, useStory, useStoryStoreApi } from "../storyStore";
import { BeatTag } from "./BeatTag";
import { PlotCellEditor } from "./PlotCellEditor";
import { newPlotLineInput, PlotLineForm } from "./PlotLineForm";
import { EmptyState, initialsOf, PrimaryButton, ViewHeader } from "./storyFields";

/** Columna de la cabecera de fila (título de la escena). */
const HEADER_COL = -1;
const PAGE_ROWS = 10;
const NO_ALERTS: readonly PlotGridAlert[] = [];

interface Position {
  row: string;
  col: number;
}

/**
 * Plot Grid: escenas (filas, en orden de lectura) × tramas (columnas). Cada
 * celda dice cómo participa la trama (papel, resumen, intensidad, personajes).
 *
 * Pensado para matrices grandes: una sola celda es tabulable (tabindex
 * itinerante), las flechas mueven el foco y solo se vuelven a pintar las filas
 * cuyo contenido cambia.
 */
export function PlotGrid() {
  const story = useStoryStoreApi();
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const lines = useStory(plotLinesOf);
  const cells = useStory(plotCellsOf);
  const escaleta = useStory(escaletaOf);
  const selectedLineId = useStory((s) => s.selectedLineId);

  const rows = useMemo(() => plotRows(index), [index]);
  const cellMap = useMemo(() => indexCells(cells), [cells]);
  const alerts = useMemo(() => plotGridAlerts(lines, cellMap, rows, index), [lines, cellMap, rows, index]);
  const { byLine, idleRows, gapCells } = useMemo(() => groupAlerts(alerts), [alerts]);
  const beatOf = useMemo(() => {
    const map = new Map<string, RowBeat>();
    for (const act of escaleta?.acts ?? [])
      for (const seq of act.sequences)
        for (const beat of seq.beats)
          for (const id of beat.linkedNodeIds)
            if (!map.has(id)) map.set(id, { id: beat.id, label: beat.tag || beat.title || "Beat" });
    return map;
  }, [escaleta]);
  const focus = useStory((s) => s.focus);
  const [flashRow, setFlashRow] = useState<string | null>(null);
  const movable = useMemo(
    () =>
      new Map(
        rows.map((id) => [id, { up: rowsAfterMove(index, rows, id, -1), down: rowsAfterMove(index, rows, id, 1) }]),
      ),
    [index, rows],
  );
  const characters = useMemo(() => characterIds(index).map((id) => ({ id, title: titleOf(index, id) })), [index]);

  const [active, setActive] = useState<Position | null>(null);
  const [editing, setEditing] = useState<{ pos: Position; style: CSSProperties } | null>(null);
  const [panel, setPanel] = useState<"alerts" | "line" | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const wantFocus = useRef(false);

  // Si la fila activa desaparece (borrada, a la papelera), el foco vuelve al principio.
  const current: Position | null = active && rows.includes(active.row) && active.col < lines.length ? active : null;
  const tabStop: Position | null =
    current ?? (rows[0] ? { row: rows[0], col: lines.length > 0 ? 0 : HEADER_COL } : null);

  const focusAt = useCallback((pos: Position) => {
    wantFocus.current = true;
    setActive({ ...pos });
  }, []);

  useEffect(() => {
    if (!wantFocus.current || !active) return;
    wantFocus.current = false;
    scroller.current?.querySelector<HTMLElement>(`[data-pos="${CSS.escape(`${active.row}|${active.col}`)}"]`)?.focus();
  }, [active]);

  // Salto desde la escaleta: se lleva la fila a la vista, se resalta y recibe el foco.
  useEffect(() => {
    if (focus?.kind !== "row") return;
    setFlashRow(focus.id);
    focusAt({ row: focus.id, col: HEADER_COL });
    const timer = setTimeout(() => setFlashRow(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [focus, focusAt]);

  const selectedLine = lines.find((l) => l.id === selectedLineId) ?? null;
  const showLine = panel === "line" && selectedLine !== null;
  const warnings = alerts.filter((a) => a.severity === "warning").length;

  const save = (cell: PlotCell) => void story.getState().upsertPlotCell(cell);
  const cellAt = (pos: Position): PlotCell | undefined => {
    const line = lines[pos.col];
    return line ? cellMap.get(cellKey(pos.row, line.id)) : undefined;
  };

  const openEditor = (pos: Position) => {
    const container = scroller.current;
    const td = container?.querySelector<HTMLElement>(`[data-pos="${CSS.escape(`${pos.row}|${pos.col}`)}"]`);
    if (!container || !td || pos.col < 0) return;
    const box = container.getBoundingClientRect();
    const rect = td.getBoundingClientRect();
    const width = 336;
    const left = Math.min(rect.left - box.left + container.scrollLeft, container.scrollWidth - width - 8);
    setActive(pos);
    setEditing({
      pos,
      style: { top: rect.bottom - box.top + container.scrollTop + 4, left: Math.max(8, left) },
    });
  };
  const closeEditor = () => {
    if (editing) focusAt(editing.pos);
    setEditing(null);
  };

  const moveRow = async (id: string, delta: -1 | 1) => {
    const order = delta < 0 ? movable.get(id)?.up : movable.get(id)?.down;
    if (!order) return;
    const ok = await story.getState().reorderPlotRows(order);
    // Al recolocar la fila el navegador le quita el foco: se le devuelve.
    if (ok && active) focusAt(active);
  };

  const open = (id: string) => {
    story.getState().setSection("writing");
    binder.getState().reveal(id);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    if (!current || !(event.target as HTMLElement).dataset.pos) return;
    const r = rows.indexOf(current.row);
    const last = lines.length - 1;
    const go = (row: number, col: number) => {
      event.preventDefault();
      const target = rows[Math.max(0, Math.min(rows.length - 1, row))]!;
      focusAt({ row: target, col: Math.max(HEADER_COL, Math.min(last, col)) });
    };
    const cell = cellAt(current);
    const line = lines[current.col];

    if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      void moveRow(current.row, event.key === "ArrowUp" ? -1 : 1);
      return;
    }
    switch (event.key) {
      case "ArrowUp":
        return go(r - 1, current.col);
      case "ArrowDown":
        return go(r + 1, current.col);
      case "ArrowLeft":
        return go(r, current.col - 1);
      case "ArrowRight":
        return go(r, current.col + 1);
      case "PageUp":
        return go(r - PAGE_ROWS, current.col);
      case "PageDown":
        return go(r + PAGE_ROWS, current.col);
      case "Home":
        return go(event.ctrlKey ? 0 : r, event.ctrlKey ? 0 : HEADER_COL);
      case "End":
        return go(event.ctrlKey ? rows.length - 1 : r, last);
    }
    if (current.col === HEADER_COL) {
      if (event.key === "Enter") {
        event.preventDefault();
        open(current.row);
      }
      return;
    }
    if (!line) return;
    if (event.key === "Enter" || event.key === "F2") {
      event.preventDefault();
      openEditor(current);
    } else if (event.key === " ") {
      event.preventDefault();
      // Espacio: marca la trama en la escena (o la desmarca, conservando la nota).
      save(
        isActive(cell) ? { ...cell, role: "none" } : { ...(cell ?? emptyCell(line.id, current.row)), role: "mention" },
      );
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      if (cell) save({ ...cell, role: "none", summary: "" });
    } else if (/^[1-5]$/.test(event.key) && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      const base = cell ?? emptyCell(line.id, current.row);
      save({ ...base, role: base.role === "none" ? "mention" : base.role, intensity: Number(event.key) });
    }
  };

  // Las filas memorizadas no se repintan por cada cambio: llaman a la versión
  // actual de estos manejadores (con el orden de filas vigente) vía la ref.
  const handlers = useRef({ moveRow, openEditor, open });
  handlers.current = { moveRow, openEditor, open };

  const jumpTo = (alert: PlotGridAlert) => {
    if (!alert.nodeId) {
      if (alert.lineId) {
        story.getState().selectLine(alert.lineId);
        setPanel("line");
      }
      return;
    }
    const col = alert.lineId ? lines.findIndex((l) => l.id === alert.lineId) : HEADER_COL;
    focusAt({ row: alert.nodeId, col });
  };

  const create = async () => {
    const id = await story.getState().savePlotLine(newPlotLineInput(lines.length));
    if (id) setPanel("line");
  };

  const editingLine = editing ? lines[editing.pos.col] : undefined;
  const editingCell = editing ? cellAt(editing.pos) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title="Plot Grid"
        icon={Table2}
        subtitle={`${rows.length} ${rows.length === 1 ? "escena" : "escenas"} × ${lines.length} ${lines.length === 1 ? "trama" : "tramas"}`}
      >
        <button
          type="button"
          aria-pressed={panel === "alerts"}
          onClick={() => setPanel(panel === "alerts" ? null : "alerts")}
          className={`btn ${warnings > 0 ? "border-warn-line text-warn-ink" : "text-ink-muted"} ${
            panel === "alerts" ? (warnings > 0 ? "bg-warn-soft" : "bg-surface-2") : ""
          }`}
        >
          <AlertTriangle className="size-3.5" aria-hidden />
          Alertas ({alerts.length})
        </button>
        <PrimaryButton icon={Plus} onClick={() => void create()}>
          Nueva trama
        </PrimaryButton>
      </ViewHeader>

      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={scroller} className="relative min-h-0 flex-1 overflow-auto">
            {lines.length === 0 ? (
              <EmptyState>
                Crea una trama (la principal, una subtrama, el arco de un personaje…) para seguir cómo participa en cada
                escena.
              </EmptyState>
            ) : rows.length === 0 ? (
              <EmptyState>El manuscrito aún no tiene escenas.</EmptyState>
            ) : (
              <table
                role="grid"
                aria-label="Plot Grid"
                aria-rowcount={rows.length + 1}
                aria-colcount={lines.length + 1}
                onKeyDown={onKeyDown}
                className="border-separate border-spacing-0 bg-surface-0 text-[12.5px]"
              >
                <thead>
                  <tr>
                    <th
                      scope="col"
                      className="sticky top-0 left-0 z-30 h-[58px] w-72 min-w-72 border-r border-b border-line bg-canvas px-3.5 text-left align-middle"
                    >
                      <span className="section-label">Escena</span>
                    </th>
                    {lines.map((line) => (
                      <ColumnHeader
                        key={line.id}
                        line={line}
                        alerts={byLine.get(line.id) ?? NO_ALERTS}
                        selected={showLine && line.id === selectedLine?.id}
                        onSelect={() => {
                          const same = showLine && line.id === selectedLine?.id;
                          story.getState().selectLine(same ? null : line.id);
                          setPanel(same ? null : "line");
                        }}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((id, i) => {
                    const node = index.nodes[id]!;
                    return (
                      <GridRow
                        key={id}
                        node={node}
                        position={i + 1}
                        words={totals[id] ?? 0}
                        beat={beatOf.get(id)}
                        flash={flashRow === id}
                        onBeat={(beatId) => story.getState().revealBeat(beatId)}
                        idle={idleRows.has(id)}
                        lines={lines}
                        cells={cellMap}
                        gaps={gapCells}
                        names={index}
                        tabCol={tabStop?.row === id ? tabStop.col : null}
                        activeCol={current?.row === id ? current.col : null}
                        canUp={movable.get(id)?.up != null}
                        canDown={movable.get(id)?.down != null}
                        onFocusCell={(col) => setActive({ row: id, col })}
                        onEdit={(col) => handlers.current.openEditor({ row: id, col })}
                        onMove={(delta) => void handlers.current.moveRow(id, delta)}
                        onOpen={() => handlers.current.open(id)}
                      />
                    );
                  })}
                </tbody>
              </table>
            )}
            {editing && editingLine && (
              <PlotCellEditor
                key={`${editing.pos.row}|${editing.pos.col}`}
                cell={editingCell ?? emptyCell(editingLine.id, editing.pos.row)}
                exists={editingCell !== undefined}
                line={editingLine}
                sceneTitle={titleOf(index, editing.pos.row)}
                characters={characters}
                style={editing.style}
                onSave={(cell) => {
                  save(cell);
                  closeEditor();
                }}
                onClear={() => {
                  save({ ...(editingCell ?? emptyCell(editingLine.id, editing.pos.row)), role: "none", summary: "" });
                  closeEditor();
                }}
                onClose={closeEditor}
              />
            )}
          </div>
          {lines.length > 0 && rows.length > 0 && (
            <footer className="flex h-8 shrink-0 items-center gap-2.5 overflow-hidden border-t border-line bg-surface-1 px-4 text-[11.5px] text-ink-muted">
              <Kbd>↑↓←→</Kbd> moverse <Kbd>Intro</Kbd> editar <Kbd>Espacio</Kbd> marcar <Kbd>1–5</Kbd> intensidad
              <Kbd>Supr</Kbd> vaciar <Kbd>Alt+↑↓</Kbd> mover escena
            </footer>
          )}
        </div>

        {panel === "alerts" && <AlertsPanel alerts={alerts} onJump={jumpTo} onClose={() => setPanel(null)} />}
        {showLine && selectedLine && (
          <aside
            aria-label="Detalle de la trama"
            className="flex w-[22rem] shrink-0 flex-col border-l border-line bg-panel"
          >
            <PanelHeader title="Trama" closeLabel="Cerrar detalle de la trama" onClose={() => setPanel(null)} />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <PlotLineForm
                key={selectedLine.id}
                line={selectedLine}
                first={lines[0]?.id === selectedLine.id}
                last={lines.at(-1)?.id === selectedLine.id}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function groupAlerts(alerts: readonly PlotGridAlert[]) {
  const byLine = new Map<string, PlotGridAlert[]>();
  const idleRows = new Set<string>();
  const gapCells = new Set<string>();
  for (const alert of alerts) {
    if (alert.lineId) {
      const list = byLine.get(alert.lineId) ?? [];
      list.push(alert);
      byLine.set(alert.lineId, list);
    }
    if (alert.kind === "idleScene" && alert.nodeId) idleRows.add(alert.nodeId);
    if (alert.kind === "gap" && alert.lineId) {
      for (const id of alert.nodeIds) gapCells.add(cellKey(id, alert.lineId));
    }
  }
  return { byLine, idleRows, gapCells };
}

function Kbd({ children }: { children: string }) {
  return <kbd className="kbd h-5 font-sans text-[10.5px]">{children}</kbd>;
}

function PanelHeader({ title, closeLabel, onClose }: { title: string; closeLabel: string; onClose(): void }) {
  return (
    <header className="flex h-12 shrink-0 items-center px-4 pt-1">
      <span className="serif-title flex-1 text-base">{title}</span>
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="btn btn-ghost btn-sm btn-icon"
      >
        <X className="size-4" aria-hidden />
      </button>
    </header>
  );
}

function ColumnHeader({
  line,
  alerts,
  selected,
  onSelect,
}: {
  line: PlotLine;
  alerts: readonly PlotGridAlert[];
  selected: boolean;
  onSelect(): void;
}) {
  const color = line.color ?? "var(--color-accent)";
  const warnings = alerts.filter((a) => a.severity === "warning");
  return (
    <th
      scope="col"
      className={`sticky top-0 z-20 h-[58px] w-56 min-w-56 border-r border-b border-line p-0 text-left align-middle ${
        warnings.length > 0 ? "bg-warn-soft" : "bg-canvas"
      }`}
    >
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Trama ${line.title}`}
        title={alerts.length > 0 ? alerts.map((a) => a.message).join("\n") : "Ver y editar la trama"}
        onClick={onSelect}
        className={`flex w-full items-start gap-2 px-3.5 py-2 text-left transition-colors hover:bg-surface-2/50 ${
          selected ? "shadow-[inset_0_-2px_0_var(--color-accent)]" : ""
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-[7px] truncate text-[13px] font-semibold text-ink">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />
            <span className="truncate">{line.title}</span>
          </span>
          <span className="block truncate text-[11.5px] font-normal text-ink-muted">
            {labelOf(PLOT_CATEGORIES, line.category)}
          </span>
          {warnings.length > 0 && (
            <span className="mt-0.5 flex items-center gap-1 text-[11.5px] font-medium text-warn-ink">
              <AlertTriangle className="size-3 shrink-0" aria-hidden />
              {warnings.length === 1 ? "1 alerta" : `${warnings.length} alertas`}
            </span>
          )}
        </span>
      </button>
    </th>
  );
}

interface GridRowProps {
  node: BinderNodeMeta;
  position: number;
  words: number;
  beat: RowBeat | undefined;
  /** Recién llegada desde la escaleta. */
  flash: boolean;
  idle: boolean;
  lines: readonly PlotLine[];
  cells: ReadonlyMap<string, PlotCell>;
  gaps: ReadonlySet<string>;
  /** Índice del binder, solo para nombrar personajes. */
  names: { nodes: Record<string, BinderNodeMeta> };
  /** Columna tabulable de esta fila (`null`: ninguna). */
  tabCol: number | null;
  activeCol: number | null;
  canUp: boolean;
  canDown: boolean;
  onFocusCell(col: number): void;
  onEdit(col: number): void;
  onMove(delta: -1 | 1): void;
  onOpen(): void;
  onBeat(beatId: string): void;
}

/** Primer beat de la escaleta que enlaza la escena. */
interface RowBeat {
  id: string;
  label: string;
}

const FLASH_MS = 2400;

/**
 * Una fila. Solo se vuelve a pintar si cambia algo suyo: mover el foco por la
 * cuadrícula repinta dos filas, no todas.
 */
const GridRow = memo(function GridRow(props: GridRowProps) {
  const { node, lines, cells, gaps, tabCol, activeCol, idle } = props;
  const chapter = node.kind === "chapter";
  const headerPos = `${node.id}|${HEADER_COL}`;
  return (
    <tr data-flash={props.flash || undefined}>
      <th
        scope="row"
        data-pos={headerPos}
        tabIndex={tabCol === HEADER_COL ? 0 : -1}
        onFocus={() => props.onFocusCell(HEADER_COL)}
        className={`group/row sticky left-0 z-10 w-72 min-w-72 scroll-mt-16 scroll-ml-0 border-r border-b border-line-soft px-3.5 py-2.5 text-left align-top font-normal outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset ${
          props.flash
            ? "bg-accent-soft shadow-[inset_3px_0_0_var(--color-accent)]"
            : idle
              ? "bg-warn-tint shadow-[inset_3px_0_0_var(--color-warn)]"
              : chapter
                ? "bg-panel"
                : "bg-surface-0"
        }`}
      >
        <div className="flex items-start gap-2">
          <span className="mt-0.5 w-6 shrink-0 text-right text-[11px] tabular-nums text-ink-muted">
            {props.position}
          </span>
          <NodeIcon node={node} />
          <span className={`min-w-0 flex-1 truncate ${chapter ? "font-semibold" : ""}`} title={node.title}>
            {node.title}
          </span>
          <span className="flex shrink-0 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
            <RowButton label={`Subir «${node.title}»`} disabled={!props.canUp} onClick={() => props.onMove(-1)}>
              <ArrowUp className="size-3.5" />
            </RowButton>
            <RowButton label={`Bajar «${node.title}»`} disabled={!props.canDown} onClick={() => props.onMove(1)}>
              <ArrowDown className="size-3.5" />
            </RowButton>
            <RowButton label={`Abrir «${node.title}»`} onClick={props.onOpen}>
              <ExternalLink className="size-3.5" />
            </RowButton>
          </span>
        </div>
        <div className="ml-8 mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
          {props.beat && (
            <button
              type="button"
              tabIndex={-1}
              title="Ver el beat en la escaleta"
              aria-label={`Ver el beat «${props.beat.label}» en la escaleta`}
              onClick={() => props.onBeat(props.beat!.id)}
              className="rounded-full hover:ring-1 hover:ring-accent/60"
            >
              <BeatTag tag={props.beat.label} />
            </button>
          )}
          <span className="tabular-nums">{formatNumber(props.words)} pal.</span>
        </div>
        {idle && (
          <p className="ml-8 mt-1 flex items-center gap-1 text-[11px] text-warn-ink">
            <AlertTriangle className="size-3" aria-hidden /> Escena sin avance de trama
          </p>
        )}
      </th>
      {lines.map((line, col) => {
        const key = cellKey(node.id, line.id);
        return (
          <GridCell
            key={line.id}
            pos={`${node.id}|${col}`}
            line={line}
            sceneTitle={node.title}
            cell={cells.get(key)}
            inGap={gaps.has(key)}
            names={props.names}
            tabbable={tabCol === col}
            active={activeCol === col}
            onFocus={() => props.onFocusCell(col)}
            onEdit={() => props.onEdit(col)}
          />
        );
      })}
    </tr>
  );
}, sameRow);

function sameRow(a: GridRowProps, b: GridRowProps): boolean {
  if (
    a.node !== b.node ||
    a.position !== b.position ||
    a.words !== b.words ||
    a.beat?.id !== b.beat?.id ||
    a.beat?.label !== b.beat?.label ||
    a.flash !== b.flash ||
    a.idle !== b.idle ||
    a.lines !== b.lines ||
    a.tabCol !== b.tabCol ||
    a.activeCol !== b.activeCol ||
    a.canUp !== b.canUp ||
    a.canDown !== b.canDown
  ) {
    return false;
  }
  // Las celdas y huecos de esta fila (no los de toda la cuadrícula).
  for (const line of a.lines) {
    const key = cellKey(a.node.id, line.id);
    if (a.cells.get(key) !== b.cells.get(key) || a.gaps.has(key) !== b.gaps.has(key)) return false;
  }
  // Personajes renombrados: cambia el índice; basta con mirar los que aparecen.
  for (const line of a.lines) {
    for (const id of a.cells.get(cellKey(a.node.id, line.id))?.characterIds ?? []) {
      if (a.names.nodes[id]?.title !== b.names.nodes[id]?.title) return false;
    }
  }
  return true;
}

function RowButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick(): void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className="rounded-md p-1 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-25"
    >
      {children}
    </button>
  );
}

function GridCell({
  pos,
  line,
  sceneTitle,
  cell,
  inGap,
  names,
  tabbable,
  active,
  onFocus,
  onEdit,
}: {
  pos: string;
  line: PlotLine;
  sceneTitle: string;
  cell: PlotCell | undefined;
  inGap: boolean;
  names: { nodes: Record<string, BinderNodeMeta> };
  tabbable: boolean;
  active: boolean;
  onFocus(): void;
  onEdit(): void;
}) {
  const color = line.color ?? "#3F6B58";
  const role = cell ? roleInfo(cell.role) : null;
  const present = isActive(cell);
  const label = cell
    ? `«${line.title}» en «${sceneTitle}»: ${role!.label}${present ? `, intensidad ${cell.intensity}` : ""}${cell.summary ? `. ${cell.summary}` : ""}`
    : `«${line.title}» en «${sceneTitle}»: vacía`;

  return (
    <td
      role="gridcell"
      data-pos={pos}
      tabIndex={tabbable ? 0 : -1}
      aria-label={label}
      aria-selected={active}
      onFocus={onFocus}
      onDoubleClick={onEdit}
      title={inGap ? "Hueco: la trama lleva demasiadas escenas sin aparecer" : undefined}
      className={`group/cell h-[5.75rem] w-56 min-w-56 scroll-mt-16 scroll-ml-72 border-r border-b border-line-soft px-3 py-2.5 align-top outline-none ${
        active ? "relative z-[1] shadow-[inset_0_0_0_2px_var(--color-accent)]" : ""
      } ${inGap && !present ? "bg-warn-tint" : "bg-surface-0 hover:bg-card"}`}
    >
      {cell ? (
        <div className={`flex h-full flex-col gap-1.5 ${present ? "" : "rounded-lg border border-dashed border-line-strong px-2 py-1.5"}`}>
          <div className="flex items-center gap-1.5">
            <span
              className={`chip h-[22px] px-[9px] text-[11.5px] font-semibold ${present ? "" : role!.pill}`}
              style={
                present
                  ? {
                      background: `color-mix(in srgb, ${color} 16%, #fffcf6)`,
                      color: `color-mix(in srgb, ${color} 72%, #2a251f)`,
                    }
                  : undefined
              }
            >
              {role!.label}
            </span>
          </div>
          {cell.summary && (
            <p className={`line-clamp-2 text-[12.5px] leading-[1.4] ${present ? "text-ink" : "text-ink-muted italic"}`}>
              {cell.summary}
            </p>
          )}
          {present && <IntensityMeter value={cell.intensity} color={color} />}
          {cell.characterIds.length > 0 && (
            <div className="mt-auto flex -space-x-1">
              {cell.characterIds.slice(0, 4).map((id) => (
                <span
                  key={id}
                  title={names.nodes[id]?.title}
                  className="grid size-[18px] place-items-center rounded-full bg-surface-1 text-[8px] font-bold text-ink-soft ring-2 ring-surface-0"
                >
                  {initialsOf(names.nodes[id]?.title ?? "?")}
                </span>
              ))}
              {cell.characterIds.length > 4 && (
                <span className="pl-1.5 text-[10px] text-ink-muted">+{cell.characterIds.length - 4}</span>
              )}
            </div>
          )}
        </div>
      ) : (
        <div aria-hidden className="grid h-full place-items-center text-lg text-[#C9BDAA]">
          {active ? <Plus className="size-4 text-accent" /> : (
            <>
              <span className="group-hover/cell:hidden">·</span>
              <Plus className="hidden size-4 text-ink-muted group-hover/cell:block" />
            </>
          )}
        </div>
      )}
    </td>
  );
}

function IntensityMeter({ value, color }: { value: number; color: string }) {
  return (
    <span aria-hidden className="mt-auto flex gap-[3px]" title={`Intensidad ${value} / ${MAX_INTENSITY}`}>
      {Array.from({ length: MAX_INTENSITY }, (_, i) => (
        <span
          key={i}
          className="size-[7px] rounded-full"
          style={i < value ? { background: color } : { boxShadow: `inset 0 0 0 1.25px ${color}`, opacity: 0.55 }}
        />
      ))}
    </span>
  );
}

function AlertsPanel({
  alerts,
  onJump,
  onClose,
}: {
  alerts: readonly PlotGridAlert[];
  onJump(alert: PlotGridAlert): void;
  onClose(): void;
}) {
  return (
    <aside aria-label="Alertas de coherencia" className="flex w-[300px] shrink-0 flex-col border-l border-line bg-panel">
      <PanelHeader title={`Alertas (${alerts.length})`} closeLabel="Cerrar alertas" onClose={onClose} />
      {alerts.length === 0 ? (
        <p className="m-4 rounded-xl border border-accent-line bg-[#F2F7F3] p-4 text-[13px] leading-relaxed text-accent-strong">
          Todo en orden: ninguna trama se pierde y cada escena avanza alguna.
        </p>
      ) : (
        <ul className="min-h-0 flex-1 space-y-2.5 overflow-y-auto px-4 pb-4">
          {alerts.map((alert) => (
            <li key={alert.id}>
              <button
                type="button"
                onClick={() => onJump(alert)}
                className={`flex w-full items-start gap-2.5 rounded-xl border px-3.5 py-3 text-left text-[13px] leading-snug transition-colors ${
                  alert.severity === "warning"
                    ? "border-warn-line bg-warn-tint hover:bg-warn-soft"
                    : "border-line bg-surface-0 hover:border-line-strong"
                }`}
              >
                {alert.severity === "warning" ? (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#9A5F0E]" aria-hidden />
                ) : (
                  <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
                )}
                <span className="text-ink">{alert.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
