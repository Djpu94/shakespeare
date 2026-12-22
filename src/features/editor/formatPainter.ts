import type { Editor } from "@tiptap/react";
import { useEffect, useState } from "react";

const MARKS = new Set(["bold", "italic", "underline", "strike", "code", "superscript", "subscript"]);
const BLOCKS = new Set(["paragraph", "heading"]);

/** Aplica a la selección las marcas y el tipo de párrafo del punto `from`. */
export function paintFormat(editor: Editor, source: PaintSource) {
  const { from, to, empty } = editor.state.selection;
  if (empty) return;
  const { tr, schema } = editor.state;
  for (const name of MARKS) if (schema.marks[name]) tr.removeMark(from, to, schema.marks[name]);
  for (const mark of source.marks) tr.addMark(from, to, mark);
  if (source.block) {
    const { type, attrs } = source.block;
    tr.doc.nodesBetween(from, to, (node, pos) => {
      if (BLOCKS.has(node.type.name)) tr.setNodeMarkup(pos, type, attrs);
    });
  }
  editor.view.dispatch(tr);
}

export type PaintSource = ReturnType<typeof readFormat>;

/** Formato en el cursor o al comienzo de la selección. */
export function readFormat(editor: Editor) {
  const { $from, empty, from, to } = editor.state.selection;
  const { parent } = $from;
  const marks = empty ? (editor.state.storedMarks ?? $from.marks()) : $from.marksAcross(editor.state.doc.resolve(Math.min(to, from + 1)));
  return {
    marks: (marks ?? []).filter((m) => MARKS.has(m.type.name)),
    block: BLOCKS.has(parent.type.name) ? { type: parent.type, attrs: parent.attrs } : null,
  };
}

/** «Copiar formato»: toma el de la selección y lo aplica a la siguiente que se haga con el ratón. */
export function useFormatPainter(editor: Editor) {
  const [source, setSource] = useState<PaintSource | null>(null);
  useEffect(() => {
    if (!source || editor.isDestroyed) return;
    const { dom } = editor.view;
    let pressed = false;
    const onDown = () => {
      pressed = true;
    };
    // La selección puede acabar fuera del texto: se escucha en la ventana.
    const onUp = () => {
      if (!pressed) return;
      pressed = false;
      // Tras el evento, ProseMirror ya tiene la selección nueva.
      setTimeout(() => {
        if (editor.isDestroyed || editor.state.selection.empty) return;
        paintFormat(editor, source);
        setSource(null);
      });
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setSource(null);
    dom.addEventListener("mousedown", onDown);
    window.addEventListener("mouseup", onUp);
    window.addEventListener("keydown", onKey);
    return () => {
      dom.removeEventListener("mousedown", onDown);
      window.removeEventListener("mouseup", onUp);
      window.removeEventListener("keydown", onKey);
    };
  }, [editor, source]);
  return { armed: source !== null, toggle: () => setSource(source ? null : readFormat(editor)) };
}
