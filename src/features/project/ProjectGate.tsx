import { getVersion } from "@tauri-apps/api/app";
import { AlertTriangle, Feather, FolderOpen, Pin, PinOff, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { NewProjectWizard } from "./NewProjectWizard";
import { useProjectStore } from "./projectStore";
import {
  formatOpenedAt,
  greeting,
  kindLabel,
  PROJECT_KINDS,
  shortPath,
  type ProjectKind,
  type RecentProject,
} from "./recentProjects";

/** Colores de la inicial y la píldora de tipo, como en el lanzador del tablero. */
export const KIND_TONE: Record<ProjectKind, { tile: string; chip: string }> = {
  novel: { tile: "bg-danger-soft text-danger-ink", chip: "bg-danger-soft text-danger-ink" },
  script: { tile: "bg-info-soft text-info-ink", chip: "bg-info-soft text-info-ink" },
  essay: { tile: "bg-plum-soft text-plum-ink", chip: "bg-plum-soft text-plum-ink" },
  blank: { tile: "bg-surface-1 text-ink-soft", chip: "bg-surface-1 text-ink-soft" },
};

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";

/** Lanzador: continuar, crear, abrir y proyectos recientes. */
export function ProjectGate() {
  const busy = useProjectStore((s) => s.busy);
  const error = useProjectStore((s) => s.error);
  const recents = useProjectStore((s) => s.recents);
  const { openWithDialog, openPath, togglePinned, forget, dismissError } = useProjectStore.getState();
  const [wizard, setWizard] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<ProjectKind | "all">("all");
  const [version, setVersion] = useState<string | null>(null);

  useEffect(() => {
    getVersion().then(setVersion, () => setVersion(null));
  }, []);

  // Atajos del lanzador: Ctrl/⌘+N nuevo, Ctrl/⌘+O abrir, Intro continuar.
  const last = recents.find((r) => !r.missing) ?? null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (wizard || busy) return;
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      if (mod && key === "n") {
        event.preventDefault();
        setWizard(true);
      } else if (mod && key === "o") {
        event.preventDefault();
        void openWithDialog();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wizard, busy, openWithDialog]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recents.filter(
      (r) => (filter === "all" || r.kind === filter) && (!q || r.title.toLowerCase().includes(q) || r.path.toLowerCase().includes(q)),
    );
  }, [recents, query, filter]);

  return (
    <div className="flex h-full flex-col bg-canvas">
      <main className="flex min-h-0 flex-1 justify-center overflow-auto px-12 pt-9 pb-8">
        <div className="flex w-full max-w-[70rem] flex-col gap-6">
          <header className="flex items-center gap-3.5">
            <span className="grid size-11 place-items-center rounded-xl bg-accent text-white shadow-[0_1px_2px_rgb(60_40_20/0.2)]">
              <Feather className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h1 className="serif-title text-[1.625rem] leading-tight">{greeting()}</h1>
              <p className="mt-0.5 text-[13.5px] text-ink-muted">
                {last ? (
                  <>
                    Tu último proyecto es <b className="font-semibold text-ink">{last.title}</b>. Todo se guarda en tu equipo.
                  </>
                ) : (
                  "Bienvenido a skakespeare. Crea tu primer proyecto o abre uno que ya tengas."
                )}
              </p>
            </div>
            {recents.length > 0 && (
              <label className="field ml-auto flex h-10 w-[19rem] items-center gap-2.5 text-[13.5px]">
                <Search className="size-4 shrink-0 text-ink-muted" aria-hidden />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar proyectos"
                  aria-label="Buscar proyectos"
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-muted"
                />
              </label>
            )}
          </header>

          {error && (
            <div role="alert" className="flex items-start gap-3 rounded-xl border border-danger-line bg-danger-tint px-4 py-3 text-[13px] text-danger-ink">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span className="flex-1">{error.message}</span>
              <button type="button" aria-label="Descartar" onClick={dismissError} className="btn btn-ghost btn-sm btn-icon -my-1">
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          )}

          <div className="grid grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)] gap-4.5">
            {last ? (
              <ContinueCard project={last} busy={busy} onOpen={() => void openPath(last.path)} />
            ) : (
              <section className="flex flex-col justify-center gap-3 rounded-[20px] border border-line bg-surface-0 p-7 shadow-[0_1px_3px_rgb(60_40_20/0.06)]">
                <p className="section-label">Empieza aquí</p>
                <h2 className="serif-title text-[1.75rem] leading-tight">Tu próxima historia empieza con una carpeta</h2>
                <p className="max-w-[34rem] text-[13.5px] leading-relaxed text-ink-muted">
                  Cada proyecto es una carpeta normal con tus textos en archivos que cualquier editor puede abrir: manuscrito,
                  personajes, mundo, tramas e instantáneas. Nada sale de tu equipo.
                </p>
                <div className="mt-1 flex gap-2.5">
                  <button type="button" className="btn btn-primary h-11 px-5" disabled={busy} onClick={() => setWizard(true)}>
                    <Plus className="size-4" aria-hidden /> Crear un proyecto
                  </button>
                </div>
              </section>
            )}
            <div className="flex flex-col gap-3">
              <ActionCard
                tone="bg-accent-soft text-accent"
                icon={<Plus className="size-5" aria-hidden />}
                title="Nuevo proyecto"
                hint="Novela, guion, ensayo o en blanco"
                shortcut={`${MOD} N`}
                disabled={busy}
                onClick={() => setWizard(true)}
              />
              <ActionCard
                tone="bg-danger-soft text-danger-ink"
                icon={<FolderOpen className="size-5" aria-hidden />}
                title="Abrir proyecto…"
                hint="Busca una carpeta .skakespeare en tu equipo"
                shortcut={`${MOD} O`}
                disabled={busy}
                onClick={() => void openWithDialog()}
              />
              <div className="flex flex-1 items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-dashed border-line-strong p-3 text-center text-[13px] text-ink-muted">
                Tus proyectos son carpetas: puedes copiarlas o respaldarlas cuando quieras.
              </div>
            </div>
          </div>

          {recents.length > 0 && (
            <section aria-label="Proyectos recientes" className="flex flex-col gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="serif-title text-[1.1875rem]">Proyectos recientes</h2>
                <div role="group" aria-label="Filtrar por tipo" className="ml-auto flex gap-1.5">
                  {[{ value: "all" as const, plural: "Todos" }, ...PROJECT_KINDS].map((k) => (
                    <button
                      key={k.value}
                      type="button"
                      aria-pressed={filter === k.value}
                      onClick={() => setFilter(k.value)}
                      className={`chip h-7 px-3 ${
                        filter === k.value ? "bg-night text-canvas" : "border border-line bg-transparent text-ink-soft hover:bg-surface-1"
                      }`}
                    >
                      {k.plural}
                    </button>
                  ))}
                </div>
              </div>
              <div className="overflow-hidden rounded-2xl border border-line bg-surface-0">
                <div className="grid h-[38px] grid-cols-[40px_minmax(0,1fr)_140px_110px_84px] items-center gap-3.5 bg-canvas px-4">
                  <span />
                  <span className="section-label">Proyecto</span>
                  <span className="section-label">Abierto</span>
                  <span className="section-label">Tipo</span>
                  <span />
                </div>
                {visible.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-ink-muted">Ningún proyecto coincide.</p>}
                {visible.map((r) => (
                  <RecentRow
                    key={r.path}
                    project={r}
                    busy={busy}
                    onOpen={() => void openPath(r.path)}
                    onPin={() => togglePinned(r.path)}
                    onForget={() => forget(r.path)}
                    onLocate={() => void openWithDialog()}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      </main>
      <footer className="flex h-11 shrink-0 items-center gap-5 border-t border-line bg-surface-1 px-6 text-[12.5px] text-ink-muted">
        <span>
          Atajos: <span className="kbd">{MOD} N</span> nuevo · <span className="kbd">{MOD} O</span> abrir
        </span>
        <span className="ml-auto flex items-center gap-2">
          <span aria-hidden className="size-2 rounded-full bg-ok" />
          Todo se guarda en tu equipo, sin conexión
        </span>
        {version && <span>Versión {version}</span>}
      </footer>
      {wizard && <NewProjectWizard onClose={() => setWizard(false)} />}
    </div>
  );
}

function ContinueCard({ project, busy, onOpen }: { project: RecentProject; busy: boolean; onOpen(): void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "Enter" || busy || target?.closest("input, textarea, button, [role=dialog]")) return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onOpen]);

  return (
    <section
      aria-label="Continuar"
      className="flex gap-6 rounded-[20px] border border-line bg-surface-0 p-6 shadow-[0_1px_3px_rgb(60_40_20/0.06)]"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <p className="section-label">Continuar donde lo dejaste</p>
        <div className="flex items-baseline gap-2.5">
          <h2 className="serif-title truncate text-[1.75rem] leading-tight">{project.title}</h2>
          <span className={`chip h-[22px] font-semibold ${KIND_TONE[project.kind].chip}`}>{kindLabel(project.kind)}</span>
        </div>
        <p className="text-[13px] text-ink-muted">
          Abierto por última vez: <b className="font-semibold text-ink">{formatOpenedAt(project.openedAt)}</b>
        </p>
        <p className="truncate rounded-xl bg-canvas px-4 py-3 font-serif text-[15px] text-ink-soft italic" title={project.path}>
          {project.path}
        </p>
        <div className="mt-1 flex gap-2.5">
          <button type="button" className="btn btn-primary h-11 px-5" disabled={busy} onClick={onOpen}>
            Seguir escribiendo <span className="text-xs opacity-80">↵</span>
          </button>
        </div>
      </div>
    </section>
  );
}

function ActionCard({
  tone,
  icon,
  title,
  hint,
  shortcut,
  disabled,
  onClick,
}: {
  tone: string;
  icon: React.ReactNode;
  title: string;
  hint: string;
  shortcut: string;
  disabled: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex items-center gap-3.5 rounded-2xl border border-line bg-surface-0 px-4.5 py-4 text-left transition-colors hover:border-line-strong hover:bg-card disabled:opacity-60"
    >
      <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${tone}`}>{icon}</span>
      <span className="min-w-0 flex-1">
        <b className="block text-[15px] font-semibold">{title}</b>
        <span className="text-[12.5px] text-ink-muted">{hint}</span>
      </span>
      <span className="kbd">{shortcut}</span>
    </button>
  );
}

function RecentRow({
  project,
  busy,
  onOpen,
  onPin,
  onForget,
  onLocate,
}: {
  project: RecentProject;
  busy: boolean;
  onOpen(): void;
  onPin(): void;
  onForget(): void;
  onLocate(): void;
}) {
  const cols = "grid grid-cols-[40px_minmax(0,1fr)_140px_110px_84px] items-center gap-3.5 border-t border-line-soft px-4 min-h-16";
  if (project.missing) {
    return (
      <div className={`${cols} bg-warn-tint`}>
        <span className="grid size-9 place-items-center rounded-[10px] bg-warn-soft font-bold text-warn-ink">!</span>
        <span className="min-w-0">
          <b className="block truncate text-sm font-semibold text-ink-soft">{project.title}</b>
          <span className="block truncate text-xs text-warn-ink">No encontramos la carpeta. ¿La moviste o cambiaste de disco?</span>
        </span>
        <span className="col-span-3 flex justify-end gap-2">
          <button type="button" className="btn h-[34px]" onClick={onForget}>
            Quitar de la lista
          </button>
          <button type="button" className="btn h-[34px] border-warn text-warn-ink" onClick={onLocate}>
            Buscar la carpeta…
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className={`${cols} group transition-colors hover:bg-panel`}>
      <span className={`grid size-9 place-items-center rounded-[10px] font-serif text-base font-semibold ${KIND_TONE[project.kind].tile}`}>
        {project.title.trim().charAt(0).toUpperCase() || "·"}
      </span>
      <button type="button" disabled={busy} onClick={onOpen} className="min-w-0 text-left" title={`Abrir ${project.path}`}>
        <b className="text-sm font-semibold group-hover:text-accent-strong">{project.title}</b>
        {project.pinned && <span className="text-xs font-semibold text-accent"> · fijado</span>}
        <span className="block truncate text-xs text-ink-muted">{shortPath(project.path)}</span>
      </button>
      <span className="text-[12.5px] text-ink-soft">{formatOpenedAt(project.openedAt)}</span>
      <span>
        <span className={`chip h-[22px] font-semibold ${KIND_TONE[project.kind].chip}`}>{kindLabel(project.kind)}</span>
      </span>
      <span className="flex justify-end gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={project.pinned ? `Desfijar ${project.title}` : `Fijar ${project.title}`}
          title={project.pinned ? "Desfijar" : "Fijar arriba"}
          onClick={onPin}
        >
          {project.pinned ? <PinOff className="size-4" aria-hidden /> : <Pin className="size-4" aria-hidden />}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm btn-icon"
          aria-label={`Quitar ${project.title} de la lista`}
          title="Quitar de la lista (no borra nada)"
          onClick={onForget}
        >
          <X className="size-4" aria-hidden />
        </button>
      </span>
    </div>
  );
}
