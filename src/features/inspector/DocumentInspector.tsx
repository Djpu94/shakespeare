import { PanelRightClose } from "lucide-react";

import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { ProgressBar, TargetInput } from "../views/components/fields";
import { NodeIcon } from "../binder/components/NodeIcon";
import { IconButton } from "../editor/components/IconButton";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { SnapshotPanel } from "../snapshots/components/SnapshotPanel";

/** Inspector del documento del panel activo. */
export function DocumentInspector() {
  const ui = useEditorStoreApi();
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const words = useBinder((s) => (nodeId ? s.snapshot?.wordCounts[nodeId] : undefined));
  const total = useBinder((s) => (nodeId ? s.totals[nodeId] : undefined));
  const binder = useBinderStoreApi();

  return (
    <aside aria-label="Inspector" className="flex h-full w-80 shrink-0 flex-col border-l border-line bg-surface-1">
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-sm">
        <span className="flex-1 font-medium">Inspector</span>
        <IconButton label="Cerrar inspector" onClick={() => ui.getState().setInspectorOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      {node && nodeId ? (
        <div className="flex min-h-0 flex-1 flex-col gap-4 p-3">
          <div>
            <p className="flex items-center gap-2 text-sm font-medium">
              <NodeIcon node={node} />
              <span className="truncate">{node.title}</span>
            </p>
            {words !== undefined && (
              <p className="mt-0.5 text-xs text-ink-muted">{words.toLocaleString("es")} palabras en el borrador</p>
            )}
          </div>
          <div className="text-xs">
            <label className="flex items-center gap-2">
              <span className="flex-1 text-ink-muted">Objetivo de palabras</span>
              <TargetInput
                label="Objetivo de palabras"
                value={node.targetWords}
                placeholder="sin objetivo"
                className="w-24"
                onCommit={(targetWords) => void binder.getState().updateNodeMetadata([nodeId], { targetWords })}
              />
            </label>
            {node.targetWords ? (
              <ProgressBar ratio={(total ?? 0) / node.targetWords} label="Progreso del documento" className="mt-1" />
            ) : null}
          </div>
          <SnapshotPanel nodeId={nodeId} currentWords={words} />
        </div>
      ) : (
        <p className="p-4 text-sm text-ink-muted">Abre un documento para ver sus instantáneas.</p>
      )}
    </aside>
  );
}
