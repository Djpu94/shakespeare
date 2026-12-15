import { describe, expect, it } from "vitest";

import { node, sampleNodes, snapshot } from "../binder/testing/fixtures";
import {
  duplicateLayout,
  forgetConfig,
  loadStoredConfig,
  reconcileConfig,
  removeLayout,
  scopeTargets,
  storeConfig,
  suggestFileName,
  updateLayout,
} from "./compileModel";
import { sampleConfig } from "./testing/fixtures";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe("compileModel", () => {
  it("sugiere nombres de archivo válidos en cualquier sistema", () => {
    expect(suggestFileName("La novela: parte 1/2", "pdf")).toBe("La novela parte 12.pdf");
    expect(suggestFileName("  ...  ", "markdown")).toBe("Manuscrito.md");
    expect(suggestFileName('Mi "libro"?', "docx")).toBe("Mi libro.docx");
  });

  it("guarda la configuración por proyecto y descarta datos corruptos", () => {
    const storage = memoryStorage();
    expect(loadStoredConfig("p1", storage)).toBeNull();
    storeConfig("p1", sampleConfig(), storage);
    expect(loadStoredConfig("p1", storage)).toEqual(sampleConfig());
    expect(loadStoredConfig("p2", storage)).toBeNull();

    storage.setItem("skakespeare.compile.v2.p3", "{ no es json");
    expect(loadStoredConfig("p3", storage)).toBeNull();
    storage.setItem("skakespeare.compile.v2.p4", JSON.stringify({ format: "pdf", layouts: [] }));
    expect(loadStoredConfig("p4", storage)).toBeNull();

    forgetConfig("p1", storage);
    expect(loadStoredConfig("p1", storage)).toBeNull();
  });

  it("ofrece como alcance carpetas y capítulos, nunca la papelera", () => {
    const targets = scopeTargets(snapshot());
    expect(targets.map((t) => [t.id, t.depth])).toEqual([
      ["manuscript", 0],
      ["cap1", 1],
      ["cap2", 1],
      ["characters", 0],
    ]);
  });

  it("reconcilia alcances y estados que ya no existen", () => {
    const binder = snapshot([...sampleNodes(), node("gone", "trash", 1, "folder")]);
    const config = { ...sampleConfig(), scope: { type: "folder" as const, nodeId: "gone" } };
    config.filter = { ...config.filter, statusIds: ["s1", "borrado"] };
    const fixed = reconcileConfig(config, binder);
    expect(fixed.scope).toEqual({ type: "manuscript" });
    expect(fixed.filter.statusIds).toEqual(["s1"]);

    const ok = { ...sampleConfig(), scope: { type: "folder" as const, nodeId: "cap1" } };
    expect(reconcileConfig(ok, binder)).toBe(ok);
    const collection = { ...sampleConfig(), scope: { type: "collection" as const, collectionId: "c9" } };
    expect(reconcileConfig(collection, binder).scope).toEqual({ type: "manuscript" });
  });

  it("edita, duplica y solo borra layouts sin asignar", () => {
    let config = updateLayout(sampleConfig(), "scene", { separator: { type: "blankLine" } });
    expect(config.layouts[1]!.separator).toEqual({ type: "blankLine" });

    const [withCopy, copyId] = duplicateLayout(config, "scene");
    expect(copyId).toBe("scene-2");
    expect(withCopy.layouts).toHaveLength(4);
    expect(duplicateLayout(withCopy, "scene")[1]).toBe("scene-3");

    expect(removeLayout(withCopy, "scene")).toBe(withCopy);
    config = removeLayout(withCopy, copyId);
    expect(config.layouts.map((l) => l.id)).toEqual(["chapter", "scene", "titled"]);
  });
});
