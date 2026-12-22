import type { Editor } from "@tiptap/react";

/** Pone un enlace en la selección o, si ya lo hay, lo quita. */
export function toggleLink(editor: Editor) {
  const chain = editor.chain().focus().extendMarkRange("link");
  if (editor.isActive("link")) {
    chain.unsetLink().run();
    return;
  }
  const href = window.prompt("Dirección del enlace")?.trim();
  if (href) chain.setLink({ href }).run();
}
