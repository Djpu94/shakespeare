import { Check, CircleAlert, Columns2, LoaderCircle, Maximize2, PanelRight, PenLine, Rows2, X } from "lucide-react";

import { useBinder } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import type { SaveState } from "../autosave";
import { useEditorStoreApi, useEditorUi, type PaneId } from "../editorStore";
import { IconButton } from "./IconButton";
import { RichEditor } from "./RichEditor";

export function EditorPane({ pane }: { pane: PaneId }) {
  const ui = useEditorStoreApi();
  const nodeId = useEditorUi((s) => s.panes[pane] ?? null);
  const isActive = useEditorUi((s) => s.activePane === pane);
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const focusMode = useEditorUi((s) => s.focusMode);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const revision = useEditorUi((s) => (nodeId ? s.revisions[nodeId] ?? 0 : 0));
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);

  const actions = ui.getState();
  const label = pane === "primary" ? "Panel principal" : "Panel secundario";

  return (
    <section
      aria-label={label}
      data-active={isActive || undefined}
      onPointerDownCapture={() => actions.setActivePane(pane)}
      onFocusCapture={() => actions.setActivePane(pane)}
      className="flex h-full min-h-0 min-w-0 flex-col bg-surface-0"
    >
      {!focusMode && (
        <header
          className={`flex h-9 shrink-0 items-center gap-2 border-b px-3 text-sm ${
            isSplit && isActive ? "border-accent/60" : "border-line"
          }`}
        >
          {node ? (
            <>
              <NodeIcon node={node} />
              <span className="truncate font-medium">{node.title}</span>
              {nodeId && <SaveIndicator nodeId={nodeId} />}
            </>
          ) : (
            <span className="text-ink-muted">{isSplit ? label : "Sin documento"}</span>
          )}
          <span className="flex-1" />
          {!isSplit && (
            <>
              <IconButton label="Dividir en vertical" onClick={() => actions.openSplit("vertical")}>
                <Columns2 className="size-4" />
              </IconButton>
              <IconButton label="Dividir en horizontal" onClick={() => actions.openSplit("horizontal")}>
                <Rows2 className="size-4" />
              </IconButton>
            </>
          )}
          {isSplit && pane === "primary" && <OrientationToggle />}
          {node && (
            <IconButton label="Modo foco (Ctrl+Mayús+F)" onClick={() => actions.setFocusMode(true)}>
              <Maximize2 className="size-4" />
            </IconButton>
          )}
          {pane === "primary" && (
            <IconButton
              label="Inspector y instantáneas"
              pressed={inspectorOpen}
              onClick={() => actions.setInspectorOpen(!inspectorOpen)}
            >
              <PanelRight className="size-4" />
            </IconButton>
          )}
          {(isSplit || nodeId) && (
            <IconButton label={isSplit ? "Cerrar panel" : "Cerrar documento"} onClick={() => actions.closePane(pane)}>
              <X className="size-4" />
            </IconButton>
          )}
        </header>
      )}
      <div className="min-h-0 flex-1">
        {nodeId && node ? (
          // La revisión cambia al restaurar una instantánea: el editor se recrea con el texto nuevo.
          <RichEditor key={`${nodeId}:${revision}`} nodeId={nodeId} showToolbar={!focusMode} />
        ) : (
          <EmptyPane isSplit={isSplit} />
        )}
      </div>
    </section>
  );
}

function OrientationToggle() {
  const ui = useEditorStoreApi();
  const orientation = useEditorUi((s) => s.orientation);
  const vertical = orientation === "vertical";
  return (
    <IconButton
      label={vertical ? "Apilar paneles" : "Paneles lado a lado"}
      onClick={() => ui.getState().setOrientation(vertical ? "horizontal" : "vertical")}
    >
      {vertical ? <Rows2 className="size-4" /> : <Columns2 className="size-4" />}
    </IconButton>
  );
}

const SAVE_LABELS: Record<SaveState["status"], string> = {
  saved: "Guardado",
  dirty: "Sin guardar",
  saving: "Guardando…",
  error: "Error al guardar",
};

function SaveIndicator({ nodeId }: { nodeId: string }) {
  const save = useEditorUi((s) => s.saveStates[nodeId]);
  const words = useBinder((s) => s.snapshot?.wordCounts[nodeId]);
  if (!save) return null;

  const icon = {
    saved: <Check className="size-3.5" />,
    dirty: <PenLine className="size-3.5" />,
    saving: <LoaderCircle className="size-3.5 animate-spin" />,
    error: <CircleAlert className="size-3.5 text-rose-400" />,
  }[save.status];

  return (
    <span
      role="status"
      title={save.error?.message ?? SAVE_LABELS[save.status]}
      className={`flex shrink-0 items-center gap-1 text-xs ${save.status === "error" ? "text-rose-300" : "text-ink-muted"}`}
    >
      {icon}
      <span>{SAVE_LABELS[save.status]}</span>
      {words !== undefined && <span>· {words.toLocaleString("es")} palabras</span>}
    </span>
  );
}

function EmptyPane({ isSplit }: { isSplit: boolean }) {
  return (
    <p className="grid h-full place-items-center px-6 text-center text-sm text-ink-muted">
      {isSplit
        ? "Selecciona en el binder la escena, nota o ficha que quieras ver en este panel."
        : "Selecciona un documento del binder para empezar a escribir."}
    </p>
  );
}
