import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";

import { createExtensions } from "./extensions";
import { segmentMarkdown, segmentsOf } from "../scrivenings/segments";
import { findMatches } from "./findReplace";
import { clearFormatting, finalText, listChanges, resolveChanges, reviewChange } from "./trackChanges";

const open: Editor[] = [];
let tracking = true;

function load(markdown: string): Editor {
  const editor = new Editor({
    extensions: createExtensions({ trackChanges: () => tracking }),
    content: markdown,
    contentType: "markdown",
  });
  open.push(editor);
  return editor;
}

afterEach(() => {
  open.splice(0).forEach((e) => e.destroy());
  tracking = true;
});

/** Posición de `text` en el documento. */
function at(editor: Editor, text: string): number {
  let pos = -1;
  editor.state.doc.descendants((node, p) => {
    if (pos < 0 && node.isText && node.text!.includes(text)) pos = p + node.text!.indexOf(text);
  });
  if (pos < 0) throw new Error(`No está «${text}»`);
  return pos;
}

const caret = (e: Editor, pos: number) => e.commands.setTextSelection(pos);
const type = (e: Editor, text: string) => {
  for (const ch of text) e.view.dispatch(e.state.tr.insertText(ch));
};
const key = (e: Editor, name: "Backspace" | "Delete" | "Enter") => {
  const event = new KeyboardEvent("keydown", { key: name });
  if (e.view.someProp("handleKeyDown", (f) => f(e.view, event))) return;
  // Lo que haría el navegador dentro de un párrafo.
  const { from } = e.state.selection;
  if (name === "Backspace") e.view.dispatch(e.state.tr.delete(from - 1, from));
  if (name === "Delete") e.view.dispatch(e.state.tr.delete(from, from + 1));
};
/** Guarda, vuelve a abrir y resuelve todos los cambios. */
const resolveAll = (e: Editor, accept: boolean) => {
  const copy = load(e.getMarkdown());
  copy.view.dispatch(resolveChanges(copy.state.tr, listChanges(copy.state.doc), accept));
  return copy;
};
const resolved = (e: Editor, accept: boolean) => resolveAll(e, accept).getMarkdown();

describe("control de cambios", () => {
  it("marca lo escrito y lo borrado", () => {
    const e = load("El faro viejo.");
    caret(e, at(e, "viejo"));
    type(e, "más ");
    expect(e.getMarkdown()).toBe("El faro <ins>más </ins>viejo.");
    caret(e, at(e, "faro") + 4);
    key(e, "Backspace");
    key(e, "Backspace");
    expect(e.getMarkdown()).toBe("El fa<del>ro</del> <ins>más </ins>viejo.");
    expect(resolved(e, false)).toBe("El faro viejo.");
    expect(resolved(e, true)).toBe("El fa más viejo.");
    expect(finalText(e.state.doc)).toBe("El fa más viejo.");
  });

  it("lo escrito sobre una selección queda detrás de lo borrado, con el cursor al final", () => {
    const e = load("El faro viejo.");
    const from = at(e, "viejo");
    e.commands.setTextSelection({ from, to: from + 5 });
    type(e, "nuevo");
    expect(e.getMarkdown()).toBe("El faro <del>viejo</del><ins>nuevo</ins>.");
  });

  it("borrar lo propio no deja rastro", () => {
    const e = load("Hola.");
    caret(e, 5);
    type(e, "xy");
    key(e, "Backspace");
    key(e, "Backspace");
    expect(e.getMarkdown()).toBe("Hola.");
    caret(e, 3);
    key(e, "Enter");
    expect(e.getMarkdown()).toBe("Ho<ins>¶</ins>\n\nla.");
    key(e, "Backspace");
    expect(e.getMarkdown()).toBe("Hola.");
  });

  it("registra partir y unir párrafos", () => {
    const e = load("Uno dos.\n\nTres.");
    caret(e, at(e, "dos"));
    key(e, "Enter");
    type(e, "y ");
    expect(resolved(e, false)).toBe("Uno dos.\n\nTres.");
    expect(resolved(e, true)).toBe("Uno \n\ny dos.\n\nTres.");

    const j = load("Uno.\n\nDos.");
    caret(j, at(j, "Dos"));
    key(j, "Backspace");
    expect(j.getMarkdown()).toBe("Uno.<del>¶</del>\n\nDos.");
    expect(j.state.selection.from).toBe(5);
    expect(resolved(j, true)).toBe("Uno.Dos.");
    expect(finalText(j.state.doc)).toBe("Uno.Dos.");
    expect(resolved(j, false)).toBe("Uno.\n\nDos.");
  });

  it("borra varios párrafos y escribe en su lugar", () => {
    const e = load("Uno dos.\n\nTres.\n\n- cuatro\n- cinco");
    e.commands.setTextSelection({ from: at(e, "dos"), to: at(e, "cinco") + 2 });
    key(e, "Backspace");
    type(e, "X");
    expect(resolved(e, false).trimEnd()).toBe("Uno dos.\n\nTres.\n\n- cuatro\n- cinco");
    expect(resolved(e, true).trimEnd()).toBe("Uno Xnco");
  });

  it("deshacer devuelve el texto y las marcas", () => {
    const e = load("Hola.");
    caret(e, 3);
    key(e, "Backspace");
    e.commands.undo();
    expect(e.getMarkdown()).toBe("Hola.");
    e.commands.redo();
    expect(e.getMarkdown()).toBe("H<del>o</del>la.");
  });

  it("el formato y la estructura no se registran", () => {
    const e = load("Uno dos.");
    e.commands.setTextSelection({ from: 1, to: 4 });
    e.commands.toggleBold();
    e.commands.setHeading({ level: 2 });
    e.commands.setParagraph();
    e.commands.toggleBulletList();
    expect(e.getMarkdown().trimEnd()).toBe("- **Uno** dos.");
  });

  it("los atajos de Markdown siguen creando listas y títulos", () => {
    for (const [prefix, expected] of [["-", "- "], ["#", "# "]] as const) {
      const e = load("Uno.");
      caret(e, 1);
      type(e, prefix);
      const { from } = e.state.selection;
      const handled = e.view.someProp("handleTextInput", (f) => f(e.view, from, from, " ", () => e.state.tr));
      expect(handled).toBe(true);
      expect(e.getMarkdown().trimEnd()).toBe(`${expected}Uno.`);
    }
  });

  it("apagado no marca, ni siquiera dentro de un cambio", () => {
    tracking = false;
    const e = load("Uno <ins>dos</ins> <del>tres</del>.");
    caret(e, at(e, "os"));
    type(e, "x");
    caret(e, at(e, "res"));
    type(e, "y");
    expect(e.getMarkdown()).toBe("Uno <ins>d</ins>x<ins>os</ins> <del>t</del>y<del>res</del>.");
  });

  it("escribir detrás de un «¶» lo deja al final", () => {
    for (const on of [true, false]) {
      tracking = on;
      const e = load("Uno<del>¶</del>\n\ndos.");
      caret(e, 5);
      type(e, "xy");
      expect(e.getMarkdown()).toBe(on ? "Uno<ins>xy</ins><del>¶</del>\n\ndos." : "Unoxy<del>¶</del>\n\ndos.");
    }
  });

  it("limpiar formato no acepta ni rechaza", () => {
    const e = load("**uno** <del>*dos*</del> <ins>tres</ins>");
    e.commands.selectAll();
    e.commands.command(clearFormatting);
    expect(e.getMarkdown()).toBe("uno <del>dos</del> <ins>tres</ins>");
  });

  it("reemplazar no vuelve a encontrar lo que ya borró", () => {
    const e = load("mar y mar");
    e.view.dispatch(e.state.tr.insertText("sol", 7, 10).insertText("sol", 1, 4));
    expect(e.getMarkdown()).toBe("<del>mar</del><ins>sol</ins> y <del>mar</del><ins>sol</ins>");
    expect(findMatches(e.state.doc, "mar")).toEqual([]);
    expect(findMatches(e.state.doc, "sol")).toHaveLength(2);
  });

  it("en varias escenas, borrar entre ellas marca cada una", () => {
    const e = new Editor({
      extensions: createExtensions({
        trackChanges: () => tracking,
        scrivenings: {
          documents: [
            { nodeId: "a", body: "Uno dos." },
            { nodeId: "b", body: "Tres." },
          ],
          meta: null,
          onSplitRequest: null,
        },
      }),
    });
    open.push(e);
    e.commands.setTextSelection({ from: at(e, "dos"), to: at(e, "es.") });
    key(e, "Backspace");
    const bodies = () => segmentsOf(e.state.doc).map((s) => segmentMarkdown((json) => e.markdown!.serialize(json), s.node));
    expect(bodies()).toEqual(["Uno <del>dos.</del>", "<del>Tr</del>es."]);
    e.commands.selectAll();
    reviewChange(e, false);
    expect(bodies()).toEqual(["Uno dos.", "Tres."]);
  });

  it("acepta y rechaza de uno en uno y pasa al siguiente", () => {
    const e = load("Uno <ins>dos </ins>tres <del>cuatro </del>cinco.");
    caret(e, 1);
    reviewChange(e, true);
    expect(e.state.selection.from).toBe(at(e, "dos"));
    reviewChange(e, true);
    expect(e.getMarkdown()).toBe("Uno dos tres <del>cuatro </del>cinco.");
    reviewChange(e, false);
    expect(e.getMarkdown()).toBe("Uno dos tres cuatro cinco.");
  });

  it("los cambios sobreviven junto a otras marcas al guardar y abrir", () => {
    const e = load("un **faro**nes *viejo* y ^[nota] fin");
    for (const [text, n] of [["faro", 2], ["ro", 3], ["viejo", 2]] as const) {
      const from = at(e, text);
      e.commands.setTextSelection({ from, to: from + n });
      type(e, "z");
    }
    const json = e.getJSON();
    expect(load(e.getMarkdown()).getJSON()).toEqual(json);
    expect(resolved(e, false)).toBe("un **faro**nes *viejo* y ^[nota] fin");
  });

  // VITE_SEEDS=1-40 para una tanda más larga.
  const [first = 1, last = 4] = (import.meta.env.VITE_SEEDS as string | undefined)?.split("-").map(Number) ?? [];
  const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  it.each(seeds)("ediciones al azar (%i): rechazar devuelve el original y aceptar equivale a no registrar", (start) => {
    // Un título no puede empezar por espacio en Markdown: aquí es de una palabra.
    const source = "# Título\n\nTres **cuatro** cinco.\n\nSeis *siete*, ocho.\n\n- nueve\n- diez\n\n> once doce\n\nTrece.";
    let seed = start * 7919;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 15; round++) {
      tracking = true;
      const e = load(source);
      const original = e.getMarkdown();
      const log: string[] = [];
      for (let i = 0; i < 6; i++) {
        const size = e.state.doc.content.size;
        const a = TextSelection.near(e.state.doc.resolve(random(size))).from;
        const b = random(3) ? a : TextSelection.near(e.state.doc.resolve(Math.min(size, a + random(25)))).from;
        e.commands.setTextSelection({ from: Math.min(a, b), to: Math.max(a, b) });
        const before = finalText(e.state.doc);
        const op = random(3);
        if (op === 0) type(e, "ab");
        else if (!e.state.selection.empty) e.commands.deleteSelection();
        else if (op === 1 && e.state.selection.$from.parentOffset > 0) key(e, "Backspace");
        else if (op === 2 && e.state.selection.$from.depth === 1) key(e, "Enter");
        log.push(`${op}@${a}-${b}: ${JSON.stringify(before)}`);
      }
      const context = `ronda ${round}\n${log.join("\n")}\n${e.getMarkdown()}`;
      expect(load(e.getMarkdown()).getJSON(), context).toEqual(e.getJSON());
      expect(finalText(resolveAll(e, false).state.doc), context).toBe(finalText(load(original).state.doc));
      expect(finalText(resolveAll(e, true).state.doc).replace(/\s+/g, ""), context).toBe(finalText(e.state.doc).replace(/\s+/g, ""));
    }
  });
});
