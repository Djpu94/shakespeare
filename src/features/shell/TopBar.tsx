import { FileOutput, PanelLeft, PanelRight, Target } from "lucide-react";

import { IconButton } from "../editor/components/IconButton";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useStats, useStatsStoreApi } from "../stats/statsStore";
import { useStory } from "../story/storyStore";
import { SaveStatus } from "./SaveStatus";
import { ViewSwitcher } from "./ViewSwitcher";

/** Cabecera: binder, proyecto, selector de vistas centrado y acciones. */
export function TopBar({
  title,
  path,
  binderOpen,
  onToggleBinder,
  onCompile,
}: {
  title: string;
  path: string;
  binderOpen: boolean;
  onToggleBinder(): void;
  /** Abre el diálogo «Compilar». */
  onCompile(): void;
}) {
  const ui = useEditorStoreApi();
  const stats = useStatsStoreApi();
  const statsOpen = useStats((s) => s.panelOpen);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const writing = useStory((s) => s.section === "writing");

  return (
    <header className="grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-line bg-surface-1 px-2">
      <div className="flex min-w-0 items-center gap-2">
        <IconButton label={binderOpen ? "Ocultar binder" : "Mostrar binder"} pressed={binderOpen} onClick={onToggleBinder}>
          <PanelLeft className="size-4" />
        </IconButton>
        <span className="truncate text-sm font-semibold" title={path}>
          {title}
        </span>
      </div>
      <ViewSwitcher />
      <div className="flex min-w-0 items-center justify-end gap-1.5">
        <SaveStatus />
        <button
          type="button"
          title="Compilar y exportar el manuscrito (Markdown, HTML, DOCX, PDF)"
          onClick={onCompile}
          className="flex shrink-0 items-center gap-1.5 rounded-md border border-line px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <FileOutput className="size-3.5" aria-hidden /> Compilar
        </button>
        <button
          type="button"
          aria-pressed={statsOpen}
          onClick={() => stats.getState().setPanelOpen(!statsOpen)}
          className={`flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs ${
            statsOpen ? "border-accent/60 bg-accent/10 text-ink" : "border-line text-ink-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <Target className="size-3.5" aria-hidden /> Objetivos
        </button>
        {writing && (
          <IconButton
            label="Inspector y instantáneas"
            pressed={inspectorOpen}
            onClick={() => ui.getState().setInspectorOpen(!inspectorOpen)}
          >
            <PanelRight className="size-4" />
          </IconButton>
        )}
      </div>
    </header>
  );
}
