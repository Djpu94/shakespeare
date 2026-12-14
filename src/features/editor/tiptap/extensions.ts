import type { AnyExtension } from "@tiptap/core";
import { Focus, Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

import { TypewriterScroll } from "./typewriterScroll";

export interface ExtensionOptions {
  /** Ver `TypewriterScrollOptions.isEnabled`. */
  typewriter?: () => boolean;
  placeholder?: string;
}

/**
 * Esquema del editor. Todo lo que contiene tiene representación en Markdown
 * estándar, que es el formato en disco (por eso no se incluye el subrayado).
 */
export function createExtensions({ typewriter, placeholder }: ExtensionOptions = {}): AnyExtension[] {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      underline: false,
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
    }),
    Markdown.configure({ indentation: { style: "space", size: 2 } }),
    Placeholder.configure({ placeholder: placeholder ?? "Empieza a escribir…" }),
    // Marca el bloque del cursor (`.has-focus`); el modo foco atenúa el resto.
    Focus.configure({ className: "has-focus", mode: "shallowest" }),
    TypewriterScroll.configure({ isEnabled: typewriter ?? (() => false) }),
  ];
}
