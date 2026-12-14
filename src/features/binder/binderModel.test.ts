import { describe, expect, it } from "vitest";

import {
  aggregateWordCounts,
  ancestorsOf,
  defaultChildKind,
  dropPositionFor,
  fold,
  indexTree,
  insertionPoint,
  isInTrash,
  rangeBetween,
  resolveDrop,
  visibleRows,
} from "./binderModel";
import { node, sampleNodes } from "./testing/fixtures";

const index = indexTree({ formatVersion: 1, nodes: sampleNodes() });

describe("indexTree", () => {
  it("ordena hijos por `order` y recorre en profundidad", () => {
    const shuffled = indexTree({
      formatVersion: 1,
      nodes: [node("b", null, 1), node("a", null, 0), node("a2", "a", 1), node("a1", "a", 0)],
    });
    expect(shuffled.displayOrder).toEqual(["a", "a1", "a2", "b"]);
  });

  it("localiza las carpetas del sistema", () => {
    expect(index.roots).toEqual({ manuscript: "manuscript", characters: "characters", trash: "trash" });
  });
});

describe("consultas de jerarquía", () => {
  it("devuelve antepasados desde la raíz", () => {
    expect(ancestorsOf(index, "e2")).toEqual(["manuscript", "cap1"]);
  });

  it("detecta nodos en la papelera, pero no la papelera misma", () => {
    expect(isInTrash(index, "old")).toBe(true);
    expect(isInTrash(index, "trash")).toBe(false);
    expect(isInTrash(index, "e1")).toBe(false);
  });
});

describe("visibleRows", () => {
  it("respeta las ramas desplegadas", () => {
    const rows = visibleRows(index, { manuscript: true });
    expect(rows.map((r) => r.id)).toEqual(["manuscript", "cap1", "cap2", "characters", "trash"]);
    expect(rows.find((r) => r.id === "cap1")).toMatchObject({ depth: 1, hasChildren: true, expanded: false });
    expect(rows.find((r) => r.id === "cap2")?.hasChildren).toBe(false);
  });

  it("filtra por título sin tildes y muestra los antepasados atenuados", () => {
    const rows = visibleRows(index, {}, "cancion");
    expect(rows.map((r) => r.id)).toEqual(["manuscript", "cap1", "e1"]);
    expect(rows.map((r) => r.matches)).toEqual([false, false, true]);
    expect(rows.every((r) => r.id === "e1" || r.expanded)).toBe(true);
  });
});

describe("selección y totales", () => {
  it("calcula rangos en cualquier dirección", () => {
    const ordered = ["a", "b", "c", "d"];
    expect(rangeBetween(ordered, "b", "d")).toEqual(["b", "c", "d"]);
    expect(rangeBetween(ordered, "d", "b")).toEqual(["b", "c", "d"]);
    expect(rangeBetween(ordered, "x", "c")).toEqual(["c"]);
  });

  it("suma las palabras de los descendientes", () => {
    const totals = aggregateWordCounts(index, { e1: 100, e2: 50, cap1: 5, aria: 7 });
    expect(totals.cap1).toBe(155);
    expect(totals.manuscript).toBe(155);
    expect(totals.characters).toBe(7);
  });

  it("normaliza texto para comparar", () => {
    expect(fold("Canción ÁRBOL")).toBe("cancion arbol");
  });
});

describe("resolveDrop", () => {
  it("calcula padre y posición previa al movimiento", () => {
    expect(resolveDrop(index, ["e1"], "e2", "after")).toEqual({ parentId: "cap1", position: 2 });
    expect(resolveDrop(index, ["e2"], "e1", "before")).toEqual({ parentId: "cap1", position: 0 });
    expect(resolveDrop(index, ["e1"], "cap2", "inside")).toEqual({ parentId: "cap2", position: 0 });
  });

  it("rechaza soltar un nodo dentro de sí mismo o de un descendiente", () => {
    expect(resolveDrop(index, ["cap1"], "e1", "inside")).toBeNull();
    expect(resolveDrop(index, ["cap1"], "cap1", "inside")).toBeNull();
    expect(resolveDrop(index, ["cap1"], "e1", "after")).toBeNull();
  });

  it("no permite arrastrar carpetas del sistema", () => {
    expect(resolveDrop(index, ["manuscript"], "characters", "inside")).toBeNull();
  });

  it("asigna zonas según la altura del puntero", () => {
    expect(dropPositionFor(0.1, true)).toBe("before");
    expect(dropPositionFor(0.5, true)).toBe("inside");
    expect(dropPositionFor(0.9, true)).toBe("after");
    expect(dropPositionFor(0.4, false)).toBe("before");
  });
});

describe("creación", () => {
  it("elige el tipo según la carpeta del sistema", () => {
    expect(defaultChildKind(index, "manuscript")).toBe("chapter");
    expect(defaultChildKind(index, "cap1")).toBe("scene");
    expect(defaultChildKind(index, "characters")).toBe("character");
    expect(defaultChildKind(index, null)).toBe("folder");
  });

  it("crea dentro de contenedores y detrás de documentos", () => {
    expect(insertionPoint(index, "cap1")).toEqual({ parentId: "cap1", position: 2 });
    expect(insertionPoint(index, "e1")).toEqual({ parentId: "cap1", position: 1 });
    expect(insertionPoint(index, "characters")).toEqual({ parentId: "characters", position: 1 });
  });

  it("nunca crea en la papelera", () => {
    expect(insertionPoint(index, "old")).toEqual({ parentId: "manuscript", position: 2 });
    expect(insertionPoint(index, null)).toEqual({ parentId: "manuscript", position: 2 });
  });
});
