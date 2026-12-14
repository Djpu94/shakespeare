import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { BinderApi } from "../binderApi";
import { BinderStoreContext, createBinderStore, type BinderStore } from "../binderStore";
import { mutation, sampleNodes, snapshot } from "../testing/fixtures";
import { BinderTree } from "./BinderTree";

function setup() {
  const api = {
    getBinder: vi.fn().mockResolvedValue(snapshot(sampleNodes(), { e1: 120, e2: 30 })),
    renameNode: vi.fn(),
    search: vi.fn().mockResolvedValue([]),
    resolveCollection: vi.fn().mockResolvedValue([]),
  } as unknown as Mocked<BinderApi>;
  const store: BinderStore = createBinderStore(api);
  render(
    <BinderStoreContext.Provider value={store}>
      <BinderTree />
    </BinderStoreContext.Provider>,
  );
  return { api, store, user: userEvent.setup() };
}

const row = (name: RegExp | string) => screen.getByRole("treeitem", { name });

describe("<BinderTree />", () => {
  beforeEach(() => vi.clearAllMocks());

  it("muestra el árbol con el Manuscrito desplegado y totales de palabras", async () => {
    setup();
    expect(await screen.findByRole("tree", { name: "Binder" })).toBeInTheDocument();
    expect(row(/Capítulo uno/)).toHaveTextContent("150");
    expect(screen.queryByRole("treeitem", { name: /Huida/ })).not.toBeInTheDocument();
  });

  it("despliega ramas y permite selección múltiple", async () => {
    const { user } = setup();
    await screen.findByRole("tree");

    await user.click(within(row(/Capítulo uno/)).getByRole("button", { name: "Desplegar" }));
    await user.click(row(/Canción del faro/));
    await user.keyboard("{Control>}");
    await user.click(row(/Huida/));
    await user.keyboard("{/Control}");

    expect(row(/Canción del faro/)).toHaveAttribute("aria-selected", "true");
    expect(row(/Huida/)).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("2 elementos · 150 palabras")).toBeInTheDocument();
  });

  it("navega con el teclado", async () => {
    const { user } = setup();
    await screen.findByRole("tree");

    await user.click(row(/Capítulo uno/));
    await user.keyboard("{ArrowRight}{ArrowDown}{ArrowDown}");
    expect(row(/Huida/)).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowLeft}");
    expect(row(/Capítulo uno/)).toHaveAttribute("aria-selected", "true");
  });

  it("filtra por título sin tildes", async () => {
    const { user } = setup();
    await screen.findByRole("tree");

    await user.type(screen.getByRole("searchbox", { name: "Buscar en el binder" }), "cancion");
    expect(row(/Canción del faro/)).toBeInTheDocument();
    expect(screen.queryByRole("treeitem", { name: /Personajes|CHARACTERS/ })).not.toBeInTheDocument();
  });

  it("renombra en línea con F2", async () => {
    const { api, store, user } = setup();
    await screen.findByRole("tree");
    api.renameNode.mockResolvedValueOnce(mutation(store.getState().snapshot!));

    await user.click(row(/Capítulo dos/));
    await user.keyboard("{F2}");
    const input = screen.getByRole("textbox", { name: "Nuevo título" });
    await user.clear(input);
    await user.type(input, "Capítulo 2{Enter}");

    await waitFor(() => expect(api.renameNode).toHaveBeenCalledWith("cap2", "Capítulo 2"));
  });
});
