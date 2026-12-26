import type { Editor } from "@tiptap/core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { BinderNodeMeta, CharacterSheet, DocumentMentions, Relation, StoryBible } from "../../types/backend";
import type { BinderApi } from "../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../binder/binderStore";
import { BinderTree } from "../binder/components/BinderTree";
import { mutation, node, root, sampleNodes, snapshot } from "../binder/testing/fixtures";
import { AutosaveRegistry } from "../editor/autosave";
import { SplitEditor } from "../editor/components/SplitEditor";
import { EditorServicesContext } from "../editor/editorContext";
import { createEditorStore, EditorStoreContext } from "../editor/editorStore";
import { useEditorWorkspace } from "../editor/useEditorWorkspace";
import { DocumentInspector } from "../inspector/DocumentInspector";
import { StoryWorkspace } from "../story/components/StoryWorkspace";
import { emptyCharacter, emptyWorldEntry } from "../story/storyModel";
import { createStoryStore, StoryStoreContext, type StoryApi } from "../story/storyStore";
import { QuickView } from "./components/QuickView";
import { useMentionSync } from "./useMentionSync";

const mention = (targetId: string, linkedAs: string[], detectedAs: string[] = []) => ({
  targetId,
  linked: linkedAs.length,
  linkedAs,
  detected: detectedAs.length,
  detectedAs,
});

async function setup(body = "", mentions: DocumentMentions[] = [], relations: Relation[] = []) {
  let nodes: BinderNodeMeta[] = [
    ...sampleNodes(),
    root("world", "world", 3),
    node("puerto", "world", 0, "location", { title: "Puerto" }),
  ].map((n) => (n.id === "aria" ? { ...n, synopsis: "Una farera sin faro." } : n));
  let story = {
    characters: [
      {
        ...emptyCharacter("aria"),
        aliases: ["la farera"],
        fields: { voice: "Frases cortas", limits: ["Mentir"], goal: "Volver" },
        sceneIds: ["e2"],
      },
    ],
    world: [emptyWorldEntry("puerto")],
    relations,
    typeIcons: { characters: {}, world: {} },
    templates: { fields: [], characters: {}, world: {} },
    media: {},
    plotLines: [],
    plotCells: [
      { lineId: "t", nodeId: "cap2", role: "setup", summary: "x", intensity: 1, characterIds: ["aria"] },
    ],
    escaleta: {
      formatVersion: 1,
      template: "custom",
      acts: [
        {
          id: "a", title: "", description: "", order: 0, targetSharePercent: null,
          sequences: [
            {
              id: "s", title: "", description: "", order: 0,
              beats: [
                {
                  id: "b", title: "", description: "", order: 0, linkedNodeIds: ["e1"], tag: "", goal: "", conflict: "",
                  outcome: "", povCharacterId: "aria", locationId: "puerto", storyTime: "", estimatedWords: null,
                },
              ],
            },
          ],
        },
      ],
    },
  } as unknown as StoryBible;
  const copy = () => structuredClone(story);
  const binderApi = {
    getBinder: vi.fn(async () => snapshot(nodes)),
    resolveCollection: vi.fn(async () => []),
    createNode: vi.fn(async (parentId: string | null, kind: BinderNodeMeta["kind"], title: string) => {
      nodes = [...nodes, node("nuevo", parentId, 9, kind, { title })];
      return mutation(snapshot(nodes), ["nuevo"]);
    }),
  };
  const storyApi = {
    load: vi.fn(async () => copy()),
    saveCharacter: vi.fn(async (sheet: CharacterSheet) => {
      story = { ...story, characters: [...story.characters.filter((c) => c.nodeId !== sheet.nodeId), sheet] };
      return copy();
    }),
    saveRelation: vi.fn(async (relation: Relation) => {
      const saved = { ...relation, id: relation.id || "r1" };
      story = { ...story, relations: [...story.relations.filter((r) => r.id !== saved.id), saved] };
      return copy();
    }),
    deleteRelation: vi.fn(async (id: string) => {
      story = { ...story, relations: story.relations.filter((r) => r.id !== id) };
      return copy();
    }),
    getMentions: vi.fn(async () => mentions),
    ignoreMention: vi.fn(async (nodeId: string, targetId: string) =>
      mentions.map((d) => (d.nodeId === nodeId ? { ...d, ignored: [targetId] } : d)),
    ),
  };
  const docs = {
    getDocument: vi.fn(async (nodeId: string) => ({ nodeId, body: nodeId === "e1" ? body : "", wordCount: 0 })),
    saveDocument: vi.fn(async (nodeId: string, _body: string) => ({
      nodeId, wordCount: 1, savedAt: "2026-12-14T00:00:00Z", wordDelta: 0, typedDelta: 0, today: null, indexWarning: null,
    })),
  };
  const binder = createBinderStore(binderApi as unknown as BinderApi);
  const st = createStoryStore(storyApi as unknown as StoryApi, { delayMs: 0 });
  const ui = createEditorStore();
  const registry = new AutosaveRegistry();
  await binder.getState().load();
  await st.getState().load();
  function Harness() {
    useEditorWorkspace(binder, ui, registry);
    useMentionSync(binder, ui, st, 0);
    return (
      <>
        <BinderTree />
        <SplitEditor />
        <DocumentInspector />
        <StoryWorkspace />
        <QuickView />
      </>
    );
  }
  render(
    <BinderStoreContext.Provider value={binder}>
      <StoryStoreContext.Provider value={st}>
        <EditorStoreContext.Provider value={ui}>
          <EditorServicesContext.Provider value={{ api: docs, registry }}>
            <Harness />
          </EditorServicesContext.Provider>
        </EditorStoreContext.Provider>
      </StoryStoreContext.Provider>
    </BinderStoreContext.Provider>,
  );
  act(() => ui.getState().open("e1"));
  await waitFor(() => expect(document.querySelector(".ProseMirror")).not.toBeNull());
  const dom = document.querySelector(".ProseMirror") as HTMLElement & { editor: Editor };
  await waitFor(() => expect(storyApi.getMentions).toHaveBeenCalled());
  const type = (text: string) => act(() => dom.editor.view.dispatch(dom.editor.state.tr.insertText(text)));
  const press = (key: string) => fireEvent.keyDown(dom, { key });
  const section = (name: "characters" | "world") => act(() => st.getState().setSection(name));
  return { user: userEvent.setup(), dom, editor: dom.editor, type, press, section, binder, binderApi, storyApi, docs, ui, st };
}

const options = () => within(screen.getByRole("listbox", { name: "Fichas" })).getAllByRole("option").map((o) => o.textContent);

describe("escribir menciones", () => {
  it("@ busca por nombre o alias e inserta lo que se buscaba", async () => {
    const { type, press, editor } = await setup();
    type("Llega @ar");
    expect(options()).toEqual([expect.stringContaining("Aria")]);
    press("Enter");
    expect(editor.getMarkdown()).toBe("Llega [Aria](sk:aria)");
    expect(screen.queryByRole("listbox")).toBeNull();
    type(" con @farer");
    expect(options()).toEqual([expect.stringContaining("la farera")]);
    press("Enter");
    expect(editor.getMarkdown()).toBe("Llega [Aria](sk:aria) con [la farera](sk:aria)");
  });

  it("# busca en el mundo y Esc lo cierra sin tocar el texto", async () => {
    const { type, press, editor } = await setup();
    type("#pu");
    expect(options()).toEqual([expect.stringContaining("Puerto")]);
    press("Escape");
    type("e");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(editor.getText()).toBe("#pue");
  });

  it("crea la ficha al vuelo, sin elegirla por defecto y sin salir de la escena", async () => {
    const { type, press, editor, binderApi, storyApi, ui } = await setup();
    type("@Isidro");
    expect(options()).toEqual(["Crear personaje «Isidro»"]);
    expect(within(screen.getByRole("listbox", { name: "Fichas" })).getByRole("option")).toHaveAttribute("aria-selected", "false");
    press("ArrowDown");
    press("Enter");
    await waitFor(() => expect(editor.getMarkdown()).toBe("[Isidro](sk:nuevo)"));
    expect(binderApi.createNode).toHaveBeenCalledWith("characters", "character", "Isidro", 1);
    await waitFor(() =>
      expect(storyApi.saveCharacter).toHaveBeenCalledWith(expect.objectContaining({ nodeId: "nuevo", role: "minor" })),
    );
    expect(ui.getState().panes.primary).toBe("e1");
  });
});

describe("texto seleccionado", () => {
  const select = (editor: Editor, range: { from: number; to: number }) =>
    act(() => {
      editor.view.focus();
      editor.commands.setTextSelection(range);
    });

  it("ofrece crear la ficha y enlaza lo seleccionado", async () => {
    const { user, editor, binderApi } = await setup("Llega Santa Olalla.");
    select(editor, { from: 7, to: 19 });
    await user.click(await screen.findByRole("button", { name: "Crear elemento del mundo «Santa Olalla»", hidden: true }));
    expect(binderApi.createNode).toHaveBeenCalledWith("world", "location", "Santa Olalla", 1);
    await waitFor(() => expect(editor.getMarkdown()).toBe("Llega [Santa Olalla](sk:nuevo)."));
  });

  it("si ya hay una ficha con ese nombre, enlaza; y una mención se puede quitar", async () => {
    const { user, editor } = await setup("Llega la farera.");
    select(editor, { from: 7, to: 16 });
    await user.click(await screen.findByRole("button", { name: "Enlazar con Aria", hidden: true }));
    expect(editor.getMarkdown()).toBe("Llega [la farera](sk:aria).");
    select(editor, { from: 9, to: 12 });
    await user.click(await screen.findByRole("button", { name: "Quitar mención", hidden: true }));
    expect(editor.getMarkdown()).toBe("Llega la farera.");
  });
});

describe("reparto de la escena", () => {
  const found: DocumentMentions[] = [
    { nodeId: "e1", mentions: [mention("aria", ["Aria", "la farera"]), mention("puerto", [], ["Puerto"])], ignored: [] },
  ];

  it("suma menciones, punto de vista y lugar, y enlaza lo detectado", async () => {
    const { user, editor } = await setup("[Aria](sk:aria), [la farera](sk:aria), llegó a Puerto.", found);
    const cast = await screen.findByRole("region", { name: "En esta escena" });
    expect(await within(cast).findByText("2 menciones · Punto de vista")).toBeInTheDocument();
    expect(within(cast).getByText("Lugar")).toBeInTheDocument();
    const detected = await screen.findByRole("region", { name: "Detectado en el texto" });
    expect(detected).toHaveTextContent("Puerto");
    await user.click(within(detected).getByRole("button", { name: "Enlazar Puerto" }));
    expect(editor.getMarkdown()).toContain("llegó a [Puerto](sk:puerto).");
  });

  it("ignorar una detección la quita de la lista y se puede deshacer", async () => {
    const { user, storyApi } = await setup("Puerto", found);
    const detected = await screen.findByRole("region", { name: "Detectado en el texto" });
    await user.click(within(detected).getByRole("button", { name: "Ignorar Puerto" }));
    expect(storyApi.ignoreMention).toHaveBeenCalledWith("e1", "puerto", true);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Enlazar Puerto" })).toBeNull());
    await user.click(screen.getByRole("button", { name: "Volver a proponer (1)" }));
    expect(storyApi.ignoreMention).toHaveBeenLastCalledWith("e1", "puerto", false);
  });
});

describe("vista rápida", () => {
  it("clic en la mención enseña frase, voz y límites; Esc vuelve y se puede abrir al lado", async () => {
    const { user, dom, ui } = await setup("Llega [Aria](sk:aria).");
    await user.click(within(dom).getByText("Aria"));
    const card = screen.getByRole("dialog", { name: "Vista rápida: Aria" });
    expect(card).toHaveTextContent("Una farera sin faro.");
    expect(card).toHaveTextContent("Frases cortas");
    expect(card).toHaveTextContent("Mentir");
    expect(card).not.toHaveTextContent("Volver");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();

    await user.click(within(dom).getByText("Aria"));
    await user.click(screen.getByRole("button", { name: "Abrir al lado" }));
    expect(ui.getState().panes).toEqual({ primary: "e1", secondary: "aria" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Ctrl+clic la abre en el otro panel sin pasar por la vista rápida", async () => {
    const { dom, ui } = await setup("Llega [Aria](sk:aria).");
    fireEvent.click(within(dom).getByText("Aria"), { ctrlKey: true });
    expect(ui.getState().panes).toEqual({ primary: "e1", secondary: "aria" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("una mención a una ficha en la papelera es solo texto", async () => {
    const { user, dom } = await setup("Llega [Nadie](sk:old).");
    await waitFor(() => expect(dom.querySelector(".mention-off")).toHaveTextContent("Nadie"));
    await user.click(within(dom).getByText("Nadie"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("la barra espaciadora la abre desde el binder", async () => {
    const { binder } = await setup();
    act(() => binder.getState().reveal("aria"));
    fireEvent.keyDown(screen.getByRole("tree", { name: "Binder" }), { key: " " });
    expect(screen.getByRole("dialog", { name: "Vista rápida: Aria" })).toBeInTheDocument();
  });
});

describe("en las fichas", () => {
  it("una relación se ve y se edita desde las dos", async () => {
    const { user, section, storyApi } = await setup();
    section("characters");
    await user.selectOptions(screen.getByRole("combobox", { name: "Añadir relación" }), "puerto");
    expect(storyApi.saveRelation).toHaveBeenCalledWith(expect.objectContaining({ id: "", from: "aria", to: "puerto" }));
    await user.type(await screen.findByRole("textbox", { name: "Relación con Puerto" }), "guarda{Enter}");
    await waitFor(() => expect(storyApi.saveRelation).toHaveBeenLastCalledWith(expect.objectContaining({ id: "r1", label: "guarda" })));

    section("world");
    const inverse = await screen.findByRole("textbox", { name: "Relación con Aria" });
    expect(inverse).toHaveValue("");
    expect(screen.getByRole("region", { name: "Relaciones" })).toHaveTextContent("Aria: «guarda»");
    await user.type(inverse, "es su casa{Enter}");
    await waitFor(() =>
      expect(storyApi.saveRelation).toHaveBeenLastCalledWith(expect.objectContaining({ label: "guarda", inverse: "es su casa" })),
    );
    await user.click(screen.getByRole("button", { name: "Quitar relación con Aria" }));
    expect(await screen.findByText("Sin relaciones.")).toBeInTheDocument();
  });

  it("la ficha lista dónde aparece y por qué", async () => {
    const { user, section, st, binder } = await setup("", [
      { nodeId: "e1", mentions: [mention("aria", ["Aria", "la farera"])], ignored: [] },
      { nodeId: "old", mentions: [mention("aria", ["Aria"])], ignored: [] },
      { nodeId: "cap1", mentions: [mention("aria", [], ["Aria"])], ignored: [] },
    ]);
    section("characters");
    const card = screen.getByRole("region", { name: "En la historia" });
    await waitFor(() => expect(within(card).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringMatching(/Canción del faro.*2 menciones · Punto de vista.*«Aria», «la farera»/),
      expect.stringMatching(/Huida.*Añadida a mano/),
      expect.stringMatching(/Capítulo dos.*Plot Grid/),
    ]));
    expect(card).toHaveTextContent(/Sin enlazar en: Capítulo uno/);
    expect(screen.getByText("Aparece en 3 escenas")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Canción del faro" }));
    expect(st.getState().section).toBe("writing");
    expect(binder.getState().focusedId).toBe("e1");
  });
});
