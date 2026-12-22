import { describe, expect, it } from "vitest";

import type { DocumentGroup, ViewMode } from "./editorStore";
import { ribbonPane } from "./ribbonStore";

const group = (mode: ViewMode): DocumentGroup => ({ key: "g", nodeIds: ["a"], items: ["a"], sourceId: null, mode });

describe("ribbonPane", () => {
  it("sirve al panel activo", () => {
    expect(ribbonPane({ panes: { primary: "a", secondary: "b" }, groups: {}, activePane: "secondary" })).toBe("secondary");
  });

  it("al dividir, sigue en el panel con texto mientras el nuevo está vacío", () => {
    expect(ribbonPane({ panes: { primary: "a", secondary: null }, groups: {}, activePane: "secondary" })).toBe("primary");
  });

  it("no hay cinta sin documento ni en las vistas de organización", () => {
    expect(ribbonPane({ panes: { primary: null }, groups: {}, activePane: "primary" })).toBeNull();
    for (const mode of ["corkboard", "outliner"] as const)
      expect(ribbonPane({ panes: { primary: "a" }, groups: { primary: group(mode) }, activePane: "primary" })).toBeNull();
    expect(ribbonPane({ panes: { primary: "a" }, groups: { primary: group("scrivenings") }, activePane: "primary" })).toBe("primary");
  });
});
