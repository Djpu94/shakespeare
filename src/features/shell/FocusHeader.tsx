import { Feather } from "lucide-react";

import { useBinder } from "../binder/binderStore";
import { useEditorUi } from "../editor/editorStore";
import { formatNumber } from "../stats/statsModel";
import { useStats } from "../stats/statsStore";
import { SaveStatus } from "./SaveStatus";

/** Franja superior del modo foco (lámina 7): marca, palabras, estado y sesión. */
export function FocusHeader() {
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const words = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const statusId = useBinder((s) => (nodeId ? s.index.nodes[nodeId]?.statusId : null));
  const status = useBinder((s) => s.snapshot?.taxonomy.statuses.find((t) => t.id === statusId)?.name);
  const sessionWords = useStats((s) => s.sessionWords);
  const target = useStats((s) => s.stats?.targets.sessionWords ?? null);
  return (
    <header className="flex h-8 shrink-0 items-center gap-2 border-b border-line px-4 text-xs text-ink-muted tabular-nums">
      <Feather className="size-3.5 text-ink-soft" aria-hidden />
      <span className="text-ink-soft">skakespeare</span>
      <span aria-hidden>•</span>
      <span className="truncate">Modo Foco</span>
      <span className="flex-1" />
      <SaveStatus compact />
      <span className="hidden items-center gap-2 sm:flex">
        <span aria-hidden>•</span>
        <span>{formatNumber(words)} palabras</span>
        {status && (
          <>
            <span aria-hidden>•</span>
            <span>{status}</span>
          </>
        )}
      </span>
      <span aria-hidden>•</span>
      <span title="Palabras tecleadas en esta sesión (lo pegado no cuenta)">
        Sesión: {formatNumber(Math.max(0, sessionWords))}
        {target ? ` / ${formatNumber(target)}` : ""} palabras
      </span>
    </header>
  );
}
