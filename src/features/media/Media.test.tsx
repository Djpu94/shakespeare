import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import type { BinderNodeMeta, CharacterSheet, ImageNotes, NodeIcon, SheetMedia, StoryBible, WorldEntry } from "../../types/backend";
import type { BinderApi } from "../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../binder/binderStore";
import { BinderTree } from "../binder/components/BinderTree";
import { IconDialog } from "../binder/components/IconDialog";
import { mutation, node, root, sampleNodes, snapshot } from "../binder/testing/fixtures";
import { StoryWorkspace } from "../story/components/StoryWorkspace";
import { emptyCharacter, emptyWorldEntry } from "../story/storyModel";
import { createStoryStore, StoryStoreContext, type StoryApi } from "../story/storyStore";

const A = `${"a".repeat(64)}.jpg`;
const B = `${"b".repeat(64)}.jpg`;
const info = { width: 800, height: 400, bytes: 2_000_000, caption: "", credit: "", alt: "" };

async function setup(media: Partial<SheetMedia> = {}, worldMedia: Partial<SheetMedia> = {}, images = [A, B]) {
  let nodes: BinderNodeMeta[] = [
    ...sampleNodes(),
    root("world", "world", 3),
    node("faro", "world", 0, "location", { title: "El faro" }),
  ];
  const empty = { images: [], portrait: null, pins: [] };
  let story = {
    characters: [{ ...emptyCharacter("aria"), media: { ...empty, ...media } }],
    world: [{ ...emptyWorldEntry("faro"), media: { ...empty, ...worldMedia } }],
    relations: [],
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {} },
    media: Object.fromEntries(images.map((i) => [i, info])),
    plotLines: [],
    plotCells: [],
  } as unknown as StoryBible;
  const copy = () => structuredClone(story);
  const binderApi = {
    getBinder: vi.fn(async () => snapshot(nodes)),
    updateMetadata: vi.fn(async (ids: string[], patch: { icon?: NodeIcon | null }) => {
      nodes = nodes.map((n) => (ids.includes(n.id) ? { ...n, icon: patch.icon } : n));
      return mutation(snapshot(nodes), ids);
    }),
  };
  const storyApi = {
    load: vi.fn(async () => copy()),
    saveCharacter: vi.fn(async (sheet: CharacterSheet) => {
      story = { ...story, characters: [sheet] };
      return copy();
    }),
    saveWorldEntry: vi.fn(async (entry: WorldEntry) => {
      story = { ...story, world: [entry] };
      return copy();
    }),
    pickImages: vi.fn(async () => ["C:/fotos/b.jpg", "C:/fotos/nota.txt"]),
    importImages: vi.fn(async () => {
      story = { ...story, media: { ...story.media, [B]: info } };
      return { story: copy(), assets: [B], failed: [{ fileName: "nota.txt", message: "solo se admiten imágenes" }] };
    }),
    updateImageNotes: vi.fn(async (asset: string, notes: ImageNotes) => {
      story = { ...story, media: { ...story.media, [asset]: { ...info, ...notes } } };
      return copy();
    }),
    removeUnusedImages: vi.fn(async () => {
      story = { ...story, media: { [A]: info } };
      return copy();
    }),
  };
  const binder = createBinderStore(binderApi as unknown as BinderApi);
  const st = createStoryStore(storyApi as unknown as StoryApi, { delayMs: 0 });
  await binder.getState().load();
  await st.getState().load();
  st.getState().setSection("characters");
  render(
    <BinderStoreContext.Provider value={binder}>
      <StoryStoreContext.Provider value={st}>
        <BinderTree />
        <StoryWorkspace />
        <IconDialog />
      </StoryStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  return { binder, st, binderApi, storyApi, user: userEvent.setup() };
}

const card = () => screen.getByRole("region", { name: "Imágenes" });
const lastMedia = (fn: { mock: { lastCall?: unknown[] } }) => (fn.mock.lastCall![0] as CharacterSheet).media;

it("importa una imagen, la añade a la ficha y avisa de las que no valen", async () => {
  const { user, storyApi } = await setup({}, {}, [A]);
  await user.click(within(card()).getByRole("button", { name: "Añadir imagen" }));
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Subir del ordenador" }));
  expect(await within(dialog).findByRole("alert")).toHaveTextContent("nota.txt: solo se admiten imágenes");
  await waitFor(() => expect(lastMedia(storyApi.saveCharacter).images).toEqual([B]));
});

it("reutiliza una imagen que ya está en el proyecto", async () => {
  const { user, storyApi } = await setup({ images: [A] });
  await user.click(within(card()).getByRole("button", { name: "Añadir imagen" }));
  // Las que ya tiene la ficha no se ofrecen.
  const options = within(screen.getByRole("group", { name: "Imágenes del proyecto" })).getAllByRole("button");
  expect(options).toHaveLength(1);
  await user.click(options[0]!);
  await waitFor(() => expect(lastMedia(storyApi.saveCharacter).images).toEqual([A, B]));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

it("cambia la principal y, al quitar una imagen, se lleva su encuadre y sus puntos", async () => {
  const { user, storyApi } = await setup({
    images: [A, B],
    portrait: { asset: B, x: 500, y: 500, zoom: 200 },
    pins: [{ asset: B, x: 1, y: 1, label: "Cicatriz", nodeId: null }],
  });
  await user.click(within(card()).getByRole("button", { name: "Imagen 2 de 2" }));
  await user.click(within(card()).getByRole("button", { name: "Hacer principal" }));
  await waitFor(() => expect(lastMedia(storyApi.saveCharacter).images).toEqual([B, A]));
  await user.click(within(card()).getByRole("button", { name: "Quitar de la ficha" }));
  await waitFor(() => expect(lastMedia(storyApi.saveCharacter)).toEqual({ images: [A], portrait: null, pins: [] }));
});

it("encuadra el retrato", async () => {
  const { user, storyApi } = await setup({ images: [A] });
  await user.click(within(card()).getByRole("button", { name: "Encuadrar retrato" }));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Aumento"), { target: { value: "250" } });
  fireEvent.change(within(dialog).getByLabelText("Vertical"), { target: { value: "100" } });
  await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
  await waitFor(() => expect(lastMedia(storyApi.saveCharacter).portrait).toEqual({ asset: A, x: 500, y: 100, zoom: 250 }));
});

it("un punto se nombra, se mueve con el teclado y abre otra ficha", async () => {
  const { user, storyApi, st } = await setup({}, { images: [A] });
  st.getState().setSection("world");
  await user.click(await screen.findByRole("button", { name: "Añadir punto" }));
  await user.type(screen.getByLabelText("Nombre del punto"), "Muelle");
  await user.selectOptions(screen.getByLabelText("Ficha del punto"), "aria");
  screen.getByRole("button", { name: "Punto 1: Muelle" }).focus();
  await user.keyboard("{ArrowRight}");
  await st.getState().flush();
  expect(lastMedia(storyApi.saveWorldEntry).pins).toEqual([{ asset: A, x: 510, y: 500, label: "Muelle", nodeId: "aria" }]);
  await user.click(screen.getByRole("button", { name: "Abrir Aria" }));
  expect(await screen.findByRole("article", { name: "Ficha de personaje" })).toBeInTheDocument();
});

it("guarda el pie de foto al salir del campo", async () => {
  const { user, storyApi } = await setup({ images: [A] });
  await user.type(within(card()).getByLabelText("Pie de foto"), "En el muelle");
  await user.tab();
  await waitFor(() =>
    expect(storyApi.updateImageNotes).toHaveBeenCalledWith(A, { caption: "En el muelle", credit: "", alt: "" }),
  );
});

it("borra las imágenes sin usar solo tras confirmarlo", async () => {
  const { user, storyApi } = await setup({ images: [A] });
  await user.click(within(card()).getByRole("button", { name: "Añadir imagen" }));
  await user.click(screen.getByRole("button", { name: /1 sin usar/ }));
  expect(storyApi.removeUnusedImages).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Eliminar del proyecto" }));
  await waitFor(() => expect(storyApi.removeUnusedImages).toHaveBeenCalled());
  expect(await screen.findByText(/Aún no hay más imágenes/)).toBeInTheDocument();
});

it("usa una imagen como icono", async () => {
  const { user, binder, binderApi } = await setup();
  binder.getState().reveal("aria");
  await user.click(await screen.findByRole("button", { name: "Cambiar icono" }));
  const dialog = screen.getByRole("dialog");
  await user.click(within(dialog).getByRole("button", { name: "Imagen" }));
  await user.click(within(within(dialog).getByRole("group", { name: "Imágenes del proyecto" })).getAllByRole("button")[1]!);
  await user.click(within(dialog).getByRole("button", { name: "Guardar" }));
  expect(binderApi.updateMetadata).toHaveBeenCalledWith(["aria"], { icon: expect.objectContaining({ image: B }) });
  await waitFor(() =>
    expect(screen.getByRole("treeitem", { name: /Aria/ }).querySelector(`[data-icon-image="${B}"]`)).not.toBeNull(),
  );
});
