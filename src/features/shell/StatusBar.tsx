import { useBinder } from "../binder/binderStore";
import { useEditorUi } from "../editor/editorStore";
import { formatDuration, formatNumber } from "../stats/statsModel";
import { useStats } from "../stats/statsStore";
import { SaveStatus } from "./SaveStatus";

/**
 * Barra de estado: el documento activo (palabras y objetivo), la sesión
 * (palabras escritas y tiempo activo), el modo foco y el guardado. Sigue
 * visible en modo foco, donde pasa a ser la barra de sesión (tablero p05).
 */
export function StatusBar() {
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const focusMode = useEditorUi((s) => s.focusMode);
  const typewriter = useEditorUi((s) => s.typewriter);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const words = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const sessionWords = useStats((s) => s.sessionWords);
  const sessionSeconds = useStats((s) => s.sessionSeconds);
  const sessionTarget = useStats((s) => s.stats?.targets.sessionWords ?? null);
  const target = node?.targetWords ?? null;
  const ratio = target ? Math.min(1, words / target) : null;
  const sessionLabel = `${sessionWords >= 0 ? "+" : ""}${formatNumber(sessionWords)} pal.`;

  if (focusMode) {
    const sessionRatio = sessionTarget ? Math.max(0, Math.min(1, sessionWords / sessionTarget)) : null;
    return (
      <footer
        aria-label="Barra de estado"
        className="flex h-16 shrink-0 items-center gap-4.5 border-t border-line px-6 text-[13px] text-ink-muted tabular-nums"
      >
        <span className="text-[12.5px]">Sesión</span>
        {sessionRatio !== null && (
          <span
            role="progressbar"
            aria-label="Progreso de la sesión"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(sessionRatio * 100)}
            className="h-1.5 w-56 overflow-hidden rounded-full bg-surface-2"
          >
            <span className="block h-full rounded-full bg-accent" style={{ width: `${sessionRatio * 100}%` }} />
          </span>
        )}
        <span className="text-ink" title="Palabras tecleadas en esta sesión (lo pegado no cuenta)">
          <b className="font-semibold">{formatNumber(Math.max(0, sessionWords))}</b>
          {sessionTarget ? ` / ${formatNumber(sessionTarget)}` : ""} palabras
        </span>
        <span>{formatDuration(sessionSeconds)}</span>
        <span className="ml-auto flex items-center gap-2 text-[12.5px]">
          {typewriter && <span>Desplazamiento de máquina de escribir activo ·</span>}
          <SaveStatus compact />
          <span>· Esc para salir</span>
        </span>
      </footer>
    );
  }

  return (
    <footer
      aria-label="Barra de estado"
      className="flex h-8 shrink-0 items-center gap-5 border-t border-line bg-surface-1 px-4 text-xs text-ink-muted tabular-nums"
    >
      {node ? (
        <span className="max-w-72 truncate">
          <span className="text-ink">{node.title}</span> · {formatNumber(words)} palabras
        </span>
      ) : (
        <span>Sin documento</span>
      )}
      {ratio !== null && target ? (
        <span className="flex items-center gap-2.5">
          <span
            role="progressbar"
            aria-label="Progreso del documento"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(ratio * 100)}
            className="h-1.5 w-40 overflow-hidden rounded-full bg-line"
          >
            <span className="progress-gradient block h-full rounded-full" style={{ width: `${ratio * 100}%` }} />
          </span>
          <span>
            Objetivo: {formatNumber(target)} ({Math.round((words / target) * 100)} %)
          </span>
        </span>
      ) : null}
      <span className="ml-auto" title="Palabras tecleadas en esta sesión (lo pegado no cuenta)">
        Sesión: {sessionLabel} · Tiempo en sesión: {formatDuration(sessionSeconds)}
      </span>
      <SaveStatus compact />
    </footer>
  );
}
