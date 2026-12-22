import { ArrowDown, ArrowUp, ChevronRight, Columns3 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { BinderNodeMeta, MetadataPatch, TaxonomyItem } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { useEditorStoreApi, useEditorUi, type PaneId } from "../../editor/editorStore";
import { formatNumber, percent } from "../../stats/statsModel";
import {
  cardIds,
  metricsOf,
  outlineRows,
  visibleWindow,
  type ColumnId,
  type SortKey,
  type SortState,
} from "../viewModel";
import { InlineSynopsis, ProgressBar, TargetInput, TaxonomyChip } from "./fields";
import { openNode } from "./openNode";
import { FirstSceneState, useManuscriptHasScenes } from "../../editor/components/FirstSceneState";

/** Vacío estable: un `[]` nuevo en cada render invalidaría el `useMemo` de las filas. */
const NO_TAXONOMY: readonly TaxonomyItem[] = [];

const ROW_HEIGHT = 44;
const COLUMNS_KEY = "skakespeare.outliner.columns";

interface ColumnDef {
  id: ColumnId;
  title: string;
  width: string;
  /** Ancho mínimo en rem: la suma fija el de la tabla, igual en cabecera y filas. */
  min: number;
  align?: "right";
}

const COLUMNS: ColumnDef[] = [
  { id: "synopsis", title: "Sinopsis", width: "minmax(12rem, 2fr)", min: 12 },
  { id: "words", title: "Palabras", width: "5.5rem", min: 5.5, align: "right" },
  { id: "target", title: "Objetivo", width: "5.5rem", min: 5.5, align: "right" },
  { id: "progress", title: "Progreso", width: "8rem", min: 8 },
  { id: "label", title: "Etiqueta", width: "8.5rem", min: 8.5 },
  { id: "status", title: "Estado", width: "8.5rem", min: 8.5 },
  { id: "keywords", title: "Palabras clave", width: "minmax(8rem, 1fr)", min: 8 },
  { id: "modified", title: "Modificado", width: "7rem", min: 7 },
];

const DEFAULT_COLUMNS: ColumnId[] = ["synopsis", "words", "target", "progress", "label", "status", "keywords"];

function loadColumns(): ColumnId[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? "null");
    if (Array.isArray(raw)) {
      const valid = raw.filter((id): id is ColumnId => COLUMNS.some((c) => c.id === id));
      if (valid.length > 0 || raw.length === 0) return valid;
    }
  } catch {
    // Preferencia corrupta o almacenamiento no disponible: columnas por defecto.
  }
  return DEFAULT_COLUMNS;
}

/**
 * Outliner: los nodos del grupo como tabla. Las filas se virtualizan (solo se
 * pintan las visibles), las columnas se eligen y se recuerdan, y cada celda
 * se edita en el sitio. Todo cambio va al binder (`tree.json`).
 */
export function Outliner({ pane, items }: { pane: PaneId; items: string[] }) {
  const binder = useBinderStoreApi();
  const ui = useEditorStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const taxonomy = useBinder((s) => s.snapshot?.taxonomy);
  // Manuscrito sin escenas: invitar a escribir la primera (tablero p15).
  const firstScene = !useManuscriptHasScenes() && items.includes(index.roots.manuscript ?? "");
  const current = useEditorUi((s) => s.panes[pane] ?? null);

  const [columns, setColumns] = useState<ColumnId[]>(loadColumns);
  const [sort, setSort] = useState<SortState | null>(null);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<string | null>(current);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(COLUMNS_KEY, JSON.stringify(columns));
    } catch {
      // Sin almacenamiento: las columnas valen para esta sesión.
    }
  }, [columns]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const measure = () => setViewport(el.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const labels = taxonomy?.labels ?? NO_TAXONOMY;
  const statuses = taxonomy?.statuses ?? NO_TAXONOMY;
  const keywords = taxonomy?.keywords ?? NO_TAXONOMY;
  const roots = useMemo(() => cardIds(index, items), [index, items]);
  const rows = useMemo(
    () => outlineRows(index, roots, collapsed, sort, { totals, labels, statuses, keywords }),
    [index, roots, collapsed, sort, totals, labels, statuses, keywords],
  );

  // Sin altura medida (primer pintado, tests) se pinta una ventana razonable.
  const { start, end } = visibleWindow(rows.length, ROW_HEIGHT, scrollTop, viewport || 30 * ROW_HEIGHT);
  const visible = columns.map((id) => COLUMNS.find((c) => c.id === id)!).filter(Boolean);
  const template: CSSProperties = { gridTemplateColumns: `minmax(17rem, 2fr) ${visible.map((c) => c.width).join(" ")}` };
  const minWidth = `${17 + visible.reduce((sum, c) => sum + c.min, 0)}rem`;

  const update = (id: string, patch: MetadataPatch) => void binder.getState().updateNodeMetadata([id], patch);
  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));
  const toggleCollapsed = (id: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const select = (id: string) => {
    setSelected(id);
    ui.getState().setCurrent(pane, id);
  };

  const words = roots.reduce((sum, id) => sum + (totals[id] ?? 0), 0);
  const container = items.length === 1 ? index.nodes[items[0]!] : undefined;
  const target = container?.targetWords ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-card text-[13.5px]">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line bg-canvas px-4 text-xs text-ink-muted">
        {sort ? (
          <button type="button" className="chip h-6 bg-accent-soft text-accent-strong hover:bg-accent-soft/70" onClick={() => setSort(null)}>
            Ordenado por {sort.key === "title" ? "título" : COLUMNS.find((c) => c.id === sort.key)?.title.toLowerCase()} ·
            volver al orden del binder
          </button>
        ) : (
          <span>Orden del binder</span>
        )}
        <span className="flex-1" />
        <ColumnPicker columns={columns} onChange={setColumns} />
      </div>
      <div
        ref={scroller}
        role="table"
        aria-label="Outliner"
        aria-rowcount={rows.length + 1}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        className="min-h-0 flex-1 overflow-auto"
      >
        <div role="rowgroup" className="sticky top-0 z-10 bg-surface-1" style={{ minWidth }}>
          <div role="row" aria-rowindex={1} style={template} className="grid border-b border-line text-[11px] font-medium tracking-[0.04em] text-ink-soft uppercase">
            <HeaderCell sortKey="title" title="Título" sort={sort} onSort={toggleSort} />
            {visible.map((c) => (
              <HeaderCell key={c.id} sortKey={c.id} title={c.title} align={c.align} sort={sort} onSort={toggleSort} />
            ))}
          </div>
        </div>
        <div role="rowgroup" className="relative" style={{ minWidth, height: rows.length * ROW_HEIGHT }}>
          {rows.slice(start, end).map((row, i) => {
            const node = index.nodes[row.id]!;
            const at = start + i;
            return (
              <div
                key={row.id}
                role="row"
                aria-rowindex={at + 2}
                aria-selected={selected === row.id}
                aria-level={sort ? undefined : row.depth + 1}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                onClick={() => select(row.id)}
                onDoubleClick={(event) => {
                  if (!(event.target as HTMLElement).closest("input, textarea, select, button")) {
                    openNode(binder, ui, pane, row.id);
                  }
                }}
                style={{ ...template, top: at * ROW_HEIGHT, height: ROW_HEIGHT }}
                className={`group absolute inset-x-0 grid items-center border-b border-line-soft ${
                  selected === row.id
                    ? "bg-accent-soft shadow-[inset_3px_0_0_var(--color-accent)]"
                    : row.hasChildren && !sort
                      ? "bg-panel font-medium hover:bg-surface-1"
                      : "hover:bg-panel"
                }`}
              >
                <TitleCell
                  node={node}
                  depth={row.depth}
                  hasChildren={row.hasChildren}
                  expanded={row.expanded}
                  onToggle={() => toggleCollapsed(row.id)}
                />
                {visible.map((c) => (
                  <Cell key={c.id} align={c.align}>
                    {renderCell(c.id, node, totals, { labels, statuses, keywords }, update)}
                  </Cell>
                ))}
              </div>
            );
          })}
        </div>
        {rows.length === 0 && (!firstScene ? <p className="p-6 text-center text-ink-muted">No hay nada que mostrar.</p> : <FirstSceneState />)}
      </div>
      <footer className="flex h-8 shrink-0 items-center gap-2 border-t border-line bg-surface-1 px-4 text-xs text-ink-muted tabular-nums">
        <span>
          {rows.length} {rows.length === 1 ? "fila" : "filas"}
        </span>
        <span>
          · {formatNumber(words)}
          {target ? ` / ${formatNumber(target)} palabras · ${percent(words / target)}` : " palabras"}
        </span>
      </footer>
    </div>
  );
}

function HeaderCell({
  sortKey,
  title,
  align,
  sort,
  onSort,
}: {
  sortKey: SortKey;
  title: string;
  align?: "right";
  sort: SortState | null;
  onSort(key: SortKey): void;
}) {
  const active = sort?.key === sortKey;
  return (
    <div
      role="columnheader"
      aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}
      className="px-2 py-1.5"
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`flex w-full items-center gap-1 rounded px-1 uppercase hover:text-ink ${
          align === "right" ? "justify-end" : ""
        } ${active ? "text-ink" : ""}`}
      >
        {title}
        {active && (sort.dir === 1 ? <ArrowUp className="size-3" aria-hidden /> : <ArrowDown className="size-3" aria-hidden />)}
      </button>
    </div>
  );
}

function Cell({ children, align }: { children: ReactNode; align?: "right" }) {
  return (
    <div role="cell" className={`min-w-0 px-2 ${align === "right" ? "text-right" : ""}`}>
      {children}
    </div>
  );
}

function TitleCell({
  node,
  depth,
  hasChildren,
  expanded,
  onToggle,
}: {
  node: BinderNodeMeta;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  onToggle(): void;
}) {
  const binder = useBinderStoreApi();
  const [editing, setEditing] = useState(false);
  return (
    <div role="cell" className="relative flex min-w-0 items-center gap-1 px-2" style={{ paddingLeft: `${0.5 + depth * 1.1}rem` }}>
      {hasChildren ? (
        <button
          type="button"
          aria-label={expanded ? `Plegar ${node.title}` : `Desplegar ${node.title}`}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
          className="grid size-5 shrink-0 place-items-center rounded text-ink-muted hover:bg-surface-2"
        >
          <ChevronRight className={`size-3.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
        </button>
      ) : (
        <span className="size-5 shrink-0" />
      )}
      <NodeIcon node={node} />
      {editing ? (
        <input
          autoFocus
          defaultValue={node.title}
          aria-label="Título"
          onBlur={(event) => {
            setEditing(false);
            void binder.getState().commitRename(node.id, event.target.value);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") setEditing(false);
          }}
          className="min-w-0 flex-1 rounded bg-surface-2 px-1 outline-none ring-1 ring-accent/60"
        />
      ) : (
        <span
          className={`min-w-0 flex-1 truncate ${hasChildren ? "font-medium" : ""}`}
          title="F2 para renombrar"
          tabIndex={0}
          onKeyDown={(event) => {
            if (event.key === "F2") setEditing(true);
          }}
        >
          {node.title}
        </span>
      )}
      {!editing && (
        <button
          type="button"
          aria-label={`Renombrar ${node.title}`}
          onClick={(event) => {
            event.stopPropagation();
            setEditing(true);
          }}
          className="absolute right-1 rounded bg-card px-1.5 py-0.5 text-[11px] text-ink-muted opacity-0 shadow-(--shadow-tab) hover:text-ink focus:opacity-100 group-hover:opacity-100"
        >
          Renombrar
        </button>
      )}
    </div>
  );
}

function renderCell(
  column: ColumnId,
  node: BinderNodeMeta,
  totals: Record<string, number>,
  taxonomy: { labels: readonly TaxonomyItem[]; statuses: readonly TaxonomyItem[]; keywords: readonly TaxonomyItem[] },
  update: (id: string, patch: MetadataPatch) => void,
): ReactNode {
  const metrics = metricsOf(node, totals);
  switch (column) {
    case "synopsis":
      return <InlineSynopsis nodeId={node.id} className="h-9 overflow-hidden py-0.5 text-xs leading-4 text-ink-muted focus:h-auto" />;
    case "words":
      return <span className="tabular-nums">{formatNumber(metrics.words)}</span>;
    case "target":
      return (
        <TargetInput
          label={`Objetivo de ${node.title}`}
          value={node.targetWords}
          onCommit={(value) => update(node.id, { targetWords: value })}
        />
      );
    case "progress":
      return <ProgressBar ratio={metrics.ratio} label={`Progreso de ${node.title}`} />;
    case "label":
      return (
        <TaxonomySelect
          label={`Etiqueta de ${node.title}`}
          items={taxonomy.labels}
          value={node.labelId}
          onChange={(labelId) => update(node.id, { labelId })}
        />
      );
    case "status":
      return (
        <TaxonomySelect
          label={`Estado de ${node.title}`}
          items={taxonomy.statuses}
          value={node.statusId}
          onChange={(statusId) => update(node.id, { statusId })}
        />
      );
    case "keywords":
      return <KeywordsCell node={node} keywords={taxonomy.keywords} update={update} />;
    case "modified":
      return <span className="text-xs text-ink-muted">{relativeTime(node.updatedAt)}</span>;
  }
}

function TaxonomySelect({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly TaxonomyItem[];
  value: string | null;
  onChange(value: string | null): void;
}) {
  const color = items.find((i) => i.id === value)?.color;
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color ?? "transparent" }} />
      <select
        aria-label={label}
        value={value ?? ""}
        onChange={(event) => onChange(event.target.value || null)}
        onClick={(event) => event.stopPropagation()}
        className="min-w-0 flex-1 truncate rounded bg-transparent py-0.5 text-xs outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/60"
      >
        <option value="">—</option>
        {items.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </span>
  );
}

function KeywordsCell({
  node,
  keywords,
  update,
}: {
  node: BinderNodeMeta;
  keywords: readonly TaxonomyItem[];
  update: (id: string, patch: MetadataPatch) => void;
}) {
  const own = node.keywordIds
    .map((id) => keywords.find((k) => k.id === id))
    .filter((k): k is TaxonomyItem => k !== undefined);
  const available = keywords.filter((k) => !node.keywordIds.includes(k.id));
  return (
    <span className="flex min-w-0 items-center gap-1 overflow-hidden">
      {own.map((k) => (
        <TaxonomyChip key={k.id} item={k} onRemove={() => update(node.id, { removeKeywordIds: [k.id] })} />
      ))}
      {available.length > 0 && (
        <select
          aria-label={`Añadir palabra clave a ${node.title}`}
          value=""
          onChange={(event) => event.target.value && update(node.id, { addKeywordIds: [event.target.value] })}
          onClick={(event) => event.stopPropagation()}
          className="w-6 shrink-0 cursor-pointer appearance-none rounded bg-transparent text-center text-xs text-ink-muted outline-none hover:bg-surface-2"
        >
          <option value="">+</option>
          {available.map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

function ColumnPicker({ columns, onChange }: { columns: ColumnId[]; onChange(columns: ColumnId[]): void }) {
  return (
    <details className="relative">
      <summary className="btn btn-sm cursor-pointer list-none">
        <Columns3 className="size-3.5" aria-hidden /> Columnas
      </summary>
      <fieldset className="popover absolute right-0 z-20 mt-1.5 w-48 p-2">
        <legend className="sr-only">Columnas visibles</legend>
        {COLUMNS.map((c) => (
          <label key={c.id} className="flex items-center gap-2 rounded px-1 py-0.5 text-ink hover:bg-surface-2">
            <input
              type="checkbox"
              checked={columns.includes(c.id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? COLUMNS.map((x) => x.id).filter((id) => id === c.id || columns.includes(id))
                    : columns.filter((id) => id !== c.id),
                )
              }
            />
            {c.title}
          </label>
        ))}
      </fieldset>
    </details>
  );
}

const relative = new Intl.RelativeTimeFormat("es", { numeric: "auto" });

function relativeTime(iso: string): string {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return "ahora";
}
