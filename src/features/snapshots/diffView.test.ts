import { describe, expect, it } from "vitest";

import type { DiffLine } from "../../types/backend";
import { foldUnchanged } from "./diffView";

let counter = 0;
const line = (kind: DiffLine["kind"]): DiffLine => {
  counter++;
  return { kind, text: `l${counter}`, oldLine: counter, newLine: counter, segments: [] };
};
const shape = (rows: ReturnType<typeof foldUnchanged>) =>
  rows.map((r) => (r.type === "fold" ? `fold:${r.count}` : r.line.kind[0])).join(" ");

describe("foldUnchanged", () => {
  it("deja contexto alrededor de cada cambio y pliega el resto", () => {
    const lines = [...Array(6)].map(() => line("unchanged"));
    lines.push(line("removed"), line("added"));
    lines.push(...[...Array(7)].map(() => line("unchanged")));
    lines.push(line("added"));
    lines.push(...[...Array(5)].map(() => line("unchanged")));
    expect(shape(foldUnchanged(lines, 2))).toBe("fold:4 u u r a u u fold:3 u u a u u fold:3");
  });

  it("no pliega tramos que solo esconderían una línea", () => {
    const lines = [line("added"), line("unchanged"), line("unchanged"), line("unchanged"), line("unchanged"), line("unchanged"), line("added")];
    expect(shape(foldUnchanged(lines, 2))).toBe("a u u u u u a");
  });

  it("los pliegues abiertos muestran sus líneas", () => {
    const lines = [...Array(10)].map(() => line("unchanged"));
    lines.push(line("added"));
    const folded = foldUnchanged(lines, 2);
    expect(shape(folded)).toBe("fold:8 u u a");
    const start = (folded[0] as { start: number }).start;
    expect(shape(foldUnchanged(lines, 2, new Set([start])))).toBe("u u u u u u u u u u a");
  });

  it("un texto sin cambios se pliega entero", () => {
    expect(shape(foldUnchanged([...Array(5)].map(() => line("unchanged"))))).toBe("fold:5");
  });
});
