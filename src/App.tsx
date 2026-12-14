import { useEffect, useState } from "react";

import { useBinderStoreApi } from "./features/binder/binderStore";
import { BinderTree } from "./features/binder/components/BinderTree";
import { SplitEditor } from "./features/editor/components/SplitEditor";
import { useEditorServices } from "./features/editor/editorContext";
import { useEditorStoreApi, useEditorUi } from "./features/editor/editorStore";
import { useEditorWorkspace } from "./features/editor/useEditorWorkspace";
import { DocumentInspector } from "./features/inspector/DocumentInspector";
import { ProjectGate } from "./features/project/ProjectGate";
import { useProjectStore } from "./features/project/projectStore";
import { SnapshotDiffDialog } from "./features/snapshots/components/SnapshotDiffDialog";
import { tauriSnapshotApi } from "./features/snapshots/snapshotApi";
import { createSnapshotStore, SnapshotStoreContext } from "./features/snapshots/snapshotStore";

export function App() {
  const project = useProjectStore((s) => s.project);
  const binder = useBinderStoreApi();
  const editor = useEditorStoreApi();
  const { registry } = useEditorServices();
  const focusMode = useEditorUi((s) => s.focusMode);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);

  // Instantáneas ↔ editor: antes de leer el documento se guarda lo pendiente;
  // tras restaurar se descarta lo pendiente y el editor se recarga desde disco.
  const [snapshots] = useState(() =>
    createSnapshotStore(tauriSnapshotApi, {
      prepare: (nodeId) => registry.flushNode(nodeId),
      afterRestore: ({ document }) => {
        registry.discardNode(document.nodeId);
        editor.getState().reloadDocument(document.nodeId);
        binder.getState().setWordCount(document.nodeId, document.wordCount);
      },
    }),
  );

  useEditorWorkspace(binder, editor, registry);

  // Al cerrar o cambiar de proyecto se vacían binder y paneles (los editores
  // guardan al desmontarse); <BinderTree> (con `key` por proyecto) carga el nuevo.
  useEffect(
    () => () => {
      editor.getState().reset();
      binder.getState().reset();
      void snapshots.getState().load(null);
    },
    [project, binder, editor, snapshots],
  );

  if (!project) return <ProjectGate />;

  // En modo foco la interfaz se oculta pero no se desmonta: el editor conserva
  // cursor e historial, y el binder su estado.
  return (
    <SnapshotStoreContext.Provider value={snapshots}>
      <div className="flex h-full flex-col">
        <header
          hidden={focusMode}
          className="flex h-9 shrink-0 items-center border-b border-line bg-surface-1 px-3 text-sm"
        >
          <span className="font-medium">{project.meta.title}</span>
          <span className="ml-2 truncate text-xs text-ink-muted">{project.path}</span>
        </header>
        <div className="flex min-h-0 flex-1">
          <aside hidden={focusMode} className="w-80 shrink-0 border-r border-line">
            <BinderTree key={project.path} />
          </aside>
          <main className="min-w-0 flex-1 bg-surface-0">
            <SplitEditor />
          </main>
          {inspectorOpen && !focusMode && <DocumentInspector />}
        </div>
      </div>
      <SnapshotDiffDialog />
    </SnapshotStoreContext.Provider>
  );
}
