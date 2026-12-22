import { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createExtensions } from "./extensions";
import { clearFind, findState, replaceAll, replaceCurrent, setFindQuery, stepMatch } from "./findReplace";

let editor: Editor;
beforeEach(() => {
  editor = new Editor({
    extensions: createExtensions(),
    content: "La **llegada** al faro.\n\nTras la Llegádа, otra llegada.",
    contentType: "markdown",
  });
});
afterEach(() => editor.destroy());

describe("Buscar y reemplazar", () => {
  it("encuentra sin distinguir mayúsculas ni tildes, también dentro de negritas", () => {
    setFindQuery(editor, "LLEGA");
    expect(findState(editor).matches).toHaveLength(3);
    const [first] = findState(editor).matches;
    expect(editor.state.doc.textBetween(first!.from, first!.to)).toBe("llega");
  });

  it("recorre las coincidencias en círculo", () => {
    setFindQuery(editor, "llega");
    stepMatch(editor, -1);
    expect(findState(editor).current).toBe(2);
    stepMatch(editor, 1);
    expect(findState(editor).current).toBe(0);
  });

  it("reemplaza una conservando el formato y pasa a la siguiente", () => {
    setFindQuery(editor, "llegada");
    replaceCurrent(editor, "partida");
    expect(editor.getMarkdown()).toContain("La **partida** al faro.");
    expect(findState(editor).matches[findState(editor).current]!.from).toBeGreaterThan(10);
  });

  it("reemplazar todo se deshace de una vez y no entra en bucle si contiene lo buscado", () => {
    const before = editor.getMarkdown();
    setFindQuery(editor, "llega");
    expect(replaceAll(editor, "llegallega")).toBe(3);
    editor.commands.undo();
    expect(editor.getMarkdown()).toBe(before);
  });

  it("buscar no modifica el documento y al cerrar deja la coincidencia seleccionada", () => {
    const before = editor.getMarkdown();
    setFindQuery(editor, "faro");
    clearFind(editor);
    expect(editor.getMarkdown()).toBe(before);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe("faro");
    expect(findState(editor).matches).toHaveLength(0);
  });
});
