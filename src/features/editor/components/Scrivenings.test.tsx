import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { BinderNodeKind, DocumentContent, DocumentSaved } from "../../../types/backend";
import type { BinderApi } from "../../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../../binder/binderStore";
import { mutation, node, sampleNodes, snapshot } from "../../binder/testing/fixtures";
import { AutosaveRegistry } from "../autosave";
import type { DocumentApi } from "../documentApi";
import { EditorServicesContext } from "../editorContext";
import { createEditorStore, EditorStoreContext, type EditorStore } from "../editorStore";
import { segmentsOf } from "../scrivenings/segments";
import { useEditorWorkspace } from "../useEditorWorkspace";
import { SplitEditor } from "./SplitEditor";

const BODIES: Record<string, string> = {
  cap1: "# Capítulo uno",
  e1: "La luz giraba.",
  e2: "Huida por el puerto.",
  aria: "Ficha de **Aria**.",
};

const countWords = (body: string) => body.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function Workspace({ binder, ui, registry }: { binder: ReturnType<typeof createBinderStore>; ui: EditorStore; registry: AutosaveRegistry }) {
  useEditorWorkspace(binder, ui, registry);
  return <SplitEditor />;
}

async function setup() {
  const docs: Mocked<DocumentApi> = {
    getDocument: vi.fn(
      async (nodeId: string): Promise<DocumentContent> => ({
        nodeId,
        body: BODIES[nodeId] ?? "",
        wordCount: countWords(BODIES[nodeId] ?? ""),
      }),
    ),
    saveDocument: vi.fn(
      async (nodeId: string, body: string): Promise<DocumentSaved> => ({
        nodeId,
        wordCount: countWords(body),
        savedAt: "2026-12-14T00:00:00Z",
        wordDelta: 0,
        typedDelta: 0,
        today: null,
        indexWarning: null,
      }),
    ),
  };
  let nodes = sampleNodes();
  const binderApi = {
    getBinder: vi.fn().mockResolvedValue(snapshot(nodes, { cap1: 2, e1: 3, e2: 4 })),
    updateMetadata: vi.fn(),
    resolveCollection: vi.fn().mockResolvedValue([]),
    createNode: vi.fn(async (parentId: string | null, kind: BinderNodeKind, title: string, position: number | null) => {
      const created = node("nueva", parentId, position ?? 0, kind, { title });
      nodes = [...nodes.map((n) => (n.parentId === parentId && n.order >= (position ?? 0) ? { ...n, order: n.order + 1 } : n)), created];
      return mutation(snapshot(nodes, { cap1: 2, e1: 3, e2: 4 }), ["nueva"]);
    }),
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
  const select = (...ids: string[]) =>
    act(() => {
      binder.getState().select(ids[0]!, "replace", ids);
      for (const id of ids.slice(1)) binder.getState().select(id, "toggle", ids);
    });
  return { docs, binderApi, binder, ui, registry, select, user: userEvent.setup() };
}

const primary = () => screen.getByRole("region", { name: "Panel principal" });

async function compositeEditor(): Promise<Editor> {
  const dom = (await within(primary()).findByText("La luz giraba.")).closest(".ProseMirror") as
    | (HTMLElement & { editor?: Editor })
    | null;
  if (!dom?.editor) throw new Error("no hay editor compuesto");
  return dom.editor;
}

function caretAfter(editor: Editor, needle: string) {
  let pos = -1;
  editor.state.doc.descendants((n, p) => {
    if (pos === -1 && n.isText && n.text!.includes(needle)) pos = p + n.text!.indexOf(needle) + needle.length;
  });
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
}

afterEach(() => vi.useRealTimers());

describe("Scrivenings", () => {
  it("una selección múltiple abre los documentos como un texto continuo con separadores", async () => {
    const { docs, select } = await setup();
    select("e1", "e2");
    const editor = await compositeEditor();
    expect(segmentsOf(editor.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2"]);
    expect(docs.getDocument).toHaveBeenCalledWith("e1");
    expect(docs.getDocument).toHaveBeenCalledWith("e2");

    // Cabecera de cada fragmento: título y palabras del binder (no es texto editable).
    const segments = primary().querySelectorAll("[data-scrivenings-segment]");
    expect(segments).toHaveLength(2);
    expect(within(segments[1] as HTMLElement).getByText("Huida")).toBeInTheDocument();
    expect(within(segments[1] as HTMLElement).getByText("4 palabras")).toBeInTheDocument();
    // Total del grupo en la cabecera del panel.
    expect(within(primary()).getByText(/2 documentos · 7 palabras/)).toBeInTheDocument();
  });

  it("editar un fragmento guarda solo su archivo y actualiza su recuento", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { docs, binder, select } = await setup();
    select("e1", "e2");
    const editor = await compositeEditor();

    act(() => {
      caretAfter(editor, "puerto.");
      editor.commands.insertContent(" Llovía mucho.");
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });

    expect(docs.saveDocument).toHaveBeenCalledTimes(1);
    expect(docs.saveDocument).toHaveBeenCalledWith("e2", "Huida por el puerto. Llovía mucho.", undefined);
    expect(binder.getState().snapshot?.wordCounts.e2).toBe(6);
    expect(binder.getState().snapshot?.wordCounts.e1).toBe(3);
  });

  it("abrir un grupo sin tocarlo no reescribe ningún archivo", async () => {
    const { docs, select, ui } = await setup();
    select("e1", "e2");
    await compositeEditor();
    act(() => ui.getState().closePane("primary"));
    await act(async () => {});
    expect(docs.saveDocument).not.toHaveBeenCalled();
  });

  it("el conmutador alterna Documento único y Scrivenings", async () => {
    const { select, ui, user } = await setup();
    select("cap1"); // capítulo con escenas: empieza en Documento único
    expect(await within(primary()).findByRole("heading", { name: "Capítulo uno" })).toBeInTheDocument();
    expect(primary().querySelector("[data-scrivenings-segment]")).toBeNull();
    expect(within(primary()).getByLabelText("Posición en el grupo")).toHaveTextContent("1 / 3");

    await user.click(within(primary()).getByRole("button", { name: /Scrivenings/ }));
    const editor = await compositeEditor();
    expect(segmentsOf(editor.state.doc).map((s) => s.nodeId)).toEqual(["cap1", "e1", "e2"]);
    expect(ui.getState().groupMode).toBe("scrivenings");

    // El cursor en otro fragmento cambia el documento actual (inspector, instantáneas).
    act(() => caretAfter(editor, "Huida"));
    expect(ui.getState().panes.primary).toBe("e2");

    await user.click(within(primary()).getByRole("button", { name: "Documento único" }));
    expect(await within(primary()).findByText("Huida por el puerto.")).toBeInTheDocument();
    expect(primary().querySelector("[data-scrivenings-segment]")).toBeNull();
  });

  it("un documento suelto no muestra el conmutador", async () => {
    const { select } = await setup();
    select("e1");
    await within(primary()).findByText("La luz giraba.");
    expect(within(primary()).queryByRole("group", { name: "Modo de vista" })).toBeNull();
  });

  it("Ctrl+K divide la escena: crea el documento en el binder y reparte el texto entre los dos archivos", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { docs, binderApi, binder, ui, select } = await setup();
    select("e1", "e2");
    const editor = await compositeEditor();

    act(() => caretAfter(editor, "Huida "));
    await act(async () => {
      editor.view.someProp("handleKeyDown", (f) =>
        f(editor.view, new KeyboardEvent("keydown", { key: "k", ctrlKey: true })),
      );
    });
    // Hermano siguiente de e2 dentro de cap1, sin cambiar la selección del binder.
    expect(binderApi.createNode).toHaveBeenCalledWith("cap1", "scene", "Huida (cont.)", 2);
    expect(binder.getState().selectedIds).toEqual(["e1", "e2"]);
    expect(segmentsOf(editor.state.doc).map((s) => s.nodeId)).toEqual(["e1", "e2", "nueva"]);
    expect(ui.getState().groups.primary?.nodeIds).toEqual(["e1", "e2", "nueva"]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(700);
    });
    // El texto pasa de un archivo a otro: ni se escribió ni se borró.
    expect(docs.saveDocument).toHaveBeenCalledWith("e2", "Huida ", { pasted: 0, movedIn: 0, removed: 3 });
    expect(docs.saveDocument).toHaveBeenCalledWith("nueva", "por el puerto.", { pasted: 0, movedIn: 3, removed: 0 });
    expect(docs.saveDocument.mock.calls.map((c) => c[0])).not.toContain("e1");
  });
});
