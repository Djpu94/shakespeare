import type { Editor } from "@tiptap/core";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, type Mocked } from "vitest";

import type { DocumentSaved, SnapshotDiffResult, SnapshotMeta } from "../../../types/backend";
import type { BinderApi } from "../../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../../binder/binderStore";
import { sampleNodes, snapshot } from "../../binder/testing/fixtures";
import { AutosaveRegistry } from "../../editor/autosave";
import { SplitEditor } from "../../editor/components/SplitEditor";
import type { DocumentApi } from "../../editor/documentApi";
import { EditorServicesContext } from "../../editor/editorContext";
import { createEditorStore, EditorStoreContext } from "../../editor/editorStore";
import { DocumentInspector } from "../../inspector/DocumentInspector";
import { useInspectorTab } from "../../inspector/inspectorTab";
import type { SnapshotApi } from "../snapshotApi";
import { createSnapshotStore, SnapshotStoreContext } from "../snapshotStore";
import { SnapshotDiffDialog } from "./SnapshotDiffDialog";

/**
 * Integración de instantáneas con el editor real (TipTap) y backends falsos que
 * imitan el disco: un único texto por documento y una lista de instantáneas.
 */
async function setup() {
  const disk: Record<string, string> = { e1: "La luz giraba.\n\nEl mar callaba." };
  const order: string[] = [];
  const snapshots: SnapshotMeta[] = [
    {
      id: "s1",
      nodeId: "e1",
      createdAt: "2026-12-01T10:00:00Z",
      label: "Primer borrador",
      wordCount: 2,
      kind: "manual",
      contentHash: "h1",
    },
  ];
  const blobs: Record<string, string> = { s1: "La luz giraba despacio." };

  const docs: Mocked<DocumentApi> = {
    getDocument: vi.fn(async (nodeId: string) => ({ nodeId, body: disk[nodeId] ?? "", wordCount: 6 })),
    saveDocument: vi.fn(async (nodeId: string, body: string): Promise<DocumentSaved> => {
      order.push(`save:${body}`);
      disk[nodeId] = body;
      return { nodeId, wordCount: body.split(/\s+/).length, savedAt: "2026-12-14T00:00:00Z", wordDelta: 0, typedDelta: 0, today: null, indexWarning: null };
    }),
  };
  const snapApi: Mocked<SnapshotApi> = {
    list: vi.fn(async (nodeId: string) => snapshots.filter((s) => s.nodeId === nodeId)),
    create: vi.fn(async (nodeId: string, label: string | null) => {
      order.push(`snapshot:${disk[nodeId]}`);
      const created: SnapshotMeta = { ...snapshots[0]!, id: "s2", label, createdAt: "2026-12-14T10:00:00Z" };
      snapshots.unshift(created);
      blobs.s2 = disk[nodeId]!;
      return created;
    }),
    diff: vi.fn(
      async (snapshotId: string): Promise<SnapshotDiffResult> => ({
        snapshot: snapshots.find((s) => s.id === snapshotId)!,
        addedLines: 2,
        removedLines: 1,
        currentWordCount: 6,
        lines: [
          {
            kind: "removed",
            text: "La luz giraba despacio.",
            oldLine: 1,
            newLine: null,
            segments: [
              { text: "La luz giraba ", changed: false },
              { text: "despacio.", changed: true },
            ],
          },
          {
            kind: "added",
            text: "La luz giraba.",
            oldLine: null,
            newLine: 1,
            segments: [
              { text: "La luz ", changed: false },
              { text: "giraba.", changed: true },
            ],
          },
          { kind: "added", text: "El mar callaba.", oldLine: null, newLine: 2, segments: [] },
        ],
      }),
    ),
    restore: vi.fn(async (snapshotId: string) => {
      order.push(`restore:${snapshotId}`);
      const safety: SnapshotMeta = { ...snapshots[0]!, id: "s9", kind: "safety", label: "Antes de restaurar" };
      snapshots.unshift(safety);
      disk.e1 = blobs[snapshotId]!;
      return { document: { nodeId: "e1", body: disk.e1, wordCount: 4 }, safetySnapshot: safety, snapshots };
    }),
    confirm: vi.fn(async () => true),
  };
  const binderApi = {
    getBinder: vi.fn().mockResolvedValue(snapshot(sampleNodes(), { e1: 6 })),
    resolveCollection: vi.fn().mockResolvedValue([]),
  } as unknown as Mocked<BinderApi>;

  const binder = createBinderStore(binderApi);
  const ui = createEditorStore();
  const registry = new AutosaveRegistry();
  // El mismo cableado que App.tsx.
  const snapStore = createSnapshotStore(snapApi, {
    prepare: (nodeId) => registry.flushNode(nodeId),
    afterRestore: ({ document }) => {
      registry.discardNode(document.nodeId);
      ui.getState().reloadDocument(document.nodeId);
      binder.getState().setWordCount(document.nodeId, document.wordCount);
    },
  });
  await binder.getState().load();
  ui.getState().open("e1");
  ui.getState().setInspectorOpen(true);
  useInspectorTab.getState().setTab("snapshots");

  render(
    <BinderStoreContext.Provider value={binder}>
      <EditorStoreContext.Provider value={ui}>
        <EditorServicesContext.Provider value={{ api: docs, registry }}>
          <SnapshotStoreContext.Provider value={snapStore}>
            <SplitEditor />
            <DocumentInspector />
            <SnapshotDiffDialog />
          </SnapshotStoreContext.Provider>
        </EditorServicesContext.Provider>
      </EditorStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  const editorPane = screen.getByRole("region", { name: "Panel principal" });
  await within(editorPane).findByText("La luz giraba.");
  return { docs, snapApi, order, editorPane, user: userEvent.setup() };
}

function editorIn(pane: HTMLElement): Editor {
  return (pane.querySelector(".ProseMirror") as HTMLElement & { editor: Editor }).editor;
}

function typeAtEnd(pane: HTMLElement, text: string) {
  act(() => {
    const editor = editorIn(pane);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, text);
  });
}

describe("Instantáneas en el inspector", () => {
  it("lista las instantáneas del documento abierto", async () => {
    await setup();
    const list = await screen.findByRole("list", { name: "Instantáneas del documento" });
    expect(within(list).getByText("Primer borrador")).toBeInTheDocument();
    // 6 palabras ahora frente a 2 en la instantánea.
    expect(within(list).getByText(/\+4 ahora/)).toBeInTheDocument();
  });

  it("al tomar una instantánea, antes guarda lo que se acaba de escribir", async () => {
    const { order, editorPane, user } = await setup();
    typeAtEnd(editorPane, " Nada más.");

    const inspector = screen.getByRole("complementary", { name: "Inspector" });
    await user.type(within(inspector).getByRole("textbox", { name: "Etiqueta de la instantánea" }), "Antes del giro");
    await user.click(within(inspector).getByRole("button", { name: "Tomar" }));

    const text = "La luz giraba.\n\nEl mar callaba. Nada más.";
    await waitFor(() => expect(order).toEqual([`save:${text}`, `snapshot:${text}`]));
    expect(await within(inspector).findByText("Antes del giro")).toBeInTheDocument();
  });

  it("compara con el borrador resaltando líneas y palabras, y restaura desde la comparación", async () => {
    const { order, editorPane, snapApi, docs, user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Comparar «Primer borrador» con el borrador actual" }));

    const dialog = await screen.findByRole("dialog", { name: /«Primer borrador» frente al borrador actual/ });
    expect(within(dialog).getByText("+2 líneas añadidas")).toBeInTheDocument();
    // Lado a lado: lo eliminado a la izquierda, y lo que lo sustituye, enfrente.
    const side = within(dialog).getByRole("table", { name: "Diferencias lado a lado" });
    expect(within(side).getAllByRole("cell").map((c) => c.dataset.kind)).toEqual(["removed", "added", undefined, "added"]);
    await user.click(within(dialog).getByRole("button", { name: "Vista unificada" }));
    expect(within(dialog).getByText("−1 línea eliminada")).toBeInTheDocument();
    const rows = within(dialog).getAllByRole("row");
    expect(rows.map((r) => r.dataset.kind)).toEqual(["removed", "added", "added"]);
    // La palabra cambiada va marcada dentro de la línea.
    expect(within(rows[0]!).getByText("despacio.").tagName).toBe("MARK");

    // Cambios sin guardar justo antes de restaurar: se guardan primero (para la
    // copia de seguridad) y después no pisan el texto restaurado.
    typeAtEnd(editorPane, " Pendiente.");
    await user.click(within(dialog).getByRole("button", { name: "Restaurar esta versión" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(snapApi.confirm).toHaveBeenCalled();
    expect(order).toEqual(["save:La luz giraba.\n\nEl mar callaba. Pendiente.", "restore:s1"]);

    // El editor muestra lo restaurado, recargado desde disco.
    expect(await within(editorPane).findByText("La luz giraba despacio.")).toBeInTheDocument();
    expect(within(editorPane).queryByText(/Pendiente/)).not.toBeInTheDocument();
    expect(docs.saveDocument).toHaveBeenCalledTimes(1);

    const inspector = screen.getByRole("complementary", { name: "Inspector" });
    expect(within(inspector).getByRole("status")).toHaveTextContent("El borrador anterior está en «Antes de restaurar»");
  });

  it("Esc cierra la comparación", async () => {
    const { user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Comparar «Primer borrador» con el borrador actual" }));
    await screen.findByRole("dialog");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
