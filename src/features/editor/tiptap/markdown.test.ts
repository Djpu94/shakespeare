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
    ["listas anidadas y salto de línea", "- a\n  - b\n\nTexto con  \nsalto"],
  ])("conserva %s sin cambiar un byte", (_name, markdown) => {
    expect(load(markdown).getMarkdown()).toBe(markdown);
  });

  it("el documento vacío es Markdown vacío", () => {
    expect(load("").getMarkdown().trim()).toBe("");
  });
});
