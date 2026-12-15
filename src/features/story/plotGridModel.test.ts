import { describe, expect, it } from "vitest";

import type { PlotCell, PlotCellRole, PlotLine } from "../../types/backend";
import { indexTree } from "../binder/binderModel";
import { node, sampleNodes } from "../binder/testing/fixtures";
import {
  applyCellEdit,
  cellKey,
  emptyCell,
  indexCells,
  MAX_CELL_SUMMARY,
  normalizeCell,
  plotGridAlerts,
  plotRows,
  rowsAfterMove,
} from "./plotGridModel";

const index = indexTree({
  formatVersion: 1,
  nodes: [
    ...sampleNodes(),
    node("e3", "cap2", 0, "scene", { title: "Regreso" }),
    node("e4", "cap2", 1, "scene", { title: "Final" }),
    node("e5", "manuscript", 2, "scene", { title: "Epílogo" }),
  ],
});
const rows = plotRows(index); // cap1, e1, e2, cap2, e3, e4, e5

const line = (extra: Partial<PlotLine> = {}): PlotLine => ({
  id: "t",
  title: "Venganza",
  color: null,
  order: 0,
  category: "main",
  description: "",
  targetResolution: "",
  resolutionNodeId: null,
  maxGapScenes: null,
  ...extra,
});

const cell = (nodeId: string, role: PlotCellRole = "mention", lineId = "t"): PlotCell => ({
  ...emptyCell(lineId, nodeId),
  role,
});

const alertsFor = (lines: PlotLine[], cells: PlotCell[]) => plotGridAlerts(lines, indexCells(cells), rows, index);

describe("celdas", () => {
  it("clave nodeId::lineId y edición optimista como el backend", () => {
    expect(cellKey("e1", "t")).toBe("e1::t");
    let cells = applyCellEdit([], { ...cell("e1", "setup"), summary: "  Ana jura  ", intensity: 9 });
    expect(cells).toEqual([{ ...cell("e1", "setup"), summary: "Ana jura", intensity: 5 }]);
    cells = applyCellEdit(cells, { ...cell("e1", "none"), summary: "nota" });
    expect(cells[0]!.role).toBe("none");
    expect(applyCellEdit(cells, cell("e1", "none"))).toEqual([]);
  });
});

describe("alertas de coherencia", () => {
  it("huecos por encima del máximo, también tras la última aparición", () => {
    const alerts = alertsFor([line({ maxGapScenes: 1 })], [cell("e1", "setup"), cell("e3")]);
    const gaps = alerts.filter((a) => a.kind === "gap");
    expect(gaps.map((a) => a.message)).toEqual([
      "«Venganza»: 2 escenas sin aparecer entre «Canción del faro» y «Regreso» (máximo 1).",
      "«Venganza» lleva 2 escenas sin aparecer desde «Regreso» (máximo 1).",
    ]);
    expect(gaps[0]!.nodeIds).toEqual(["e2", "cap2"]);
    expect(gaps[0]!.nodeId).toBe("e2");
  });

  it("una nota sin participación no cuenta como aparición", () => {
    const alerts = alertsFor([line()], [{ ...cell("e1", "none"), summary: "quizá" }]);
    expect(alerts.find((a) => a.lineId === "t")!.kind).toBe("notStarted");
  });

  it("escenas sin ninguna trama activa (los capítulos no cuentan)", () => {
    const idle = alertsFor([line()], [cell("e1"), cell("e3"), cell("e4", "payoff")]).filter((a) => a.kind === "idleScene");
    expect(idle.map((a) => a.nodeId)).toEqual(["e2", "e5"]);
    expect(alertsFor([], []).filter((a) => a.kind === "idleScene")).toEqual([]);
  });

  it("resolución: falta, no llega a su escena o sigue después", () => {
    const unresolved = alertsFor([line()], [cell("e1", "setup")]);
    expect(unresolved.some((a) => a.kind === "unresolved" && a.nodeId === null)).toBe(true);
    // Un «Resolución» en alguna celda basta si no hay escena fijada.
    expect(alertsFor([line()], [cell("e1", "setup"), cell("e4", "payoff")]).some((a) => a.kind === "unresolved")).toBe(false);

    const fixed = alertsFor([line({ resolutionNodeId: "e3" })], [cell("e1"), cell("e5")]);
    expect(fixed.map((a) => a.kind)).toEqual(expect.arrayContaining(["unresolved", "afterResolution"]));
    expect(fixed.find((a) => a.kind === "unresolved")!.message).toContain("«Regreso»");

    const gone = alertsFor([line({ resolutionNodeId: "old" })], [cell("e1")]);
    expect(gone.find((a) => a.kind === "unresolved")!.message).toContain("ya no está en el manuscrito");
  });

  it("los nombres salen del binder", () => {
    const renamed = indexTree({
      formatVersion: 1,
      nodes: index.displayOrder.map((id) => (id === "e3" ? { ...index.nodes[id]!, title: "Vuelta" } : index.nodes[id]!)),
    });
    const alerts = plotGridAlerts([line({ resolutionNodeId: "e3" })], indexCells([cell("e1")]), rows, renamed);
    expect(alerts.find((a) => a.kind === "unresolved")!.message).toContain("Vuelta");
  });

  it("es rápido con matrices grandes", () => {
    const many = Array.from({ length: 200 }, (_, i) => `s${i}`);
    const big = indexTree({
      formatVersion: 1,
      nodes: [...sampleNodes(), ...many.map((id, i) => node(id, "cap2", i, "scene"))],
    });
    const lines = Array.from({ length: 12 }, (_, i) => line({ id: `t${i}`, maxGapScenes: 3 }));
    const cells = many.flatMap((id, i) => lines.filter((_, k) => (i + k) % 5 === 0).map((l) => cell(id, "mention", l.id)));
    const start = performance.now();
    plotGridAlerts(lines, indexCells(cells), plotRows(big), big);
    expect(performance.now() - start).toBeLessThan(100);
  });
});

describe("mover filas", () => {
  it("dentro de su capítulo, con las escenas hijas, como el backend", () => {
    expect(rowsAfterMove(index, rows, "e2", -1)).toEqual(["cap1", "e2", "e1", "cap2", "e3", "e4", "e5"]);
    expect(rowsAfterMove(index, rows, "cap2", -1)).toEqual(["cap2", "e3", "e4", "cap1", "e1", "e2", "e5"]);
    expect(rowsAfterMove(index, rows, "e5", -1)).toEqual(["cap1", "e1", "e2", "e5", "cap2", "e3", "e4"]);
    // No sale de su capítulo.
    expect(rowsAfterMove(index, rows, "e1", -1)).toBeNull();
    expect(rowsAfterMove(index, rows, "e4", 1)).toBeNull();
  });
});

describe("reglas de las celdas (las mismas que aplica el backend)", () => {
  it("normaliza resumen, intensidad y personajes", () => {
    const long = normalizeCell({ ...cell("e1"), summary: ` ${"x".repeat(MAX_CELL_SUMMARY + 50)} ` })!;
    expect(long.summary).toHaveLength(MAX_CELL_SUMMARY);
    expect(normalizeCell({ ...cell("e1"), intensity: 0 })!.intensity).toBe(3);
    expect(normalizeCell({ ...cell("e1"), intensity: -4 })!.intensity).toBe(1);
    expect(normalizeCell({ ...cell("e1"), intensity: 4.6 })!.intensity).toBe(5);
    expect(normalizeCell({ ...cell("e1"), characterIds: ["ana", "leo", "ana"] })!.characterIds).toEqual(["ana", "leo"]);
  });

  it("una celda sin participación solo se conserva si tiene nota", () => {
    expect(normalizeCell(cell("e1", "none"))).toBeNull();
    expect(normalizeCell({ ...cell("e1", "none"), summary: "   " })).toBeNull();
    expect(normalizeCell({ ...cell("e1", "none"), summary: "pista" })).not.toBeNull();
  });

  it("editar conserva la posición de las demás celdas y no muta la lista", () => {
    const cells = [cell("e1"), cell("e2"), cell("e1", "mention", "t2")];
    const frozen = structuredClone(cells);
    const next = applyCellEdit(cells, { ...cell("e2", "payoff"), summary: "cierra" });
    expect(next.map((c) => cellKey(c.nodeId, c.lineId))).toEqual(["e1::t", "e2::t", "e1::t2"]);
    expect(next[1]!.role).toBe("payoff");
    expect(cells).toEqual(frozen);
  });
});
