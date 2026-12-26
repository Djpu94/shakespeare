import { EditorContent, type Editor } from "@tiptap/react";
import { useContext, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { EditorMentions } from "../../mentions/components/EditorMentions";
import { useDocView } from "../docView";
import { useEditorUi } from "../editorStore";
import { PaneContext, ribbonPane, useRibbon } from "../ribbonStore";
import { SCROLL_CONTAINER_ATTR } from "../tiptap/typewriterScroll";
import { EditorRibbon } from "./EditorRibbon";
import { FindBar } from "./FindBar";
import { SelectionBubble } from "./SelectionBubble";

/** Una hoja: cinta, búsqueda, regla y página. La comparten el documento único y Scrivenings. */
export function EditorFrame({
  editor,
  nodeId,
  showToolbar,
  notice,
  children,
}: {
  editor: Editor;
  /** Documento que edita; sin él, son varios (Scrivenings). */
  nodeId?: string;
  showToolbar: boolean;
  /** Aviso entre la cinta y la página. */
  notice?: ReactNode;
  /** Lo que va en la hoja antes del texto (título, sinopsis). */
  children?: ReactNode;
}) {
  const ruler = useDocView((s) => s.ruler);
  const spellcheck = useDocView((s) => s.spellcheck);
  const [find, setFind] = useState<{ mode: "find" | "replace"; query?: string } | null>(null);
  const openFind = (mode: "find" | "replace", query?: string) => setFind({ mode, query });
  const slot = useRibbon((s) => s.slot);
  const pane = useContext(PaneContext);
  const served = useEditorUi((s) => ribbonPane(s) === pane);

  // Ctrl+F y Ctrl+H dentro de este panel: el texto, la búsqueda o su cinta (los
  // eventos de React llegan aquí también desde el portal).
  const onKeyDown = (event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key !== "f" && key !== "h") return;
    event.preventDefault();
    openFind(key === "f" ? "find" : "replace");
  };
  const ribbon = <EditorRibbon editor={editor} onFind={openFind} />;

  return (
    <div onKeyDown={onKeyDown} className="flex h-full min-h-0 flex-col">
      {showToolbar &&
        (slot ? served && createPortal(ribbon, slot) : <div className="ribbon-slot @container/ribbon shrink-0 border-b border-line">{ribbon}</div>)}
      {find && <FindBar key={find.query} editor={editor} replacing={find.mode === "replace"} initialQuery={find.query} onClose={() => setFind(null)} />}
      {notice}
      <div {...{ [SCROLL_CONTAINER_ATTR]: "" }} className="editor-scroll editor-surface min-h-0 flex-1 overflow-y-auto">
        {ruler && <Ruler />}
        <div className="editor-column" spellCheck={spellcheck}>
          {children}
          <EditorContent editor={editor} />
          <SelectionBubble editor={editor} />
          <EditorMentions editor={editor} nodeId={nodeId} />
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
