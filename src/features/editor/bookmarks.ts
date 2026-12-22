/**
 * Marcadores de cada documento. No van en el Markdown: se guardan en este
 * equipo como el comienzo del párrafo marcado, así siguen en su sitio aunque
 * se escriba antes o después.
 */
import type { Node as PMNode } from "@tiptap/pm/model";
import { create } from "zustand";

const KEY = "skakespeare.bookmarks";
const LENGTH = 60;

type Bookmarks = Record<string, string[]>;

function read(): Bookmarks {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!value || typeof value !== "object") return {};
    return Object.fromEntries(
      Object.entries(value).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((t) => typeof t === "string")),
    );
  } catch {
    return {};
  }
}

/** Comienzo del párrafo: lo que identifica al marcador. */
export const bookmarkText = (paragraph: string) => paragraph.trim().slice(0, LENGTH);

export const useBookmarks = create<{ all: Bookmarks; toggle(nodeId: string, text: string): void }>()((set, get) => ({
  all: read(),
  toggle: (nodeId, text) => {
    const list = get().all[nodeId] ?? [];
    const all = { ...get().all, [nodeId]: list.includes(text) ? list.filter((t) => t !== text) : [...list, text] };
    if (all[nodeId]!.length === 0) delete all[nodeId];
    set({ all });
    try {
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch {
      // Sin almacenamiento: dura hasta cerrar la app.
    }
  },
}));

/** Posición del párrafo marcado, o `null` si ya no existe. */
export function findBookmark(doc: PMNode, text: string): number | null {
  let at: number | null = null;
  doc.descendants((node, pos) => {
    if (at !== null) return false;
    if (!node.isTextblock) return true;
    if (bookmarkText(node.textContent) === text) at = pos + 1;
    return false;
  });
  return at;
}
