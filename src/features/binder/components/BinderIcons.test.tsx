import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { BinderNodeMeta, NodeIcon, SheetType, StoryBible } from "../../../types/backend";
import { emptyCharacter } from "../../story/storyModel";
import { createStoryStore, StoryStoreContext, type StoryApi } from "../../story/storyStore";
import type { BinderApi } from "../binderApi";
import { BinderStoreContext, createBinderStore } from "../binderStore";
import { mutation, node, root, sampleNodes, snapshot } from "../testing/fixtures";
import { BinderTree } from "./BinderTree";
import { IconDialog } from "./IconDialog";

async function setup() {
  let nodes: BinderNodeMeta[] = [
    ...sampleNodes(),
    node("rivas", "characters", 1, "folder", { title: "Familia Rivas" }),
    node("oria", "rivas", 0, "character", { title: "Oria", labelId: "l1" }),
    node("armador", "characters", 2, "character", { title: "El armador" }),
    root("world", "world", 3),
    node("faro", "world", 0, "location", { title: "El faro" }),
  ];
  const story = {
    characters: [
      { ...emptyCharacter("oria"), role: "antagonist", aliases: ["La Sombra"] },
      { ...emptyCharacter("armador"), role: "antagonist" },
    ],
    world: [],
    relations: [],
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {} },
  } as unknown as StoryBible;
  const api = {
    getBinder: vi.fn(async () => snapshot(nodes)),
    resolveCollection: vi.fn().mockResolvedValue([]),
    upsertCollection: vi.fn(async () => mutation(snapshot(nodes), ["c1"])),
    updateMetadata: vi.fn(async (ids: string[], patch: { icon?: NodeIcon | null }) => {
      nodes = nodes.map((n) => (ids.includes(n.id) ? { ...n, icon: patch.icon } : n));
      return mutation(snapshot(nodes), ids);
    }),
  };
  const storyApi = {
    load: vi.fn(async () => story),
    setTypeIcon: vi.fn(async (_type: SheetType, icon: NodeIcon | null) => ({
      ...story,
      typeIcons: { characters: icon ? { antagonist: icon } : {}, world: {} },
    })),
  };
  const binder = createBinderStore(api as unknown as BinderApi);
  const st = createStoryStore(storyApi as unknown as StoryApi, { delayMs: 0 });
  await binder.getState().load();
  await st.getState().load();
  render(
    <BinderStoreContext.Provider value={binder}>
      <StoryStoreContext.Provider value={st}>
        <BinderTree />
        <IconDialog />
      </StoryStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  return { api, storyApi, binder, user: userEvent.setup() };
}

const iconOf = (name: string) =>
  screen.getByRole("treeitem", { name: new RegExp(name) }).querySelector("[data-icon]")?.getAttribute("data-icon");
const titles = () => screen.getAllByRole("treeitem").map((r) => r.getAttribute("data-node-id"));

it("cada ficha lleva el icono de su rol o categoría", async () => {
  const { binder } = await setup();
  for (const id of ["oria", "aria", "faro"]) binder.getState().reveal(id);
  await waitFor(() => expect(iconOf("Oria")).toBe("swords"));
  expect(iconOf("Aria")).toBe("user");
  expect(iconOf("El faro")).toBe("map-pin");
});

it("filtra por rol y conserva las carpetas que contienen resultados", async () => {
  const { user } = await setup();
  await user.click(screen.getByRole("button", { name: "Filtros" }));
  await user.click(screen.getByRole("button", { name: "Antagonista: 2" }));
  expect(titles()).toEqual(["characters", "rivas", "oria", "armador"]);
  // Dos tipos se suman…
  await user.click(screen.getByRole("button", { name: "Lugar: 1" }));
  expect(titles()).toEqual(["characters", "rivas", "oria", "armador", "world", "faro"]);
  // …y la etiqueta se cruza con ellos.
  await user.selectOptions(screen.getByLabelText("Filtrar por etiqueta"), "l1");
  expect(titles()).toEqual(["characters", "rivas", "oria"]);
  await user.click(screen.getByRole("button", { name: "Quitar filtros" }));
  expect(titles()).toContain("manuscript");
});

it("guarda los filtros como colección inteligente", async () => {
  const { user, api } = await setup();
  await user.click(screen.getByRole("button", { name: "Filtros" }));
  await user.click(screen.getByRole("button", { name: "Antagonista: 2" }));
  await user.selectOptions(screen.getByLabelText("Filtrar por etiqueta"), "l1");
  await user.click(screen.getByRole("button", { name: "Guardar como colección" }));
  await user.type(screen.getByLabelText("Nombre de la colección inteligente"), "Malos{Enter}");
  expect(api.upsertCollection).toHaveBeenCalledWith({
    name: "Malos",
    definition: {
      type: "smart",
      matchMode: "all",
      conditions: [
        { negate: false, rule: { field: "sheetType", value: [{ type: "character", value: "antagonist" }] } },
        { negate: false, rule: { field: "label", value: "l1" } },
      ],
    },
  });
});

it("cambia el icono de una sola ficha y lo devuelve al de su rol", async () => {
  const { user, api, binder } = await setup();
  binder.getState().reveal("oria");
  await user.click(await screen.findByRole("button", { name: "Cambiar icono" }));
  const dialog = screen.getByRole("dialog");
  await user.type(within(dialog).getByLabelText("Buscar icono"), "ancla");
  await user.click(within(dialog).getByRole("button", { name: "Ancla" }));
  await user.click(within(dialog).getByRole("button", { name: "Azul" }));
  await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
  expect(api.updateMetadata).toHaveBeenCalledWith(["oria"], { icon: { name: "anchor", tone: "info" } });
  await waitFor(() => expect(iconOf("Oria")).toBe("anchor"));
  expect(iconOf("El armador")).toBe("swords");

  await user.click(screen.getByRole("button", { name: "Cambiar icono" }));
  await user.click(screen.getByRole("button", { name: "Usar el de su tipo" }));
  await waitFor(() => expect(iconOf("Oria")).toBe("swords"));
});

it("cambia el icono de todo un rol", async () => {
  const { user, storyApi, binder } = await setup();
  binder.getState().reveal("oria");
  await user.click(await screen.findByRole("button", { name: "Cambiar icono" }));
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Todos: Antagonista" }));
  await user.click(within(dialog).getByRole("button", { name: "Calavera" }));
  await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
  expect(storyApi.setTypeIcon).toHaveBeenCalledWith(
    { type: "character", value: "antagonist" },
    { name: "skull", tone: "danger" },
  );
  await waitFor(() => expect(iconOf("El armador")).toBe("skull"));
  expect(iconOf("Oria")).toBe("skull");
});

it("el filtro por título también encuentra los alias", async () => {
  const { user } = await setup();
  await user.type(screen.getByLabelText("Buscar en el binder"), "sombra");
  expect(titles()).toEqual(["characters", "rivas", "oria"]);
});

it("el icono de las carpetas también se puede cambiar, sin alcance de tipo", async () => {
  const { user, binder } = await setup();
  binder.getState().reveal("rivas");
  await user.click(await screen.findByRole("button", { name: "Cambiar icono" }));
  expect(screen.queryByRole("button", { name: /^Todos:/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Corona" }));
  await user.click(screen.getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(iconOf("Familia Rivas")).toBe("crown"));
});
