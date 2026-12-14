import { describe, expect, it } from "vitest";

import { indexTree } from "../../binder/binderModel";
import { node, sampleNodes } from "../../binder/testing/fixtures";
import { documentsUnder, resolveSelection } from "./groupModel";

// manuscript › cap1 (e1, e2) · cap2 · parte (carpeta: e3) | characters › aria
const index = indexTree({
  formatVersion: 1,
  nodes: [...sampleNodes(), node("parte", "manuscript", 2, "folder"), node("e3", "parte", 0)],
});

describe("grupos de documentos", () => {
  it("documentos bajo un nodo, en orden de lectura y sin carpetas", () => {
    expect(documentsUnder(index, "manuscript")).toEqual(["cap1", "e1", "e2", "cap2", "e3"]);
    expect(documentsUnder(index, "parte")).toEqual(["e3"]);
    expect(documentsUnder(index, "nadie")).toEqual([]);
  });

  it("un documento sin hijos se abre solo", () => {
    expect(resolveSelection(index, ["e1"], "e1")).toEqual({ type: "document", nodeId: "e1" });
  });

  it("un capítulo con escenas es un grupo que empieza en Documento único", () => {
    expect(resolveSelection(index, ["cap1"], "cap1")).toEqual({
      type: "group",
      nodeIds: ["cap1", "e1", "e2"],
      items: ["cap1"],
      sourceId: "cap1",
      mode: "single",
      current: "cap1",
    });
  });

  it("una carpeta es un grupo con sus documentos (el modo lo decide la preferencia)", () => {
    expect(resolveSelection(index, ["parte"], "parte")).toEqual({
      type: "group",
      nodeIds: ["e3"],
      items: ["parte"],
      sourceId: "parte",
      current: null,
    });
  });

  it("una selección múltiple sigue el orden del binder, no el del clic, sin repetir", () => {
    const target = resolveSelection(index, ["aria", "e2", "cap1"], "e2");
    expect(target).toEqual({
      type: "group",
      nodeIds: ["cap1", "e1", "e2", "aria"],
      items: ["cap1", "e2", "aria"],
      sourceId: null,
      current: "e2",
    });
  });

  it("sin selección no hay nada que abrir", () => {
    expect(resolveSelection(index, [], null)).toEqual({ type: "none" });
  });
});
