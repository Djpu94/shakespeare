import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type {
  BeatItem,
  BinderNodeMeta,
  CharacterSheet,
  EscaletaKind,
  EscaletaState,
  EscaletaTemplate,
  EscaletaUpdate,
  PlotCell,
  PlotLine,
  PlotLineInput,
  SnowflakeState,
  StoryBible,
  WorldEntry,
} from "../../types/backend";
import type { BinderApi } from "../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../binder/binderStore";
import { mutation, node, root, sampleNodes, snapshot } from "../binder/testing/fixtures";
import { ViewSwitcher } from "../shell/ViewSwitcher";
import { StoryWorkspace } from "./components/StoryWorkspace";
import { applyEscaletaUpdate } from "./escaletaModel";
import { applyCellEdit, emptyCell } from "./plotGridModel";
import { emptyCharacter, emptySnowflakeScene } from "./storyModel";
import { createStoryStore, StoryStoreContext, type StoryApi } from "./storyStore";

const SNOWFLAKE: SnowflakeState = {
  formatVersion: 1,
  step: 1,
  premise: "",
  paragraph: ["", "", "", "", ""],
  expanded: ["", "", "", "", ""],
  scenes: [],
  outline: { sequenceIds: [], plotLineId: null },
};

const ESCALETA: EscaletaState = { formatVersion: 1, template: "custom", acts: [] };

function beat(id: string, title: string, extra: Partial<BeatItem> = {}): BeatItem {
  return {
    id,
    title,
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
  };
}

/** Lo que devolvería el backend al aplicar una plantilla (reducida). */
function templateEscaleta(template: EscaletaTemplate): EscaletaState {
  return {
    formatVersion: 1,
    template,
    acts: [
      {
        id: "a1",
        title: "Planteamiento",
        description: "",
        order: 0,
        targetSharePercent: 25,
        sequences: [
          {
            id: "s1",
            title: "El mundo ordinario",
            description: "",
            order: 0,
            beats: [
              beat("b1", "Imagen inicial", { tag: "Opening Image", estimatedWords: 2000 }),
              beat("b2", "Catalizador", { tag: "Catalyst", estimatedWords: 3000 }),
            ],
          },
        ],
      },
      {
        id: "a2",
        title: "Confrontación",
        description: "",
        order: 1,
        targetSharePercent: null,
        sequences: [
          {
            id: "s2",
            title: "El nuevo mundo",
            description: "",
            order: 0,
            beats: [beat("b3", "Punto medio", { tag: "Midpoint" })],
          },
        ],
      },
    ],
  };
}

const mapBeats = (state: EscaletaState, f: (b: BeatItem) => BeatItem): EscaletaState => ({
  ...state,
  acts: state.acts.map((a) => ({ ...a, sequences: a.sequences.map((s) => ({ ...s, beats: s.beats.map(f) })) })),
});

/** Backend falso: binder y biblia comparten nodos, como en disco. */
function fakeBackend() {
  let nodes: BinderNodeMeta[] = [
    ...sampleNodes(),
    root("world", "world", 3),
    node("puerto", "world", 0, "location", { title: "Puerto" }),
    node("e3", "cap2", 0, "scene", { title: "Regreso" }),
  ];
  let story: StoryBible = {
    characters: [],
    world: [],
    relations: [],
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {} },
    media: {},
    plotLines: [],
    plotCells: [],
    snowflake: SNOWFLAKE,
    escaleta: ESCALETA,
  };
  let created = 0;
  const binderSnapshot = () => snapshot(nodes);
  const copy = () => structuredClone(story);

  const binderApi = {
    getBinder: vi.fn(async () => binderSnapshot()),
    resolveCollection: vi.fn().mockResolvedValue([]),
    renameNode: vi.fn(async (id: string, title: string) => {
      nodes = nodes.map((n) => (n.id === id ? { ...n, title } : n));
      return mutation(binderSnapshot(), [id]);
    }),
    updateMetadata: vi.fn(async (ids: string[], patch: Partial<BinderNodeMeta>) => {
      nodes = nodes.map((n) => (ids.includes(n.id) ? { ...n, ...patch } : n));
      return mutation(binderSnapshot(), ids);
    }),
    createNode: vi.fn(async (parentId: string | null, kind: BinderNodeMeta["kind"], title: string) => {
      const id = `nuevo${++created}`;
      nodes = [...nodes, node(id, parentId, 99, kind, { title })];
      return mutation(binderSnapshot(), [id]);
    }),
  } as unknown as BinderApi;

  const storyApi = {
    load: vi.fn(async () => copy()),
    saveCharacter: vi.fn(async (sheet: CharacterSheet) => {
      story = { ...story, characters: [...story.characters.filter((c) => c.nodeId !== sheet.nodeId), sheet] };
      return copy();
    }),
    saveWorldEntry: vi.fn(async (entry: WorldEntry) => {
      story = { ...story, world: [...story.world.filter((e) => e.nodeId !== entry.nodeId), entry] };
      return copy();
    }),
    setTypeIcon: vi.fn(async () => copy()),
    saveSheetTemplate: vi.fn(async () => copy()),
    pickBook: vi.fn(async () => null),
    listBookSheets: vi.fn(async () => ({ path: "", title: "", sheets: [] })),
    copyBookSheets: vi.fn(async () => ({ story: copy(), binder: binderSnapshot(), createdIds: [], missingImages: 0 })),
    saveRelation: vi.fn(async () => copy()),
    deleteRelation: vi.fn(async () => copy()),
    getMentions: vi.fn(async () => []),
    ignoreMention: vi.fn(async () => []),
    pickImages: vi.fn(async () => []),
    importImages: vi.fn(async () => ({ story: copy(), assets: [], failed: [] })),
    updateImageNotes: vi.fn(async () => copy()),
    removeUnusedImages: vi.fn(async () => copy()),
    upsertPlotLine: vi.fn(async (input: PlotLineInput) => {
      const id = input.id ?? `t${story.plotLines.length + 1}`;
      const order = story.plotLines.findIndex((l) => l.id === id);
      const line: PlotLine = { ...input, id, order: order === -1 ? story.plotLines.length : order };
      story = {
        ...story,
        plotLines: [...story.plotLines.filter((l) => l.id !== id), line].sort((a, b) => a.order - b.order),
      };
      return { story: copy(), lineId: id };
    }),
    deletePlotLine: vi.fn(),
    reorderPlotLines: vi.fn(),
    upsertPlotCell: vi.fn(async (cell: PlotCell) => {
      story = { ...story, plotCells: applyCellEdit(story.plotCells, cell) };
      return copy();
    }),
    reorderPlotRows: vi.fn(async (ids: string[]) => {
      // Como el backend: cada fila conserva su contenedor; cambia su orden entre hermanos.
      nodes = nodes.map((n) => (ids.includes(n.id) ? { ...n, order: ids.indexOf(n.id) } : n));
      return { story: copy(), binder: binderSnapshot() };
    }),
    saveSnowflake: vi.fn(async (snowflake: SnowflakeState) => {
      story = { ...story, snowflake };
      return copy();
    }),
    generateScenes: vi.fn(async (parentId: string | null) => {
      const ids: string[] = [];
      const scenes = story.snowflake.scenes.map((scene) => {
        if (scene.nodeId) return scene;
        const id = `gen${++created}`;
        ids.push(id);
        nodes = [
          ...nodes,
          node(id, parentId ?? "manuscript", 99, "scene", { title: scene.title, synopsis: scene.summary }),
        ];
        return { ...scene, nodeId: id, syncedSummary: scene.summary };
      });
      story = { ...story, snowflake: { ...story.snowflake, scenes } };
      return { story: copy(), binder: binderSnapshot(), createdIds: ids };
    }),
    generateOutline: vi.fn(async () => ({ story: copy(), beats: 5, plotLineId: "t1" })),
    applyEscaletaTemplate: vi.fn(async (template: EscaletaTemplate) => {
      story = { ...story, escaleta: templateEscaleta(template) };
      return copy();
    }),
    createEscaletaItem: vi.fn(
      async (kind: EscaletaKind, parentId: string | null, _position: number | null, title: string) => {
        const id = `${kind}${++created}`;
        const escaleta = story.escaleta;
        story = {
          ...story,
          escaleta:
            kind === "beat"
              ? {
                  ...escaleta,
                  acts: escaleta.acts.map((a) => ({
                    ...a,
                    sequences: a.sequences.map((s) =>
                      s.id === parentId ? { ...s, beats: [...s.beats, beat(id, title)] } : s,
                    ),
                  })),
                }
              : escaleta,
        };
        return { story: copy(), id };
      },
    ),
    updateEscaletaItem: vi.fn(async (update: EscaletaUpdate) => {
      story = { ...story, escaleta: applyEscaletaUpdate(story.escaleta, update) };
      return copy();
    }),
    deleteEscaletaItem: vi.fn(async () => copy()),
    moveEscaletaItem: vi.fn(async () => copy()),
    linkBeatScene: vi.fn(async (beatId: string, nodeId: string, linked: boolean) => {
      story = {
        ...story,
        escaleta: mapBeats(story.escaleta, (b) =>
          b.id !== beatId
            ? b
            : {
                ...b,
                linkedNodeIds: linked ? [...b.linkedNodeIds, nodeId] : b.linkedNodeIds.filter((x) => x !== nodeId),
              },
        ),
      };
      return copy();
    }),
    createSceneFromBeat: vi.fn(async (beatId: string) => {
      const id = `escena${++created}`;
      let title = "";
      story = {
        ...story,
        escaleta: mapBeats(story.escaleta, (b) => {
          if (b.id !== beatId) return b;
          title = b.title;
          return { ...b, linkedNodeIds: [...b.linkedNodeIds, id] };
        }),
      };
      nodes = [...nodes, node(id, "cap2", 99, "scene", { title })];
      return { story: copy(), binder: binderSnapshot(), nodeId: id };
    }),
    cleanEscaletaOrphans: vi.fn(async () => {
      const alive = new Set(nodes.filter((n) => n.parentId !== "trash").map((n) => n.id));
      let removed = 0;
      story = {
        ...story,
        escaleta: mapBeats(story.escaleta, (b) => {
          const kept = b.linkedNodeIds.filter((id) => alive.has(id));
          removed += b.linkedNodeIds.length - kept.length;
          return { ...b, linkedNodeIds: kept };
        }),
      };
      return { story: copy(), removed };
    }),
  } satisfies StoryApi;

  return { binderApi, storyApi, seed: (patch: Partial<StoryBible>) => (story = { ...story, ...patch }) };
}

async function setup(seed: Partial<StoryBible> = {}) {
  const backend = fakeBackend();
  backend.seed(seed);
  const binder = createBinderStore(backend.binderApi);
  await binder.getState().load();
  const story = createStoryStore(backend.storyApi, {
    delayMs: 0,
    onBinder: (s) => binder.getState().adoptSnapshot(s),
  });
  await story.getState().load();
  render(
    <BinderStoreContext.Provider value={binder}>
      <StoryStoreContext.Provider value={story}>
        <ViewSwitcher />
        <StoryWorkspace />
      </StoryStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  const user = userEvent.setup();
  const open = (label: string) => user.click(screen.getByRole("button", { name: label }));
  return { ...backend, binder, story, user, open };
}

describe("storyStore", () => {
  it("agrupa ediciones rápidas en un guardado y respeta lo tecleado después", async () => {
    const backend = fakeBackend();
    let release: () => void = () => {};
    backend.storyApi.saveCharacter.mockImplementationOnce(
      (sheet: CharacterSheet) =>
        new Promise((resolve) => {
          release = () =>
            resolve({
              characters: [sheet],
              world: [],
              relations: [],
              typeIcons: { characters: {}, world: {} },
              templates: { fields: [], characters: {}, world: {} },
              media: {},
              plotLines: [],
              plotCells: [],
              snowflake: SNOWFLAKE,
              escaleta: ESCALETA,
            });
        }),
    );
    const store = createStoryStore(backend.storyApi, { delayMs: 10 });
    await store.getState().load();
    store.getState().updateCharacter("aria", { fields: { goal: "V" } });
    store.getState().updateCharacter("aria", { fields: { goal: "Volver" } });
    await waitFor(() => expect(backend.storyApi.saveCharacter).toHaveBeenCalledTimes(1));
    expect(backend.storyApi.saveCharacter).toHaveBeenCalledWith(expect.objectContaining({ fields: { goal: "Volver" } }));

    // Mientras se guarda, se sigue escribiendo: la respuesta no lo pisa.
    store.getState().updateCharacter("aria", { fields: { goal: "Volver a casa" } });
    release();
    await waitFor(() => expect(backend.storyApi.saveCharacter).toHaveBeenCalledTimes(2));
    await store.getState().flush();
    expect(store.getState().characterDrafts).toEqual({});
    expect(store.getState().story!.characters[0]!.fields.goal).toBe("Volver a casa");
  });

  it("al cambiar de proyecto no envía nada pendiente al nuevo", async () => {
    const backend = fakeBackend();
    const store = createStoryStore(backend.storyApi, { delayMs: 50 });
    await store.getState().load();
    store.getState().updateSnowflake({ premise: "del proyecto anterior" });
    store.getState().reset();
    await new Promise((r) => setTimeout(r, 80));
    expect(backend.storyApi.saveSnowflake).not.toHaveBeenCalled();
  });
});

describe("vistas de la historia", () => {
  it("la ficha de personaje guarda sus campos y el nombre es el del binder", async () => {
    const { open, user, storyApi, binderApi } = await setup();
    await open("Personajes");
    const sheet = screen.getByRole("article", { name: "Ficha de personaje" });
    await user.type(within(sheet).getByLabelText("Meta"), "Encontrar el faro");
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(
        expect.objectContaining({ nodeId: "aria", fields: { goal: "Encontrar el faro" } }),
      ),
    );

    // Renombrar desde la ficha renombra el nodo; la lista lo refleja.
    const name = within(sheet).getByRole("textbox", { name: "Nombre del personaje" });
    await user.clear(name);
    await user.type(name, "Aria Vega{Enter}");
    expect(binderApi.renameNode).toHaveBeenCalledWith("aria", "Aria Vega");
    const list = screen.getByRole("navigation", { name: "Personajes" });
    expect(await within(list).findByText("Aria Vega")).toBeInTheDocument();
  });

  it("vincula escenas y tramas por id", async () => {
    const line: PlotLine = {
      id: "t1",
      title: "Venganza",
      color: "#aa0000",
      order: 0,
      category: "main",
      description: "",
      targetResolution: "",
      resolutionNodeId: null,
      maxGapScenes: null,
    };
    const { open, user, storyApi } = await setup({ plotLines: [line] });
    await open("Personajes");
    await user.selectOptions(screen.getByRole("combobox", { name: "Escenas" }), "e2");
    await user.click(screen.getByRole("button", { name: "Venganza", pressed: false }));
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(
        expect.objectContaining({ sceneIds: ["e2"], plotLineIds: ["t1"] }),
      ),
    );
    expect(screen.getByRole("button", { name: "Quitar Huida" })).toBeInTheDocument();
  });

  it("mundo: categoría, relaciones con otros elementos y nuevo elemento", async () => {
    const { open, user, storyApi, binderApi } = await setup();
    await open("Mundo");
    await user.selectOptions(screen.getByRole("combobox", { name: "Categoría" }), "culture");
    await user.selectOptions(screen.getByRole("combobox", { name: "Añadir relación" }), "aria");
    expect(storyApi.saveRelation).toHaveBeenCalledWith(expect.objectContaining({ from: "puerto", to: "aria" }));
    await waitFor(() =>
      expect(storyApi.saveWorldEntry).toHaveBeenLastCalledWith(
        expect.objectContaining({ nodeId: "puerto", category: "culture" }),
      ),
    );
    await open("Nuevo elemento");
    expect(binderApi.createNode).toHaveBeenCalledWith("world", "location", "Nuevo elemento", 1);
    expect(await screen.findByRole("textbox", { name: "Nombre del elemento" })).toHaveValue("Nuevo elemento");
  });

  it("tramas: crear, marcar apariciones y avisar de huecos", async () => {
    const { open, user, storyApi } = await setup();
    await open("Plot Grid");
    await open("Añadir trama");
    await waitFor(() => expect(storyApi.upsertPlotLine).toHaveBeenCalled());
    const plot = await screen.findByRole("article", { name: "Trama" });
    expect(within(plot).getByText("«Trama 1» aún no aparece en ninguna escena.")).toBeInTheDocument();

    await user.type(within(plot).getByRole("textbox", { name: "Hueco máximo entre apariciones" }), "1{Enter}");
    await waitFor(() =>
      expect(storyApi.upsertPlotLine).toHaveBeenLastCalledWith(expect.objectContaining({ id: "t1", maxGapScenes: 1 })),
    );
    // Escenas en orden de lectura: cap1, e1, e2, cap2, e3.
    await user.click(within(plot).getByRole("button", { name: "Capítulo uno" }));
    await user.click(within(plot).getByRole("button", { name: "Regreso" }));
    expect(storyApi.upsertPlotCell).toHaveBeenLastCalledWith(
      expect.objectContaining({ lineId: "t1", nodeId: "e3", role: "mention" }),
    );
    expect(
      await within(plot).findByText("«Trama 1»: 3 escenas sin aparecer entre «Capítulo uno» y «Regreso» (máximo 1)."),
    ).toBeInTheDocument();
    expect(within(plot).getByRole("button", { name: "Regreso" })).toHaveAttribute("aria-pressed", "true");
  });

  it("Snowflake: redactar por pasos y generar escenas en el binder", async () => {
    const { open, user, storyApi, binder } = await setup();
    await open("Snowflake");
    await user.type(screen.getByLabelText("Premisa"), "Aria vuelve al faro");
    await open("Siguiente");
    expect(screen.getByRole("region", { name: "Paso 2: Párrafo" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Planteamiento"), "Aria llega al puerto.");
    await user.click(screen.getByRole("button", { name: "5. Escenas" }));

    await open("Una escena por frase del párrafo");
    const scenes = screen.getAllByRole("listitem", { name: /^Escena \d$/ });
    expect(scenes).toHaveLength(5);
    expect(within(scenes[0]!).getByLabelText("Resumen")).toHaveValue("Aria llega al puerto.");
    await user.selectOptions(within(scenes[0]!).getByLabelText("Punto de vista"), "aria");

    await user.click(screen.getByRole("button", { name: "Generar 5 escenas en el binder" }));
    expect(await screen.findByRole("status")).toHaveTextContent("5 escenas creadas en el binder.");
    // Lo pendiente se guardó antes de generar, y el binder recibió las escenas.
    expect(storyApi.saveSnowflake).toHaveBeenLastCalledWith(
      expect.objectContaining({ premise: "Aria vuelve al faro", step: 5 }),
    );
    expect(storyApi.generateScenes).toHaveBeenCalledWith(null);
    const generated = Object.values(binder.getState().index.nodes).filter((n) => n.id.startsWith("gen"));
    expect(generated.map((n) => n.title)).toContain("Planteamiento");
    expect(screen.getAllByText(/^En el binder:/)).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Actualizar escenas del binder" })).toBeInTheDocument();

    await open("Crear escaleta y trama principal");
    expect(await screen.findByRole("status")).toHaveTextContent("Escaleta actualizada (5 beats)");
  });

  it("cambiar de rol aparta los campos sobrantes y no borra nada", async () => {
    const { open, user, storyApi } = await setup({
      characters: [{ ...emptyCharacter("aria"), role: "protagonist", fields: { goal: "Volver", wound: "Huyó" } }],
    });
    await open("Personajes");
    const sheet = screen.getByRole("article", { name: "Ficha de personaje" });
    await user.selectOptions(within(sheet).getByLabelText("Rol"), "antagonist");
    expect(within(sheet).getByText("1 campo guardado que este rol no usa")).toBeInTheDocument();
    expect(within(sheet).getByLabelText("Ventaja")).toBeInTheDocument();
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(
        expect.objectContaining({ role: "antagonist", fields: { goal: "Volver", wound: "Huyó" } }),
      ),
    );
    await user.selectOptions(within(sheet).getByLabelText("Rol"), "protagonist");
    expect(within(sheet).getByLabelText("Herida o mentira")).toHaveValue("Huyó");
  });

  it("un campo añadido sigue a la vista al vaciarlo, y los atributos guardan inicio y final", async () => {
    const { open, user, storyApi } = await setup();
    await open("Personajes");
    const sheet = screen.getByRole("article", { name: "Ficha de personaje" });
    await user.selectOptions(within(sheet).getByLabelText("Añadir campo"), "secret");
    const secret = within(sheet).getByLabelText("Secreto");
    await user.type(secret, "a{Backspace}");
    await waitFor(() => expect(storyApi.saveCharacter).toHaveBeenCalled());
    expect(within(sheet).getByLabelText("Secreto")).toBeInTheDocument();

    await user.selectOptions(within(sheet).getByLabelText("Añadir campo"), "stats");
    await user.selectOptions(within(sheet).getByLabelText("Voluntad al empezar"), "2");
    await user.selectOptions(within(sheet).getByLabelText("Voluntad al terminar"), "5");
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(
        expect.objectContaining({
          fields: expect.objectContaining({ stats: { Voluntad: { from: 2, to: 5, why: "" } } }),
        }),
      ),
    );
  });

  it("la ficha de mundo cambia de campos con la categoría y enlaza personajes", async () => {
    const { open, user, storyApi } = await setup();
    await open("Mundo");
    const sheet = screen.getByRole("article", { name: "Ficha de mundo" });
    expect(within(sheet).getByLabelText("Lo que se percibe al llegar")).toBeInTheDocument();
    await user.selectOptions(within(sheet).getByLabelText("Categoría"), "organization");
    await user.selectOptions(within(sheet).getByLabelText("Quién la dirige"), "aria");
    await waitFor(() =>
      expect(storyApi.saveWorldEntry).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: "organization", fields: { leader: { nodeId: "aria" } } }),
      ),
    );
  });

  it("Snowflake: añadir personajes desde el paso 3", async () => {
    const { open, user, storyApi, binderApi } = await setup({
      snowflake: { ...SNOWFLAKE, step: 3, scenes: [emptySnowflakeScene("a")] },
    });
    await open("Snowflake");
    const aria = screen.getByRole("group", { name: "Aria" });
    await user.type(within(aria).getByLabelText("En una frase"), "Farera que huye");
    await user.tab();
    expect(binderApi.updateMetadata).toHaveBeenCalledWith(["aria"], { synopsis: "Farera que huye" });
    await user.type(within(aria).getByLabelText("Meta"), "Volver");
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(expect.objectContaining({ fields: { goal: "Volver" } })),
    );
    await open("Añadir personaje");
    expect(binderApi.createNode).toHaveBeenCalledWith("characters", "character", "Nuevo personaje", 1);
    expect(await screen.findByRole("group", { name: "Nuevo personaje" })).toBeInTheDocument();
  });

  it("Plot Grid: cuadrícula navegable, editor rápido de celda y alertas", async () => {
    const line: PlotLine = {
      id: "t1",
      title: "Venganza",
      color: "#aa0000",
      order: 0,
      category: "main",
      description: "",
      targetResolution: "",
      resolutionNodeId: null,
      maxGapScenes: null,
    };
    const { open, user, storyApi } = await setup({
      plotLines: [line],
      plotCells: [{ ...emptyCell("t1", "e1"), role: "setup", summary: "Aria jura vengarse" }],
    });
    await open("Plot Grid");
    const grid = screen.getByRole("grid", { name: "Plot Grid" });
    expect(within(grid).getAllByRole("row")).toHaveLength(6); // cabecera + cap1, e1, e2, cap2, e3
    expect(within(grid).getAllByText("Escena sin avance de trama")).toHaveLength(2); // e2, e3

    // Una sola celda tabulable; las flechas mueven el foco.
    const first = within(grid).getByRole("gridcell", { name: /«Venganza» en «Capítulo uno»/ });
    expect(first).toHaveAttribute("tabindex", "0");
    first.focus();
    await user.keyboard("{ArrowDown}");
    const e1 = within(grid).getByRole("gridcell", { name: /«Venganza» en «Canción del faro»: Planteamiento/ });
    expect(e1).toHaveFocus();
    expect(first).toHaveAttribute("tabindex", "-1");

    // Intensidad con un número; Espacio marca la trama en una celda vacía.
    await user.keyboard("4");
    expect(storyApi.upsertPlotCell).toHaveBeenLastCalledWith(
      expect.objectContaining({ nodeId: "e1", role: "setup", intensity: 4 }),
    );
    await user.keyboard("{ArrowDown}{ }");
    expect(storyApi.upsertPlotCell).toHaveBeenLastCalledWith(
      expect.objectContaining({ nodeId: "e2", role: "mention" }),
    );
    await waitFor(() => expect(within(grid).getAllByText("Escena sin avance de trama")).toHaveLength(1));

    // Intro abre el editor rápido: papel, resumen, intensidad y personajes.
    await user.keyboard("{Enter}");
    const editor = screen.getByRole("dialog", { name: "Editar «Venganza» en «Huida»" });
    await user.click(within(editor).getByRole("button", { name: "Giro" }));
    await user.type(within(editor).getByLabelText("Resumen"), "Huye con el mapa");
    await user.click(within(editor).getByRole("button", { name: "Intensidad 5" }));
    await user.click(within(editor).getByRole("button", { name: /Aria/ }));
    await user.click(within(editor).getByRole("button", { name: "Guardar" }));
    expect(storyApi.upsertPlotCell).toHaveBeenLastCalledWith({
      lineId: "t1",
      nodeId: "e2",
      role: "twist",
      summary: "Huye con el mapa",
      intensity: 5,
      characterIds: ["aria"],
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(await within(grid).findByText("Huye con el mapa")).toBeInTheDocument();
    expect(within(grid).getByRole("gridcell", { name: /en «Huida»: Giro, intensidad 5/ })).toHaveFocus();

    // Alertas de coherencia: falta resolución y una escena sin trama; llevan a la celda.
    await open("Alertas (2)");
    const panel = screen.getByRole("complementary", { name: "Alertas de coherencia" });
    expect(within(panel).getByText(/«Venganza» no tiene resolución/)).toBeInTheDocument();
    await user.click(within(panel).getByText("«Regreso» no hace avanzar ninguna trama."));
    expect(within(grid).getByRole("rowheader", { name: /Regreso/ })).toHaveFocus();

    // La cabecera de la columna abre la ficha de la trama.
    await user.click(within(grid).getByRole("button", { name: "Trama Venganza" }));
    expect(screen.getByRole("complementary", { name: "Detalle de la trama" })).toBeInTheDocument();
  });

  it("Plot Grid: Alt+flechas reordena escenas dentro de su capítulo", async () => {
    const line: PlotLine = {
      id: "t1",
      title: "Venganza",
      color: null,
      order: 0,
      category: "main",
      description: "",
      targetResolution: "",
      resolutionNodeId: null,
      maxGapScenes: null,
    };
    const { open, user, storyApi, binder } = await setup({ plotLines: [line] });
    await open("Plot Grid");
    const grid = screen.getByRole("grid", { name: "Plot Grid" });
    within(grid)
      .getByRole("gridcell", { name: /en «Huida»/ })
      .focus();
    await user.keyboard("{Alt>}{ArrowUp}{/Alt}");
    expect(storyApi.reorderPlotRows).toHaveBeenCalledWith(["cap1", "e2", "e1", "cap2", "e3"]);
    await waitFor(() => expect(binder.getState().index.childrenOf.cap1).toEqual(["e2", "e1"]));
    const titles = within(grid)
      .getAllByRole("rowheader")
      .map((th) => th.getAttribute("data-pos")!.split("|")[0]);
    expect(titles).toEqual(["cap1", "e2", "e1", "cap2", "e3"]);
    // La primera escena del capítulo no puede subir más (no cambia de capítulo).
    expect(within(grid).getByRole("button", { name: "Subir «Huida»" })).toBeDisabled();
  });

  it("Escaleta: aplicar plantilla, editar Goal/Conflict/Outcome y vincular escenas", async () => {
    const { open, user, storyApi } = await setup();
    await open("Escaleta");
    await user.selectOptions(screen.getByRole("combobox", { name: "Plantilla" }), "save_the_cat");
    await open("Aplicar");
    expect(storyApi.applyEscaletaTemplate).toHaveBeenCalledWith("save_the_cat");
    const act1 = await screen.findByRole("region", { name: "Acto I" });
    // 25 % fijado + el resto (75 %) para el acto sin fijar.
    expect(within(act1).getByText(/0\s?% – 25\s?% de la novela/)).toBeInTheDocument();
    expect(act1).toHaveTextContent(/Estimadas\s*5\.?000/);

    const catalyst = screen.getByRole("article", { name: "Catalizador" });
    await user.click(within(catalyst).getByRole("button", { name: "Editar Catalizador" }));
    await user.type(within(catalyst).getByLabelText("Objetivo"), "Salir del puerto");
    await user.type(within(catalyst).getByLabelText("Conflicto"), "La tormenta");
    await user.selectOptions(within(catalyst).getByRole("combobox", { name: "Punto de vista" }), "aria");
    await user.selectOptions(within(catalyst).getByRole("combobox", { name: "Ubicación" }), "puerto");
    await waitFor(() =>
      expect(storyApi.updateEscaletaItem).toHaveBeenLastCalledWith(
        expect.objectContaining({
          kind: "beat",
          id: "b2",
          goal: "Salir del puerto",
          conflict: "La tormenta",
          povCharacterId: "aria",
          locationId: "puerto",
        }),
      ),
    );

    await user.selectOptions(within(catalyst).getByRole("combobox", { name: /Vincular escena/ }), "e2");
    expect(storyApi.linkBeatScene).toHaveBeenCalledWith("b2", "e2", true);
    expect(await within(catalyst).findByRole("button", { name: "Desvincular Huida" })).toBeInTheDocument();
    // Lo tecleado no se pierde al recargar la estructura.
    expect(within(catalyst).getByLabelText("Objetivo")).toHaveValue("Salir del puerto");
  });

  it("Escaleta: crea una escena desde un beat y salta a su fila del Plot Grid", async () => {
    const line: PlotLine = {
      id: "t1",
      title: "Viaje",
      color: "#22b8d6",
      order: 0,
      category: "main",
      description: "",
      targetResolution: "",
      resolutionNodeId: null,
      maxGapScenes: null,
    };
    const { open, user, storyApi, binder, story } = await setup({
      escaleta: templateEscaleta("three_act"),
      plotLines: [line],
    });
    await open("Escaleta");
    const opening = screen.getByRole("article", { name: "Imagen inicial" });
    await user.click(within(opening).getByRole("button", { name: /Crear escena desde el beat/ }));
    expect(storyApi.createSceneFromBeat).toHaveBeenCalledWith("b1", null);
    await waitFor(() => expect(binder.getState().index.nodes.escena1?.title).toBe("Imagen inicial"));

    await user.click(await within(opening).findByRole("button", { name: "Ver Imagen inicial en el Plot Grid" }));
    expect(story.getState().section).toBe("plotgrid");
    const grid = screen.getByRole("grid", { name: "Plot Grid" });
    const row = within(grid).getByRole("rowheader", { name: /Imagen inicial/ });
    expect(row.closest("tr")).toHaveAttribute("data-flash", "true");
    await waitFor(() => expect(row).toHaveFocus());

    // Y de vuelta: la etiqueta del beat en la fila abre la escaleta con el beat resaltado.
    await user.click(within(row).getByRole("button", { name: "Ver el beat «Opening Image» en la escaleta" }));
    expect(story.getState().section).toBe("escaleta");
    expect(screen.getByRole("article", { name: "Imagen inicial" })).toHaveAttribute("data-highlighted", "true");
  });

  it("Escaleta: marca las escenas borradas o en la papelera y permite limpiarlas", async () => {
    const escaleta = mapBeats(templateEscaleta("three_act"), (b) =>
      b.id === "b1" ? { ...b, linkedNodeIds: ["e1", "fantasma", "old"] } : b,
    );
    const { open, user, storyApi } = await setup({ escaleta });
    await open("Escaleta");
    const opening = screen.getByRole("article", { name: "Imagen inicial" });
    const chips = within(opening).getByRole("list", { name: "Escenas de Imagen inicial" });
    expect(within(chips).getByText("Escena eliminada")).toBeInTheDocument();
    expect(within(chips).getByText("En la papelera")).toBeInTheDocument();
    expect(within(chips).getByRole("button", { name: "Desvincular Canción del faro" })).toBeInTheDocument();

    const warning = screen.getByRole("status", { name: "Referencias huérfanas" });
    expect(warning).toHaveTextContent("2 referencias apuntan");
    await user.click(within(warning).getByRole("button", { name: /Limpiar huérfanas/ }));
    expect(storyApi.cleanEscaletaOrphans).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole("status", { name: "Referencias huérfanas" })).not.toBeInTheDocument(),
    );
    expect(within(opening).getAllByRole("listitem")).toHaveLength(1);
  });

  it("el selector de vistas marca la sección activa", async () => {
    const { story } = await setup();
    act(() => story.getState().setSection("world"));
    expect(screen.getByRole("button", { name: "Mundo" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Editor" })).not.toHaveAttribute("aria-current");
  });
});
