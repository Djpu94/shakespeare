import { Check, CirclePlus, Filter, LayoutGrid, SlidersHorizontal } from "lucide-react";
import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import type { BinderNodeMeta, PlotLine, TaxonomyItem } from "../../../types/backend";
import { childrenOf, DEFAULT_TITLES, defaultChildKind, type DropPosition } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { sceneTrail, splitTitle } from "../../binder/sceneLabel";
import { useEditorStoreApi, useEditorUi, type PaneId } from "../../editor/editorStore";
import { formatNumber, percent } from "../../stats/statsModel";
import { allBeats } from "../../story/escaletaModel";
import { isActive } from "../../story/plotGridModel";
import { escaletaOf, plotCellsOf, plotLinesOf, useStory } from "../../story/storyStore";
import { cardContainer, cardIds, metricsOf, sceneIds } from "../viewModel";
import { InlineSynopsis, StatusChip, TaxonomyChip, wordsLabel } from "./fields";
import { openNode } from "./openNode";
import { FirstSceneState, useManuscriptHasScenes } from "../../editor/components/FirstSceneState";

const DRAG_TYPE = "application/x-skakespeare-node";

/**
 * Corkboard: una tarjeta por hijo del nodo seleccionado (o por cada nodo de
 * una selección múltiple). Reordenar mueve los nodos en el binder, así que
 * binder, Scrivenings y Plot Grid ven el mismo orden.
 */
export function Corkboard({ pane, items }: { pane: PaneId; items: string[] }) {
  const binder = useBinderStoreApi();
  const ui = useEditorStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const taxonomy = useBinder((s) => s.snapshot?.taxonomy);
  // Manuscrito sin escenas: invitar a escribir la primera (tablero p15).
  const firstScene = !useManuscriptHasScenes() && items.includes(index.roots.manuscript ?? "");
  const current = useEditorUi((s) => s.panes[pane] ?? null);
  const [selected, setSelected] = useState<string | null>(current);
  const [drop, setDrop] = useState<{ id: string; side: DropPosition } | null>(null);
  const dragged = useRef<string | null>(null);
  const board = useRef<HTMLDivElement>(null);

  const container = cardContainer(index, items);
  const children = cardIds(index, items);
  // Un acto solo tiene capítulos: de entrada se enseñan sus escenas, como en la lámina.
  const onlyFolders =
    container !== null &&
    index.nodes[container]?.role == null &&
    children.length > 0 &&
    children.every((id) => childrenOf(index, id).length > 0);
  const [deep, setDeep] = useState<boolean | null>(null);
  const showScenes = deep ?? onlyFolders;
  const nested = container !== null && children.some((id) => childrenOf(index, id).length > 0);
  const [compact, setCompact] = useState(false);
  const [filter, setFilter] = useState("");
  const all = showScenes && container ? sceneIds(index, container) : children;
  const cards = filter
    ? all.filter((id) => index.nodes[id]!.labelId === filter || index.nodes[id]!.statusId === filter)
    : all;
  const story = useCardStory();
  const containerNode = container ? index.nodes[container] : undefined;

  const select = (id: string) => {
    setSelected(id);
    // El inspector sigue a la tarjeta (si es un documento del grupo).
    ui.getState().setCurrent(pane, id);
  };

  const move = (id: string, targetId: string, side: DropPosition) => {
    if (id === targetId) return;
    void binder.getState().dropOn([id], targetId, side, { select: false });
  };

  const focusCard = (id: string | undefined) => {
    if (!id) return;
    board.current?.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`)?.focus();
  };

  const onCardKeyDown = (event: KeyboardEvent<HTMLElement>, id: string, at: number) => {
    const back = event.key === "ArrowLeft" || event.key === "ArrowUp";
    const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
    if (event.altKey && (back || forward)) {
      // Alt+flechas: reordenar sin ratón.
      event.preventDefault();
      const neighbour = cards[at + (forward ? 1 : -1)];
      if (neighbour) move(id, neighbour, forward ? "after" : "before");
      requestAnimationFrame(() => focusCard(id));
    } else if (back || forward) {
      event.preventDefault();
      const next = cards[at + (forward ? 1 : -1)];
      if (next) {
        select(next);
        focusCard(next);
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      openNode(binder, ui, pane, id);
    }
  };

  const onDragOver = (event: DragEvent<HTMLElement>, id: string) => {
    if (!dragged.current || dragged.current === id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    const box = event.currentTarget.getBoundingClientRect();
    const side: DropPosition = event.clientX < box.left + box.width / 2 ? "before" : "after";
    if (drop?.id !== id || drop.side !== side) setDrop({ id, side });
  };

  const addCard = async () => {
    if (!container) return;
    // Con las escenas a la vista, la nueva va al final del último capítulo.
    const last = showScenes ? all.at(-1) : undefined;
    const parent = (last && index.nodes[last]?.parentId) ?? container;
    const kind = defaultChildKind(index, parent);
    const created = await binder
      .getState()
      .insertNode(parent, kind, DEFAULT_TITLES[kind], childrenOf(index, parent).length);
    if (created) {
      setSelected(created);
      requestAnimationFrame(() => focusCard(created));
    }
  };

  const boardWords = container ? totals[container] ?? 0 : cards.reduce((sum, id) => sum + (totals[id] ?? 0), 0);
  const boardTarget = containerNode?.targetWords ?? null;

  return (
    <div className="dot-grid flex h-full min-h-0 flex-col">
      <header className="flex shrink-0 flex-wrap items-end gap-x-4 gap-y-1 px-6 pt-5 pb-1">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="truncate font-serif text-xl leading-tight tracking-wide uppercase">
            {containerNode?.title ?? "Selección"}
          </h2>
          <p className="mt-1 text-[13px] text-ink-muted tabular-nums">
            {wordsLabel(boardWords, null)} • {cards.length} {cards.length === 1 ? "tarjeta" : "tarjetas"}
            {boardTarget ? ` • ${percent(boardWords / boardTarget)} del objetivo` : ""}
          </p>
        </div>
        <div className="-mr-2 flex flex-wrap items-center">
          {container && !firstScene && (
            <button type="button" className="act" onClick={() => void addCard()}>
              <CirclePlus className="size-4" aria-hidden /> Nueva tarjeta
            </button>
          )}
          {nested && (
            <label className="act">
              <SlidersHorizontal className="size-4" aria-hidden /> Mostrar:
              <select
                aria-label="Qué tarjetas mostrar"
                value={showScenes ? "scenes" : "children"}
                onChange={(e) => setDeep(e.target.value === "scenes")}
              >
                <option value="scenes">Escenas</option>
                <option value="children">Carpetas</option>
              </select>
            </label>
          )}
          <label className="act">
            <Filter className="size-4" aria-hidden />
            <select aria-label="Filtrar tarjetas" value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">Filtrar por etiqueta</option>
              <optgroup label="Etiqueta">
                {(taxonomy?.labels ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Estado">
                {(taxonomy?.statuses ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </label>
          <label className="act">
            <LayoutGrid className="size-4" aria-hidden /> Vista:
            <select
              aria-label="Tamaño de las tarjetas"
              value={compact ? "compact" : "grid"}
              onChange={(e) => setCompact(e.target.value === "compact")}
            >
              <option value="grid">Cuadrícula</option>
              <option value="compact">Compacta</option>
            </select>
          </label>
        </div>
      </header>
      <div
        ref={board}
        role="list"
        aria-label="Corkboard"
        data-compact={compact || undefined}
        className="corkboard grid min-h-0 flex-1 auto-rows-min content-start gap-5 overflow-y-auto px-6 pt-4 pb-6"
        onDragEnd={() => {
          dragged.current = null;
          setDrop(null);
        }}
      >
        {cards.map((id, at) => {
          const node = index.nodes[id]!;
          return (
            <Card
              key={id}
              node={node}
              trail={sceneTrail(index, id)}
              plots={story.plotsOf(id)}
              cast={story.castOf(id).map((c) => index.nodes[c]?.title.split(" ")[0] ?? "").filter(Boolean)}
              linked={story.linked.has(id)}
              compact={compact}
              words={totals[id] ?? 0}
              labels={taxonomy?.labels ?? []}
              statuses={taxonomy?.statuses ?? []}
              keywords={taxonomy?.keywords ?? []}
              selected={selected === id}
              dropSide={drop?.id === id ? drop.side : null}
              onSelect={() => select(id)}
              onOpen={() => openNode(binder, ui, pane, id)}
              onKeyDown={(event) => onCardKeyDown(event, id, at)}
              onDragStart={(event) => {
                dragged.current = id;
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData(DRAG_TYPE, id);
                event.dataTransfer.setData("text/plain", node.title);
              }}
              onDragOver={(event) => onDragOver(event, id)}
              onDrop={(event) => {
                event.preventDefault();
                const source = dragged.current ?? event.dataTransfer.getData(DRAG_TYPE);
                const side = drop?.id === id ? drop.side : "before";
                dragged.current = null;
                setDrop(null);
                if (source) move(source, id, side);
              }}
            />
          );
        })}
        {container && !firstScene && (
          <button
            type="button"
            onClick={() => void addCard()}
            className="flex min-h-44 cursor-pointer flex-col items-start justify-start gap-2 rounded-lg border-[1.5px] border-dashed border-line-strong bg-canvas/60 p-4 text-left transition-colors hover:border-accent hover:bg-surface-0/70"
          >
            <span className="font-serif text-[19px] font-medium">+ Nueva tarjeta…</span>
            <span className="text-[13px] leading-normal text-ink-muted">
              Crea una escena aquí para escribir su sinopsis y asignarle tramas.
            </span>
          </button>
        )}
        {cards.length === 0 && (!container || firstScene) && (
          <div className="col-span-full">
            {!firstScene ? <p className="p-6 text-center text-sm text-ink-muted">No hay nada que mostrar.</p> : <FirstSceneState />}
          </div>
        )}
      </div>
      <p className="hidden shrink-0 px-6 pb-2 text-right text-[11.5px] text-ink-muted sm:block">
        Arrastra o usa Alt+flechas para reordenar • Intro abre
      </p>
    </div>
  );
}

/** Tramas, personajes y beats de cada escena (Plot Grid, fichas y escaleta). */
function useCardStory() {
  const lines = useStory(plotLinesOf);
  const cells = useStory(plotCellsOf);
  const escaleta = useStory(escaletaOf);
  const characters = useStory((s) => s.story?.characters);
  return useMemo(() => {
    const linked = new Set(escaleta ? allBeats(escaleta).flatMap((b) => b.linkedNodeIds) : []);
    return {
      linked,
      plotsOf: (id: string) =>
        lines.filter((line) => cells.some((c) => c.nodeId === id && c.lineId === line.id && isActive(c))),
      castOf: (id: string) => (characters ?? []).filter((c) => c.sceneIds.includes(id)).map((c) => c.nodeId),
    };
  }, [lines, cells, escaleta, characters]);
}

function Card({
  node,
  trail,
  plots,
  cast,
  linked,
  compact,
  words,
  labels,
  statuses,
  keywords,
  selected,
  dropSide,
  onSelect,
  onOpen,
  onKeyDown,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  node: BinderNodeMeta;
  /** «Acto I • Cap. 1 • Escena 1». */
  trail: string;
  plots: readonly PlotLine[];
  cast: readonly string[];
  /** Algún beat de la escaleta la desarrolla. */
  linked: boolean;
  compact: boolean;
  words: number;
  labels: readonly TaxonomyItem[];
  statuses: readonly TaxonomyItem[];
  keywords: readonly TaxonomyItem[];
  selected: boolean;
  dropSide: DropPosition | null;
  onSelect(): void;
  onOpen(): void;
  onKeyDown(event: KeyboardEvent<HTMLElement>): void;
  onDragStart(event: DragEvent<HTMLElement>): void;
  onDragOver(event: DragEvent<HTMLElement>): void;
  onDrop(event: DragEvent<HTMLElement>): void;
}) {
  const label = labels.find((l) => l.id === node.labelId);
  const status = statuses.find((s) => s.id === node.statusId);
  const tags = keywords.filter((k) => node.keywordIds.includes(k.id));
  const { target, ratio } = metricsOf(node, { [node.id]: words });

  return (
    <article
      role="listitem"
      tabIndex={0}
      draggable
      data-card-id={node.id}
      aria-label={node.title}
      aria-selected={selected}
      data-drop={dropSide ?? undefined}
      onClick={onSelect}
      onFocus={onSelect}
      onDoubleClick={(event) => {
        if (!(event.target as HTMLElement).closest("textarea")) onOpen();
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget) onKeyDown(event);
      }}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={`corkboard-card relative flex cursor-grab flex-col gap-1.5 rounded-lg border bg-card p-4 shadow-[var(--shadow-card)] outline-none transition-[box-shadow,border-color] hover:shadow-[0_2px_4px_rgb(60_40_20/0.1),0_8px_20px_rgb(60_40_20/0.1)] active:cursor-grabbing ${
        compact ? "" : "min-h-44"
      } ${selected ? "border-accent ring-3 ring-accent/25" : "border-line"}`}
    >
      {trail && <p className="truncate text-xs text-ink-muted">{trail}</p>}
      <div className="flex items-start gap-2">
        <h3 className="line-clamp-2 min-w-0 flex-1 font-serif text-[19px] leading-snug font-medium">{splitTitle(node.title).name}</h3>
        <span className="mt-1.5">
          <NodeIcon node={node} />
        </span>
      </div>
      <p className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-muted tabular-nums">
        <span>{wordsLabel(words, null)}</span>
        {status && (
          <>
            <span aria-hidden>•</span>
            <StatusChip item={status} />
          </>
        )}
        {ratio !== null && target && (
          <span title={`Objetivo: ${formatNumber(target)} palabras`} className="ml-auto text-xs">
            {percent(ratio)}
          </span>
        )}
      </p>
      {!compact && (
        <>
          <InlineSynopsis
            nodeId={node.id}
            className="field-sizing-content -mx-1.5 max-h-40 min-h-14 !w-[calc(100%+0.75rem)] flex-1 px-1.5 py-1 text-[13px] leading-[1.4]"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            {plots.map((line) => (
              <span
                key={line.id}
                className="chip h-[22px] max-w-full"
                style={{ background: `color-mix(in srgb, ${line.color ?? "var(--color-accent)"} 16%, #fffdf8)` }}
              >
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: line.color ?? "var(--color-accent)" }} />
                <span className="truncate">{line.title}</span>
              </span>
            ))}
            {cast.length > 0 && (
              <span className="chip h-[22px] max-w-full border border-line bg-surface-0">
                <span className="truncate">Pers: {cast.join(", ")}</span>
              </span>
            )}
            {label && <TaxonomyChip item={label} />}
            {tags.map((k) => (
              <span key={k.id} className="text-[11px] text-ink-muted">
                #{k.name}
              </span>
            ))}
          </div>
          {linked && (
            <p className="flex items-center justify-end gap-1.5 text-[11.5px] text-ink-muted" title="Un beat de la escaleta desarrolla esta escena">
              <Check className="size-3.5 text-accent" aria-hidden /> Enlazado a la escaleta
            </p>
          )}
        </>
      )}
    </article>
  );
}
