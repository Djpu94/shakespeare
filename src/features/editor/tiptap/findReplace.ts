import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export interface Match {
  from: number;
  to: number;
}

interface FindState {
  query: string;
  current: number;
  matches: Match[];
}

const EMPTY: FindState = { query: "", current: 0, matches: [] };
const findKey = new PluginKey<FindState>("findReplace");

/** Sin tildes ni mayúsculas y con la misma longitud: las posiciones no se mueven. */
const foldChars = (text: string) =>
  text
    .split("")
    .map((ch) => ch.normalize("NFD").charAt(0).toLowerCase().charAt(0))
    .join("");

/** Coincidencias dentro de cada bloque de texto (no cruzan párrafos). */
export function findMatches(doc: PMNode, query: string): Match[] {
  const needle = foldChars(query);
  if (!needle) return [];
  const out: Match[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    // Cada nodo en línea que no es texto ocupa una posición: se sustituye por un carácter.
    // Tampoco se busca en lo borrado sin aceptar: reemplazar lo volvería a encontrar.
    let raw = "";
    node.forEach((child) => {
      const deleted = child.marks.some((m) => m.type.name === "deletion");
      raw += child.isText && !deleted ? child.text! : "\ufffc".repeat(child.nodeSize);
    });
    const text = foldChars(raw);
    for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) {
      out.push({ from: pos + 1 + at, to: pos + 1 + at + needle.length });
    }
    return false;
  });
  return out;
}

/** Buscar y reemplazar: resalta las coincidencias sin tocar el documento. */
export const FindReplace = Extension.create({
  name: "findReplace",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply(tr, prev) {
            const patch = tr.getMeta(findKey) as Partial<Pick<FindState, "query" | "current">> | undefined;
            if (!patch && (!tr.docChanged || !prev.query)) return prev;
            const query = patch?.query ?? prev.query;
            const matches = query === prev.query && !tr.docChanged ? prev.matches : findMatches(tr.doc, query);
            const current = Math.min(patch?.current ?? prev.current, Math.max(0, matches.length - 1));
            return { query, current, matches };
          },
        },
        props: {
          decorations(state) {
            const find = findKey.getState(state);
            if (!find?.matches.length) return null;
            return DecorationSet.create(
              state.doc,
              find.matches.map((m, i) =>
                Decoration.inline(m.from, m.to, { class: i === find.current ? "find-hit is-current" : "find-hit" }),
              ),
            );
          },
        },
      }),
    ];
  },
});

export const findState = (editor: Editor): FindState => findKey.getState(editor.state) ?? EMPTY;

/** Cambia lo buscado; empieza en la primera coincidencia tras el cursor. */
export function setFindQuery(editor: Editor, query: string) {
  const matches = findMatches(editor.state.doc, query);
  const next = matches.findIndex((m) => m.to > editor.state.selection.from);
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { query, current: Math.max(0, next) }));
  reveal(editor);
}

export function stepMatch(editor: Editor, delta: -1 | 1) {
  const { matches, current } = findState(editor);
  if (matches.length === 0) return;
  editor.view.dispatch(
    editor.state.tr.setMeta(findKey, { current: (current + delta + matches.length) % matches.length }),
  );
  reveal(editor);
}

export function replaceCurrent(editor: Editor, text: string) {
  const { matches, current } = findState(editor);
  const match = matches[current];
  if (!match) return;
  editor.view.dispatch(editor.state.tr.insertText(text, match.from, match.to));
  // Lo recién escrito puede contener lo buscado: se sigue por la siguiente.
  const next = findState(editor).matches.findIndex((m) => m.from >= match.from + text.length);
  editor.view.dispatch(editor.state.tr.setMeta(findKey, { current: Math.max(0, next) }));
  reveal(editor);
}

/** Reemplaza todo en un solo paso (un único Deshacer). Devuelve cuántas. */
export function replaceAll(editor: Editor, text: string): number {
  const { matches } = findState(editor);
  if (matches.length === 0) return 0;
  const tr = editor.state.tr;
  // De atrás adelante: las posiciones anteriores siguen siendo válidas.
  for (const m of [...matches].reverse()) tr.insertText(text, m.from, m.to);
  editor.view.dispatch(tr);
  return matches.length;
}

/** Al cerrar la búsqueda: quita el resaltado y deja seleccionada la coincidencia actual. */
export function clearFind(editor: Editor) {
  const { matches, current } = findState(editor);
  const match = matches[current];
  const tr = editor.state.tr.setMeta(findKey, { query: "", current: 0 });
  if (match) tr.setSelection(TextSelection.create(tr.doc, match.from, match.to));
  editor.view.dispatch(tr);
}

function reveal(editor: Editor) {
  requestAnimationFrame(() => {
    if (!editor.isDestroyed) editor.view.dom.querySelector(".find-hit.is-current")?.scrollIntoView?.({ block: "center" });
  });
}
