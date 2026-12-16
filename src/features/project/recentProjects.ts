/**
 * Proyectos recientes del lanzador. El backend no guarda esta lista: vive en
 * `localStorage` del WebView (por equipo), y solo guarda rutas y títulos.
 */

export type ProjectKind = "novel" | "script" | "essay" | "blank";

export interface RecentProject {
  path: string;
  title: string;
  kind: ProjectKind;
  /** Milisegundos desde epoch. */
  openedAt: number;
  pinned?: boolean;
  /** La última vez que se intentó abrir, la carpeta no estaba. */
  missing?: boolean;
}

export const PROJECT_KINDS: readonly { value: ProjectKind; label: string; plural: string }[] = [
  { value: "novel", label: "Novela", plural: "Novelas" },
  { value: "script", label: "Guion", plural: "Guiones" },
  { value: "essay", label: "Ensayo", plural: "Ensayos" },
  { value: "blank", label: "En blanco", plural: "En blanco" },
];

export function kindLabel(kind: ProjectKind): string {
  return PROJECT_KINDS.find((k) => k.value === kind)?.label ?? "Proyecto";
}

/** Colores de la inicial y la píldora de tipo, como en el lanzador del tablero. */
export const KIND_TONE: Record<ProjectKind, { tile: string; chip: string }> = {
  novel: { tile: "bg-danger-soft text-danger-ink", chip: "bg-danger-soft text-danger-ink" },
  script: { tile: "bg-info-soft text-info-ink", chip: "bg-info-soft text-info-ink" },
  essay: { tile: "bg-plum-soft text-plum-ink", chip: "bg-plum-soft text-plum-ink" },
  blank: { tile: "bg-surface-1 text-ink-soft", chip: "bg-surface-1 text-ink-soft" },
};

const KEY = "skakespeare.recentProjects";
const MAX = 12;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function isRecent(value: unknown): value is RecentProject {
  const v = value as RecentProject;
  return typeof v === "object" && v !== null && typeof v.path === "string" && typeof v.title === "string";
}

export function loadRecents(store: StorageLike | null = storage()): RecentProject[] {
  if (!store) return [];
  try {
    const parsed: unknown = JSON.parse(store.getItem(KEY) ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecent).map((r) => ({
      ...r,
      kind: PROJECT_KINDS.some((k) => k.value === r.kind) ? r.kind : "novel",
      openedAt: Number.isFinite(r.openedAt) ? r.openedAt : 0,
    }));
  } catch {
    return [];
  }
}

function save(list: RecentProject[], store: StorageLike | null) {
  try {
    store?.setItem(KEY, JSON.stringify(list));
  } catch {
    // Sin espacio o sin almacenamiento: la lista es una comodidad, no un dato.
  }
}

/** Ordena: fijados primero, luego del más reciente al más antiguo. */
export function sortRecents(list: readonly RecentProject[]): RecentProject[] {
  return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.openedAt - a.openedAt);
}

/** Anota (o actualiza) un proyecto abierto. Conserva el tipo y el fijado si ya estaba. */
export function rememberProject(
  entry: { path: string; title: string; kind?: ProjectKind },
  now = Date.now(),
  store: StorageLike | null = storage(),
): RecentProject[] {
  const list = loadRecents(store);
  const prev = list.find((r) => samePath(r.path, entry.path));
  const next: RecentProject = {
    path: entry.path,
    title: entry.title,
    kind: entry.kind ?? prev?.kind ?? "novel",
    openedAt: now,
    pinned: prev?.pinned,
  };
  const rest = list.filter((r) => !samePath(r.path, entry.path));
  const out = sortRecents([next, ...rest]).slice(0, MAX);
  save(out, store);
  return out;
}

export function updateRecent(
  path: string,
  patch: Partial<Pick<RecentProject, "pinned" | "missing" | "kind">>,
  store: StorageLike | null = storage(),
): RecentProject[] {
  const out = loadRecents(store).map((r) => (samePath(r.path, path) ? { ...r, ...patch } : r));
  save(out, store);
  return sortRecents(out);
}

export function forgetProject(path: string, store: StorageLike | null = storage()): RecentProject[] {
  const out = loadRecents(store).filter((r) => !samePath(r.path, path));
  save(out, store);
  return sortRecents(out);
}

/** Windows no distingue mayúsculas ni separadores. */
export function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/[\\/]+/g, "/").replace(/\/$/, "").toLowerCase();
  return norm(a) === norm(b);
}

/** Ruta corta para la lista: «…/Escritura/El faro.skakespeare». */
export function shortPath(path: string, keep = 3): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  return parts.length <= keep ? parts.join("/") : `…/${parts.slice(-keep).join("/")}`;
}

/** «Hoy, 16:12», «Ayer, 11:15», «Hace 3 días» o la fecha. */
export function formatOpenedAt(at: number, now = Date.now()): string {
  if (!at) return "—";
  const d = new Date(at);
  const today = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `Hoy, ${hm}`;
  if (days === 1) return `Ayer, ${hm}`;
  if (days < 7) return `Hace ${days} días`;
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: today.getFullYear() === d.getFullYear() ? undefined : "numeric" });
}

/** Saludo según la hora local. */
export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 6) return "Buenas noches";
  if (h < 13) return "Buenos días";
  if (h < 21) return "Buenas tardes";
  return "Buenas noches";
}
