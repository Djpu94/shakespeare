import { useEditorUi } from "../editor/editorStore";
import { formatAgo, useNow } from "./useNow";

/** Estado de guardado del documento activo: punto de color y «Guardado hace 2 s». */
export function SaveStatus({ compact = false }: { compact?: boolean }) {
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const save = useEditorUi((s) => (nodeId ? s.saveStates[nodeId] : undefined));
  const now = useNow();
  if (!save) return null;

  const ago = formatAgo(save.savedAt, now);
  const { dot, text } = {
    saved: { dot: "bg-emerald-400", text: ago ? `Guardado ${ago}` : "Guardado" },
    dirty: { dot: "bg-highlight", text: "Cambios sin guardar" },
    saving: { dot: "bg-accent animate-pulse", text: "Guardando…" },
    error: { dot: "bg-rose-400", text: "Error al guardar" },
  }[save.status];

  return (
    <span
      role="status"
      title={save.error?.message ?? text}
      className={`flex shrink-0 items-center gap-1.5 text-xs ${save.status === "error" ? "text-rose-300" : "text-ink-muted"}`}
    >
      <span aria-hidden className={`size-1.5 rounded-full ${dot}`} />
      {compact ? text.replace("Guardado ", "Guardado local ") : text}
    </span>
  );
}
