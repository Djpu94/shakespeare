import { AlertTriangle, Plus, Table2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { PlotLine } from "../../../types/backend";
import type { BinderIndex } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { formatNumber } from "../../stats/statsModel";
import { labelOf, manuscriptScenes, PLOT_CATEGORIES, plotCoverage, titleOf } from "../storyModel";
import { escaletaOf, plotCellsOf, plotLinesOf, useStory, useStoryStoreApi } from "../storyStore";
import { BeatTag } from "./BeatTag";
import { newPlotLineInput, PlotLineForm } from "./PlotLineForm";
import { EmptyState, PrimaryButton, ViewHeader } from "./storyFields";

/**
 * Plot Grid: escenas del manuscrito (filas) × tramas (columnas). Cada celda
 * dice qué avanza esa trama en esa escena; las vacías se pueden rellenar.
 */
export function PlotGridView() {
  const story = useStoryStoreApi();
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const lines = useStory(plotLinesOf);
  const cells = useStory(plotCellsOf);
  const escaleta = useStory(escaletaOf);
  const selectedId = useStory((s) => s.selectedLineId);
  const selected = lines.find((l) => l.id === selectedId) ?? null;

  const scenes = useMemo(() => manuscriptScenes(index), [index]);
  const cellText = useMemo(() => new Map(cells.map((c) => [`${c.lineId}|${c.nodeId}`, c.text])), [cells]);
  const coverage = useMemo(
    () => new Map(lines.map((line) => [line.id, plotCoverage(line, cells, scenes, index)])),
    [lines, cells, scenes, index],
  );
  /** Beat de la escaleta que desarrolla cada escena (el primero que la enlaza). */
  const beatOf = useMemo(() => {
    const map = new Map<string, { tag: string; title: string }>();
    for (const act of escaleta?.acts ?? [])
      for (const seq of act.sequences)
        for (const beat of seq.beats)
          for (const id of beat.linkedNodeIds) if (!map.has(id)) map.set(id, beat);
    return map;
  }, [escaleta]);
  const idle = (id: string) =>
    index.nodes[id]?.kind === "scene" && lines.length > 0 && !lines.some((l) => cellText.has(`${l.id}|${id}`));
  const idleCount = scenes.filter(idle).length;

  const create = () => void story.getState().savePlotLine(newPlotLineInput(lines.length));
  const open = (id: string) => {
    story.getState().setSection("writing");
    binder.getState().reveal(id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title="Plot Grid"
        icon={Table2}
        subtitle={
          <>
            {scenes.length} {scenes.length === 1 ? "escena" : "escenas"} × {lines.length}{" "}
            {lines.length === 1 ? "trama" : "tramas"}
            {idleCount > 0 && (
              <span className="text-highlight"> · {idleCount} sin avance de trama</span>
            )}
          </>
        }
      >
        <PrimaryButton icon={Plus} onClick={create}>
          Nueva trama
        </PrimaryButton>
      </ViewHeader>
      <div className="flex min-h-0 flex-1">
        <div className="dot-grid min-w-0 flex-1 overflow-auto">
          {lines.length === 0 ? (
            <EmptyState>
              Crea una trama (la principal, una subtrama, el arco de un personaje…) para seguir qué avanza en cada
              escena.
            </EmptyState>
          ) : scenes.length === 0 ? (
            <EmptyState>El manuscrito aún no tiene escenas.</EmptyState>
          ) : (
            <table aria-label="Plot Grid" className="border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="sticky left-0 top-0 z-30 w-64 min-w-64 border-b border-r border-line bg-surface-1 px-3 py-2 text-left"
                  >
                    <span className="section-label">Escena</span>
                  </th>
                  {lines.map((line) => (
                    <ColumnHeader
                      key={line.id}
                      line={line}
                      warnings={coverage.get(line.id)?.warnings ?? []}
                      selected={line.id === selected?.id}
                      onSelect={() => story.getState().selectLine(line.id === selected?.id ? null : line.id)}
                    />
                  ))}
                </tr>
              </thead>
              <tbody>
                {scenes.map((id, i) => (
                  <tr key={id} className="group/row">
                    <SceneHeader
                      id={id}
                      position={i + 1}
                      index={index}
                      words={totals[id] ?? 0}
                      beat={beatOf.get(id)}
                      idle={idle(id)}
                      onOpen={() => open(id)}
                    />
                    {lines.map((line) => (
                      <td key={line.id} className="border-b border-r border-line/60 p-1.5 align-top">
                        <Cell
                          line={line}
                          sceneId={id}
                          sceneTitle={titleOf(index, id)}
                          text={cellText.get(`${line.id}|${id}`)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {selected && (
          <aside
            aria-label="Detalle de la trama"
            className="flex w-[22rem] shrink-0 flex-col border-l border-line bg-surface-1"
          >
            <header className="flex h-10 shrink-0 items-center border-b border-line px-3">
              <span className="section-label flex-1">Trama</span>
              <button
                type="button"
                aria-label="Cerrar detalle de la trama"
                onClick={() => story.getState().selectLine(null)}
                className="rounded p-1 text-ink-muted hover:bg-surface-2 hover:text-ink"
              >
                <X className="size-4" aria-hidden />
              </button>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <PlotLineForm
                key={selected.id}
                line={selected}
                first={lines[0]?.id === selected.id}
                last={lines.at(-1)?.id === selected.id}
              />
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

function ColumnHeader({
  line,
  warnings,
  selected,
  onSelect,
}: {
  line: PlotLine;
  warnings: string[];
  selected: boolean;
  onSelect(): void;
}) {
  const color = line.color ?? "var(--color-accent)";
  return (
    <th scope="col" className="sticky top-0 z-20 min-w-56 border-b border-r border-line bg-surface-1 p-0 text-left align-top">
      <button
        type="button"
        aria-pressed={selected}
        aria-label={`Trama ${line.title}`}
        title={warnings.length > 0 ? warnings.join("\n") : "Ver y editar la trama"}
        onClick={onSelect}
        className={`block w-full px-3 pb-2 pt-0 text-left transition-colors hover:bg-surface-2 ${
          selected ? "bg-surface-2" : ""
        }`}
      >
        <span aria-hidden className="-mx-3 mb-2 block h-1" style={{ background: color }} />
        <span className="block truncate text-sm font-semibold text-ink">{line.title}</span>
        <span className="flex items-center gap-2 text-[11px] font-normal text-ink-muted">
          {labelOf(PLOT_CATEGORIES, line.category)}
          {warnings.length > 0 && (
            <span className="flex items-center gap-1 text-highlight">
              <AlertTriangle className="size-3" aria-hidden />
              {warnings.length === 1 ? "1 aviso" : `${warnings.length} avisos`}
            </span>
          )}
        </span>
      </button>
    </th>
  );
}

function SceneHeader({
  id,
  position,
  index,
  words,
  beat,
  idle,
  onOpen,
}: {
  id: string;
  position: number;
  index: BinderIndex;
  words: number;
  beat?: { tag: string; title: string };
  idle: boolean;
  onOpen(): void;
}) {
  const node = index.nodes[id];
  const chapter = node?.kind === "chapter";
  return (
    <th
      scope="row"
      className={`sticky left-0 z-10 w-64 min-w-64 border-b border-r border-line px-3 py-2 text-left align-top font-normal ${
        chapter ? "bg-surface-2" : "bg-surface-1"
      }`}
    >
      <div className="flex items-baseline gap-2">
        <span className="w-6 shrink-0 text-right text-[11px] tabular-nums text-ink-muted">{position}</span>
        <button
          type="button"
          onClick={onOpen}
          title="Abrir en el editor"
          className={`min-w-0 truncate text-left hover:text-accent hover:underline ${chapter ? "font-semibold" : ""}`}
        >
          {node?.title ?? "(eliminado)"}
        </button>
      </div>
      <div className="ml-8 mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
        {beat && <BeatTag tag={beat.tag || beat.title} />}
        <span className="tabular-nums">{formatNumber(words)} pal.</span>
      </div>
      {idle && (
        <p className="ml-8 mt-1 flex items-center gap-1 text-[11px] text-highlight">
          <AlertTriangle className="size-3" aria-hidden /> Escena sin avance de trama
        </p>
      )}
    </th>
  );
}

/** Celda: nota de lo que avanza la trama en la escena, o hueco para añadirla. */
function Cell({
  line,
  sceneId,
  sceneTitle,
  text,
}: {
  line: PlotLine;
  sceneId: string;
  sceneTitle: string;
  text: string | undefined;
}) {
  const story = useStoryStoreApi();
  const [draft, setDraft] = useState(text ?? "");
  useEffect(() => setDraft(text ?? ""), [text]);
  const color = line.color ?? "#22b8d6";

  if (text === undefined) {
    return (
      <button
        type="button"
        aria-label={`Añadir «${line.title}» en «${sceneTitle}»`}
        onClick={() => void story.getState().setPlotScene(line.id, sceneId, true)}
        className="grid min-h-16 w-full place-items-center rounded-md border border-dashed border-line/70 text-ink-muted/0 transition-colors hover:border-line hover:bg-surface-2/60 hover:text-ink-muted focus-visible:text-ink-muted"
      >
        <Plus className="size-4" aria-hidden />
      </button>
    );
  }
  return (
    <div
      className="group/cell relative min-h-16 rounded-md border border-line/60 bg-surface-1 pl-2.5"
      style={{ boxShadow: `inset 3px 0 0 ${color}`, background: `color-mix(in srgb, ${color} 7%, var(--color-surface-1))` }}
    >
      <textarea
        aria-label={`Nota de «${line.title}» en «${sceneTitle}»`}
        value={draft}
        placeholder="¿Qué avanza aquí?"
        rows={2}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== text) void story.getState().setPlotCellText(line.id, sceneId, draft);
        }}
        className="block w-full resize-none bg-transparent py-1.5 pr-6 text-xs leading-relaxed text-ink outline-none placeholder:text-ink-muted/60"
      />
      <button
        type="button"
        aria-label={`Quitar «${line.title}» de «${sceneTitle}»`}
        onClick={() => void story.getState().setPlotScene(line.id, sceneId, false)}
        className="absolute right-1 top-1 rounded p-0.5 text-ink-muted opacity-0 hover:bg-surface-3 hover:text-ink focus-visible:opacity-100 group-hover/cell:opacity-100"
      >
        <X className="size-3" aria-hidden />
      </button>
    </div>
  );
}
