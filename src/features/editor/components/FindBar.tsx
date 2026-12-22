import { useEditorState, type Editor } from "@tiptap/react";
import { ChevronDown, ChevronUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useShell } from "../../shell/shellStore";
import { clearFind, findState, replaceAll, replaceCurrent, setFindQuery, stepMatch } from "../tiptap/findReplace";
import { IconButton } from "./IconButton";

/** Buscar (Ctrl+F) y reemplazar (Ctrl+H) en el documento abierto. */
export function FindBar({
  editor,
  replacing,
  initialQuery,
  onClose,
}: {
  editor: Editor;
  replacing: boolean;
  /** Lo que se busca al abrir; sin él, la selección. */
  initialQuery?: string;
  onClose(): void;
}) {
  const [query, setQuery] = useState(() => {
    if (initialQuery !== undefined) return initialQuery;
    const { from, to } = editor.state.selection;
    const selected = editor.state.doc.textBetween(from, to, "\n");
    return selected.includes("\n") ? "" : selected.slice(0, 100);
  });
  const [replacement, setReplacement] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { count, current } = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const find = findState(e);
      return { count: find.matches.length, current: find.current };
    },
  });

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [replacing]);
  useEffect(() => {
    if (!editor.isDestroyed) setFindQuery(editor, query);
  }, [editor, query]);
  useEffect(
    () => () => {
      if (!editor.isDestroyed) clearFind(editor);
    },
    [editor],
  );

  const close = () => {
    onClose();
    // Tras desmontar (que deja seleccionada la coincidencia), de vuelta al texto.
    requestAnimationFrame(() => !editor.isDestroyed && editor.commands.focus());
  };

  return (
    <div
      role="search"
      aria-label="Buscar en el documento"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          close();
        }
      }}
      className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-canvas px-3 py-1.5 text-xs"
    >
      <div className="field flex h-8 min-h-0 w-64 max-w-full items-center gap-2">
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            stepMatch(editor, e.shiftKey ? -1 : 1);
          }}
          placeholder="Buscar en el documento"
          aria-label="Buscar en el documento"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-ink-faint"
        />
        <span aria-live="polite" className="shrink-0 text-ink-muted tabular-nums">
          {query ? (count ? `${current + 1} de ${count}` : "Sin resultados") : ""}
        </span>
      </div>
      <div className="flex">
        <IconButton label="Coincidencia anterior (Mayús+Intro)" disabled={count === 0} onClick={() => stepMatch(editor, -1)}>
          <ChevronUp className="size-4" />
        </IconButton>
        <IconButton label="Coincidencia siguiente (Intro)" disabled={count === 0} onClick={() => stepMatch(editor, 1)}>
          <ChevronDown className="size-4" />
        </IconButton>
      </div>
      {replacing && (
        <>
          <input
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              replaceCurrent(editor, replacement);
            }}
            placeholder="Reemplazar por"
            aria-label="Reemplazar por"
            className="field h-8 min-h-0 w-52 max-w-full text-xs"
          />
          <button type="button" className="btn btn-sm" disabled={count === 0} onClick={() => replaceCurrent(editor, replacement)}>
            Reemplazar
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={count === 0}
            onClick={() => {
              const n = replaceAll(editor, replacement);
              useShell.getState().notify({
                tone: "success",
                title: n === 1 ? "1 reemplazo hecho" : `${n} reemplazos hechos`,
                action: { label: "Deshacer", run: () => !editor.isDestroyed && editor.commands.undo() },
              });
            }}
          >
            Reemplazar todo
          </button>
        </>
      )}
      <span className="flex-1" />
      <IconButton label="Cerrar la búsqueda (Esc)" onClick={close}>
        <X className="size-4" />
      </IconButton>
    </div>
  );
}
