import { Extension } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";

import { countWords } from "../../../lib/words";
import type { EditLedger } from "../editLedger";
import { finalText } from "./trackChanges";

export interface EditTrackingOptions {
  ledger: EditLedger | null;
  /**
   * Documento del editor. `null` en Scrivenings: entonces cada hijo del
   * documento raíz es un segmento con su `nodeId`.
   */
  nodeId: string | null;
}

export const editTrackingKey = new PluginKey("editTracking");

/** Palabras de `doc` entre `from` y `to`, por documento del binder. */
export function wordsByDocument(doc: PMNode, from: number, to: number, nodeId: string | null): Map<string, number> {
  const out = new Map<string, number>();
  const add = (id: string, start: number, end: number) => {
    if (end <= start) return;
    const words = countWords(finalText(doc, start, end));
    if (words > 0) out.set(id, (out.get(id) ?? 0) + words);
  };
  if (nodeId !== null) {
    add(nodeId, from, to);
    return out;
  }
  doc.forEach((segment, offset) => {
    const start = offset + 1;
    const end = offset + segment.nodeSize - 1;
    add(segment.attrs.nodeId as string, Math.max(from, start), Math.min(to, end));
  });
  return out;
}

/** Documento del binder en `pos` (en Scrivenings, el segmento que la contiene). */
function documentAt(doc: PMNode, pos: number, nodeId: string | null): string | null {
  if (nodeId !== null) return nodeId;
  const $pos = doc.resolve(pos);
  return $pos.depth >= 1 ? ($pos.node(1).attrs.nodeId as string) : null;
}

/**
 * Anota en el registro lo que entra pegado (o soltado) y lo que sale cortado,
 * para que las métricas no lo cuenten como escrito o borrado a mano.
 */
export const EditTracking = Extension.create<EditTrackingOptions>({
  name: "editTracking",

  addOptions() {
    return { ledger: null, nodeId: null };
  },

  addProseMirrorPlugins() {
    const { ledger, nodeId } = this.options;
    if (!ledger) return [];
    return [
      new Plugin({
        key: editTrackingKey,
        props: {
          transformPasted(slice, view) {
            const words = countWords(slice.content.textBetween(0, slice.content.size, " ", " "));
            const target = documentAt(view.state.doc, view.state.selection.from, nodeId);
            if (words > 0 && target) ledger.add(target, { pasted: words });
            return slice;
          },
          handleDOMEvents: {
            cut(view) {
              const { from, to, empty } = view.state.selection;
              if (empty) return false;
              for (const [id, words] of wordsByDocument(view.state.doc, from, to, nodeId)) {
                ledger.add(id, { removed: words });
              }
              return false;
            },
          },
        },
      }),
    ];
  },
});
