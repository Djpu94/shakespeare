import { useBinderStoreApi } from "../binder/binderStore";
import { childrenOf } from "../binder/binderModel";
import { useEditorStoreApi } from "../editor/editorStore";
import type { SheetKind } from "../story/sheetTypes";
import { useStoryStoreApi } from "../story/storyStore";

/** Crear una ficha o abrirla junto al texto sin dejar de escribir. */
export function useSheetActions() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  const editor = useEditorStoreApi();
  return {
    /** Nace como personaje episódico o como lugar; devuelve su id. */
    async create(kind: SheetKind, name: string): Promise<string | null> {
      const { index, insertNode } = binder.getState();
      const root = index.roots[kind === "character" ? "characters" : "world"];
      if (!root) return null;
      const position = childrenOf(index, root).length;
      const id = await insertNode(root, kind === "character" ? "character" : "location", name, position);
      if (id && kind === "character") story.getState().updateCharacter(id, { role: "minor" });
      return id;
    },
    openBeside(nodeId: string) {
      story.getState().closePeek();
      story.getState().setSection("writing");
      editor.getState().openBeside(nodeId);
    },
  };
}
