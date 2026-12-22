import { AlertTriangle, ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";

import type { PlotLine, PlotLineInput } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { confirmInApp } from "../../shell/confirm";
import { TargetInput } from "../../views/components/fields";
import { cellKey, emptyCell, indexCells, isActive, plotGridAlerts } from "../plotGridModel";
import { manuscriptScenes, PLOT_CATEGORIES, plotInput, titleOf } from "../storyModel";
import { plotCellsOf, useStory, useStoryStoreApi } from "../storyStore";
import { SelectField, TextField } from "./storyFields";

const DEFAULT_COLORS = ["#B5603A", "#3F6B8A", "#6B5A9A", "#C98A2B", "#1F4D3A", "#B34A6A"];

/** Datos de una trama nueva (la primera es la principal). */
export function newPlotLineInput(existing: number): PlotLineInput {
  return {
    id: null,
    title: `Trama ${existing + 1}`,
    color: DEFAULT_COLORS[existing % DEFAULT_COLORS.length]!,
    category: existing === 0 ? "main" : "subplot",
    description: "",
    targetResolution: "",
    resolutionNodeId: null,
    maxGapScenes: null,
  };
}

/** Ficha de una trama: datos, apariciones por escena y avisos. */
export function PlotLineForm({ line, first, last }: { line: PlotLine; first: boolean; last: boolean }) {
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
  const cellMap = indexCells(cells);
  const alerts = plotGridAlerts([line], cellMap, scenes, index);
  const linked = new Set(scenes.filter((id) => isActive(cellMap.get(cellKey(id, line.id)))));
  const toggle = (id: string, on: boolean) => {
    const cell = cellMap.get(cellKey(id, line.id));
    // Quitarla conserva la nota (sin participación); marcarla respeta su papel.
    void story
      .getState()
      .upsertPlotCell(
        on
          ? { ...cell!, role: "none" }
          : { ...(cell ?? emptyCell(line.id, id)), role: cell && cell.role !== "none" ? cell.role : "mention" },
      );
  };

  return (
    <article aria-label="Trama" className="space-y-4 px-4 pt-1 pb-4">
      <header className="flex items-end gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <label htmlFor={titleId} className="section-label block">
            Nombre
          </label>
          <input
            id={titleId}
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            onBlur={() => (draft.title.trim() ? commit() : setDraft({ ...draft, title: line.title }))}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="w-full rounded-lg bg-transparent px-1.5 font-serif text-xl font-semibold outline-none hover:bg-surface-1 focus:bg-surface-0 focus:ring-2 focus:ring-accent-soft focus:outline-1 focus:outline-accent"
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
          className="h-9 w-10 cursor-pointer rounded-lg border border-line bg-surface-0 p-1"
        />
        <button
          type="button"
          aria-label="Subir trama"
          disabled={first}
          onClick={() => void story.getState().movePlotLine(line.id, -1)}
          className="rounded-lg p-2 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
        >
          <ArrowUp className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Bajar trama"
          disabled={last}
          onClick={() => void story.getState().movePlotLine(line.id, 1)}
          className="rounded-lg p-2 text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
        >
          <ArrowDown className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          aria-label="Eliminar trama"
          onClick={async () => {
            if (await confirmInApp(`¿Eliminar la trama «${line.title}»? Se quitará de escenas y fichas.`)) {
              void story.getState().deletePlotLine(line.id);
            }
          }}
          className="rounded-lg p-2 text-ink-muted hover:bg-danger-soft hover:text-danger-ink"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </header>

      <div className="grid gap-4">
        <SelectField
          label="Categoría"
          value={draft.category}
          options={PLOT_CATEGORIES}
          onChange={(category) => commit({ ...draft, category })}
        />
        <div className="space-y-1">
          <label htmlFor={resolutionId} className="section-label block">
            Escena de resolución
          </label>
          <select
            id={resolutionId}
            value={draft.resolutionNodeId ?? ""}
            onChange={(e) => commit({ ...draft, resolutionNodeId: e.target.value || null })}
            className="field bg-surface-0 text-[13px]"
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
          <span className="section-label block">Hueco máximo (escenas)</span>
          <div className="field flex items-center bg-surface-0 px-1.5">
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
        <h3 className="section-label">
          Aparece en {linked.size} de {scenes.length} escenas
        </h3>
        {scenes.length === 0 ? (
          <p className="text-xs text-ink-faint italic">El manuscrito aún no tiene escenas.</p>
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
                    onClick={() => toggle(id, on)}
                    className={`flex h-7 min-w-7 items-center justify-center rounded-md border px-1 text-[11px] tabular-nums ${
                      on ? "font-semibold text-white" : "border-line bg-surface-0 text-ink-muted hover:bg-surface-1"
                    } ${isResolution ? "ring-2 ring-accent ring-offset-1 ring-offset-panel" : ""}`}
                    style={
                      on ? { background: line.color ?? "var(--color-accent)", borderColor: "transparent" } : undefined
                    }
                  >
                    {i + 1}
                  </button>
                </li>
              );
            })}
          </ol>
        )}
        {alerts.length > 0 && (
          <ul aria-label="Avisos" className="space-y-1">
            {alerts.map((alert) => (
              <li key={alert.id} className="flex items-start gap-2 rounded-lg border border-warn-line bg-warn-tint px-3 py-2 text-xs text-warn-ink">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden /> {alert.message}
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
