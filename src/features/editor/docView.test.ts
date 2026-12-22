import { describe, expect, it } from "vitest";

import { clampZoom, DEFAULT_VIEW, parseDocView, stepSize } from "./docView";

describe("docView", () => {
  it("recupera lo guardado y descarta valores que no existen", () => {
    expect(parseDocView(JSON.stringify({ font: "georgia", size: 99, zoom: 900, justify: true, ruler: "sí" }))).toEqual({
      ...DEFAULT_VIEW,
      font: "georgia",
      zoom: 200,
      justify: true,
    });
    expect(parseDocView("{roto")).toEqual(DEFAULT_VIEW);
    expect(parseDocView(null)).toEqual(DEFAULT_VIEW);
  });

  it("el cuerpo y el zoom no salen de su rango", () => {
    expect(stepSize(10, -1)).toBe(10);
    expect(stepSize(12, 1)).toBe(13);
    expect(stepSize(24, 1)).toBe(24);
    expect(clampZoom(10)).toBe(50);
  });
});
