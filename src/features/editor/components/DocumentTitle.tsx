import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useBinder, useBinderStoreApi } from "../../binder/binderStore";

function fit(el: HTMLTextAreaElement) {
  el.style.height = "auto";
  el.style.height = `${el.scrollHeight}px`;
}

/**
 * Título del documento sobre el texto (Newsreader 34 px, tablero p00). Se
 * edita en el sitio: Intro o salir del campo renombra el nodo del binder.
 */
export function DocumentTitle({ nodeId }: { nodeId: string }) {
  const binder = useBinderStoreApi();
  const stored = useBinder((s) => s.index.nodes[nodeId]?.title ?? "");
  const locked = useBinder((s) => s.index.nodes[nodeId]?.role != null);
  const [draft, setDraft] = useState(stored);
  const [editing, setEditing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  // Crece con el texto: los títulos largos se parten en varias líneas.
  useLayoutEffect(() => {
    if (area.current) fit(area.current);
  }, [draft]);

  // Y con el ancho: al estrechar la hoja, o al mostrarse tras medirse oculto.
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = 0;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit(el);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!editing) setDraft(stored);
  }, [stored, editing]);

  const commit = () => {
    setEditing(false);
    const title = draft.trim();
    if (!title) setDraft(stored);
    else if (title !== stored) void binder.getState().commitRename(nodeId, title);
  };

  return (
    <textarea
      ref={area}
      rows={1}
      value={draft}
      readOnly={locked}
      aria-label="Título del documento"
      spellCheck
      lang="es"
      onFocus={() => setEditing(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          e.currentTarget.closest(".editor-column")?.querySelector<HTMLElement>(".ProseMirror")?.focus();
        } else if (e.key === "Escape") {
          setDraft(stored);
          setEditing(false);
          e.currentTarget.blur();
        }
      }}
      className="doc-title mb-5 block w-full resize-none overflow-hidden bg-transparent font-serif text-[2.125rem] leading-tight font-semibold tracking-[-0.01em] text-ink outline-none placeholder:text-ink-faint"
    />
  );
}
