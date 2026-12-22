import { describe, expect, it } from "vitest";

import { clampZoom, DEFAULT_VIEW, isManuscript, MANUSCRIPT, parseDocView, stepSize } from "./docView";

describe("docView", () => {
  it("recupera lo guardado y descarta valores que no existen", () => {
    expect(parseDocView(JSON.stringify({ font: "georgia", size: 99, zoom: 900, justify: true, ruler: "sí" }))).toEqual({
      ...DEFAULT_VIEW,
      font: "georgia",
      zoom: 200,
      align: "justify",
    });
    expect(parseDocView("{roto")).toEqual(DEFAULT_VIEW);
    expect(parseDocView(null)).toEqual(DEFAULT_VIEW);
  });

  it("conserva la sangría guardada con el formato anterior", () => {
    expect(parseDocView('{"indent":true}').indent).toBe("first");
    expect(parseDocView('{"indent":"hanging","align":"center"}')).toMatchObject({ indent: "hanging", align: "center" });
  });

  it("reconoce el modo manuscrito", () => {
    expect(isManuscript(DEFAULT_VIEW)).toBe(false);
    expect(isManuscript({ ...DEFAULT_VIEW, ...MANUSCRIPT })).toBe(true);
  });

  it("el cuerpo y el zoom no salen de su rango", () => {
    expect(stepSize(10, -1)).toBe(10);
    expect(stepSize(12, 1)).toBe(13);
    expect(stepSize(24, 1)).toBe(24);
    expect(clampZoom(10)).toBe(50);
  });
});
