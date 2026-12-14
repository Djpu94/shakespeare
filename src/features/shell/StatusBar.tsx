import { useBinder } from "../binder/binderStore";
import { useEditorUi } from "../editor/editorStore";
import { formatDuration, formatNumber } from "../stats/statsModel";
import { useStats } from "../stats/statsStore";
import { SaveStatus } from "./SaveStatus";

/**
 * Barra de estado: el documento activo (palabras y objetivo), la sesión
 * (palabras escritas y tiempo activo), el modo foco y el guardado. Sigue
 * visible en modo foco: es la única referencia mientras se escribe.
 */
export function StatusBar() {
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const focusMode = useEditorUi((s) => s.focusMode);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const words = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const sessionWords = useStats((s) => s.sessionWords);
  const sessionSeconds = useStats((s) => s.sessionSeconds);
  const target = node?.targetWords ?? null;
  const ratio = target ? Math.min(1, words / target) : null;

  return (
    <footer
      aria-label="Barra de estado"
      className="flex h-7 shrink-0 items-center gap-3 border-t border-line bg-surface-1 px-3 text-[11px] text-ink-muted tabular-nums"
    >
      {node ? (
        <span className="max-w-64 truncate">
          <span className="text-ink">{node.title}</span>: {formatNumber(words)} palabras
        </span>
      ) : (
        <span>Sin documento</span>
      )}
      {target ? (
        <>
          <Divider />
          <span>
            Objetivo: {formatNumber(target)} ({Math.round((words / target) * 100)} %)
          </span>
        </>
      ) : null}
      <Divider />
      <span title="Palabras tecleadas en esta sesión (lo pegado no cuenta)">
        Sesión: {sessionWords >= 0 ? "+" : ""}
        {formatNumber(sessionWords)} pal.
      </span>
      <span className="flex flex-1 justify-center px-4">
        {ratio !== null && (
          <span
            role="progressbar"
            aria-label="Progreso del documento"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(ratio * 100)}
            className="h-1 w-full max-w-56 overflow-hidden rounded-full bg-surface-3"
          >
            <span className="progress-gradient block h-full rounded-full" style={{ width: `${ratio * 100}%` }} />
          </span>
        )}
      </span>
      <span>Tiempo en sesión: {formatDuration(sessionSeconds)}</span>
      {focusMode && (
        <>
          <Divider />
          <span className="text-highlight">Modo foco activo</span>
        </>
      )}
      <Divider />
      <SaveStatus compact />
    </footer>
  );
}

function Divider() {
  return <span aria-hidden className="h-3 w-px bg-line" />;
}
