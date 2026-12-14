import { describe, expect, it } from "vitest";

import type { PlotLine } from "../../types/backend";
import { indexTree } from "../binder/binderModel";
import { node, root, sampleNodes } from "../binder/testing/fixtures";
import {
  characterIds,
  incomingRelations,
  manuscriptScenes,
  plotCoverage,
  sceneContainers,
  toggleId,
  worldIds,
} from "./storyModel";

const index = indexTree({
  formatVersion: 1,
  nodes: [
    ...sampleNodes(),
    root("world", "world", 3),
    node("puerto", "world", 0, "location", { title: "Puerto" }),
    node("lugares", "world", 1, "folder", { title: "Lugares" }),
    node("faro", "lugares", 0, "location", { title: "Faro" }),
    node("e3", "cap2", 0, "scene", { title: "Regreso" }),
    node("e4", "cap2", 1, "scene", { title: "Final" }),
  ],
});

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

describe("biblia y tramas", () => {
  it("lista personajes, mundo y escenas en orden del binder, sin carpetas ni papelera", () => {
    expect(characterIds(index)).toEqual(["aria"]);
    expect(worldIds(index)).toEqual(["puerto", "faro"]);
    expect(manuscriptScenes(index)).toEqual(["cap1", "e1", "e2", "cap2", "e3", "e4"]);
    expect(sceneContainers(index)).toEqual(["manuscript", "cap1", "cap2"]);
  });

  it("avisa de huecos largos y de la escena de resolución", () => {
    const scenes = ["e1", "e2", "e3", "e4", "cap1"];
    const cells = ["e1", "e4", "cap1"].map((nodeId) => ({ lineId: "t", nodeId, text: "" }));
    const coverage = plotCoverage(line({ maxGapScenes: 1, resolutionNodeId: "e3" }), cells, scenes, index);
    expect(coverage.sceneIds).toEqual(["e1", "e4", "cap1"]);
    expect(coverage.gaps).toEqual([{ afterId: "e1", beforeId: "e4", length: 2 }]);
    expect(coverage.warnings).toEqual([
      "2 escenas sin aparecer entre «Canción del faro» y «Final» (máximo 1).",
      "No aparece en su escena de resolución, «Regreso».",
      "Sigue apareciendo después de su escena de resolución.",
    ]);
    expect(plotCoverage(line(), [], scenes, index).warnings).toEqual(["Aún no aparece en ninguna escena."]);
  });

  it("los nombres salen del binder: renombrar se ve en los avisos", () => {
    const renamed = indexTree({
      formatVersion: 1,
      nodes: index.displayOrder.map((id) => (id === "e3" ? { ...index.nodes[id]!, title: "Vuelta a casa" } : index.nodes[id]!)),
    });
    const coverage = plotCoverage(line({ resolutionNodeId: "e3" }), [{ lineId: "t", nodeId: "e1", text: "" }], ["e1", "e3"], renamed);
    expect(coverage.warnings[0]).toContain("Vuelta a casa");
  });

  it("relaciones inversas y conmutar ids", () => {
    const world = [
      { nodeId: "faro", category: "place" as const, description: "", rules: "", sceneIds: [], relations: [{ targetId: "puerto", label: "vigila" }] },
    ];
    expect(incomingRelations(world, "puerto")).toEqual([{ fromId: "faro", label: "vigila" }]);
    expect(toggleId(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(toggleId(["a", "b"], "a", false)).toEqual(["b"]);
  });
});
