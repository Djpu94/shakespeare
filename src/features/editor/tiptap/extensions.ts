import type { AnyExtension } from "@tiptap/core";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Focus, Placeholder } from "@tiptap/extensions";
import { Marked, type marked } from "marked";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";

import {
  ScriveningsBoundaries,
  ScriveningsContent,
  ScriveningsDocument,
  ScriveningsSegment,
  type ScriveningsDocumentInput,
  type ScriveningsOptions,
} from "../scrivenings/segments";
import type { EditLedger } from "../editLedger";
import { EditTracking } from "./editTracking";
import { Comment, Footnote } from "./annotations";
import { FindReplace } from "./findReplace";
import { Subscript, Superscript } from "./inlineTags";
import { Mention, Mentions } from "./mentions";
import { ChangeMarkdown, Deletion, Insertion, TrackChanges } from "./trackChanges";
import { TypewriterScroll } from "./typewriterScroll";

export interface ExtensionOptions {
  /** Ver `TypewriterScrollOptions.isEnabled`. */
  typewriter?: () => boolean;
  placeholder?: string;
  /** Control de cambios activo; ver `TrackChangesOptions.isEnabled`. */
  trackChanges?: () => boolean;
  /**
   * Editor compuesto (Scrivenings): el documento es una secuencia de
   * segmentos, uno por documento del binder.
   */
  scrivenings?: Partial<ScriveningsOptions> & { documents?: ScriveningsDocumentInput[] };
  /** Registro de lo pegado y cortado (métricas de escritura). */
  tracking?: { ledger: EditLedger; nodeId: string | null };
}

/**
 * Esquema del editor. Todo lo que contiene tiene representación en Markdown,
 * que es el formato en disco. Lo que Markdown no cubre va como etiqueta HTML en
 * línea (subrayado, super y subíndice) o como anotación (`annotations.ts`).
 * En Scrivenings cada segmento se serializa por separado, así que el Markdown
 * de un documento es el mismo se abra solo o junto a otros.
 */
export function createExtensions({ typewriter, trackChanges, placeholder, scrivenings, tracking }: ExtensionOptions = {}): AnyExtension[] {
  const composite = scrivenings !== undefined;
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      // En Scrivenings el documento raíz solo admite segmentos.
      ...(composite ? { document: false, trailingNode: false } : {}),
    }),
    ...(composite
      ? [
          ScriveningsDocument,
          ScriveningsSegment.configure({ meta: scrivenings.meta ?? null }),
          ScriveningsBoundaries.configure({ onSplitRequest: scrivenings.onSplitRequest ?? null }),
          ScriveningsContent.configure({ documents: scrivenings.documents ?? [] }),
        ]
      : []),
    Mention,
    Mentions,
    Superscript,
    Subscript,
    Insertion,
    Deletion,
    ChangeMarkdown,
    TrackChanges.configure({ isEnabled: trackChanges ?? (() => false) }),
    Comment,
    Footnote,
    TaskList,
    TaskItem.configure({
      nested: true,
      a11y: { checkboxLabel: (node) => `Tarea: ${node.textContent || "sin texto"}` },
    }),
    Markdown.configure({
      indentation: { style: "space", size: 2 },
      // Una instancia por editor: en la global, cada documento abierto añadiría otra vez sus reglas.
      marked: new Marked() as unknown as typeof marked,
    }),
    Placeholder.configure({
      placeholder: placeholder ?? "Empieza a escribir…",
      // Cada documento vacío de un Scrivenings muestra su propio aviso.
      includeChildren: composite,
    }),
    // Marca el bloque del cursor (`.has-focus`); el modo foco atenúa el resto.
    // En Scrivenings se marcan el segmento y el bloque dentro de él.
    Focus.configure({ className: "has-focus", mode: composite ? "all" : "shallowest" }),
    FindReplace,
    TypewriterScroll.configure({ isEnabled: typewriter ?? (() => false) }),
    ...(tracking ? [EditTracking.configure(tracking)] : []),
  ];
}
