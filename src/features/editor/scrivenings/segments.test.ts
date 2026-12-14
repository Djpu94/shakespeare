import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";

import { createExtensions } from "../tiptap/extensions";
import {
  crossesSegments,
  segmentAt,
  segmentMarkdown,
  segmentsOf,
  splitSegmentTr,
  touchedByUpdate,
  type ScriveningsDocumentInput,
} from "./segments";

let editor: Editor | null = null;

const DOCS: ScriveningsDocumentInput[] = [
  { nodeId: "e1", body: "# El faro\n\nLa luz giraba." },
  { nodeId: "e2", body: "Huida por el puerto.\n\n- uno\n- dos" },
  { nodeId: "e3", body: "" },
];

function load(documents = DOCS): Editor {
  editor = new Editor({ extensions: createExtensions({ scrivenings: { documents } }) });
  return editor;
}

const markdownOf = (e: Editor) =>
  Object.fromEntries(segmentsOf(e.state.doc).map((s) => [s.nodeId, segmentMarkdown((j) => e.markdown!.serialize(j), s.node)]));

/** Posición dentro del texto `needle` (+ `offset` caracteres). */
function posOf(e: Editor, needle: string, offset = 0): number {
  let found = -1;
  e.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isText && node.text!.includes(needle)) found = pos + node.text!.indexOf(needle) + offset;
  });
  if (found === -1) throw new Error(`no está: ${needle}`);
  return found;
}

function select(e: Editor, from: number, to = from) {
  e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
}

/** Simula una tecla pasando por los `handleKeyDown` de ProseMirror. */
function press(e: Editor, key: string) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  e.view.someProp("handleKeyDown", (f) => f(e.view, event));
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe("documento compuesto", () => {
  it("un segmento por documento, y cada uno se serializa a su Markdown sin cambiar un byte", () => {
    const e = load();
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "e3"]);
    const md = markdownOf(e);
    expect(md.e1).toBe(DOCS[0]!.body);
    expect(md.e2).toBe(DOCS[1]!.body);
    expect(md.e3!.trim()).toBe("");
  });

  it("escribir solo toca el documento donde está el cursor", () => {
    const e = load();
    const touched: string[][] = [];
    e.on("update", ({ transaction, appendedTransactions }) =>
      touched.push([...touchedByUpdate(transaction, appendedTransactions)]),
    );
    select(e, posOf(e, "puerto.", 7));
    e.commands.insertContent(" Llovía.");
    expect(touched.at(-1)).toEqual(["e2"]);
    expect(markdownOf(e).e2).toBe("Huida por el puerto. Llovía.\n\n- uno\n- dos");
    expect(markdownOf(e).e1).toBe(DOCS[0]!.body);

    // Una marca (negrita) también cuenta como cambio del documento.
    select(e, posOf(e, "luz"), posOf(e, "luz", 3));
    e.commands.toggleBold();
    expect(touched.at(-1)).toEqual(["e1"]);
  });

  it("Retroceso al principio de un documento no lo une con el anterior", () => {
    const e = load();
    const start = segmentsOf(e.state.doc)[1]!.from + 2;
    select(e, start);
    e.commands.keyboardShortcut("Backspace");
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "e3"]);
    expect(markdownOf(e).e1).toBe(DOCS[0]!.body);
    expect(markdownOf(e).e2).toBe(DOCS[1]!.body);
  });

  it("Supr al final de un documento no arrastra el siguiente", () => {
    const e = load();
    select(e, posOf(e, "giraba.", 7));
    e.commands.keyboardShortcut("Delete");
    expect(segmentsOf(e.state.doc)).toHaveLength(3);
    expect(markdownOf(e).e1).toBe(DOCS[0]!.body);
  });

  it("rechaza cualquier transacción que borre o fusione documentos", () => {
    const e = load();
    const [, second] = segmentsOf(e.state.doc);
    e.view.dispatch(e.state.tr.delete(second!.from, second!.to));
    expect(segmentsOf(e.state.doc)).toHaveLength(3);
    // Unir a la fuerza el final de e1 con el principio de e2.
    e.view.dispatch(e.state.tr.delete(posOf(e, "giraba.", 7), posOf(e, "Huida")));
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "e3"]);
  });

  it("borrar una selección que cruza el límite borra la parte de cada documento", () => {
    const e = load();
    select(e, posOf(e, "giraba"), posOf(e, "por"));
    expect(crossesSegments(e.state)).toBe(true);
    press(e, "Backspace");
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "e3"]);
    expect(markdownOf(e).e1).toBe("# El faro\n\nLa luz ");
    expect(markdownOf(e).e2).toBe("por el puerto.\n\n- uno\n- dos");
    // El cursor queda donde empezaba la selección.
    expect(segmentAt(e.state.doc, e.state.selection.from)?.nodeId).toBe("e1");
  });

  it("seleccionar todo y escribir vacía los documentos pero no los elimina", () => {
    const e = load();
    e.commands.selectAll();
    e.view.someProp("handleTextInput", (f) => f(e.view, e.state.selection.from, e.state.selection.to, "X", () => e.state.tr));
    const md = markdownOf(e);
    expect(Object.keys(md)).toEqual(["e1", "e2", "e3"]);
    expect(md.e1).toBe("X");
    expect(md.e2!.trim()).toBe("");
  });

  it("las flechas pasan de un documento al siguiente sin quedarse en la cabecera", () => {
    const e = load();
    // jsdom no calcula líneas: se fija el resultado de endOfTextblock.
    e.view.endOfTextblock = () => true;
    select(e, posOf(e, "giraba.", 7));
    press(e, "ArrowRight");
    expect(segmentAt(e.state.doc, e.state.selection.from)?.nodeId).toBe("e2");
    expect(e.state.selection.from).toBe(posOf(e, "Huida"));
    press(e, "ArrowLeft");
    expect(segmentAt(e.state.doc, e.state.selection.from)?.nodeId).toBe("e1");
    expect(e.state.selection.from).toBe(posOf(e, "giraba.", 7));
  });

  it("pegar contenido copiado de varios documentos no crea documentos", () => {
    const e = load();
    const all = e.state.doc.slice(0, e.state.doc.content.size);
    select(e, posOf(e, "puerto", 6));
    const slice = e.view.someProp("transformPasted", (f) => f(all, e.view, false)) ?? all;
    e.view.dispatch(e.state.tr.replaceSelection(slice));
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "e3"]);
    expect(markdownOf(e).e2).toContain("La luz giraba.");
  });

  it("dividir en el cursor crea un segmento nuevo con el resto del texto, fuera del historial", () => {
    const e = load();
    select(e, posOf(e, "por el"));
    const tr = splitSegmentTr(e.state, e.state.selection.from, "nuevo")!;
    e.view.dispatch(tr);
    expect(segmentsOf(e.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "nuevo", "e3"]);
    const md = markdownOf(e);
    expect(md.e2).toBe("Huida ");
    expect(md.nuevo).toBe("por el puerto.\n\n- uno\n- dos");
    expect(segmentAt(e.state.doc, e.state.selection.from)?.nodeId).toBe("nuevo");
    e.commands.undo();
    expect(segmentsOf(e.state.doc)).toHaveLength(4);
  });

  it("dividir dentro de una lista corta después de la lista", () => {
    const e = load();
    select(e, posOf(e, "uno", 1));
    e.view.dispatch(splitSegmentTr(e.state, e.state.selection.from, "nuevo")!);
    const md = markdownOf(e);
    expect(md.e2).toBe(DOCS[1]!.body);
    expect(md.nuevo!.trim()).toBe("");
  });
});
