import { describe, expect, it } from "vitest";

import { indexTree } from "../binder/binderModel";
import { node, root, sampleNodes } from "../binder/testing/fixtures";
import {
  characterIds,
  manuscriptScenes,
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

describe("biblia y tramas", () => {
  it("lista personajes, mundo y escenas en orden del binder, sin carpetas ni papelera", () => {
    expect(characterIds(index)).toEqual(["aria"]);
    expect(worldIds(index)).toEqual(["puerto", "faro"]);
    expect(manuscriptScenes(index)).toEqual(["cap1", "e1", "e2", "cap2", "e3", "e4"]);
    expect(sceneContainers(index)).toEqual(["manuscript", "cap1", "cap2"]);
  });

  it("conmutar ids", () => {
    expect(toggleId(["a", "b"], "a", true)).toEqual(["b", "a"]);
    expect(toggleId(["a", "b"], "a", false)).toEqual(["b"]);
  });
});
