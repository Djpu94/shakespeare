import { describe, expect, it } from "vitest";

import { aggregateWordCounts, indexTree } from "../binder/binderModel";
import { node, sampleNodes } from "../binder/testing/fixtures";
import { cardContainer, cardIds, metricsOf, outlineRows, visibleWindow, type SortContext } from "./viewModel";

const nodes = sampleNodes().map((n) =>
  n.id === "e1" ? { ...n, targetWords: 10, statusId: "s2" } : n.id === "e2" ? { ...n, statusId: "s1" } : n,
);
nodes.push(node("e0", "cap2", 0, "scene", { title: "Alba" }));
const index = indexTree({ formatVersion: 1, nodes });
const totals = aggregateWordCounts(index, { e1: 5, e2: 20, e0: 7 });
const ctx: SortContext = {
  totals,
  labels: [],
  statuses: [
    { id: "s1", name: "Borrador", color: null },
    { id: "s2", name: "Revisado", color: null },
  ],
  keywords: [],
};

describe("Corkboard", () => {
  it("con un nodo seleccionado, las tarjetas son sus hijos", () => {
    expect(cardIds(index, ["cap1"])).toEqual(["e1", "e2"]);
    expect(cardContainer(index, ["cap1"])).toBe("cap1");
  });

  it("con varios, las tarjetas son los propios nodos en orden del binder", () => {
    expect(cardIds(index, ["aria", "e2", "cap2"])).toEqual(["e2", "cap2", "aria"]);
    expect(cardContainer(index, ["aria", "e2"])).toBeNull();
  });
});

describe("Outliner", () => {
  it("palabras frente al objetivo (en contenedores, el total)", () => {
    expect(metricsOf(index.nodes.e1!, totals)).toEqual({ words: 5, target: 10, ratio: 0.5 });
    expect(metricsOf(index.nodes.cap1!, totals)).toEqual({ words: 25, target: null, ratio: null });
  });

  it("sin orden muestra el árbol y respeta lo plegado", () => {
    const rows = outlineRows(index, ["cap1", "cap2"], new Set(["cap2"]), null, ctx);
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["cap1", 0],
      ["e1", 1],
      ["e2", 1],
      ["cap2", 0],
    ]);
    expect(rows[3]).toMatchObject({ hasChildren: true, expanded: false });
  });

  it("ordenar aplana el árbol; los vacíos van al final en ambos sentidos", () => {
    const byWords = outlineRows(index, ["cap1", "cap2"], new Set(), { key: "words", dir: -1 }, ctx);
    expect(byWords.map((r) => r.id)).toEqual(["cap1", "e2", "cap2", "e0", "e1"]);

    const byStatus = outlineRows(index, ["cap1", "cap2"], new Set(), { key: "status", dir: 1 }, ctx);
    expect(byStatus.map((r) => r.id)).toEqual(["e2", "e1", "cap1", "cap2", "e0"]);
    const byStatusDesc = outlineRows(index, ["cap1", "cap2"], new Set(), { key: "status", dir: -1 }, ctx);
    expect(byStatusDesc.map((r) => r.id).slice(0, 2)).toEqual(["e1", "e2"]);
    expect(byStatusDesc.map((r) => r.id).slice(2)).toEqual(["cap1", "cap2", "e0"]);
  });

  it("la virtualización solo pinta la ventana visible más un margen", () => {
    expect(visibleWindow(1000, 40, 4000, 400, 5)).toEqual({ start: 95, end: 115 });
    expect(visibleWindow(10, 40, 0, 400, 5)).toEqual({ start: 0, end: 10 });
  });
});
