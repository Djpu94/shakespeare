import { Minus, Plus } from "lucide-react";

import { useBinder } from "../binder/binderStore";
import { useDocView, ZOOM } from "../editor/docView";
import { useEditorUi } from "../editor/editorStore";
import { formatDuration, formatNumber } from "../stats/statsModel";
import { useStats } from "../stats/statsStore";
import { useMainView } from "./ViewSwitcher";
import { SaveStatus } from "./SaveStatus";

/** Página de manuscrito estándar: 250 palabras. */
const WORDS_PER_PAGE = 250;

/**
 * Barra de estado: páginas y palabras del documento con su objetivo, la sesión,
 * el guardado y, en el editor, el zoom de la página (como en Word).
 */
export function StatusBar() {
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const words = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const sessionWords = useStats((s) => s.sessionWords);
  const sessionSeconds = useStats((s) => s.sessionSeconds);
  const statsOpen = useStats((s) => s.panelOpen);
  const editing = useMainView() === "editor" && !statsOpen && node !== undefined;
  const target = node?.targetWords ?? null;
  const ratio = target ? Math.min(1, words / target) : null;

  return (
    <footer
      aria-label="Barra de estado"
      className="@container/status shrink-0 border-t border-line bg-surface-1 text-xs text-ink-muted tabular-nums"
    >
      <div className="flex h-7 items-center gap-4 overflow-hidden px-4 whitespace-nowrap">
        {node ? (
          <>
            <span className="hidden @min-[52rem]/status:inline" title={`Estimación: ${WORDS_PER_PAGE} palabras por página`}>
              ≈ {formatNumber(Math.max(1, Math.ceil(words / WORDS_PER_PAGE)))} pág.
            </span>
            <span>{formatNumber(words)} palabras</span>
          </>
        ) : (
          <span>Sin documento</span>
        )}
        {ratio !== null && target ? (
          <span className="hidden items-center gap-2.5 @min-[44rem]/status:flex">
            <span
              role="progressbar"
              aria-label="Progreso del documento"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ratio * 100)}
              className="h-1.5 w-24 overflow-hidden rounded-full bg-surface-3"
            >
              <span className="progress-gradient block h-full rounded-full" style={{ width: `${ratio * 100}%` }} />
            </span>
            Objetivo: {formatNumber(target)} ({Math.round((words / target) * 100)}%)
          </span>
        ) : null}
        <span className="flex-1" />
        <span
          className="hidden @min-[60rem]/status:inline"
          title="Palabras tecleadas en esta sesión (lo pegado no cuenta) y tiempo activo"
        >
          Sesión: {sessionWords >= 0 ? "+" : ""}
          {formatNumber(sessionWords)} palabras • {formatDuration(sessionSeconds)}
        </span>
        <SaveStatus compact />
        {editing && <ZoomControl />}
      </div>
    </footer>
  );
}

function ZoomControl() {
  const zoom = useDocView((s) => s.zoom);
  const set = useDocView((s) => s.set);
  const button = "grid size-5 place-items-center rounded hover:bg-surface-3 hover:text-ink disabled:opacity-40";
  return (
    <div role="group" aria-label="Zoom de la página" className="hidden items-center gap-1 @min-[36rem]/status:flex">
      <button type="button" aria-label="Alejar" disabled={zoom <= ZOOM.min} onClick={() => set({ zoom: zoom - ZOOM.step })} className={button}>
        <Minus className="size-3.5" />
      </button>
      <input
        type="range"
        aria-label="Zoom"
        min={ZOOM.min}
        max={ZOOM.max}
        step={ZOOM.step}
        value={zoom}
        onChange={(e) => set({ zoom: Number(e.target.value) })}
        className="w-24 accent-accent"
      />
      <button type="button" aria-label="Acercar" disabled={zoom >= ZOOM.max} onClick={() => set({ zoom: zoom + ZOOM.step })} className={button}>
        <Plus className="size-3.5" />
      </button>
      <button
        type="button"
        title="Volver al 100%"
        onClick={() => set({ zoom: 100 })}
        className="w-10 rounded text-right hover:text-ink hover:underline"
      >
        {zoom}%
      </button>
    </div>
  );
}
