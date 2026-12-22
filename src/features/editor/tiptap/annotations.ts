/**
 * Anotaciones que van en el texto como un nodo sin contenido editable:
 *
 * - Comentario: `%%[texto]%%` (los `%%` de Obsidian; el corchete evita confundirlo
 *   con texto normal, donde siempre va escapado). No cuenta palabras ni se compila.
 * - Nota al pie: `^[texto]` (Pandoc). Se numera sola y se compila al final.
 *
 * El backend las interpreta en `domain/annotations.rs`.
 */
import { mergeAttributes, Node, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type AnnotationKind = "comment" | "footnote";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Los signos con sentido en Markdown van como entidades: sueltos podrían
 * emparejarse con los del texto de alrededor y cambiarle el formato.
 */
const encode = (text: string) => oneLine(text).replace(/[&<>*_`~[\]\\%]/g, (c) => `&#${c.charCodeAt(0)};`);
const decode = (raw: string) =>
  raw.replace(/&#(\d{1,6});/g, (_, code: string) => String.fromCodePoint(Number(code))).replace(/\\([\\[\]])/g, "$1");

const SYNTAX = {
  comment: { open: "%%[", close: "]%%", pattern: /^%%\[([^\n]*?)\]%%/ },
  footnote: { open: "^[", close: "]", pattern: /^\^\[((?:\\.|[^\]\\\n])+)\]/ },
} as const;

function annotation(kind: AnnotationKind) {
  const { open, close, pattern } = SYNTAX[kind];
  return Node.create({
    name: kind,
    group: "inline",
    inline: true,
    atom: true,
    // Seleccionado como nodo, escribir lo sustituiría: el cursor se queda al lado.
    selectable: false,
    addAttributes: () => ({
      text: {
        default: "",
        parseHTML: (el: HTMLElement) => el.getAttribute("data-text") ?? "",
        renderHTML: (attrs: Record<string, unknown>) => ({ "data-text": attrs.text }),
      },
    }),
    parseHTML: () => [{ tag: `span[data-annotation="${kind}"]` }],
    renderHTML: ({ HTMLAttributes }) => [
      "span",
      mergeAttributes(HTMLAttributes, { "data-annotation": kind, class: `annotation annotation-${kind}` }),
    ],
    parseMarkdown: (token) => ({ type: kind, attrs: { text: decode(token.text ?? "") } }),
    renderMarkdown: (node) => `${open}${encode(String(node.attrs?.text ?? ""))}${close}`,
    markdownTokenizer: {
      name: kind,
      level: "inline",
      start: (src: string) => src.indexOf(open),
      tokenize(src) {
        const match = pattern.exec(src);
        return match ? { type: kind, raw: match[0], text: match[1]! } : undefined;
      },
    },
    addProseMirrorPlugins() {
      const { editor } = this;
      return [
        new Plugin({
          key: new PluginKey(`${kind}Annotation`),
          props: {
            // La que está junto al cursor enseña su texto.
            decorations(state) {
              const at = current(state, kind);
              return at && DecorationSet.create(state.doc, [Decoration.node(at.from, at.to, { class: "is-current" })]);
            },
            handleClickOn(view, _pos, node, nodePos) {
              if (node.type.name !== kind) return false;
              view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, nodePos + node.nodeSize)));
              view.focus();
              return true;
            },
            handleDoubleClickOn(_view, _pos, node) {
              if (node.type.name !== kind) return false;
              editAnnotation(editor, kind);
              return true;
            },
          },
        }),
      ];
    },
  });
}

export const Comment = annotation("comment");
export const Footnote = annotation("footnote");

interface Found {
  from: number;
  to: number;
  text: string;
}

const found = (node: PMNode, from: number): Found => ({ from, to: from + node.nodeSize, text: String(node.attrs.text) });

/** La anotación pegada al cursor (antes o después de él). */
function current(state: EditorState, kind: AnnotationKind): Found | null {
  const { empty, $from } = state.selection;
  if (!empty) return null;
  const { nodeBefore, nodeAfter, pos } = $from;
  if (nodeBefore?.type.name === kind) return found(nodeBefore, pos - nodeBefore.nodeSize);
  if (nodeAfter?.type.name === kind) return found(nodeAfter, pos);
  return null;
}

export const currentAnnotation = (editor: Editor, kind: AnnotationKind) => current(editor.state, kind);

export function listAnnotations(doc: PMNode, kind: AnnotationKind): Found[] {
  const out: Found[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === kind) out.push(found(node, pos));
  });
  return out;
}

const ASK: Record<AnnotationKind, string> = {
  comment: "Comentario (no sale en el libro)",
  footnote: "Texto de la nota al pie",
};

/** Pide el texto y pone la anotación tras la selección. */
export function addAnnotation(editor: Editor, kind: AnnotationKind) {
  const text = oneLine(window.prompt(ASK[kind]) ?? "");
  if (!text) return;
  editor.chain().focus().insertContentAt(editor.state.selection.to, { type: kind, attrs: { text } }).run();
}

function editAnnotation(editor: Editor, kind: AnnotationKind) {
  const at = currentAnnotation(editor, kind);
  if (!at) return;
  const answer = window.prompt(ASK[kind], at.text);
  if (answer === null) return;
  const text = oneLine(answer);
  if (!text) deleteAnnotation(editor, kind);
  else editor.view.dispatch(editor.state.tr.setNodeMarkup(at.from, undefined, { text }));
}

export function deleteAnnotation(editor: Editor, kind: AnnotationKind) {
  const at = currentAnnotation(editor, kind);
  if (at) editor.chain().focus().deleteRange({ from: at.from, to: at.to }).run();
}

/** Lleva el cursor a la anterior o a la siguiente; al llegar al extremo, da la vuelta. */
export function stepAnnotation(editor: Editor, kind: AnnotationKind, delta: -1 | 1) {
  const all = listAnnotations(editor.state.doc, kind);
  if (all.length === 0) return;
  const at = currentAnnotation(editor, kind);
  const { head } = editor.state.selection;
  const next =
    delta === 1
      ? (all.find((a) => a.from >= (at?.to ?? head)) ?? all[0]!)
      : (all.findLast((a) => a.to <= (at?.from ?? head)) ?? all[all.length - 1]!);
  editor.chain().focus().setTextSelection(next.to).scrollIntoView().run();
}
