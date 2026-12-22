import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { createExtensions } from "./extensions";

let editor: Editor | null = null;

function load(markdown: string): Editor {
  editor = new Editor({ extensions: createExtensions(), content: markdown, contentType: "markdown" });
  return editor;
}

afterEach(() => {
  editor?.destroy();
  editor = null;
});

describe("Markdown ↔ TipTap", () => {
  it.each([
    ["encabezados", "# Capítulo\n\n## Escena\n\n### Nota"],
    ["énfasis", "Texto **fuerte**, *cursiva*, ~~tachado~~ y `código`."],
    ["listas", "- uno\n- dos\n\n1. primero\n2. segundo"],
    ["cita", "> Una cita\n> de dos líneas"],
    ["bloque de código", "```js\nconst a = 1;\n```"],
    ["enlace", "Ver [el mapa](https://example.com/mapa)."],
    ["separador", "Antes\n\n---\n\nDespués"],
    ["subrayado, super y subíndice", "Un <u>faro **viejo**</u>, m<sup>2</sup> y H<sub>2</sub>O."],
    ["tareas", "- [ ] pendiente\n- [x] hecha"],
    ["comentario y nota al pie", "%%[¿1887?]%%El faro^[Véase el mapa.] de *piedra*%%[a &#62; b &#42;c]%%."],
    ["listas anidadas y salto de línea", "- a\n  - b\n\nTexto con  \nsalto"],
  ])("conserva %s sin cambiar un byte", (_name, markdown) => {
    expect(load(markdown).getMarkdown()).toBe(markdown);
  });

  it("un comentario no altera el formato que lo rodea ni se confunde con texto", () => {
    const e = load("");
    const comment = (text: string) => ({ type: "comment", attrs: { text } });
    e.commands.setContent({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            comment("<a *b"),
            { type: "text", text: "medio", marks: [{ type: "italic" }] },
            comment("c* 100%% [d]>"),
            { type: "text", text: " 50%% y %%[no]%% y ^[tampoco] {" },
          ],
        },
      ],
    });
    const before = e.getJSON();
    const markdown = e.getMarkdown();
    e.destroy();
    expect(load(markdown).getJSON()).toEqual(before);
  });

  it("el documento vacío es Markdown vacío", () => {
    expect(load("").getMarkdown().trim()).toBe("");
  });
});
