import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  AppErrorPayload,
  BeatItem,
  BinderSnapshot,
  EscaletaState,
  PlotCell,
  PlotLine,
  StoryBible,
} from "../../types/backend";
import { beatUpdate } from "./escaletaModel";
import { applyCellEdit, emptyCell } from "./plotGridModel";
import { createStoryStore, type StoryApi, type StoryStore } from "./storyStore";

// ---------------------------------------------------------------- fixtures

const beat = (id: string, extra: Partial<BeatItem> = {}): BeatItem => ({
  id,
  title: id,
  description: "",
  order: 0,
  linkedNodeIds: [],
  tag: "",
  goal: "",
  conflict: "",
  outcome: "",
  povCharacterId: null,
  locationId: null,
  storyTime: "",
  estimatedWords: null,
  ...extra,
});

const ESCALETA: EscaletaState = {
  formatVersion: 1,
  template: "three_act",
  acts: [
    {
      id: "a1",
      title: "Acto I",
      description: "",
      order: 0,
      targetSharePercent: 25,
      sequences: [{ id: "s1", title: "Sec", description: "", order: 0, beats: [beat("b1"), beat("b2")] }],
    },
  ],
};

const line = (id: string, order: number): PlotLine => ({
  id,
  title: id,
  color: null,
  order,
  category: "subplot",
  description: "",
  targetResolution: "",
  resolutionNodeId: null,
  maxGapScenes: null,
});

const cell = (nodeId: string, summary = "", lineId = "t1"): PlotCell => ({
  ...emptyCell(lineId, nodeId),
  role: "setup",
  summary,
});

function bible(extra: Partial<StoryBible> = {}): StoryBible {
  return {
    characters: [],
    world: [],
    relations: [],
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {} },
    media: {},
    plotLines: [line("t1", 0), line("t2", 1), line("t3", 2)],
    plotCells: [],
    snowflake: {
      formatVersion: 1,
      step: 1,
      premise: "",
      paragraph: ["", "", "", "", ""],
      expanded: ["", "", "", "", ""],
      scenes: [],
      outline: { sequenceIds: [], plotLineId: null },
    },
    escaleta: ESCALETA,
    ...extra,
  };
}

const BINDER = { tree: { formatVersion: 1, nodes: [] } } as unknown as BinderSnapshot;
const REJECTED: AppErrorPayload = { kind: "invalidReference", message: "no permitido" };

/** Promesa que el test resuelve cuando quiere: fija el orden de las respuestas. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** API con todo sin implementar: cada test define solo lo que espera. */
function fakeApi(base: StoryBible = bible()) {
  const notExpected = <K extends keyof StoryApi>(name: K) =>
    vi.fn<StoryApi[K]>((async () => {
      throw new Error(`llamada inesperada a ${name}`);
    }) as unknown as StoryApi[K]);
  return {
    load: vi.fn<StoryApi["load"]>(async () => structuredClone(base)),
    saveCharacter: notExpected("saveCharacter"),
    saveWorldEntry: notExpected("saveWorldEntry"),
    setTypeIcon: notExpected("setTypeIcon"),
    saveSheetTemplate: notExpected("saveSheetTemplate"),
    pickBook: notExpected("pickBook"),
    listBookSheets: notExpected("listBookSheets"),
    copyBookSheets: notExpected("copyBookSheets"),
    saveRelation: notExpected("saveRelation"),
    deleteRelation: notExpected("deleteRelation"),
    getMentions: notExpected("getMentions"),
    ignoreMention: notExpected("ignoreMention"),
    pickImages: notExpected("pickImages"),
    importImages: notExpected("importImages"),
    updateImageNotes: notExpected("updateImageNotes"),
    removeUnusedImages: notExpected("removeUnusedImages"),
    upsertPlotLine: notExpected("upsertPlotLine"),
    deletePlotLine: notExpected("deletePlotLine"),
    reorderPlotLines: notExpected("reorderPlotLines"),
    saveSnowflake: notExpected("saveSnowflake"),
    generateScenes: notExpected("generateScenes"),
    generateOutline: notExpected("generateOutline"),
    applyEscaletaTemplate: notExpected("applyEscaletaTemplate"),
    createEscaletaItem: notExpected("createEscaletaItem"),
    updateEscaletaItem: notExpected("updateEscaletaItem"),
    deleteEscaletaItem: notExpected("deleteEscaletaItem"),
    moveEscaletaItem: notExpected("moveEscaletaItem"),
    linkBeatScene: notExpected("linkBeatScene"),
    createSceneFromBeat: notExpected("createSceneFromBeat"),
    cleanEscaletaOrphans: notExpected("cleanEscaletaOrphans"),
    upsertPlotCell: notExpected("upsertPlotCell"),
    reorderPlotRows: notExpected("reorderPlotRows"),
  } satisfies StoryApi;
}

/** Edición de un beat del fixture con algunos campos cambiados. */
const beatEdit = (id: string, patch: Partial<BeatItem>) => beatUpdate(beat(id, patch));

async function loaded(api: ReturnType<typeof fakeApi>, options = {}): Promise<StoryStore> {
  const store = createStoryStore(api, { delayMs: 20, ...options });
  await store.getState().load();
  return store;
}

const cellsOf = (store: StoryStore) => store.getState().story!.plotCells;
const beatOf = (store: StoryStore, id: string) =>
  store.getState().story!.escaleta.acts[0]!.sequences[0]!.beats.find((b) => b.id === id)!;
/** Deja correr las promesas ya resueltas. */
const settle = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.useRealTimers();
});

// ---------------------------------------------------------------- Plot Grid

describe("storyStore · Plot Grid", () => {
  it("la celda se ve al instante y una respuesta anterior no borra otra edición pendiente", async () => {
    const api = fakeApi();
    const first = deferred<StoryBible>();
    const second = deferred<StoryBible>();
    api.upsertPlotCell.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    const store = await loaded(api);

    const a = store.getState().upsertPlotCell(cell("e1", "Ana jura"));
    const b = store.getState().upsertPlotCell(cell("e2", "Ana duda"));
    expect(cellsOf(store).map((c) => c.summary)).toEqual(["Ana jura", "Ana duda"]);

    // El backend confirma la primera; aún no sabe nada de la segunda.
    first.resolve(bible({ plotCells: [cell("e1", "Ana jura")] }));
    await a;
    expect(cellsOf(store).map((c) => c.nodeId)).toEqual(["e1", "e2"]);

    second.resolve(bible({ plotCells: [cell("e1", "Ana jura"), cell("e2", "Ana duda")] }));
    await b;
    expect(cellsOf(store)).toHaveLength(2);
    // Se guardan de una en una, en el orden en que se editaron.
    expect(api.upsertPlotCell.mock.calls.map(([c]) => c.nodeId)).toEqual(["e1", "e2"]);
  });

  it("si el backend rechaza la celda, se descarta lo optimista, se relee y se conserva el aviso", async () => {
    const saved = bible({ plotCells: [cell("e1", "guardada")] });
    const api = fakeApi(saved);
    api.upsertPlotCell.mockRejectedValueOnce(REJECTED);
    const store = await loaded(api);

    await store.getState().upsertPlotCell(cell("e1", "rechazada"));

    expect(api.load).toHaveBeenCalledTimes(2);
    expect(cellsOf(store)).toEqual(saved.plotCells);
    expect(store.getState().error).toEqual(REJECTED);
  });

  it("vaciar una celda la quita al instante (como hará el backend)", async () => {
    const api = fakeApi(bible({ plotCells: [cell("e1", "nota")] }));
    const pending = deferred<StoryBible>();
    api.upsertPlotCell.mockImplementationOnce(() => pending.promise);
    const store = await loaded(api);

    const done = store.getState().upsertPlotCell({ ...cell("e1"), role: "none" });
    expect(cellsOf(store)).toEqual([]);
    pending.resolve(bible());
    await done;
    expect(cellsOf(store)).toEqual([]);
  });

  it("reordenar filas: avisa al binder si sale bien y devuelve false si no", async () => {
    const api = fakeApi();
    const onBinder = vi.fn();
    api.reorderPlotRows
      .mockResolvedValueOnce({ story: bible(), binder: BINDER })
      .mockRejectedValueOnce(REJECTED);
    const store = await loaded(api, { onBinder });

    await expect(store.getState().reorderPlotRows(["e2", "e1"])).resolves.toBe(true);
    expect(onBinder).toHaveBeenCalledWith(BINDER);

    await expect(store.getState().reorderPlotRows(["e1", "cap"])).resolves.toBe(false);
    expect(onBinder).toHaveBeenCalledTimes(1);
    expect(store.getState().error).toEqual(REJECTED);
  });

  it("subir/bajar una trama intercambia vecinas y no hace nada en los bordes", async () => {
    const api = fakeApi();
    api.reorderPlotLines.mockImplementation(async () => bible());
    const store = await loaded(api);

    await store.getState().movePlotLine("t1", -1);
    await store.getState().movePlotLine("t3", 1);
    await store.getState().movePlotLine("desconocida", 1);
    expect(api.reorderPlotLines).not.toHaveBeenCalled();

    await store.getState().movePlotLine("t2", -1);
    expect(api.reorderPlotLines).toHaveBeenCalledWith(["t2", "t1", "t3"]);
  });

  it("borrar la trama seleccionada guarda antes lo pendiente y limpia la selección", async () => {
    const api = fakeApi();
    api.updateEscaletaItem.mockImplementation(async () => bible());
    api.deletePlotLine.mockImplementation(async () => bible({ plotLines: [line("t2", 0)] }));
    const store = await loaded(api);
    store.getState().selectLine("t1");
    store.getState().updateEscaletaItem(beatEdit("b1", { goal: "pendiente" }));

    await store.getState().deletePlotLine("t1");

    expect(api.updateEscaletaItem.mock.invocationCallOrder[0]).toBeLessThan(
      api.deletePlotLine.mock.invocationCallOrder[0]!,
    );
    expect(store.getState().selectedLineId).toBeNull();
    expect(store.getState().story!.plotLines.map((l) => l.id)).toEqual(["t2"]);
  });
});

// ---------------------------------------------------------------- Escaleta

describe("storyStore · Escaleta", () => {
  it("agrupa ediciones rápidas de un beat en un guardado con el último valor", async () => {
    vi.useFakeTimers();
    const api = fakeApi();
    api.updateEscaletaItem.mockImplementation(async () => bible());
    const store = createStoryStore(api, { delayMs: 500 });
    await store.getState().load();

    for (const goal of ["E", "Es", "Escapar"]) {
      store.getState().updateEscaletaItem(beatEdit("b1", { goal }));
      expect(beatOf(store, "b1").goal).toBe(goal);
      await vi.advanceTimersByTimeAsync(100);
    }
    expect(api.updateEscaletaItem).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(500);
    expect(api.updateEscaletaItem).toHaveBeenCalledTimes(1);
    expect(api.updateEscaletaItem).toHaveBeenCalledWith(expect.objectContaining({ id: "b1", goal: "Escapar" }));
  });

  it("lo tecleado mientras se guarda no lo pisa la respuesta", async () => {
    const api = fakeApi();
    const saving = deferred<StoryBible>();
    api.updateEscaletaItem.mockImplementationOnce(() => saving.promise).mockImplementation(async () => bible());
    const store = await loaded(api);

    store.getState().updateEscaletaItem(beatEdit("b1", { conflict: "La tormenta" }));
    const flushing = store.getState().flush();
    await settle();
    store.getState().updateEscaletaItem(beatEdit("b1", { conflict: "La tormenta y el faro" }));

    // Responde con lo de la primera edición: la segunda sigue visible.
    saving.resolve(
      bible({
        escaleta: {
          ...ESCALETA,
          acts: [
            {
              ...ESCALETA.acts[0]!,
              sequences: [{ ...ESCALETA.acts[0]!.sequences[0]!, beats: [beat("b1", { conflict: "La tormenta" })] }],
            },
          ],
        },
      }),
    );
    await flushing;
    expect(beatOf(store, "b1").conflict).toBe("La tormenta y el faro");
  });

  it("una operación estructural guarda antes las ediciones pendientes", async () => {
    const api = fakeApi();
    api.updateEscaletaItem.mockImplementation(async () => bible());
    api.linkBeatScene.mockImplementation(async () => bible());
    const store = await loaded(api);

    store.getState().updateEscaletaItem(beatEdit("b2", { outcome: "Pierde el barco" }));
    await store.getState().linkBeatScene("b2", "e1", true);

    expect(api.updateEscaletaItem).toHaveBeenCalledTimes(1);
    expect(api.updateEscaletaItem.mock.invocationCallOrder[0]).toBeLessThan(
      api.linkBeatScene.mock.invocationCallOrder[0]!,
    );
  });

  it("si el backend rechaza la edición, se relee lo guardado sin perder el aviso", async () => {
    const api = fakeApi();
    api.updateEscaletaItem.mockRejectedValueOnce(REJECTED);
    const store = await loaded(api);

    store.getState().updateEscaletaItem(beatEdit("b1", { povCharacterId: "borrado" }));
    expect(beatOf(store, "b1").povCharacterId).toBe("borrado");
    await store.getState().flush();
    await vi.waitFor(() => expect(api.load).toHaveBeenCalledTimes(2));

    expect(beatOf(store, "b1").povCharacterId).toBeNull();
    expect(store.getState().error).toEqual(REJECTED);
  });

  it("crear una escena desde un beat actualiza el binder y lo anuncia", async () => {
    const api = fakeApi();
    const onBinder = vi.fn();
    api.createSceneFromBeat.mockResolvedValue({ story: bible(), binder: BINDER, nodeId: "nueva" });
    const store = await loaded(api, { onBinder });

    await expect(store.getState().createSceneFromBeat("b1")).resolves.toBe("nueva");
    expect(api.createSceneFromBeat).toHaveBeenCalledWith("b1", null);
    expect(onBinder).toHaveBeenCalledWith(BINDER);
    expect(store.getState().notice).toMatch(/Escena creada/);
  });

  it.each([
    [0, "No había referencias huérfanas."],
    [1, "1 referencia huérfana quitada de la escaleta."],
    [3, "3 referencias huérfanas quitadas de la escaleta."],
  ])("limpiar huérfanas (%i) muestra un aviso en singular o plural", async (removed, notice) => {
    const api = fakeApi();
    api.cleanEscaletaOrphans.mockResolvedValue({ story: bible(), removed });
    const store = await loaded(api);
    await store.getState().cleanEscaletaOrphans();
    expect(store.getState().notice).toBe(notice);
  });
});

// ---------------------------------------------------------------- proyecto

describe("storyStore · cambio de proyecto", () => {
  it("ignora la respuesta de una celda enviada antes de cambiar de proyecto", async () => {
    const api = fakeApi();
    const late = deferred<StoryBible>();
    api.upsertPlotCell.mockImplementationOnce(() => late.promise);
    const store = await loaded(api);

    const pending = store.getState().upsertPlotCell(cell("e1", "del proyecto anterior"));
    await settle();
    expect(api.upsertPlotCell).toHaveBeenCalledTimes(1);
    store.getState().reset();
    late.resolve(bible({ plotCells: [cell("e1", "del proyecto anterior")] }));
    await pending;

    expect(store.getState().story).toBeNull();
    expect(store.getState().error).toBeNull();
  });

  it("lo que aún estaba en cola no se envía al proyecto nuevo ni provoca una recarga", async () => {
    const api = fakeApi();
    const store = await loaded(api);

    // Sin proyecto abierto, releer fallaría con «noProjectOpen».
    api.load.mockRejectedValue({ kind: "noProjectOpen", message: "no hay proyecto abierto" });
    const cellEdit = store.getState().upsertPlotCell(cell("e1", "en cola"));
    store.getState().updateEscaletaItem(beatEdit("b1", { goal: "en cola" }));
    const escaleta = store.getState().flush();
    store.getState().reset();
    await Promise.all([cellEdit, escaleta]);
    await settle();

    expect(api.upsertPlotCell).not.toHaveBeenCalled();
    expect(api.updateEscaletaItem).not.toHaveBeenCalled();
    expect(api.load).toHaveBeenCalledTimes(1);
    expect(store.getState().story).toBeNull();
    expect(store.getState().error).toBeNull();
  });

  it("no superpone celdas pendientes del proyecto anterior al nuevo", async () => {
    const api = fakeApi();
    api.upsertPlotCell.mockImplementationOnce(() => new Promise(() => {}));
    const store = await loaded(api);
    void store.getState().upsertPlotCell(cell("e1", "huérfana"));
    store.getState().reset();

    await store.getState().load();
    expect(cellsOf(store)).toEqual([]);
  });

  it("saltar a un beat o a una fila cambia de vista con un foco nuevo cada vez", async () => {
    const store = await loaded(fakeApi());
    store.getState().revealBeat("b1");
    const first = store.getState().focus!;
    expect(store.getState().section).toBe("escaleta");
    expect(first).toMatchObject({ kind: "beat", id: "b1" });

    store.getState().revealPlotRow("e1");
    expect(store.getState().section).toBe("plotgrid");
    expect(store.getState().focus).toMatchObject({ kind: "row", id: "e1" });
    expect(store.getState().focus!.seq).toBeGreaterThan(first.seq);
  });
});

// ---------------------------------------------------------------- coherencia

describe("storyStore · edición optimista = backend", () => {
  it("aplicar las ediciones en local da lo mismo que el backend falso", async () => {
    let server = bible();
    const api = fakeApi(server);
    api.upsertPlotCell.mockImplementation(async (c: PlotCell) => {
      server = { ...server, plotCells: applyCellEdit(server.plotCells, c) };
      return structuredClone(server);
    });
    const store = await loaded(api);

    const edits: PlotCell[] = [
      cell("e1", "  con espacios  "),
      { ...cell("e2", "x".repeat(400)), intensity: 9 },
      { ...cell("e1"), role: "none", summary: "" },
      { ...cell("e3", "dup"), characterIds: ["ana", "ana", "leo"] },
    ];
    const optimistic = edits.reduce(applyCellEdit, [] as PlotCell[]);
    await Promise.all(edits.map((e) => store.getState().upsertPlotCell(e)));

    expect(cellsOf(store)).toEqual(optimistic);
    expect(cellsOf(store)).toEqual(server.plotCells);
  });
});
