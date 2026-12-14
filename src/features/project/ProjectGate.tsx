import { Feather, FolderOpen, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { useProjectStore } from "./projectStore";

/** Pantalla inicial: abrir un proyecto existente o crear uno nuevo. */
export function ProjectGate() {
  const busy = useProjectStore((s) => s.busy);
  const error = useProjectStore((s) => s.error);
  const openWithDialog = useProjectStore((s) => s.openWithDialog);
  const createWithDialog = useProjectStore((s) => s.createWithDialog);
  const [title, setTitle] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim()) void createWithDialog(title.trim());
  };

  return (
    <main className="grid h-full place-items-center bg-surface-0 p-6">
      <div className="flex w-full max-w-sm flex-col gap-6 rounded-xl border border-line bg-surface-1 p-6 shadow-2xl">
        <header className="flex items-center gap-2">
          <Feather aria-hidden className="size-5 text-accent" />
          <h1 className="text-lg font-semibold">skakespeare</h1>
        </header>

        <button
          type="button"
          disabled={busy}
          onClick={() => void openWithDialog()}
          className="flex items-center justify-center gap-2 rounded-md bg-surface-3 px-3 py-2 text-sm hover:bg-surface-2 disabled:opacity-50"
        >
          <FolderOpen className="size-4" /> Abrir proyecto…
        </button>

        <form onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor="new-project-title" className="text-xs text-ink-muted">
            Nuevo proyecto
          </label>
          <div className="flex gap-2">
            <input
              id="new-project-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título de la obra"
              className="min-w-0 flex-1 rounded-md border border-line bg-surface-0 px-2 py-1.5 text-sm outline-none focus:border-accent/60"
            />
            <button
              type="submit"
              disabled={busy || !title.trim()}
              className="flex items-center gap-1 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:bg-accent/90 disabled:opacity-50"
            >
              <Plus className="size-4" /> Crear…
            </button>
          </div>
        </form>

        {error && (
          <p role="alert" className="rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-200">
            {error.message}
          </p>
        )}
      </div>
    </main>
  );
}
