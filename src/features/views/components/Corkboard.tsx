import { Plus } from "lucide-react";
import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";

import type { BinderNodeMeta, TaxonomyItem } from "../../../types/backend";
import { childrenOf, DEFAULT_TITLES, defaultChildKind, type DropPosition } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { useEditorStoreApi, useEditorUi, type PaneId } from "../../editor/editorStore";
import { formatNumber, percent } from "../../stats/statsModel";
import { cardContainer, cardIds, metricsOf } from "../viewModel";
import { InlineSynopsis, ProgressBar, TaxonomyChip, wordsLabel } from "./fields";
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

  const cards = cardIds(index, items);
  const container = cardContainer(index, items);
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
    const kind = defaultChildKind(index, container);
    const created = await binder
      .getState()
      .insertNode(container, kind, DEFAULT_TITLES[kind], childrenOf(index, container).length);
    if (created) {
      setSelected(created);
      requestAnimationFrame(() => focusCard(created));
    }
  };

  const boardWords = container ? totals[container] ?? 0 : cards.reduce((sum, id) => sum + (totals[id] ?? 0), 0);
  const boardTarget = containerNode?.targetWords ?? null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        ref={board}
        role="list"
        aria-label="Corkboard"
        className="corkboard dot-grid grid min-h-0 flex-1 auto-rows-min content-start gap-[18px] overflow-y-auto p-6"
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
              number={at + 1}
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
            className="grid min-h-44 place-items-center rounded-[14px] border-[1.5px] border-dashed border-[#C9BDAA] bg-transparent text-[13px] font-medium text-ink-muted transition-colors hover:border-accent hover:bg-surface-0/50 hover:text-accent-strong"
          >
            <span className="flex items-center gap-1.5">
              <Plus className="size-4" aria-hidden /> Nueva tarjeta
            </span>
          </button>
        )}
        {cards.length === 0 && (!container || firstScene) && (
          <div className="col-span-full">
            {!firstScene ? <p className="p-6 text-center text-sm text-ink-muted">No hay nada que mostrar.</p> : <FirstSceneState />}
          </div>
        )}
      </div>
      <footer className="flex h-8 shrink-0 items-center gap-3 border-t border-line bg-surface-1 px-4 text-xs text-ink-muted tabular-nums">
        <span>
          {cards.length} {cards.length === 1 ? "tarjeta" : "tarjetas"}
        </span>
        <span>· {wordsLabel(boardWords, boardTarget)}</span>
        {boardTarget ? <span>· {percent(boardWords / boardTarget)}</span> : null}
        <span className="flex-1" />
        <span className="hidden sm:inline">Arrastra o usa Alt+flechas para reordenar · Intro abre</span>
      </footer>
    </div>
  );
}

function Card({
  node,
  number,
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
  number: number;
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
  const accent = status?.color ?? label?.color ?? null;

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
      className={`corkboard-card group relative flex min-h-44 cursor-grab flex-col overflow-hidden rounded-[14px] border bg-card shadow-[0_1px_2px_rgb(60_40_20/0.08),0_4px_12px_rgb(60_40_20/0.06)] outline-none transition-[box-shadow,border-color,transform] hover:-translate-y-px hover:shadow-[0_2px_4px_rgb(60_40_20/0.1),0_10px_24px_rgb(60_40_20/0.1)] focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing ${
        selected ? "border-accent ring-2 ring-accent-soft" : "border-line"
      }`}
    >
      {/* El estado (o la etiqueta) da color a la tarjeta, como las chinchetas. */}
      <span aria-hidden className="h-1 shrink-0" style={{ background: accent ?? "var(--color-line-strong)" }} />
      <header className="flex items-start gap-2 px-4 pt-3">
        <span className="mt-[3px] shrink-0 text-xs text-ink-muted tabular-nums">{number}</span>
        <h3 className="min-w-0 flex-1 font-serif text-[17px] leading-snug font-semibold">
          <span className="line-clamp-2">{node.title}</span>
        </h3>
        {status && <StatusPill item={status} />}
      </header>
      <InlineSynopsis nodeId={node.id} className="mx-2.5 min-h-12 flex-1 px-1.5 py-1.5 text-[13px] leading-normal text-ink-soft" />
      {tags.length > 0 && (
        <ul aria-label="Palabras clave" className="flex flex-wrap gap-1.5 px-4 pb-2">
          {tags.map((k) => (
            <li key={k.id} className="rounded-full bg-surface-1 px-2 py-0.5 text-[11px] font-medium text-ink-soft">
              #{k.name}
            </li>
          ))}
        </ul>
      )}
      <footer className="flex items-center gap-2 border-t border-line-soft px-4 py-2 text-[11.5px] text-ink-muted">
        <span className="shrink-0 tabular-nums">{target ? `${formatNumber(words)} / ${formatNumber(target)}` : wordsLabel(words, null)}</span>
        {ratio !== null ? (
          <ProgressBar ratio={ratio} label={`Progreso de ${node.title}`} className="flex-1" />
        ) : (
          <span className="flex-1" />
        )}
        {label && <TaxonomyChip item={label} />}
      </footer>
    </article>
  );
}

/** Estado de la escena, como píldora del color del estado. */
function StatusPill({ item }: { item: TaxonomyItem }) {
  const color = item.color ?? "var(--color-ink-muted)";
  return (
    <span
      className="mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ color: `color-mix(in srgb, ${color} 70%, #2a251f)`, background: `color-mix(in srgb, ${color} 16%, #fffcf6)` }}
    >
      {item.name}
    </span>
  );
}
