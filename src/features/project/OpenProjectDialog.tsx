import { desktopDir, documentDir, downloadDir, homeDir } from "@tauri-apps/api/path";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Monitor,
  Search,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { call, toAppError } from "../../lib/tauri/call";
import type { FolderListing, ProjectPeek } from "../../types/backend";
import { Modal } from "../shell/Modal";
import { baseName, fileTypeLabel, formatModified, loadLastDir, parentOf, saveLastDir, splitPath } from "./browsePaths";
import { useProjectStore } from "./projectStore";
import { KIND_TONE, kindLabel, samePath } from "./recentProjects";

/** Carpeta virtual con los proyectos recientes. */
const RECENTS = "::recientes";

type Entry = FolderListing["entries"][number];

interface Place {
  label: string;
  path: string;
  icon: ReactNode;
}

const nf = new Intl.NumberFormat("es-ES");

/**
 * Explorador «Abrir proyecto» (tablero p17): navegación por carpetas, solo
 * los `*.skakespeare` se pueden abrir, y vista previa sin abrir el proyecto.
 */
export function OpenProjectDialog({ onClose, onCreate }: { onClose(): void; onCreate(): void }) {
  const recents = useProjectStore((s) => s.recents);
  const busy = useProjectStore((s) => s.busy);
  const [places, setPlaces] = useState<Place[]>([]);
  const [volumes, setVolumes] = useState<string[]>([]);
  const [history, setHistory] = useState<{ stack: string[]; at: number }>({ stack: [], at: -1 });
  const [listing, setListing] = useState<FolderListing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [peeks, setPeeks] = useState<Record<string, ProjectPeek | "error">>({});
  const listRef = useRef<HTMLDivElement>(null);

  const current = history.stack[history.at] ?? null;

  const go = useCallback((path: string) => {
    setHistory((h) => {
      if (h.stack[h.at] === path) return h;
      const stack = [...h.stack.slice(0, h.at + 1), path];
      return { stack, at: stack.length - 1 };
    });
    setQuery("");
    setSelected(null);
  }, []);

  // Lugares del equipo y carpeta inicial (la última visitada, o Documentos).
  useEffect(() => {
    let alive = true;
    void (async () => {
      const safe = async (f: () => Promise<string>) => f().catch(() => null);
      const [home, docs, desk, down] = await Promise.all([safe(homeDir), safe(documentDir), safe(desktopDir), safe(downloadDir)]);
      const found: Place[] = [
        { label: "Recientes", path: RECENTS, icon: <Clock className="size-4" /> },
        ...(docs ? [{ label: "Documentos", path: docs, icon: <FileText className="size-4" /> }] : []),
        ...(desk ? [{ label: "Escritorio", path: desk, icon: <Monitor className="size-4" /> }] : []),
        ...(down ? [{ label: "Descargas", path: down, icon: <Download className="size-4" /> }] : []),
        ...(home ? [{ label: "Carpeta personal", path: home, icon: <Home className="size-4" /> }] : []),
      ];
      const vols = await call("list_volumes", {}).catch(() => [] as string[]);
      if (!alive) return;
      setPlaces(found);
      setVolumes(vols);
      const last = recents.find((r) => !r.missing);
      const start = loadLastDir() ?? (last ? parentOf(last.path) : null) ?? docs ?? home ?? vols[0] ?? RECENTS;
      go(start);
    })();
    return () => {
      alive = false;
    };
    // Solo al abrir el diálogo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Contenido de la carpeta actual.
  useEffect(() => {
    if (!current) return;
    let alive = true;
    setError(null);
    if (current === RECENTS) {
      setListing({
        path: RECENTS,
        parent: null,
        truncated: false,
        entries: recents.map((r) => ({ name: r.title, path: r.path, kind: "project", modified: new Date(r.openedAt).toISOString() })),
      });
      return;
    }
    setListing(null);
    call("list_folder", { path: current }).then(
      (result) => {
        if (!alive) return;
        setListing(result);
        saveLastDir(result.path);
      },
      (err: unknown) => {
        if (!alive) return;
        setListing({ path: current, parent: parentOf(current), entries: [], truncated: false });
        setError(toAppError(err).kind === "directoryNotFound" ? "Esta carpeta ya no existe o no está conectada." : toAppError(err).message);
      },
    );
    return () => {
      alive = false;
    };
  }, [current, recents]);

  // Vista previa de los proyectos visibles (palabras en la tabla) y del seleccionado.
  useEffect(() => {
    const projects = (listing?.entries ?? []).filter((e) => e.kind === "project").slice(0, 40);
    for (const p of projects) {
      if (peeks[p.path] !== undefined) continue;
      call("peek_project", { path: p.path }).then(
        (peek) => setPeeks((m) => ({ ...m, [p.path]: peek })),
        () => setPeeks((m) => ({ ...m, [p.path]: "error" })),
      );
    }
  }, [listing, peeks]);

  const entries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (listing?.entries ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [listing, query]);

  const counts = useMemo(() => {
    const all = listing?.entries ?? [];
    return { projects: all.filter((e) => e.kind === "project").length, folders: all.filter((e) => e.kind === "folder").length };
  }, [listing]);

  const selectedEntry = entries.find((e) => e.path === selected) ?? null;
  const peek = selected ? peeks[selected] : undefined;
  const recentOf = (path: string) => recents.find((r) => samePath(r.path, path));

  const open = (path: string) => {
    onClose();
    void useProjectStore.getState().openPath(path);
  };

  const activate = (entry: Entry) => {
    if (entry.kind === "project") open(entry.path);
    else if (entry.kind === "folder") go(entry.path);
  };

  const onListKey = (event: React.KeyboardEvent) => {
    const i = entries.findIndex((e) => e.path === selected);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = entries[Math.min(entries.length - 1, Math.max(0, i + (event.key === "ArrowDown" ? 1 : -1)))];
      if (next) {
        setSelected(next.path);
        listRef.current?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" });
      }
    } else if (event.key === "Enter" && selectedEntry) {
      event.preventDefault();
      activate(selectedEntry);
    } else if (event.key === "Backspace" && listing?.parent) {
      event.preventDefault();
      go(listing.parent);
    }
  };

  const title = current === RECENTS ? "Recientes" : current ? baseName(current) || current : "";
  const crumbs = current && current !== RECENTS ? splitPath(current) : [];

  return (
    <Modal
      onClose={onClose}
      width="max-w-[76rem]"
      className="h-[min(46rem,calc(100vh-3rem))]"
      bodyClassName="flex min-h-0 max-md:flex-col"
      labelledBy="open-project-title"
      header={
        <header className="flex flex-wrap items-center gap-3 border-b border-line px-5 py-3">
          <h2 id="open-project-title" className="dlg-title mr-2 shrink-0">
            Abrir proyecto
          </h2>
          <div className="flex shrink-0 gap-1">
            <button
              type="button"
              aria-label="Atrás"
              className="btn btn-sm btn-icon"
              disabled={history.at <= 0}
              onClick={() => setHistory((h) => ({ ...h, at: h.at - 1 }))}
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Adelante"
              className="btn btn-sm btn-icon"
              disabled={history.at >= history.stack.length - 1}
              onClick={() => setHistory((h) => ({ ...h, at: h.at + 1 }))}
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
          <nav aria-label="Ruta" className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-[13px] text-ink-muted">
            {current === RECENTS ? (
              <span className="font-medium text-ink">Recientes</span>
            ) : (
              crumbs.slice(-5).map((c, i, list) => (
                <span key={c.path} className="flex min-w-0 items-center gap-0.5">
                  {i > 0 && <ChevronRight className="size-3.5 shrink-0 text-ink-faint" aria-hidden />}
                  <button
                    type="button"
                    onClick={() => go(c.path)}
                    aria-current={i === list.length - 1 ? "location" : undefined}
                    className={`truncate rounded-md px-1.5 py-0.5 hover:bg-surface-1 ${i === list.length - 1 ? "font-medium text-ink" : ""}`}
                  >
                    {c.label}
                  </button>
                </span>
              ))
            )}
          </nav>
          <label className="field flex h-9 w-full items-center gap-2 max-sm:order-last sm:w-64 sm:shrink-0">
            <Search className="size-4 shrink-0 text-ink-muted" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar en esta carpeta"
              aria-label="Buscar en esta carpeta"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
            />
          </label>
          <button type="button" aria-label="Cerrar" onClick={onClose} className="btn btn-ghost btn-sm btn-icon">
            <X className="size-4" aria-hidden />
          </button>
        </header>
      }
    >
      <aside aria-label="Lugares" className="hidden w-52 shrink-0 overflow-y-auto border-r border-line bg-panel px-2.5 py-3 md:block">
        <p className="section-label px-2 pb-1.5">Favoritos</p>
        {places.map((p) => (
          <PlaceButton key={p.path} place={p} active={current !== null && samePath(current, p.path)} onClick={() => go(p.path)} />
        ))}
        {volumes.length > 0 && <p className="section-label mt-4 px-2 pb-1.5">Ubicaciones</p>}
        {volumes.map((v) => (
          <PlaceButton
            key={v}
            place={{ label: v.length <= 3 ? `Disco ${v.replace(/[\\/]$/, "")}` : baseName(v), path: v, icon: <HardDrive className="size-4" /> }}
            active={current !== null && samePath(current, v)}
            onClick={() => go(v)}
          />
        ))}
      </aside>

      <section aria-labelledby="open-project-folder" className="flex min-h-0 min-w-0 flex-1 flex-col bg-card">
        <div className="flex items-baseline gap-3 px-5 pt-4 pb-2.5">
          <h3 id="open-project-folder" className="truncate font-serif text-xl font-semibold">
            {title}
          </h3>
          <span className="shrink-0 text-xs text-ink-muted">
            {counts.projects} {counts.projects === 1 ? "proyecto" : "proyectos"}
            {current !== RECENTS && ` · ${counts.folders} ${counts.folders === 1 ? "carpeta" : "carpetas"}`}
          </span>
          <span className="ml-auto hidden shrink-0 rounded-full bg-surface-1 lg:block px-2.5 py-0.5 text-[11.5px] text-ink-muted">Solo se pueden abrir proyectos</span>
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_7rem] md:grid-cols-[minmax(0,1fr)_8.5rem_6rem_9rem] border-y border-line bg-panel px-5 py-2 text-[11px] font-semibold tracking-[0.06em] text-ink-muted uppercase">
          <span>Nombre</span>
          <span>Modificado</span>
          <span className="hidden text-right md:block">Palabras</span>
          <span className="hidden pl-5 md:block">Tipo</span>
        </div>
        <div
          ref={listRef}
          role="listbox"
          aria-label="Contenido de la carpeta"
          tabIndex={0}
          onKeyDown={onListKey}
          className="min-h-0 flex-1 overflow-y-auto outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-accent-soft)]"
        >
          {!listing && <p className="px-5 py-6 text-sm text-ink-muted">Leyendo la carpeta…</p>}
          {error && (
            <p role="alert" className="px-5 py-6 text-sm text-danger-ink">
              {error}
            </p>
          )}
          {listing && !error && entries.length === 0 && (
            <p className="px-5 py-6 text-sm text-ink-muted">
              {query ? "Nada coincide con la búsqueda." : current === RECENTS ? "Aún no has abierto ningún proyecto." : "Esta carpeta está vacía."}
            </p>
          )}
          {entries.map((e) => {
            const p = peeks[e.path];
            const recent = e.kind === "project" ? recentOf(e.path) : undefined;
            const isSel = e.path === selected;
            return (
              <div
                key={e.path}
                role="option"
                aria-selected={isSel}
                aria-disabled={e.kind === "file"}
                data-path={e.path}
                onClick={() => setSelected(e.path)}
                onDoubleClick={() => activate(e)}
                className={`grid h-11 cursor-default grid-cols-[minmax(0,1fr)_7rem] md:grid-cols-[minmax(0,1fr)_8.5rem_6rem_9rem] items-center border-b border-line-soft px-5 text-[13.5px] ${
                  isSel ? "bg-accent-soft shadow-[inset_3px_0_0_var(--color-accent)]" : "hover:bg-panel"
                } ${e.kind === "file" ? "text-ink-faint" : ""}`}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  {e.kind === "project" ? (
                    <span
                      aria-hidden
                      className={`grid size-6 shrink-0 place-items-center rounded-md font-serif text-[13px] font-semibold ${KIND_TONE[recent?.kind ?? "novel"].tile}`}
                    >
                      {(p && p !== "error" ? p.title : baseName(e.name)).charAt(0).toUpperCase()}
                    </span>
                  ) : e.kind === "folder" ? (
                    <Folder className="size-5 shrink-0 text-warn" aria-hidden />
                  ) : (
                    <FileText className="size-5 shrink-0" aria-hidden />
                  )}
                  <span className={`truncate ${e.kind === "project" ? "font-semibold text-ink" : ""}`}>
                    {e.kind === "project" ? (p && p !== "error" ? p.title : baseName(e.name)) : e.name}
                  </span>
                </span>
                <span className="text-[12.5px] text-ink-muted">{formatModified(p && p !== "error" ? p.updatedAt : e.modified)}</span>
                <span className="hidden text-right text-[12.5px] text-ink-muted tabular-nums md:block">{p && p !== "error" ? nf.format(p.words) : "—"}</span>
                <span className="hidden truncate pl-5 text-[12.5px] md:block text-ink-muted">
                  {e.kind === "project" ? (p === "error" ? "No disponible" : recent ? kindLabel(recent.kind) : "Proyecto") : e.kind === "folder" ? "Carpeta" : fileTypeLabel(e.name)}
                </span>
              </div>
            );
          })}
          {listing?.truncated && <p className="px-5 py-3 text-xs text-ink-muted">Hay más elementos; usa la búsqueda para encontrarlos.</p>}
        </div>
        <footer className="flex items-center gap-3 border-t border-line bg-panel px-5 py-2.5 text-xs text-ink-muted">
          <span className="min-w-0 flex-1 truncate max-md:hidden">Doble clic en una carpeta para entrar; en un proyecto, para abrirlo. Retroceso sube un nivel.</span>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              onClose();
              void useProjectStore.getState().openWithDialog();
            }}
          >
            <FolderOpen className="size-3.5" aria-hidden /> Usar el diálogo del sistema
          </button>
        </footer>
      </section>

      <aside aria-label="Vista previa" className="flex max-h-[45%] shrink-0 flex-col border-line bg-panel max-md:border-t md:max-h-none md:w-[20rem] md:border-l">
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <p className="section-label">Vista previa</p>
          {!selectedEntry || selectedEntry.kind !== "project" ? (
            <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">
              {selectedEntry?.kind === "folder"
                ? "Es una carpeta normal. Entra en ella para buscar proyectos de skakespeare."
                : selectedEntry?.kind === "file"
                  ? "Solo se pueden abrir carpetas de proyecto (.skakespeare)."
                  : "Selecciona un proyecto para ver su resumen antes de abrirlo."}
            </p>
          ) : peek === undefined ? (
            <p className="mt-4 text-[13px] text-ink-muted">Leyendo el proyecto…</p>
          ) : peek === "error" ? (
            <p role="alert" className="mt-4 text-[13px] text-danger-ink">
              No se pudo leer este proyecto. Puede estar dañado o ser de una versión más reciente.
            </p>
          ) : (
            <Preview peek={peek} kind={recentOf(peek.path)?.kind} />
          )}
        </div>
        <div className="flex flex-col gap-2 border-t border-line p-4">
          <button
            type="button"
            className="btn btn-primary h-10 w-full justify-center"
            disabled={busy || selectedEntry?.kind !== "project" || peek === "error"}
            onClick={() => selectedEntry && open(selectedEntry.path)}
          >
            <span className="truncate">
              {selectedEntry?.kind === "project" && peek && peek !== "error" ? `Abrir «${peek.title}»` : "Abrir"}
            </span>
          </button>
          <button type="button" className="btn h-10 w-full justify-center" onClick={onClose}>
            Cancelar
          </button>
          <p className="pt-1 text-center text-xs text-ink-muted">
            ¿No lo encuentras?{" "}
            <button
              type="button"
              className="font-semibold text-accent-strong hover:underline"
              onClick={() => {
                onClose();
                onCreate();
              }}
            >
              Crear nuevo proyecto
            </button>
          </p>
        </div>
      </aside>
    </Modal>
  );
}

function PlaceButton({ place, active, onClick }: { place: Place; active: boolean; onClick(): void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "location" : undefined}
      className={`flex h-8 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13px] ${
        active ? "bg-card font-semibold text-ink shadow-[inset_3px_0_0_var(--color-accent)]" : "text-ink-soft hover:bg-surface-1"
      }`}
    >
      <span className="text-ink-muted" aria-hidden>
        {place.icon}
      </span>
      <span className="truncate">{place.label}</span>
    </button>
  );
}

function Preview({ peek, kind }: { peek: ProjectPeek; kind?: Parameters<typeof kindLabel>[0] }) {
  const ratio = peek.targetWords ? Math.min(1, peek.words / peek.targetWords) : null;
  return (
    <div className="mt-3 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className={`grid size-12 shrink-0 place-items-center rounded-xl font-serif text-2xl font-semibold ${KIND_TONE[kind ?? "novel"].tile}`}
        >
          {peek.title.charAt(0).toUpperCase()}
        </span>
        <div className="min-w-0">
          <h4 className="font-serif text-xl leading-tight font-semibold">{peek.title}</h4>
          {kind && <span className={`chip mt-1.5 h-[22px] ${KIND_TONE[kind].chip}`}>{kindLabel(kind)}</span>}
        </div>
      </div>
      {peek.premise && <p className="font-serif text-[14.5px] leading-relaxed text-ink-soft italic">{peek.premise}</p>}
      <div>
        <div className="flex items-baseline justify-between text-[12.5px]">
          <span className="font-semibold">Manuscrito</span>
          <span className="text-ink-muted tabular-nums">
            {nf.format(peek.words)}
            {peek.targetWords ? ` / ${nf.format(peek.targetWords)}` : " palabras"}
          </span>
        </div>
        {ratio !== null && (
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full rounded-full bg-accent" style={{ width: `${Math.round(ratio * 100)}%` }} />
          </div>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-2">
        {(
          [
            [peek.scenes, "escenas"],
            [peek.characters, "personajes"],
            [peek.plots, "tramas"],
          ] as const
        ).map(([n, label]) => (
          <div key={label} className="rounded-lg bg-card px-2.5 py-2 text-center">
            <dd className="font-serif text-xl font-semibold tabular-nums">{n}</dd>
            <dt className="text-[11px] text-ink-muted">{label}</dt>
          </div>
        ))}
      </dl>
      <div>
        <p className="section-label mb-1.5">Contenido</p>
        <ul className="flex flex-col gap-1 text-[12.5px]">
          <li className="font-semibold">▾ Manuscrito</li>
          {peek.outline.length === 0 && <li className="pl-4 text-ink-muted">Sin capítulos todavía</li>}
          {peek.outline.map((o, i) => (
            <li key={i} className="truncate pl-4 text-ink-soft">
              {o.title} <span className="text-ink-muted">· {o.scenes} {o.scenes === 1 ? "escena" : "escenas"}</span>
            </li>
          ))}
          {peek.otherRoots.length > 0 && <li className="truncate text-ink-muted">▸ {peek.otherRoots.join(" · ")}</li>}
        </ul>
      </div>
      <p className="text-xs text-ink-muted">Última edición {formatModified(peek.updatedAt).replace(/^Hoy/, "hoy").replace(/^Ayer/, "ayer")}</p>
    </div>
  );
}
