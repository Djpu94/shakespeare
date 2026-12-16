import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { BinderApi } from "./binderApi";
import { createBinderStore, type BinderStore } from "./binderStore";
import { mutation, node, sampleNodes, snapshot } from "./testing/fixtures";

function fakeApi(): Mocked<BinderApi> {
  const ok = () => vi.fn().mockResolvedValue(mutation(snapshot()));
  return {
    getBinder: vi.fn().mockResolvedValue(snapshot()),
    createNode: ok(),
    renameNode: ok(),
    moveNodes: ok(),
    duplicateNodes: ok(),
    trashNodes: ok(),
    restoreNodes: ok(),
    deleteNodes: ok(),
    updateMetadata: ok(),
    upsertTaxonomyItem: ok(),
    deleteTaxonomyItem: ok(),
    upsertCollection: ok(),
    deleteCollection: ok(),
    resolveCollection: vi.fn().mockResolvedValue([]),
    search: vi.fn().mockResolvedValue([]),
    confirm: vi.fn().mockResolvedValue(true),
  };
}

let api: Mocked<BinderApi>;
let store: BinderStore;
const state = () => store.getState();

beforeEach(async () => {
  api = fakeApi();
  store = createBinderStore(api);
  await state().load();
});

describe("carga", () => {
  it("indexa el árbol y despliega el Manuscrito", () => {
    expect(state().status).toBe("ready");
    expect(state().index.roots.manuscript).toBe("manuscript");
    expect(state().expanded).toEqual({ manuscript: true });
  });

  it("registra el error si el backend falla", async () => {
    api.getBinder.mockRejectedValueOnce({ kind: "noProjectOpen", message: "no hay ningún proyecto abierto" });
    const fresh = createBinderStore(api);
    await fresh.getState().load();
    expect(fresh.getState().status).toBe("error");
    expect(fresh.getState().error?.kind).toBe("noProjectOpen");
  });
});

describe("selección", () => {
  const ordered = ["cap1", "e1", "e2", "cap2"];

  it("reemplaza, alterna y extiende por rango", () => {
    state().select("e1", "replace", ordered);
    state().select("cap2", "toggle", ordered);
    expect(state().selectedIds).toEqual(["e1", "cap2"]);

    state().select("e1", "replace", ordered);
    state().select("cap2", "range", ordered);
    expect(state().selectedIds).toEqual(["e1", "e2", "cap2"]);
  });

  it("mueve el foco con el teclado y amplía con Mayús", () => {
    state().select("e1", "replace", ordered);
    state().moveFocus(1, ordered, true);
    expect(state().selectedIds).toEqual(["e1", "e2"]);
    state().moveFocus(10, ordered, false);
    expect(state().selectedIds).toEqual(["cap2"]);
  });
});

describe("mutaciones", () => {
  it("al soltar calcula el destino, llama a move_binder_node y selecciona lo movido", async () => {
    const moved = sampleNodes().map((n) => (n.id === "e1" ? { ...n, parentId: "cap2", order: 0 } : n));
    api.moveNodes.mockResolvedValueOnce(mutation(snapshot(moved), ["e1"]));

    await state().dropOn(["e1"], "cap2", "inside");

    expect(api.moveNodes).toHaveBeenCalledWith(["e1"], "cap2", 0);
    expect(state().index.nodes.e1?.parentId).toBe("cap2");
    expect(state().selectedIds).toEqual(["e1"]);
    expect(state().expanded.cap2).toBe(true);
  });

  it("ignora destinos no válidos sin llamar al backend", async () => {
    await state().dropOn(["cap1"], "e1", "inside");
    expect(api.moveNodes).not.toHaveBeenCalled();
  });

  it("crea según el contexto y entra en modo renombrar", async () => {
    const withNew = [...sampleNodes(), node("nuevo", "cap1", 2, "scene", { title: "Nueva escena" })];
    api.createNode.mockResolvedValueOnce(mutation(snapshot(withNew), ["nuevo"]));
    state().select("cap1", "replace", []);

    await state().createNode();

    expect(api.createNode).toHaveBeenCalledWith("cap1", "scene", "Nueva escena", 2);
    expect(state().renamingId).toBe("nuevo");
    expect(state().selectedIds).toEqual(["nuevo"]);
  });

  it("Supr envía a la papelera lo que no está en ella", async () => {
    state().select("e1", "replace", []);
    await state().removeSelection();
    expect(api.trashNodes).toHaveBeenCalledWith(["e1"]);
    expect(api.confirm).not.toHaveBeenCalled();
  });

  it("al enviar a la papelera avisa y «Deshacer» la restaura", async () => {
    const announce = vi.fn();
    api.announce = announce;
    state().select("e1", "replace", []);
    await state().removeSelection();
    expect(announce).toHaveBeenCalledTimes(1);
    const [title, undo] = announce.mock.calls[0]!;
    expect(title).toContain("papelera");
    (undo as () => void)();
    await vi.waitFor(() => expect(api.restoreNodes).toHaveBeenCalledWith(["e1"]));
  });

  it("dentro de la papelera borra definitivamente solo tras confirmar", async () => {
    state().select("old", "replace", []);
    api.confirm.mockResolvedValueOnce(false);
    await state().removeSelection();
    expect(api.deleteNodes).not.toHaveBeenCalled();

    await state().removeSelection();
    expect(api.deleteNodes).toHaveBeenCalledWith(["old"]);
  });

  it("nunca opera sobre carpetas del sistema", async () => {
    state().select("manuscript", "replace", []);
    await state().removeSelection();
    await state().duplicateSelection();
    expect(api.trashNodes).not.toHaveBeenCalled();
    expect(api.duplicateNodes).not.toHaveBeenCalled();
  });

  it("muestra el error del backend y deja de estar ocupado", async () => {
    api.renameNode.mockRejectedValueOnce({ kind: "invalidName", message: "nombre no válido" });
    await state().commitRename("e1", "Otro título");
    expect(state().error?.kind).toBe("invalidName");
    expect(state().pending).toBe(false);
  });

  it("no renombra si el título no cambia", async () => {
    await state().commitRename("e1", "  Canción del faro ");
    expect(api.renameNode).not.toHaveBeenCalled();
  });
});

describe("búsqueda y colecciones", () => {
  it("descarta respuestas de búsquedas obsoletas", async () => {
    let resolveFirst: (v: never[]) => void = () => {};
    api.search
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce([{ nodeId: "e1", title: "Canción del faro", snippet: "", inTrash: false, rank: -1 }]);

    const first = state().runSearch("can");
    await state().runSearch("cancion");
    resolveFirst([]);
    await first;

    expect(state().searchHits.map((h) => h.nodeId)).toEqual(["e1"]);
  });

  it("guarda la búsqueda de texto como colección inteligente y la activa", async () => {
    const withCollection = snapshot();
    withCollection.collections.collections.push({
      id: "c1",
      name: "Faro",
      color: null,
      definition: { type: "smart", matchMode: "all", conditions: [] },
    });
    api.upsertCollection.mockResolvedValueOnce(mutation(withCollection, ["c1"]));
    api.resolveCollection.mockResolvedValueOnce(["e1"]);

    state().setSearchMode("text");
    state().setFilter("faro");
    await state().saveSearchAsCollection("Faro");

    expect(api.upsertCollection).toHaveBeenCalledWith({
      name: "Faro",
      definition: {
        type: "smart",
        matchMode: "all",
        conditions: [{ negate: false, rule: { field: "textMatches", value: "faro" } }],
      },
    });
    expect(state().activeCollectionId).toBe("c1");
    expect(state().collectionNodeIds).toEqual(["e1"]);
    expect(state().filter).toBe("");
  });
});
