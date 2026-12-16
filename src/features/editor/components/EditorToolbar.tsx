import { useEditorState, type Editor } from "@tiptap/react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Redo2,
  SquareCode,
  Strikethrough,
  Undo2,
} from "lucide-react";

import { IconButton } from "./IconButton";

/**
 * Barra de formato. Se suscribe al editor con `useEditorState`: solo se
 * re-renderiza cuando cambia alguno de los valores del selector (no por cada
 * tecla), y el componente del editor no se re-renderiza nunca por esto.
 */
export function EditorToolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      paragraph: e.isActive("paragraph"),
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();

  return (
    <div
      role="toolbar"
      aria-label="Formato"
      className="flex shrink-0 flex-wrap items-center justify-center gap-0.5 border-b border-line-soft bg-surface-0 px-3 py-1.5"
    >
      <IconButton keepFocus label="Párrafo" pressed={state.paragraph} onClick={() => chain().setParagraph().run()}>
        <Pilcrow className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Título 1" pressed={state.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()}>
        <Heading1 className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Título 2" pressed={state.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
        <Heading2 className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Título 3" pressed={state.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
        <Heading3 className="size-4" />
      </IconButton>
      <Separator />
      <IconButton keepFocus label="Negrita (Ctrl+B)" pressed={state.bold} onClick={() => chain().toggleBold().run()}>
        <Bold className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Cursiva (Ctrl+I)" pressed={state.italic} onClick={() => chain().toggleItalic().run()}>
        <Italic className="size-4" />
      </IconButton>
      <IconButton
        keepFocus
        label="Tachado (Ctrl+Mayús+S)"
        pressed={state.strike}
        onClick={() => chain().toggleStrike().run()}
      >
        <Strikethrough className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Código (Ctrl+E)" pressed={state.code} onClick={() => chain().toggleCode().run()}>
        <Code className="size-4" />
      </IconButton>
      <Separator />
      <IconButton
        keepFocus
        label="Lista con viñetas"
        pressed={state.bulletList}
        onClick={() => chain().toggleBulletList().run()}
      >
        <List className="size-4" />
      </IconButton>
      <IconButton
        keepFocus
        label="Lista numerada"
        pressed={state.orderedList}
        onClick={() => chain().toggleOrderedList().run()}
      >
        <ListOrdered className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Cita" pressed={state.blockquote} onClick={() => chain().toggleBlockquote().run()}>
        <Quote className="size-4" />
      </IconButton>
      <IconButton
        keepFocus
        label="Bloque de código"
        pressed={state.codeBlock}
        onClick={() => chain().toggleCodeBlock().run()}
      >
        <SquareCode className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Separador" onClick={() => chain().setHorizontalRule().run()}>
        <Minus className="size-4" />
      </IconButton>
      <Separator />
      <IconButton keepFocus label="Deshacer (Ctrl+Z)" disabled={!state.canUndo} onClick={() => chain().undo().run()}>
        <Undo2 className="size-4" />
      </IconButton>
      <IconButton keepFocus label="Rehacer (Ctrl+Y)" disabled={!state.canRedo} onClick={() => chain().redo().run()}>
        <Redo2 className="size-4" />
      </IconButton>
    </div>
  );
}

function Separator() {
  return <span aria-hidden className="mx-1.5 h-5 w-px bg-line" />;
}
