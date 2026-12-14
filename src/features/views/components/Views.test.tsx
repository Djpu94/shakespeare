import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { BinderNodeMeta, DocumentContent, MetadataPatch } from "../../../types/backend";
import type { BinderApi } from "../../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../../binder/binderStore";
import { mutation, sampleNodes, snapshot } from "../../binder/testing/fixtures";
import { AutosaveRegistry } from "../../editor/autosave";
import { SplitEditor } from "../../editor/components/SplitEditor";
import type { DocumentApi } from "../../editor/documentApi";
import { EditorServicesContext } from "../../editor/editorContext";
import { createEditorStore, EditorStoreContext, type EditorStore } from "../../editor/editorStore";
import { useEditorWorkspace } from "../../editor/useEditorWorkspace";
import { ViewSwitcher } from "../../shell/ViewSwitcher";

const WORDS = { e1: 300, e2: 120, cap1: 10 };

/** Binder falso que aplica metadatos y movimientos como el backend. */
function fakeBinderApi() {
  let nodes: BinderNodeMeta[] = sampleNodes().map((n) =>
    n.id === "e1" ? { ...n, synopsis: "La luz del faro" } : n.id === "e2" ? { ...n, statusId: "s1" } : n,
  );
  const result = (affected: string[] = []) => mutation(snapshot(nodes, WORDS), affected);
  const api = {
    getBinder: vi.fn(async () => snapshot(nodes, WORDS)),
    resolveCollection: vi.fn().mockResolvedValue([]),
    updateMetadata: vi.fn(async (ids: string[], patch: MetadataPatch) => {
      nodes = nodes.map((n) => {
        if (!ids.includes(n.id)) return n;
        const next = { ...n };
        if (patch.synopsis !== undefined) next.synopsis = patch.synopsis;
        if (patch.targetWords !== undefined) next.targetWords = patch.targetWords;
        if (patch.statusId !== undefined) next.statusId = patch.statusId;
        if (patch.labelId !== undefined) next.labelId = patch.labelId;
        return next;
      });
      return result();
    }),
    moveNodes: vi.fn(async (ids: string[], parentId: string | null, position: number) => {
      const siblings = nodes.filter((n) => n.parentId === parentId).sort((a, b) => a.order - b.order);
      const before = siblings.slice(0, position).filter((n) => !ids.includes(n.id)).length;
      const order = siblings.filter((n) => !ids.includes(n.id)).map((n) => n.id);
      order.splice(before, 0, ...ids);
      nodes = nodes.map((n) => (order.includes(n.id) ? { ...n, parentId, order: order.indexOf(n.id) } : n));
      return result(ids);
    }),
  } as unknown as Mocked<BinderApi>;
  return api;
}

function Workspace({ binder, ui, registry }: { binder: ReturnType<typeof createBinderStore>; ui: EditorStore; registry: AutosaveRegistry }) {
  useEditorWorkspace(binder, ui, registry);
  return (
    <>
      <ViewSwitcher />
      <SplitEditor />
    </>
  );
}

async function setup() {
  const docs: Mocked<DocumentApi> = {
    getDocument: vi.fn(async (nodeId: string): Promise<DocumentContent> => ({ nodeId, body: `Texto de ${nodeId}`, wordCount: 3 })),
    saveDocument: vi.fn(),
  };
  const api = fakeBinderApi();
  const binder = createBinderStore(api);
  const ui = createEditorStore();
  const registry = new AutosaveRegistry();
  await binder.getState().load();
  render(
    <BinderStoreContext.Provider value={binder}>
      <EditorStoreContext.Provider value={ui}>
        <EditorServicesContext.Provider value={{ api: docs, registry }}>
          <Workspace binder={binder} ui={ui} registry={registry} />
        </EditorServicesContext.Provider>
      </EditorStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  const select = (id: string) => act(() => binder.getState().select(id, "replace", [id]));
  return { api, binder, ui, select, user: userEvent.setup() };
}

const pane = () => screen.getByRole("region", { name: "Panel principal" });

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

describe("Corkboard", () => {
  async function openCorkboard() {
    const ctx = await setup();
    ctx.select("cap1");
    await ctx.user.click(screen.getByRole("button", { name: "Corkboard" }));
    return ctx;
  }

  it("muestra una tarjeta por hijo con sinopsis, estado y palabras", async () => {
    const { ui } = await openCorkboard();
    const cards = within(pane()).getAllByRole("listitem");
    expect(cards.map((c) => c.getAttribute("aria-label"))).toEqual(["Canción del faro", "Huida"]);
    expect(within(cards[0]!).getByRole("textbox", { name: "Sinopsis" })).toHaveValue("La luz del faro");
    expect(within(cards[0]!).getByText("300 palabras")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("Borrador")).toBeInTheDocument();
    expect(ui.getState().groupMode).toBe("corkboard");
  });

  it("editar la sinopsis en la tarjeta la guarda en el binder", async () => {
    const { api, binder, user } = await openCorkboard();
    const card = within(pane()).getByRole("listitem", { name: "Huida" });
    const synopsis = within(card).getByRole("textbox", { name: "Sinopsis" });
    await user.click(synopsis);
    await user.type(synopsis, "Escapan por el puerto");
    await user.tab();
    expect(api.updateMetadata).toHaveBeenCalledWith(["e2"], { synopsis: "Escapan por el puerto" });
    expect(binder.getState().index.nodes.e2!.synopsis).toBe("Escapan por el puerto");
  });

  it("Alt+flecha reordena en el binder sin cambiar la selección ni salir del Corkboard", async () => {
    const { api, binder, ui } = await openCorkboard();
    const first = within(pane()).getByRole("listitem", { name: "Canción del faro" });
    await act(async () => {
      fireEvent.keyDown(first, { key: "ArrowRight", altKey: true });
    });
    expect(api.moveNodes).toHaveBeenCalledWith(["e1"], "cap1", 2);
    expect(binder.getState().index.childrenOf.cap1).toEqual(["e2", "e1"]);
    expect(binder.getState().selectedIds).toEqual(["cap1"]);
    expect(ui.getState().groups.primary).toMatchObject({ mode: "corkboard", nodeIds: ["cap1", "e2", "e1"] });
    expect(within(pane()).getAllByRole("listitem").map((c) => c.getAttribute("aria-label"))).toEqual([
      "Huida",
      "Canción del faro",
    ]);
  });

  it("arrastrar una tarjeta delante de otra la mueve", async () => {
    const { api } = await openCorkboard();
    const [first, second] = within(pane()).getAllByRole("listitem");
    const dataTransfer = { setData: vi.fn(), getData: vi.fn(() => ""), effectAllowed: "", dropEffect: "" };
    await act(async () => {
      fireEvent.dragStart(second!, { dataTransfer });
      fireEvent.dragOver(first!, { dataTransfer, clientX: -10 });
      fireEvent.drop(first!, { dataTransfer, clientX: -10 });
    });
    expect(api.moveNodes).toHaveBeenCalledWith(["e2"], "cap1", 0);
  });

  it("doble clic en una escena la abre en Documento único dentro del grupo", async () => {
    const { ui, user } = await openCorkboard();
    await user.dblClick(within(within(pane()).getByRole("listitem", { name: "Huida" })).getByRole("heading"));
    expect(ui.getState().groups.primary?.mode).toBe("single");
    expect(ui.getState().panes.primary).toBe("e2");
    // Abrir una tarjeta no cambia el modo preferido para las siguientes carpetas.
    expect(ui.getState().groupMode).toBe("corkboard");
    expect(await within(pane()).findByText("Texto de e2")).toBeInTheDocument();
  });
});

describe("Outliner", () => {
  async function openOutliner() {
    const ctx = await setup();
    ctx.select("manuscript");
    await ctx.user.click(screen.getByRole("button", { name: "Outliner" }));
    return ctx;
  }

  const rowNames = () =>
    within(pane())
      .getAllByRole("row")
      .slice(1)
      .map((r) => within(r).getAllByRole("cell")[0]!.textContent?.replace("Renombrar", "").trim());

  it("muestra el esquema con palabras, objetivo y progreso", async () => {
    await openOutliner();
    expect(rowNames()).toEqual(["Capítulo uno", "Canción del faro", "Huida", "Capítulo dos"]);
    const cap1 = within(pane()).getAllByRole("row")[1]!;
    expect(within(cap1).getByText("430")).toBeInTheDocument(); // 10 propias + 300 + 120
  });

  it("fijar un objetivo actualiza el binder y la barra de progreso", async () => {
    const { api, binder, user } = await openOutliner();
    const input = within(pane()).getByRole("textbox", { name: "Objetivo de Canción del faro" });
    await user.type(input, "600{Enter}");
    expect(api.updateMetadata).toHaveBeenCalledWith(["e1"], { targetWords: 600 });
    expect(binder.getState().index.nodes.e1!.targetWords).toBe(600);
    expect(within(pane()).getByRole("progressbar", { name: "Progreso de Canción del faro" })).toHaveAttribute(
      "aria-valuenow",
      "50",
    );
  });

  it("cambia el estado desde la celda", async () => {
    const { api, user } = await openOutliner();
    await user.selectOptions(within(pane()).getByRole("combobox", { name: "Estado de Canción del faro" }), "s1");
    expect(api.updateMetadata).toHaveBeenCalledWith(["e1"], { statusId: "s1" });
  });

  it("ordenar por palabras aplana el árbol; otro clic invierte y el tercero vuelve al binder", async () => {
    const { user } = await openOutliner();
    const header = () => within(pane()).getByRole("columnheader", { name: /^Palabras$/ });
    await user.click(within(header()).getByRole("button"));
    expect(header()).toHaveAttribute("aria-sort", "ascending");
    expect(rowNames()).toEqual(["Capítulo dos", "Huida", "Canción del faro", "Capítulo uno"]);
    await user.click(within(header()).getByRole("button"));
    expect(rowNames()[0]).toBe("Capítulo uno");
    await user.click(within(header()).getByRole("button"));
    expect(header()).toHaveAttribute("aria-sort", "none");
    expect(rowNames()).toEqual(["Capítulo uno", "Canción del faro", "Huida", "Capítulo dos"]);
  });

  it("las columnas se eligen y se recuerdan", async () => {
    const { user } = await openOutliner();
    await user.click(within(pane()).getByText("Columnas"));
    await user.click(within(pane()).getByRole("checkbox", { name: "Sinopsis" }));
    expect(within(pane()).queryByRole("columnheader", { name: "Sinopsis" })).toBeNull();
    expect(JSON.parse(localStorage.getItem("skakespeare.outliner.columns")!)).not.toContain("synopsis");
  });

  it("plegar un capítulo oculta sus escenas", async () => {
    const { user } = await openOutliner();
    await user.click(within(pane()).getByRole("button", { name: "Plegar Capítulo uno" }));
    expect(rowNames()).toEqual(["Capítulo uno", "Capítulo dos"]);
  });
});
