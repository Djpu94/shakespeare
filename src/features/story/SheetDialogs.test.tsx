import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";

import type {
  BinderNodeMeta,
  BookSheets,
  CharacterSheet,
  FieldDef,
  SheetTemplate,
  SheetTemplates,
  SheetType,
  StoryBible,
} from "../../types/backend";
import type { BinderApi } from "../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../binder/binderStore";
import { node, root, sampleNodes, snapshot } from "../binder/testing/fixtures";
import { useProjectStore } from "../project/projectStore";
import { CharactersView } from "./components/CharactersView";
import { CopySheetsDialog } from "./components/CopySheetsDialog";
import { TemplateDialog } from "./components/TemplateDialog";
import { emptyCharacter } from "./storyModel";
import { createStoryStore, StoryStoreContext, type StoryApi } from "./storyStore";

const BOOK: BookSheets = {
  path: "C:/libros/Uno.skakespeare",
  title: "Libro uno",
  sheets: [
    {
      nodeId: "o1",
      title: "Oria",
      synopsis: "Capitana del puerto",
      sheetType: { type: "character", value: "antagonist" },
      alreadyHere: true,
      customFields: true,
    },
    {
      nodeId: "f1",
      title: "El faro",
      synopsis: "",
      sheetType: { type: "world", value: "place" },
      alreadyHere: false,
      customFields: false,
    },
  ],
};

async function setup(templates: Partial<SheetTemplates> = {}, sheet: Partial<CharacterSheet> = {}) {
  let nodes: BinderNodeMeta[] = [
    ...sampleNodes(),
    node("oria", "characters", 1, "character", { title: "Oria" }),
    node("armador", "characters", 2, "character", { title: "El armador" }),
    root("world", "world", 3),
  ];
  let story = {
    characters: [
      { ...emptyCharacter("oria"), role: "antagonist", ...sheet },
      { ...emptyCharacter("armador"), role: "antagonist" },
    ],
    world: [],
    relations: [],
    media: {},
    plotLines: [],
    plotCells: [],
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {}, ...templates },
  } as unknown as StoryBible;
  const storyApi = {
    load: vi.fn(async () => story),
    getMentions: vi.fn(async () => []),
    saveCharacter: vi.fn(async (next: CharacterSheet) => {
      story = { ...story, characters: story.characters.map((c) => (c.nodeId === next.nodeId ? next : c)) };
      return story;
    }),
    saveSheetTemplate: vi.fn(async (_type: SheetType, template: SheetTemplate | null, fields: FieldDef[]) => {
      story = { ...story, templates: { fields, characters: template ? { antagonist: template } : {}, world: {} } };
      return story;
    }),
    pickBook: vi.fn(async () => BOOK.path as string | null),
    listBookSheets: vi.fn(async () => BOOK),
    copyBookSheets: vi.fn(async (_path: string, _ids: string[], _withTemplates: boolean) => {
      nodes = [...nodes, node("faro2", "world", 0, "location", { title: "El faro" })];
      return { story, binder: snapshot(nodes), createdIds: ["faro2"], missingImages: 0 };
    }),
  };
  const binder = createBinderStore({
    getBinder: vi.fn(async () => snapshot(nodes)),
    resolveCollection: vi.fn().mockResolvedValue([]),
  } as unknown as BinderApi);
  const st = createStoryStore(storyApi as unknown as StoryApi, {
    delayMs: 0,
    onBinder: (s) => binder.getState().adoptSnapshot(s),
  });
  await binder.getState().load();
  await st.getState().load();
  st.getState().selectCharacter("oria");
  render(
    <BinderStoreContext.Provider value={binder}>
      <StoryStoreContext.Provider value={st}>
        <CharactersView />
        <TemplateDialog />
        <CopySheetsDialog />
      </StoryStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  return { storyApi, st, binder, user: userEvent.setup() };
}

afterEach(() => useProjectStore.setState({ recents: [], project: null }));

const row = (name: string) => screen.getByRole("listitem", { name });

it("añade un campo propio a un rol y aparece en su ficha", async () => {
  const { user, storyApi } = await setup();
  await user.click(screen.getByRole("button", { name: "Editar campos" }));
  const dialog = screen.getByRole("dialog", { name: "Campos de «Antagonista»" });
  expect(dialog).toHaveTextContent("Afecta a 2 fichas");
  // Ya hay cinco a la vista: antes hay que retirar una.
  await user.click(within(row("Ventaja")).getByRole("button", { name: "Quitar Ventaja" }));
  await user.click(within(dialog).getByRole("button", { name: "Nuevo campo" }));
  expect(within(dialog).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();
  const added = row("Campo sin nombre");
  expect(within(added).getByLabelText("Nombre")).toHaveFocus();
  await user.keyboard("Bando");
  await user.selectOptions(within(added).getByLabelText("Tipo"), "option");
  await user.type(within(added).getByLabelText(/Opciones/), "Norte, Sur");
  await user.selectOptions(within(added).getByLabelText("Se muestra"), "always");
  await user.click(within(dialog).getByRole("button", { name: "Guardar cambios" }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  const [type, template, fields] = storyApi.saveSheetTemplate.mock.calls[0]!;
  expect(type).toEqual({ type: "character", value: "antagonist" });
  expect(template!.always).toEqual(["goal", "reason", "line", "voice", fields[0]!.id]);
  expect(fields).toEqual([expect.objectContaining({ label: "Bando", kind: "option", options: ["Norte", "Sur"] })]);
  const sheet = screen.getByRole("article", { name: "Ficha de personaje" });
  await user.selectOptions(within(sheet).getByLabelText("Bando"), "Sur");
  await waitFor(() =>
    expect(storyApi.saveCharacter).toHaveBeenLastCalledWith(
      expect.objectContaining({ fields: { [fields[0]!.id]: "Sur" } }),
    ),
  );
});

it("quitar un campo aparta lo escrito, y se puede volver a los de serie", async () => {
  const { user, storyApi } = await setup({}, { fields: { edge: "El reglamento" } });
  await user.click(screen.getByRole("button", { name: "Editar campos" }));
  await user.click(screen.getByRole("button", { name: "Quitar Ventaja" }));
  await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
  expect(await screen.findByText("1 campo guardado que este rol no usa")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Editar campos" }));
  await user.click(screen.getByRole("button", { name: "Volver a los de serie" }));
  await waitFor(() => expect(storyApi.saveSheetTemplate).toHaveBeenLastCalledWith(expect.anything(), null, []));
  await waitFor(() => expect(screen.queryByText(/campo guardado/)).not.toBeInTheDocument());
});

it("un fallo al guardar no pierde lo que se estaba editando", async () => {
  const { user, storyApi } = await setup();
  storyApi.saveSheetTemplate.mockRejectedValueOnce({ kind: "io", message: "disco lleno" });
  await user.click(screen.getByRole("button", { name: "Editar campos" }));
  await user.click(screen.getByRole("button", { name: "Quitar Ventaja" }));
  await user.click(screen.getByRole("button", { name: "Guardar cambios" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("disco lleno");
  expect(screen.queryByRole("button", { name: "Quitar Ventaja" })).not.toBeInTheDocument();
});

it("copia de otro libro las fichas elegidas y abre la primera", async () => {
  useProjectStore.setState({
    recents: [{ path: BOOK.path, title: "Libro uno", kind: "novel", openedAt: 1 }],
  });
  const { user, storyApi, st, binder } = await setup();
  await user.click(screen.getByRole("button", { name: "Copiar de otro libro" }));
  await user.click(await screen.findByRole("button", { name: /Libro uno/ }));
  const oria = await screen.findByRole("checkbox", { name: /Oria/ });
  expect(oria.closest("label")).toHaveTextContent("Ya hay una ficha con este nombre");
  await user.click(screen.getByRole("button", { name: "Marcar las que faltan" }));
  expect(oria).not.toBeChecked();
  // Los campos cambiados son de los antagonistas: solo se ofrecen al elegir una.
  expect(screen.queryByRole("checkbox", { name: /campos de/ })).not.toBeInTheDocument();
  await user.click(oria);
  await user.click(screen.getByRole("checkbox", { name: /campos de Antagonista/ }));
  await user.click(oria);
  await user.click(screen.getByRole("button", { name: "Copiar 1 ficha" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(storyApi.copyBookSheets).toHaveBeenCalledWith(BOOK.path, ["f1"], false);
  expect(binder.getState().index.nodes.faro2).toBeDefined();
  expect(st.getState()).toMatchObject({ section: "world", selectedWorldId: "faro2" });
});

it("explica por qué un libro no sirve y deja elegir otro", async () => {
  const { user, storyApi } = await setup();
  storyApi.listBookSheets.mockRejectedValueOnce({ kind: "invalidSource", message: "usa un formato anterior" });
  await user.click(screen.getByRole("button", { name: "Copiar de otro libro" }));
  await user.click(screen.getByRole("button", { name: "Buscar en el ordenador…" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("usa un formato anterior");
  await user.click(screen.getByRole("button", { name: "Buscar en el ordenador…" }));
  expect(await screen.findByRole("checkbox", { name: /El faro/ })).toBeInTheDocument();
});
