import { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";

import { createExtensions } from "./extensions";
import { insertMention, linkOccurrences, suggestionOf } from "./mentions";

let editor: Editor;
const load = (markdown: string, trackChanges = false) =>
  (editor = new Editor({
    extensions: createExtensions({ trackChanges: () => trackChanges }),
    content: markdown,
    contentType: "markdown",
  }));
const type = (text: string) => editor.view.dispatch(editor.state.tr.insertText(text));

afterEach(() => editor.destroy());

describe("menciones en el texto", () => {
  it.each(["[Mateo](sk:c-1) subió.", "Con *[el **viejo** farero](sk:c_2)* y [el mapa](https://a.es)."])(
    "conserva %s sin cambiar un byte",
    (markdown) => {
      expect(load(markdown).getMarkdown()).toBe(markdown);
      expect(editor.getText()).not.toContain("sk:");
    },
  );

  it("escribir detrás de una mención no la alarga", () => {
    load("[Mateo](sk:c-1)").commands.focus("end");
    type(" subió");
    expect(editor.getMarkdown()).toBe("[Mateo](sk:c-1) subió");
  });

  it("@ y # abren el selector solo al empezar palabra, y # necesita una letra pegada", () => {
    const query = (text: string) => {
      load("").commands.focus();
      type(text);
      const s = suggestionOf(editor.state);
      const out = s && s.trigger + s.query;
      editor.destroy();
      return out;
    };
    expect(query("Llega @mat")).toBe("@mat");
    expect(query("—@")).toBe("@");
    expect(query("#far")).toBe("#far");
    expect(query("#")).toBeNull();
    expect(query("# far")).toBeNull();
    expect(query("ana@mat")).toBeNull();
    load("");
  });

  it("con el control de cambios, la mención se inserta como texto nuevo", () => {
    load("Llega ", true).commands.focus("end");
    type("@mat");
    insertMention(editor, suggestionOf(editor.state)!, "Mateo", "c-1");
    const markdown = editor.getMarkdown();
    expect(markdown).toContain("(sk:c-1)");
    expect(markdown).toContain("<ins>");
    expect(markdown).not.toContain("@");
    editor.destroy();
    expect(load(markdown).getMarkdown()).toBe(markdown);
  });

  it("enlaza las palabras completas que aún no son mención", () => {
    load("Mateo y Mateos. [Mateo](sk:c-1), **Mateo**, el\nnuevo.");
    expect(linkOccurrences(editor, ["Mateo", "el\nnuevo"], "c-1")).toBe(3);
    expect(editor.getMarkdown().match(/\]\(sk:c-1\)/g)).toHaveLength(4);
    expect(editor.getMarkdown()).toContain("Mateos");
    expect(editor.getMarkdown()).not.toContain("[Mateos");
    expect(linkOccurrences(editor, ["Mateo"], "c-1")).toBe(0);
  });
});
