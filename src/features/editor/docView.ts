/**
 * Vista del documento: fuente, cuerpo, interlineado, alineación, zoom y regla.
 *
 * Como el texto se guarda en Markdown, nada de esto va en el archivo: es cómo
 * se ve el manuscrito en este equipo (la maquetación final se elige al
 * compilar). Vive en `localStorage`, igual que el tema de lectura.
 */
import type { CSSProperties } from "react";
import { create } from "zustand";

export const FONTS = [
  { id: "newsreader", label: "Newsreader", stack: "var(--font-serif)" },
  { id: "georgia", label: "Georgia", stack: "Georgia, serif" },
  { id: "times", label: "Times New Roman", stack: '"Times New Roman", Times, serif' },
  { id: "garamond", label: "Garamond", stack: 'Garamond, "EB Garamond", var(--font-serif)' },
  { id: "cambria", label: "Cambria", stack: "Cambria, Georgia, serif" },
  { id: "figtree", label: "Figtree", stack: "var(--font-sans)" },
  { id: "calibri", label: "Calibri", stack: "Calibri, Carlito, var(--font-sans)" },
  { id: "courier", label: "Courier New", stack: '"Courier Prime", "Courier New", monospace' },
] as const;

export type FontId = (typeof FONTS)[number]["id"];

/** Cuerpos en puntos, como en un procesador de textos. */
export const SIZES = [10, 11, 12, 13, 14, 16, 18, 20, 24] as const;
export const LEADINGS = [1, 1.15, 1.35, 1.5, 1.6, 2] as const;
export const ZOOM = { min: 50, max: 200, step: 10 } as const;

const ALIGNS = ["left", "center", "justify"] as const;
export type Align = (typeof ALIGNS)[number];
/** De párrafo: ninguna, de primera línea o francesa. */
const INDENTS = ["none", "first", "hanging"] as const;
export type Indent = (typeof INDENTS)[number];

export interface DocView {
  font: FontId;
  /** Puntos. */
  size: number;
  leading: number;
  align: Align;
  indent: Indent;
  /** Porcentaje. */
  zoom: number;
  ruler: boolean;
  /** Sinopsis editable sobre el texto (también está en el inspector). */
  synopsis: boolean;
  spellcheck: boolean;
  /** Mantiene centrada la línea del cursor también fuera del modo foco. */
  typewriter: boolean;
  /** Control de cambios: marcar lo que se añade y se borra. */
  trackChanges: boolean;
  ribbonOpen: boolean;
}

export const DEFAULT_VIEW: DocView = {
  font: "newsreader",
  size: 13,
  leading: 1.6,
  align: "left",
  indent: "none",
  zoom: 100,
  ruler: true,
  synopsis: false,
  spellcheck: true,
  typewriter: false,
  trackChanges: false,
  ribbonOpen: true,
};

export type PageFormat = Pick<DocView, "font" | "size" | "leading" | "align" | "indent">;

/** Formato de manuscrito clásico: máquina de escribir, 12 pt y doble espacio. */
export const MANUSCRIPT: PageFormat = { font: "courier", size: 12, leading: 2, align: "left", indent: "first" };

export const pageDefaults: PageFormat = {
  font: DEFAULT_VIEW.font,
  size: DEFAULT_VIEW.size,
  leading: DEFAULT_VIEW.leading,
  align: DEFAULT_VIEW.align,
  indent: DEFAULT_VIEW.indent,
};

export const isManuscript = (view: DocView) =>
  (Object.keys(MANUSCRIPT) as (keyof PageFormat)[]).every((key) => view[key] === MANUSCRIPT[key]);

const KEY = "skakespeare.docView";

/** Valida lo guardado campo a campo: un valor raro vuelve al de fábrica. */
export function parseDocView(raw: string | null): DocView {
  let saved: Partial<Record<keyof DocView | "justify", unknown>> = {};
  try {
    const value: unknown = JSON.parse(raw ?? "{}");
    if (value && typeof value === "object") saved = value;
  } catch {
    // JSON roto: valores de fábrica.
  }
  const flag = (key: "ruler" | "synopsis" | "spellcheck" | "typewriter" | "trackChanges" | "ribbonOpen") =>
    typeof saved[key] === "boolean" ? saved[key] : DEFAULT_VIEW[key];
  return {
    font: FONTS.find((f) => f.id === saved.font)?.id ?? DEFAULT_VIEW.font,
    size: SIZES.find((s) => s === saved.size) ?? DEFAULT_VIEW.size,
    leading: LEADINGS.find((l) => l === saved.leading) ?? DEFAULT_VIEW.leading,
    zoom: typeof saved.zoom === "number" && Number.isFinite(saved.zoom) ? clampZoom(saved.zoom) : DEFAULT_VIEW.zoom,
    // Antes eran dos interruptores: justificar y sangrar la primera línea.
    align: ALIGNS.find((a) => a === saved.align) ?? (saved.justify === true ? "justify" : DEFAULT_VIEW.align),
    indent: INDENTS.find((i) => i === saved.indent) ?? (saved.indent === true ? "first" : DEFAULT_VIEW.indent),
    ruler: flag("ruler"),
    synopsis: flag("synopsis"),
    spellcheck: flag("spellcheck"),
    typewriter: flag("typewriter"),
    trackChanges: flag("trackChanges"),
    ribbonOpen: flag("ribbonOpen"),
  };
}

export const clampZoom = (zoom: number) => Math.min(ZOOM.max, Math.max(ZOOM.min, Math.round(zoom)));

/** Cuerpo anterior o siguiente de la lista. */
export function stepSize(size: number, delta: -1 | 1): number {
  const at = SIZES.findIndex((s) => s === size);
  return SIZES[Math.min(SIZES.length - 1, Math.max(0, at + delta))] ?? size;
}

/** Variables CSS que leen `.editor-column` y `.rich-text`. */
export function docViewStyle(view: DocView): CSSProperties {
  return {
    "--doc-font": FONTS.find((f) => f.id === view.font)!.stack,
    "--doc-size": `${(view.size * 4) / 3}px`,
    "--doc-leading": view.leading,
    "--doc-align": view.align,
    "--doc-zoom": view.zoom / 100,
  } as CSSProperties;
}

function read(): DocView {
  try {
    return parseDocView(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_VIEW;
  }
}

export const useDocView = create<DocView & { set(patch: Partial<DocView>): void }>()((set, get) => ({
  ...read(),
  set: (patch) => {
    set(patch.zoom === undefined ? patch : { ...patch, zoom: clampZoom(patch.zoom) });
    try {
      const { set: _set, ...view } = get();
      localStorage.setItem(KEY, JSON.stringify(view));
    } catch {
      // Sin almacenamiento: dura hasta cerrar la app.
    }
  },
}));
