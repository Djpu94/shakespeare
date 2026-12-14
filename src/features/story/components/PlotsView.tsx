import { AlertTriangle, ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";

import type { PlotLine, PlotLineInput } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { TargetInput } from "../../views/components/fields";
import { labelOf, manuscriptScenes, PLOT_CATEGORIES, plotCoverage, plotInput, titleOf } from "../storyModel";
import { plotCellsOf, plotLinesOf, useStory, useStoryStoreApi } from "../storyStore";
import { EmptyState, SelectField, SideItem, SideList, TextField } from "./storyFields";

const DEFAULT_COLORS = ["#d97706", "#2563eb", "#16a34a", "#db2777", "#7c3aed", "#0891b2"];

/** Tramas (`plots/plot_lines.json`) y en qué escenas aparece cada una (Plot Grid). */
export function PlotsView() {
  const story = useStoryStoreApi();
  const lines = useStory(plotLinesOf);
  const selected = useStory((s) => s.selectedLineId);
  const current = lines.find((l) => l.id === selected) ?? lines[0] ?? null;

  const create = () =>
    void story.getState().savePlotLine({
      id: null,
      title: `Trama ${lines.length + 1}`,
      color: DEFAULT_COLORS[lines.length % DEFAULT_COLORS.length]!,
      category: lines.length === 0 ? "main" : "subplot",
      description: "",
      targetResolution: "",
      resolutionNodeId: null,
      maxGapScenes: null,
    });

  return (
    <div className="flex h-full min-h-0">
      <SideList
        title="Tramas"
        action={
          <button
            type="button"
            onClick={create}
            className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <Plus className="size-3.5" aria-hidden /> Nueva trama
          </button>
        }
      >
        {lines.length === 0 && <p className="p-2 text-xs text-ink-muted">Aún no hay tramas.</p>}
        {lines.map((line) => (
          <SideItem key={line.id} selected={line.id === current?.id} onSelect={() => story.getState().selectLine(line.id)}>
            <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: line.color ?? "var(--color-ink-muted)" }} />
            <span className="min-w-0 flex-1 truncate">{line.title}</span>
            <span className="shrink-0 text-[11px] text-ink-muted">{labelOf(PLOT_CATEGORIES, line.category)}</span>
          </SideItem>
        ))}
      </SideList>
      <div className="min-w-0 flex-1 overflow-y-auto">
        {current ? (
          <PlotLineForm key={current.id} line={current} first={lines[0]?.id === current.id} last={lines.at(-1)?.id === current.id} />
        ) : (
          <EmptyState>Crea una trama para seguir en qué escenas aparece.</EmptyState>
        )}
      </div>
    </div>
  );
}

function PlotLineForm({ line, first, last }: { line: PlotLine; first: boolean; last: boolean }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const cells = useStory(plotCellsOf);
  const [draft, setDraft] = useState<PlotLineInput>(() => plotInput(line));
  const titleId = useId();
  const colorId = useId();
  const resolutionId = useId();

  // Lo guardado (p. ej. tras crear la escaleta) sustituye al borrador.
  useEffect(() => setDraft(plotInput(line)), [line]);

  const commit = (next: PlotLineInput = draft) => {
    setDraft(next);
    if (JSON.stringify(next) !== JSON.stringify(plotInput(line))) void story.getState().savePlotLine(next);
  };
  const scenes = manuscriptScenes(index);
  const coverage = plotCoverage(line, cells, scenes, index);
  const linked = new Set(coverage.sceneIds);

  return (
    <article aria-label="Trama" className="mx-auto max-w-3xl space-y-4 p-6">
      <header className="flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor={titleId} className="block text-xs font-medium text-ink-muted">
            Nombre
          </label>
          <input
            id={titleId}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            onBlur={() => (draft.title.trim() ? commit() : setDraft({ ...draft, title: line.title }))}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-full rounded-md bg-transparent px-1 text-xl font-semibold outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/60"
          />
        </div>
        <label htmlFor={colorId} className="sr-only">
          Color
        </label>
        <input
          id={colorId}
          type="color"
          value={draft.color ?? "#888888"}
          onChange={(e) => setDraft({ ...draft, color: e.target.value })}
          onBlur={() => commit()}
          className="h-8 w-10 cursor-pointer rounded border border-line bg-transparent"
        />
        <button
          type="button"
          aria-label="Subir trama"
          disabled={first}
          onClick={() => void story.getState().movePlotLine(line.id, -1)}
          className="rounded p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
        >
          <ArrowUp className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Bajar trama"
          disabled={last}
          onClick={() => void story.getState().movePlotLine(line.id, 1)}
          className="rounded p-1.5 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
        >
          <ArrowDown className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Eliminar trama"
          onClick={() => {
            if (window.confirm(`¿Eliminar la trama «${line.title}»? Se quitará de escenas y fichas.`)) {
              void story.getState().deletePlotLine(line.id);
            }
          }}
          className="rounded p-1.5 text-ink-muted hover:bg-surface-2 hover:text-rose-300"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Categoría"
          value={draft.category}
          options={PLOT_CATEGORIES}
          onChange={(category) => commit({ ...draft, category })}
        />
        <div className="space-y-1">
          <label htmlFor={resolutionId} className="block text-xs font-medium text-ink-muted">
            Escena de resolución
          </label>
          <select
            id={resolutionId}
            value={draft.resolutionNodeId ?? ""}
            onChange={(e) => commit({ ...draft, resolutionNodeId: e.target.value || null })}
            className="w-full rounded-md border border-line bg-surface-0 px-2 py-1.5 text-sm outline-none focus:border-accent/70"
          >
            <option value="">Sin fijar</option>
            {scenes.map((id) => (
              <option key={id} value={id}>
                {titleOf(index, id)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <span className="block text-xs font-medium text-ink-muted">Hueco máximo (escenas)</span>
          <div className="rounded-md border border-line bg-surface-0 px-1 py-1">
            <TargetInput
              label="Hueco máximo entre apariciones"
              value={draft.maxGapScenes}
              placeholder="sin límite"
              onCommit={(maxGapScenes) => commit({ ...draft, maxGapScenes })}
              className="text-left text-sm"
            />
          </div>
        </div>
      </div>

      <div onBlur={() => commit()}>
        <TextField
          label="Descripción"
          value={draft.description}
          onChange={(description) => setDraft({ ...draft, description })}
        />
      </div>
      <div onBlur={() => commit()}>
        <TextField
          label="Resolución objetivo"
          value={draft.targetResolution}
          placeholder="Cómo debería cerrarse esta trama"
          onChange={(targetResolution) => setDraft({ ...draft, targetResolution })}
        />
      </div>

      <section aria-label="Apariciones" className="space-y-2">
        <h3 className="text-xs font-medium text-ink-muted">
          Aparece en {coverage.sceneIds.length} de {scenes.length} escenas
        </h3>
        {scenes.length === 0 ? (
          <p className="text-xs italic text-ink-muted/70">El manuscrito aún no tiene escenas.</p>
        ) : (
          <ol className="flex flex-wrap gap-1">
            {scenes.map((id, i) => {
              const on = linked.has(id);
              const isResolution = id === line.resolutionNodeId;
              return (
                <li key={id}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={`${titleOf(index, id)}${isResolution ? " (resolución)" : ""}`}
                    title={titleOf(index, id)}
                    onClick={() => void story.getState().setPlotScene(line.id, id, !on)}
                    className={`flex h-7 min-w-7 items-center justify-center rounded border px-1 text-[11px] tabular-nums ${
                      on ? "text-white" : "border-line text-ink-muted hover:bg-surface-2"
                    } ${isResolution ? "ring-2 ring-accent/70" : ""}`}
                    style={on ? { background: line.color ?? "var(--color-accent)", borderColor: "transparent" } : undefined}
                  >
                    {i + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {coverage.warnings.length > 0 && (
          <ul aria-label="Avisos" className="space-y-1">
            {coverage.warnings.map((warning) => (
              <li key={warning} className="flex items-start gap-1.5 text-xs text-amber-300">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {warning}
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
