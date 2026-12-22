import { EditorContent, type Editor } from "@tiptap/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useDocView } from "../docView";
import { SCROLL_CONTAINER_ATTR } from "../tiptap/typewriterScroll";
import { EditorRibbon } from "./EditorRibbon";
import { FindBar } from "./FindBar";
import { SelectionBubble } from "./SelectionBubble";

/** Una hoja: cinta, búsqueda, regla y página. La comparten el documento único y Scrivenings. */
export function EditorFrame({
  editor,
  showToolbar,
  notice,
  children,
}: {
  editor: Editor;
  showToolbar: boolean;
  /** Aviso entre la cinta y la página. */
  notice?: ReactNode;
  /** Lo que va en la hoja antes del texto (título, sinopsis). */
  children?: ReactNode;
}) {
  const ruler = useDocView((s) => s.ruler);
  const spellcheck = useDocView((s) => s.spellcheck);
  const [find, setFind] = useState<"find" | "replace" | null>(null);
  const root = useRef<HTMLDivElement>(null);

  // Ctrl+F y Ctrl+H dentro de este panel (con el foco en el texto, la cinta o la búsqueda).
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key !== "f" && key !== "h") return;
      event.preventDefault();
      setFind(key === "f" ? "find" : "replace");
    };
    node.addEventListener("keydown", onKey);
    return () => node.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div ref={root} className="flex h-full min-h-0 flex-col">
      {showToolbar && <EditorRibbon editor={editor} onFind={setFind} />}
      {find && <FindBar editor={editor} replacing={find === "replace"} onClose={() => setFind(null)} />}
      {notice}
      <div {...{ [SCROLL_CONTAINER_ATTR]: "" }} className="editor-scroll editor-surface min-h-0 flex-1 overflow-y-auto">
        {ruler && <Ruler />}
        <div className="editor-column" spellCheck={spellcheck}>
          {children}
          <EditorContent editor={editor} />
          <SelectionBubble editor={editor} />
        </div>
      </div>
    </div>
  );
}

/** Ancho útil de una hoja carta con márgenes de 2,54 cm: algo más de 16 cm. */
const CENTIMETRES = 16;

/** Regla en centímetros; el 0 está en el margen izquierdo del texto. */
function Ruler() {
  return (
    <div aria-hidden className="doc-ruler h-[21px] overflow-hidden text-[9px] leading-[20px] text-ink-muted select-none">
      <div className="mx-auto h-full bg-surface-2">
        <div className="relative h-full overflow-hidden bg-surface-0">
          {Array.from({ length: CENTIMETRES }, (_, i) => (
            <span
              key={i}
              className="absolute inset-y-0 -translate-x-1/2 tabular-nums"
              style={{ left: `calc(${(i + 1) * 37.8}px * var(--doc-zoom, 1))` }}
            >
              {i + 1}
            </span>
          ))}
          {Array.from({ length: CENTIMETRES }, (_, i) => (
            <span
              key={i}
              className="absolute top-[7px] h-[7px] w-px bg-line-strong"
              style={{ left: `calc(${(i + 0.5) * 37.8}px * var(--doc-zoom, 1))` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
