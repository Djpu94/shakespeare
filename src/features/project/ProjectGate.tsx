import { getVersion } from "@tauri-apps/api/app";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  BookText,
  Clock,
  File,
  FileText,
  Folder,
  LayoutTemplate,
  Menu,
  Pin,
  PinOff,
  Search,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { ProjectPeek } from "../../types/backend";
import { Brand, BrandEmblem } from "../shell/Brand";
import { formatNumber, percent } from "../stats/statsModel";
import { NewProjectWizard } from "./NewProjectWizard";
import { OpenProjectDialog } from "./OpenProjectDialog";
import { useProjectStore } from "./projectStore";
import { formatOpenedAt, kindLabel, shortPath, type ProjectKind, type RecentProject } from "./recentProjects";
import { usePeeks } from "./usePeeks";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
export const MOD = isMac ? "⌘" : "Ctrl";

type Section = "all" | "pinned" | "recent" | "archive" | ProjectKind;
type Pill = "all" | "novel" | "script" | "essay" | "ongoing" | "finished";

const SECTIONS: readonly (readonly { id: Section; label: string; icon: LucideIcon }[])[] = [
  [
    { id: "all", label: "Todos los proyectos", icon: Folder },
    { id: "pinned", label: "Fijados", icon: Pin },
    { id: "recent", label: "Recientes", icon: Clock },
  ],
  [
    { id: "novel", label: "Novelas", icon: BookText },
    { id: "script", label: "Guiones", icon: FileText },
    { id: "essay", label: "Ensayos y no ficción", icon: FileText },
    { id: "blank", label: "En blanco", icon: File },
  ],
];

const PILLS: readonly { id: Pill; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "novel", label: "Novela" },
  { id: "script", label: "Guion" },
  { id: "essay", label: "Ensayo" },
  { id: "ongoing", label: "En curso" },
  { id: "finished", label: "Terminados" },
];

/** «Recientes»: abiertos en los últimos treinta días. */
const RECENT_MS = 30 * 86_400_000;

function inSection(project: RecentProject, section: Section): boolean {
  if (section === "archive") return !!project.archived;
  if (project.archived) return false;
  if (section === "all") return true;
  if (section === "pinned") return !!project.pinned;
  if (section === "recent") return Date.now() - project.openedAt < RECENT_MS;
  return project.kind === section;
}

/** Terminado: alcanzó su objetivo de palabras. */
const isFinished = (peek: ProjectPeek | null | undefined) => !!peek?.targetWords && peek.words >= peek.targetWords;

/** «Modificado hoy, 10:24»; sin datos del proyecto, cuándo se abrió. */
function when(project: RecentProject, peek: ProjectPeek | null | undefined): string {
  const at = peek ? Date.parse(peek.updatedAt) : NaN;
  const text = formatOpenedAt(Number.isNaN(at) ? project.openedAt : at);
  return `${Number.isNaN(at) ? "Abierto" : "Modificado"} ${text.charAt(0).toLowerCase()}${text.slice(1)}`;
}

/** Lanzador de proyectos: continuar, crear, abrir y organizar los proyectos recientes. */
export function ProjectGate() {
  const busy = useProjectStore((s) => s.busy);
  const error = useProjectStore((s) => s.error);
  const recents = useProjectStore((s) => s.recents);
  const { openPath, dismissError } = useProjectStore.getState();
  const [browser, setBrowser] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [query, setQuery] = useState("");
  const [section, setSection] = useState<Section>("all");
  const [pill, setPill] = useState<Pill>("all");
  const [menu, setMenu] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  const paths = useMemo(() => recents.filter((r) => !r.missing).map((r) => r.path), [recents]);
  const peeks = usePeeks(paths);

  useEffect(() => {
    getVersion().then(setVersion, () => setVersion(null));
  }, []);

  // Atajos del lanzador: Ctrl/⌘+N nuevo, Ctrl/⌘+O abrir, Intro continuar.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (wizard || browser || busy || !(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (key !== "n" && key !== "o") return;
      event.preventDefault();
      if (key === "n") setWizard(true);
      else setBrowser(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [wizard, browser, busy]);

  const q = query.trim().toLowerCase();
  const visible = recents.filter((r) => {
    if (!inSection(r, section)) return false;
    if (q && !r.title.toLowerCase().includes(q) && !r.path.toLowerCase().includes(q)) return false;
    if (pill === "ongoing" || pill === "finished") return !r.missing && isFinished(peeks[r.path]) === (pill === "finished");
    return pill === "all" || r.kind === pill;
  });
  // El destacado es el último abierto; al filtrar, todo va a la cuadrícula.
  const plain = section === "all" && pill === "all" && !q;
  const last = plain
    ? (recents.filter((r) => !r.missing && !r.archived).sort((a, b) => b.openedAt - a.openedAt)[0] ?? null)
    : null;
  const grid = visible.filter((r) => r !== last);
  const heading =
    section === "all" ? "Proyectos recientes" : section === "archive" ? "Archivo" : SECTIONS.flat().find((s) => s.id === section)!.label;

  const pick = (id: Section) => {
    setSection(id);
    setMenu(false);
  };

  return (
    <div className="flex h-full flex-col bg-canvas">
      <header className="flex h-[58px] shrink-0 items-center gap-3.5 border-b border-line px-5">
        <button
          type="button"
          aria-label="Menú del lanzador"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          className="btn btn-ghost btn-icon min-[860px]:hidden"
        >
          <Menu className="size-5" aria-hidden />
        </button>
        <Brand feather />
        <span aria-hidden className="h-6 w-px bg-line max-sm:hidden" />
        <h1 className="truncate text-[17px] font-semibold max-sm:sr-only">Lanzador de proyectos</h1>
      </header>

      <div className="relative flex min-h-0 flex-1">
        {menu && (
          <button
            type="button"
            aria-label="Cerrar el menú"
            onClick={() => setMenu(false)}
            className="absolute inset-0 z-30 bg-ink/20 min-[860px]:hidden"
          />
        )}
        <aside
          data-side="left"
          aria-label="Secciones"
          className={`side-panel w-[200px] flex-col border-r border-line bg-surface-1 ${menu ? "flex" : "flex max-[859px]:hidden"}`}
        >
          <nav className="min-h-0 flex-1 overflow-y-auto p-3.5">
            {SECTIONS.map((group, i) => (
              <div key={i} className="mb-2.5 space-y-1 border-b border-line pb-2.5">
                {group.map((s) => (
                  <NavItem key={s.id} icon={s.icon} label={s.label} active={section === s.id} onClick={() => pick(s.id)} />
                ))}
              </div>
            ))}
            <div className="space-y-1">
              <NavItem
                icon={LayoutTemplate}
                label="Plantillas"
                onClick={() => {
                  setMenu(false);
                  setWizard(true);
                }}
              />
              <NavItem icon={Archive} label="Archivo" active={section === "archive"} onClick={() => pick("archive")} />
            </div>
          </nav>
          <div className="space-y-2 border-t border-line p-4">
            <button
              type="button"
              disabled={busy}
              title={`${MOD}+N`}
              onClick={() => setWizard(true)}
              className="btn btn-primary w-full"
            >
              Nuevo proyecto
            </button>
            <button type="button" disabled={busy} title={`${MOD}+O`} onClick={() => setBrowser(true)} className="btn w-full">
              Abrir desde disco…
            </button>
            <p className="pt-1 text-center text-[11px] text-ink-muted">
              Todo se guarda en tu equipo{version && ` • v${version}`}
            </p>
          </div>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto px-5 py-5">
          <div className="mx-auto flex max-w-[72rem] flex-col gap-5">
            {recents.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <label className="field flex h-8 min-w-0 flex-1 basis-60 items-center gap-2.5 text-[13px] sm:max-w-[22rem]">
                  <Search className="size-4 shrink-0 text-ink-muted" aria-hidden />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Buscar proyectos o manuscritos…"
                    aria-label="Buscar proyectos"
                    className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-muted"
                  />
                </label>
                <div role="group" aria-label="Filtrar proyectos" className="flex flex-wrap gap-1.5 sm:ml-auto">
                  {PILLS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      aria-pressed={pill === p.id}
                      onClick={() => setPill(p.id)}
                      className={`h-7 cursor-pointer rounded-full border border-line px-2.5 text-[12.5px] transition-colors ${
                        pill === p.id ? "bg-surface-2 font-medium" : "bg-surface-0 hover:bg-surface-1"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-start gap-3 rounded-lg border border-danger-line bg-danger-tint px-4 py-3 text-[13px] text-danger-ink"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span className="flex-1">{error.message}</span>
                <button type="button" aria-label="Descartar" onClick={dismissError} className="btn btn-ghost btn-sm btn-icon -my-1">
                  <X className="size-3.5" aria-hidden />
                </button>
              </div>
            )}

            {last && <Featured project={last} peek={peeks[last.path]} busy={busy} onOpen={() => void openPath(last.path)} />}

            {recents.length === 0 ? (
              <Welcome busy={busy} onCreate={() => setWizard(true)} onOpen={() => setBrowser(true)} />
            ) : (
              (grid.length > 0 || !last) && (
                <section aria-label={heading}>
                  <h2 className="section-label mb-3 !text-[13px]">{heading}</h2>
                  {grid.length === 0 && (
                    <p className="rounded-lg border border-dashed border-line-strong px-4 py-8 text-center text-[13px] text-ink-muted">
                      {section === "archive" && !q && pill === "all"
                        ? "El archivo está vacío. Archiva un proyecto para quitarlo de la lista sin borrarlo."
                        : "Ningún proyecto coincide."}
                    </p>
                  )}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(17rem,100%),1fr))] gap-3.5">
                    {grid.map((r) => (
                      <ProjectCard
                        key={r.path}
                        project={r}
                        peek={peeks[r.path]}
                        busy={busy}
                        onOpen={() => void openPath(r.path)}
                        onLocate={() => setBrowser(true)}
                      />
                    ))}
                  </div>
                </section>
              )
            )}
          </div>
        </main>
      </div>
      {wizard && <NewProjectWizard onClose={() => setWizard(false)} />}
      {browser && <OpenProjectDialog onClose={() => setBrowser(false)} onCreate={() => setWizard(true)} />}
    </div>
  );
}

function NavItem({
  icon: Icon,
  label,
  active,
  onClick,
}: {
  icon: LucideIcon;
  label: string;
  active?: boolean;
  onClick(): void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={`flex h-8 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left text-[13px] transition-colors ${
        active ? "bg-surface-3/70 font-medium" : "hover:bg-surface-2"
      }`}
    >
      <Icon className="size-4 shrink-0 text-ink-soft" strokeWidth={1.6} aria-hidden />
      <span className="truncate">{label}</span>
    </button>
  );
}

function Welcome({ busy, onCreate, onOpen }: { busy: boolean; onCreate(): void; onOpen(): void }) {
  return (
    <section className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <BrandEmblem className="h-24 text-accent" />
      <h2 className="mt-2 font-serif text-[27px] leading-tight font-medium">Tu próxima historia empieza aquí</h2>
      <p className="max-w-[34rem] text-[13.5px] leading-relaxed text-ink-muted">
        Cada proyecto es una carpeta normal con tus textos en archivos que cualquier editor puede abrir: manuscrito, personajes,
        mundo, tramas e instantáneas. Nada sale de tu equipo.
      </p>
      <div className="mt-2 flex flex-wrap justify-center gap-2.5">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onCreate}>
          Crear un proyecto
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onOpen}>
          Abrir uno que ya tengo…
        </button>
      </div>
    </section>
  );
}

function Featured({
  project,
  peek,
  busy,
  onOpen,
}: {
  project: RecentProject;
  peek: ProjectPeek | null | undefined;
  busy: boolean;
  onOpen(): void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key !== "Enter" || busy || target?.closest("input, textarea, button, [role=dialog]")) return;
      if (document.querySelector("[role=dialog]")) return;
      event.preventDefault();
      onOpen();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onOpen]);

  const target = peek?.targetWords ?? null;
  const ratio = peek && target ? peek.words / target : null;
  return (
    <section aria-label="Último proyecto" className="card flex flex-wrap items-stretch gap-x-8 gap-y-5 p-5">
      <div className="min-w-0 flex-1 basis-72">
        <p className="section-label !text-[13px]">Último proyecto destacado</p>
        <h2 className="mt-3 font-serif text-[27px] leading-tight font-medium break-words">{project.title}</h2>
        <p className="mt-2 text-[13px] text-ink-soft tabular-nums">
          {kindLabel(project.kind)}
          {peek && ` • ${formatNumber(peek.words)} palabras`}
          {ratio !== null && ` • ${percent(ratio)} del objetivo total`}
        </p>
        <p className="mt-2.5 text-[13px] text-ink-soft tabular-nums">
          {when(project, peek)}
          {peek && ` • ${plural(peek.scenes, "escena")} • ${plural(peek.plots, "trama")}`}
        </p>
        <p className="mt-3 truncate text-xs text-ink-muted" title={project.path}>
          {peek?.premise || shortPath(project.path)}
        </p>
      </div>
      <div className="flex w-full flex-col justify-between gap-5 sm:w-[180px]">
        {peek && target && ratio !== null ? (
          <div className="pt-6 text-right text-[13px] tabular-nums">
            {formatNumber(peek.words)} / {formatNumber(target)} palabras
            <span
              role="progressbar"
              aria-label={`Progreso de ${project.title}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, Math.round(ratio * 100))}
              className="mt-2 block h-1.5 overflow-hidden rounded-full bg-surface-1"
            >
              <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, ratio * 100)}%` }} />
            </span>
          </div>
        ) : (
          <span />
        )}
        <button type="button" className="btn btn-primary self-end" disabled={busy} onClick={onOpen}>
          Continuar escribiendo
        </button>
      </div>
    </section>
  );
}

const plural = (n: number, noun: string) => `${formatNumber(n)} ${noun}${n === 1 ? "" : "s"}`;

function ProjectCard({
  project,
  peek,
  busy,
  onOpen,
  onLocate,
}: {
  project: RecentProject;
  peek: ProjectPeek | null | undefined;
  busy: boolean;
  onOpen(): void;
  onLocate(): void;
}) {
  const { togglePinned, toggleArchived, forget } = useProjectStore.getState();
  if (project.missing) {
    return (
      <article aria-label={project.title} className="flex min-h-32 flex-col rounded-lg border border-warn-line bg-warn-tint p-4">
        <h3 className="truncate font-serif text-lg font-medium text-ink-soft">{project.title}</h3>
        <p className="mt-1 text-xs text-warn-ink">No encontramos la carpeta. ¿La moviste o cambiaste de disco?</p>
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          <button type="button" className="btn btn-sm" onClick={onLocate}>
            Buscar la carpeta…
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => forget(project.path)}>
            Quitar de la lista
          </button>
        </div>
      </article>
    );
  }
  const state = !peek ? null : isFinished(peek) ? "Terminado" : peek.words === 0 ? "Sin empezar" : "En curso";
  return (
    <article
      aria-label={project.title}
      className="card group relative min-h-32 transition-[box-shadow,border-color] hover:border-line-strong hover:shadow-[0_2px_4px_rgb(60_40_20/0.1),0_8px_20px_rgb(60_40_20/0.1)]"
    >
      <button
        type="button"
        disabled={busy}
        onClick={onOpen}
        title={`Abrir ${project.path}`}
        className="flex h-full w-full cursor-pointer flex-col rounded-[inherit] p-4 text-left"
      >
        <h3 className="line-clamp-2 font-serif text-[19px] leading-snug font-medium">{project.title}</h3>
        <span className="mt-0.5 text-[12.5px] text-ink-soft">{kindLabel(project.kind)}</span>
        <span className="mt-auto pt-3 text-[12.5px] leading-[1.55] text-ink-soft tabular-nums">
          {when(project, peek)}
          {peek && ` • ${formatNumber(peek.words)} palabras`}
          {state && ` • Estado: ${state}`}
          {project.pinned && (
            <span className="whitespace-nowrap">
              {" "}
              • <Pin className="inline size-3" aria-hidden /> Fijado
            </span>
          )}
        </span>
      </button>
      <span className="absolute top-2 right-2 flex rounded-md bg-card opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        {!project.archived && (
          <CardAction
            label={`${project.pinned ? "Desfijar" : "Fijar"} ${project.title}`}
            title={project.pinned ? "Desfijar" : "Fijar arriba"}
            icon={project.pinned ? PinOff : Pin}
            onClick={() => togglePinned(project.path)}
          />
        )}
        <CardAction
          label={`${project.archived ? "Sacar del archivo" : "Archivar"} ${project.title}`}
          title={project.archived ? "Sacar del archivo" : "Archivar"}
          icon={project.archived ? ArchiveRestore : Archive}
          onClick={() => toggleArchived(project.path)}
        />
        <CardAction
          label={`Quitar ${project.title} de la lista`}
          title="Quitar de la lista (no borra nada)"
          icon={X}
          onClick={() => forget(project.path)}
        />
      </span>
    </article>
  );
}

function CardAction({ label, title, icon: Icon, onClick }: { label: string; title: string; icon: LucideIcon; onClick(): void }) {
  return (
    <button type="button" aria-label={label} title={title} onClick={onClick} className="btn btn-ghost btn-sm btn-icon">
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
