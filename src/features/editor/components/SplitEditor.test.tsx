import type { Editor } from "@tiptap/core";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { DocumentContent, DocumentSaved } from "../../../types/backend";
import type { BinderApi } from "../../binder/binderApi";
import { BinderStoreContext, createBinderStore, type BinderStore } from "../../binder/binderStore";
import { sampleNodes, snapshot } from "../../binder/testing/fixtures";
import { AutosaveRegistry } from "../autosave";
import type { DocumentApi } from "../documentApi";
import { EditorServicesContext } from "../editorContext";
import { createEditorStore, EditorStoreContext, type EditorStore } from "../editorStore";
import { useEditorWorkspace } from "../useEditorWorkspace";
import { SplitEditor } from "./SplitEditor";

const BODIES: Record<string, string> = {
  e1: "# El faro\n\nLa luz giraba.",
  e2: "Huida por el puerto.",
  aria: "Ficha de **Aria**.",
};

function Workspace({ binder, ui, registry }: { binder: BinderStore; ui: EditorStore; registry: AutosaveRegistry }) {
  useEditorWorkspace(binder, ui, registry);
  return <SplitEditor />;
}

async function setup() {
  const docs: Mocked<DocumentApi> = {
    getDocument: vi.fn(
      async (nodeId: string): Promise<DocumentContent> => ({ nodeId, body: BODIES[nodeId] ?? "", wordCount: 3 }),
    ),
    saveDocument: vi.fn(
      async (nodeId: string, body: string): Promise<DocumentSaved> => ({
        nodeId,
        // Como el backend: solo cuentan los fragmentos con letras o números.
        wordCount: body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length,
        savedAt: "2026-12-14T00:00:00Z",
        wordDelta: 0,
        typedDelta: 0,
        today: null,
        indexWarning: null,
      }),
    ),
  };
  const binderApi = {
    getBinder: vi.fn().mockResolvedValue(snapshot(sampleNodes(), { e1: 3 })),
    updateMetadata: vi.fn(),
    resolveCollection: vi.fn().mockResolvedValue([]),
  } as unknown as Mocked<BinderApi>;

  const binder = createBinderStore(binderApi);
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
  return { docs, binderApi, binder, ui, registry, select, user: userEvent.setup() };
}

/** Instancia de TipTap del panel (TipTap la cuelga de su nodo DOM). */
function editorIn(pane: HTMLElement): Editor {
  const dom = pane.querySelector(".ProseMirror") as (HTMLElement & { editor?: Editor }) | null;
  if (!dom?.editor) throw new Error("el panel no tiene editor");
  return dom.editor;
}

const pane = (name: string) => screen.getByRole("region", { name });

afterEach(() => vi.useRealTimers());

describe("<SplitEditor /> con el binder", () => {
  it("abre en el panel activo el documento seleccionado en el binder", async () => {
    const { docs, select } = await setup();
    expect(screen.getByText(/Selecciona un documento/)).toBeInTheDocument();

    select("e1");
    const primary = pane("Panel principal");
    expect(await within(primary).findByRole("heading", { name: "El faro" })).toBeInTheDocument();
    expect(within(primary).getByText("La luz giraba.")).toBeInTheDocument();
    expect(docs.getDocument).toHaveBeenCalledWith("e1");
  });

  it("un capítulo se abre como documento; una carpeta abre sus documentos como grupo", async () => {
    const { select, ui } = await setup();
    select("e1");
    select("cap1"); // capítulo con escenas: su propio texto, en Documento único
    expect(ui.getState().panes.primary).toBe("cap1");
    expect(ui.getState().groups.primary).toMatchObject({ nodeIds: ["cap1", "e1", "e2"], mode: "single" });
    select("manuscript"); // carpeta: todos sus documentos
    expect(ui.getState().groups.primary).toMatchObject({ nodeIds: ["cap1", "e1", "e2", "cap2"], sourceId: "manuscript" });
  });

  it("guarda el Markdown 600 ms después de dejar de escribir y actualiza el recuento", async () => {
    const { docs, binder, select } = await setup();
    select("e1");
    const primary = pane("Panel principal");
    await within(primary).findByText("La luz giraba.");

    vi.useFakeTimers();
    act(() => {
      editorIn(primary).chain().focus("end").insertContent(" Y el mar callaba.").run();
    });
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(docs.saveDocument).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(200));

    expect(docs.saveDocument).toHaveBeenCalledTimes(1);
    expect(docs.saveDocument).toHaveBeenCalledWith("e1", "# El faro\n\nLa luz giraba. Y el mar callaba.", undefined);
    expect(binder.getState().snapshot!.wordCounts.e1).toBe(9);
    expect(within(primary).getByRole("status")).toHaveTextContent("Guardado");
  });

  it("cambiar de documento guarda al instante lo pendiente", async () => {
    const { docs, select } = await setup();
    select("e1");
    const primary = pane("Panel principal");
    await within(primary).findByText("La luz giraba.");

    // Sin foco en el editor (p. ej. se cambia de documento con el teclado del
    // binder): no hay `blur` que guarde, lo hace el desmontaje.
    act(() => {
      const editor = editorIn(primary);
      editor.commands.insertContentAt(editor.state.doc.content.size - 1, " Fin.");
    });
    expect(editorIn(primary).isFocused).toBe(false);

    vi.useFakeTimers();
    select("e2");
    // Muy por debajo de los 600 ms del debounce: lo guarda el desmontaje.
    await act(() => vi.advanceTimersByTimeAsync(50));
    expect(docs.saveDocument).toHaveBeenCalledWith("e1", "# El faro\n\nLa luz giraba. Fin.", undefined);
    vi.useRealTimers();
    expect(await within(primary).findByText("Huida por el puerto.")).toBeInTheDocument();
  });

  it("abrir un documento sin tocarlo no lo reescribe", async () => {
    const { docs, registry, select } = await setup();
    select("aria");
    await within(pane("Panel principal")).findByText("Aria");
    select("e2");
    await within(pane("Panel principal")).findByText("Huida por el puerto.");
    await registry.flushAll();
    expect(docs.saveDocument).not.toHaveBeenCalled();
  });

  it("escribir no inunda el store: solo transiciones de guardado", async () => {
    const { ui, select } = await setup();
    select("e1");
    const primary = pane("Panel principal");
    await within(primary).findByText("La luz giraba.");

    vi.useFakeTimers();
    let updates = 0;
    const unsubscribe = ui.subscribe(() => updates++);
    const editor = editorIn(primary);
    act(() => {
      for (const char of " palabra a palabra") editor.chain().focus("end").insertContent(char).run();
    });
    await act(() => vi.advanceTimersByTimeAsync(700));
    unsubscribe();
    // dirty → saving → saved, por 18 pulsaciones.
    expect(updates).toBe(3);
  });

  it("divide la pantalla con un segundo documento independiente", async () => {
    const { select, ui, user } = await setup();
    select("e1");
    await within(pane("Panel principal")).findByText("La luz giraba.");

    await user.click(within(pane("Panel principal")).getByRole("button", { name: "Dividir en vertical" }));
    const secondary = pane("Panel secundario");
    expect(within(secondary).getByText(/Selecciona en el binder/)).toBeInTheDocument();

    select("aria");
    expect(await within(secondary).findByText("Aria")).toBeInTheDocument();
    expect(within(pane("Panel principal")).getByText("La luz giraba.")).toBeInTheDocument();
    expect(screen.getByRole("separator", { name: "Redimensionar paneles" })).toHaveAttribute(
      "aria-orientation",
      "vertical",
    );

    // Volver a elegir e1 activa su panel en lugar de abrirlo dos veces.
    select("e1");
    expect(ui.getState().activePane).toBe("primary");
    expect(screen.getAllByText("La luz giraba.")).toHaveLength(1);

    await user.click(within(pane("Panel secundario")).getByRole("button", { name: "Cerrar panel" }));
    expect(screen.queryByRole("region", { name: "Panel secundario" })).not.toBeInTheDocument();
  });

  it("el modo foco oculta la interfaz sin recrear el editor y Esc lo cierra", async () => {
    const { select, ui, user } = await setup();
    select("e1");
    const primary = pane("Panel principal");
    await within(primary).findByText("La luz giraba.");
    const before = editorIn(primary);

    await user.click(within(primary).getByRole("button", { name: /Modo foco/ }));
    expect(ui.getState().focusMode).toBe(true);
    expect(within(primary).queryByRole("toolbar", { name: "Formato" })).not.toBeInTheDocument();
    expect(screen.getByRole("toolbar", { name: "Modo foco" })).toBeInTheDocument();
    expect(editorIn(primary)).toBe(before);

    await user.keyboard("{Escape}");
    expect(ui.getState().focusMode).toBe(false);
    expect(within(primary).getByRole("toolbar", { name: "Formato" })).toBeInTheDocument();
  });

  it("un documento borrado desaparece del panel", async () => {
    const { binderApi, binder, ui, select } = await setup();
    select("e2");
    await within(pane("Panel principal")).findByText("Huida por el puerto.");

    // El binder se recarga sin e2 (borrado desde la papelera, o fuera de la app).
    binderApi.getBinder.mockResolvedValue(snapshot(sampleNodes().filter((n) => n.id !== "e2")));
    await act(() => binder.getState().load());

    expect(ui.getState().panes.primary).toBeNull();
    expect(screen.queryByText("Huida por el puerto.")).not.toBeInTheDocument();
    expect(screen.getByText(/Selecciona un documento/)).toBeInTheDocument();
  });
});
