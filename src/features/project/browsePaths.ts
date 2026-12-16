/** Utilidades puras del explorador «Abrir proyecto». */

export interface PathCrumb {
  label: string;
  path: string;
}

/**
 * Migas de una ruta absoluta.
 * «C:\Users\ana\Escritura» → C:\ · Users · ana · Escritura;
 * «/home/ana» → / · home · ana.
 */
export function splitPath(path: string): PathCrumb[] {
  if (!path) return [];
  const windows = /^[A-Za-z]:/.test(path) || path.includes("\\");
  const sep = windows ? "\\" : "/";
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const crumbs: PathCrumb[] = [];
  let acc = "";
  if (!windows) {
    crumbs.push({ label: "/", path: "/" });
  }
  for (const [i, part] of parts.entries()) {
    if (windows && i === 0) {
      acc = `${part}${sep}`;
      crumbs.push({ label: part, path: acc });
      continue;
    }
    acc = acc.endsWith(sep) ? `${acc}${part}` : `${acc}${sep}${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

/** Último segmento de la ruta, sin la extensión de proyecto. */
export function baseName(path: string): string {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const last = parts.at(-1) ?? path;
  return last.replace(/\.skakespeare$/i, "");
}

/** Carpeta que contiene `path` (o `null` si es una raíz). */
export function parentOf(path: string): string | null {
  const crumbs = splitPath(path);
  return crumbs.length > 1 ? crumbs[crumbs.length - 2]!.path : null;
}

const FILE_TYPES: Record<string, string> = {
  pdf: "Documento PDF",
  doc: "Documento Word",
  docx: "Documento Word",
  odt: "Documento ODT",
  md: "Markdown",
  txt: "Texto",
  rtf: "Texto enriquecido",
  html: "Página HTML",
  epub: "Libro EPUB",
  png: "Imagen",
  jpg: "Imagen",
  jpeg: "Imagen",
  scriv: "Proyecto de Scrivener",
};

export function fileTypeLabel(name: string): string {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase();
  return (ext && FILE_TYPES[ext]) || (ext ? `Archivo ${ext.toUpperCase()}` : "Archivo");
}

/** «12 nov», «Hoy, 16:12»… a partir de una fecha ISO. */
export function formatModified(iso: string | null, now = Date.now()): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const today = new Date(now);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(today) - startOf(d)) / 86_400_000);
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (days <= 0) return `Hoy, ${hm}`;
  if (days === 1) return `Ayer, ${hm}`;
  return d.toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: today.getFullYear() === d.getFullYear() ? undefined : "numeric",
  });
}

const LAST_DIR_KEY = "skakespeare.lastBrowseDir";

export function loadLastDir(): string | null {
  try {
    return localStorage.getItem(LAST_DIR_KEY);
  } catch {
    return null;
  }
}

export function saveLastDir(path: string) {
  try {
    localStorage.setItem(LAST_DIR_KEY, path);
  } catch {
    // Sin almacenamiento: se empieza siempre en Documentos.
  }
}
