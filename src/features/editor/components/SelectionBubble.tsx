import { useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { Bold, Heading2, Italic, Link2, Quote, Strikethrough } from "lucide-react";

import { IconButton } from "./IconButton";

/**
 * Barra flotante sobre el texto seleccionado (también en modo foco, donde la
 * barra de formato está oculta): lo esencial para corregir sin ir arriba.
 */
export function SelectionBubble({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      link: e.isActive("link"),
      blockquote: e.isActive("blockquote"),
      h2: e.isActive("heading", { level: 2 }),
    }),
  });
  const chain = () => editor.chain().focus();

  const toggleLink = () => {
    if (state.link) {
      chain().extendMarkRange("link").unsetLink().run();
      return;
    }
    const href = window.prompt("Dirección del enlace")?.trim();
    if (href) chain().extendMarkRange("link").setLink({ href }).run();
  };

  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      className="z-40 flex items-center gap-0.5 rounded-lg border border-line bg-surface-2/95 p-1 shadow-xl shadow-black/40 backdrop-blur"
    >
      <div role="toolbar" aria-label="Formato de la selección" className="flex items-center gap-0.5">
        <IconButton keepFocus label="Negrita" pressed={state.bold} onClick={() => chain().toggleBold().run()}>
          <Bold className="size-4" />
        </IconButton>
        <IconButton keepFocus label="Cursiva" pressed={state.italic} onClick={() => chain().toggleItalic().run()}>
          <Italic className="size-4" />
        </IconButton>
        <IconButton keepFocus label="Tachado" pressed={state.strike} onClick={() => chain().toggleStrike().run()}>
          <Strikethrough className="size-4" />
        </IconButton>
        <IconButton keepFocus label={state.link ? "Quitar enlace" : "Enlace"} pressed={state.link} onClick={toggleLink}>
          <Link2 className="size-4" />
        </IconButton>
        <span aria-hidden className="mx-0.5 h-4 w-px bg-line" />
        <IconButton keepFocus label="Cita" pressed={state.blockquote} onClick={() => chain().toggleBlockquote().run()}>
          <Quote className="size-4" />
        </IconButton>
        <IconButton
          keepFocus
          label="Encabezado"
          pressed={state.h2}
          onClick={() => chain().toggleHeading({ level: 2 }).run()}
        >
          <Heading2 className="size-4" />
        </IconButton>
      </div>
    </BubbleMenu>
  );
}
