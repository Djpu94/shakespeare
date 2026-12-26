import { useEffect, useRef } from "react";

import { useSynopsisDraft } from "../../binder/useSynopsisDraft";

/** Sinopsis del nodo, encima del texto. */
export function SynopsisField({ nodeId }: { nodeId: string }) {
  const { draft, change, onFocus, onBlur } = useSynopsisDraft(nodeId);
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => autoHeight(area.current), [draft]);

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
      onFocus={onFocus}
      onBlur={onBlur}
      onChange={(event) => change(event.target.value)}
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
