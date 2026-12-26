import { useEffect, useRef, useState } from "react";

import { AUTOSAVE_DELAY_MS } from "../editor/autosave";
import { useBinder, useBinderStoreApi } from "./binderStore";

/**
 * Borrador de la sinopsis de un nodo. Es un metadato de `tree.json` (no del
 * `.md`), así que se guarda con `update_binder_metadata` y su propio debounce.
 */
export function useSynopsisDraft(nodeId: string) {
  const binder = useBinderStoreApi();
  const stored = useBinder((s) => s.index.nodes[nodeId]?.synopsis ?? "");
  const [draft, setDraft] = useState(stored);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editing = useRef(false);

  // Cambios llegados de fuera (otro panel, el binder) mientras no se edita aquí.
  useEffect(() => {
    if (!editing.current && pending.current === null) setDraft(stored);
  }, [stored]);

  const flush = useRef(() => {});
  flush.current = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = pending.current;
    pending.current = null;
    if (value !== null && value !== binder.getState().index.nodes[nodeId]?.synopsis) {
      void binder.getState().updateNodeMetadata([nodeId], { synopsis: value });
    }
  };

  useEffect(() => () => flush.current(), []);

  return {
    draft,
    change(value: string) {
      setDraft(value);
      pending.current = value;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => flush.current(), AUTOSAVE_DELAY_MS);
    },
    onFocus: () => {
      editing.current = true;
    },
    onBlur: () => {
      editing.current = false;
      flush.current();
    },
  };
}
