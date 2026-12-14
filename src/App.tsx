import { useEffect } from "react";

import { useBinderStoreApi } from "./features/binder/binderStore";
import { BinderTree } from "./features/binder/components/BinderTree";
import { SplitEditor } from "./features/editor/components/SplitEditor";
import { useEditorServices } from "./features/editor/editorContext";
import { useEditorStoreApi, useEditorUi } from "./features/editor/editorStore";
import { useEditorWorkspace } from "./features/editor/useEditorWorkspace";
import { ProjectGate } from "./features/project/ProjectGate";
import { useProjectStore } from "./features/project/projectStore";

export function App() {
  const project = useProjectStore((s) => s.project);
  const binder = useBinderStoreApi();
  const editor = useEditorStoreApi();
  const { registry } = useEditorServices();
  const focusMode = useEditorUi((s) => s.focusMode);

  useEditorWorkspace(binder, editor, registry);

  // Al cerrar o cambiar de proyecto se vacían binder y paneles (los editores
  // guardan al desmontarse); <BinderTree> (con `key` por proyecto) carga el nuevo.
  useEffect(
    () => () => {
      editor.getState().reset();
      binder.getState().reset();
    },
    [project, binder, editor],
  );

  if (!project) return <ProjectGate />;

  // En modo foco la interfaz se oculta pero no se desmonta: el editor conserva
  // cursor e historial, y el binder su estado.
  return (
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
      </div>
    </div>
  );
}
