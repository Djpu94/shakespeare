import { useEffect, useRef, useState } from "react";

import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { AUTOSAVE_DELAY_MS } from "../autosave";

/**
 * Sinopsis del nodo, encima del texto. Es un metadato de `tree.json` (no del
 * `.md`), así que se guarda con `update_binder_metadata` y su propio debounce.
 */
export function SynopsisField({ nodeId }: { nodeId: string }) {
  const binder = useBinderStoreApi();
  const stored = useBinder((s) => s.index.nodes[nodeId]?.synopsis ?? "");
  const [draft, setDraft] = useState(stored);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editing = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);

  // Cambios llegados de fuera (otro panel, el binder) mientras no se edita aquí.
  useEffect(() => {
    if (!editing.current && pending.current === null) setDraft(stored);
  }, [stored]);

  useEffect(() => autoHeight(area.current), [draft]);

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

  return (
    <div className="synopsis mb-7 rounded-xl border border-dashed border-line-strong bg-panel px-4 pt-2.5 pb-2 focus-within:border-accent focus-within:bg-surface-0">
      <p className="section-label mb-0.5" aria-hidden>
        Sinopsis
      </p>
    <textarea
      ref={area}
      value={draft}
      rows={1}
      aria-label="Sinopsis"
      placeholder="¿Qué pasa en esta escena? Una o dos frases."
      spellCheck
      lang="es"
      onFocus={() => (editing.current = true)}
      onBlur={() => {
        editing.current = false;
        flush.current();
      }}
      onChange={(event) => {
        const value = event.target.value;
        setDraft(value);
        pending.current = value;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => flush.current(), AUTOSAVE_DELAY_MS);
      }}
      onKeyDown={(event) => {
        // Intro sale al texto; Mayús+Intro añade una línea a la sinopsis.
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          const editor = event.currentTarget.closest(".editor-column")?.querySelector<HTMLElement>(".ProseMirror");
          editor?.focus();
        }
      }}
      className="block w-full resize-none overflow-hidden bg-transparent font-serif text-[15px] leading-normal text-ink-muted italic outline-none placeholder:text-ink-faint"
    />
    </div>
  );
}

function autoHeight(element: HTMLTextAreaElement | null) {
  if (!element) return;
  element.style.height = "auto";
  element.style.height = `${element.scrollHeight}px`;
}
