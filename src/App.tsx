import { useEffect } from "react";

import { useBinder, useBinderStoreApi } from "./features/binder/binderStore";
import { BinderTree } from "./features/binder/components/BinderTree";
import { NodeIcon } from "./features/binder/components/NodeIcon";
import { ProjectGate } from "./features/project/ProjectGate";
import { useProjectStore } from "./features/project/projectStore";

export function App() {
  const project = useProjectStore((s) => s.project);
  const binder = useBinderStoreApi();

  // Al cerrar o cambiar de proyecto se vacía el binder; <BinderTree> (con
  // `key` por proyecto) se vuelve a montar y carga el nuevo.
  useEffect(() => () => binder.getState().reset(), [project, binder]);

  if (!project) return <ProjectGate />;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-9 shrink-0 items-center border-b border-line bg-surface-1 px-3 text-sm">
        <span className="font-medium">{project.meta.title}</span>
        <span className="ml-2 truncate text-xs text-ink-muted">{project.path}</span>
      </header>
      <div className="flex min-h-0 flex-1">
        <aside className="w-80 shrink-0 border-r border-line">
          <BinderTree key={project.path} />
        </aside>
        <main className="min-w-0 flex-1 bg-surface-0">
          <SelectionPreview />
        </main>
      </div>
    </div>
  );
}

/** Marcador del área de trabajo hasta que exista el editor. */
function SelectionPreview() {
  const node = useBinder((s) => (s.focusedId ? s.index.nodes[s.focusedId] : undefined));
  const words = useBinder((s) => (s.focusedId ? s.totals[s.focusedId] ?? 0 : 0));

  if (!node) {
    return <p className="grid h-full place-items-center text-sm text-ink-muted">Selecciona un elemento del binder.</p>;
  }
  return (
    <article className="mx-auto max-w-2xl px-8 py-12">
      <p className="flex items-center gap-2 text-sm text-ink-muted">
        <NodeIcon node={node} /> {words.toLocaleString("es")} palabras
      </p>
      <h1 className="mt-2 text-3xl font-semibold">{node.title}</h1>
      {node.synopsis && <p className="mt-4 text-ink-muted">{node.synopsis}</p>}
    </article>
  );
}
