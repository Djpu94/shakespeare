import { useEditorState, type Editor } from "@tiptap/react";
import { AtSign, Hash, Link2Off, UserPlus } from "lucide-react";

import { useBinder } from "../../binder/binderStore";
import { IconButton } from "../../editor/components/IconButton";
import { followRange, linkRange, MENTION, selectedName } from "../../editor/tiptap/mentions";
import type { SheetKind } from "../../story/sheetTypes";
import { titleOf } from "../../story/storyModel";
import { useStory } from "../../story/storyStore";
import { sheetNamed } from "../mentionModel";
import { useSheetActions } from "../useSheetActions";

/** Barra de la selección: convertir el nombre seleccionado en una ficha, enlazarlo o quitar la mención. */
export function SelectionSheetActions({ editor }: { editor: Editor }) {
  const index = useBinder((s) => s.index);
  const { create } = useSheetActions();
  const { name, linked } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ name: selectedName(e.state), linked: e.isActive(MENTION) }),
  });
  const existing = useStory((s) => (name ? sheetNamed(index, s, name.text) : null));

  if (linked) {
    return (
      <IconButton
        tone="dark"
        keepFocus
        label="Quitar mención"
        onClick={() => editor.chain().focus().extendMarkRange(MENTION).unsetMark(MENTION).run()}
      >
        <Link2Off className="size-4" />
      </IconButton>
    );
  }
  if (!name) return null;
  if (existing) {
    return (
      <IconButton tone="dark" keepFocus label={`Enlazar con ${titleOf(index, existing)}`} onClick={() => linkRange(editor, name, existing)}>
        <AtSign className="size-4" />
      </IconButton>
    );
  }
  const make = async (kind: SheetKind) => {
    const range = followRange(editor, name);
    const id = await create(kind, name.text);
    const now = range();
    if (id && now) linkRange(editor, now, id);
  };
  return (
    <>
      <IconButton tone="dark" keepFocus label={`Crear personaje «${name.text}»`} onClick={() => void make("character")}>
        <UserPlus className="size-4" />
      </IconButton>
      <IconButton tone="dark" keepFocus label={`Crear elemento del mundo «${name.text}»`} onClick={() => void make("world")}>
        <Hash className="size-4" />
      </IconButton>
    </>
  );
}
