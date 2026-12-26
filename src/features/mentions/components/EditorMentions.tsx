import { useEditorState, type Editor } from "@tiptap/react";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { useBinder } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { useEditorStoreApi } from "../../editor/editorStore";
import {
  dismissSuggestion,
  followRange,
  insertMention,
  linkOccurrences,
  setAliveSheets,
  suggestionOf,
  type Suggestion,
} from "../../editor/tiptap/mentions";
import { useShell } from "../../shell/shellStore";
import { sheetIds } from "../../story/sheetTypes";
import { titleOf } from "../../story/storyModel";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { matchSheets, newSheetName } from "../mentionModel";
import { useSheetActions } from "../useSheetActions";

/**
 * Menciones de un editor: selector al escribir `@` o `#`, clic para la vista
 * rápida (Ctrl+clic: al lado) y enlazado de lo detectado.
 */
export function EditorMentions({ editor, nodeId }: { editor: Editor; nodeId?: string }) {
  const index = useBinder((s) => s.index);
  const story = useStoryStoreApi();
  const ui = useEditorStoreApi();
  const { openBeside } = useSheetActions();
  const suggestion = useEditorState({ editor, selector: ({ editor: e }) => suggestionOf(e.state) });

  const alive = useMemo(() => new Set(sheetIds(index)), [index]);
  const latest = useRef({ alive, openBeside });
  useEffect(() => {
    latest.current = { alive, openBeside };
  });
  useEffect(() => setAliveSheets(editor, alive), [editor, alive]);

  useEffect(() => {
    const { dom } = editor.view;
    const onClick = (event: MouseEvent) => {
      const mention = (event.target as Element).closest?.<HTMLElement>("[data-mention]");
      const id = mention?.dataset.mention;
      // Con texto seleccionado se está arrastrando, no pulsando la mención.
      if (!mention || !id || !latest.current.alive.has(id) || !editor.state.selection.empty) return;
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        latest.current.openBeside(id);
      } else {
        const box = mention.getBoundingClientRect();
        story.getState().openPeek({ nodeId: id, x: box.left, y: box.bottom });
      }
    };
    const onBlur = () => {
      if (suggestionOf(editor.state)) dismissSuggestion(editor);
    };
    dom.addEventListener("click", onClick);
    editor.on("blur", onBlur);
    return () => {
      dom.removeEventListener("click", onClick);
      editor.off("blur", onBlur);
    };
  }, [editor, story]);

  useEffect(
    () =>
      ui.subscribe((s, prev) => {
        const request = s.linkRequest;
        if (!request || request === prev.linkRequest || editor.isDestroyed) return;
        if (nodeId !== undefined && nodeId !== request.nodeId) return;
        const linked = linkOccurrences(editor, request.texts, request.targetId, request.nodeId);
        if (linked === 0 && nodeId !== undefined) {
          useShell.getState().notify({
            tone: "info",
            title: "No se ha enlazado nada",
            body: "El texto ha cambiado o está dentro de un enlace o de código.",
          });
        }
      }),
    [ui, editor, nodeId],
  );

  return suggestion && <MentionMenu key={suggestion.from} editor={editor} suggestion={suggestion} />;
}

const MENU_WIDTH = 272;

function MentionMenu({ editor, suggestion }: { editor: Editor; suggestion: Suggestion }) {
  const index = useBinder((s) => s.index);
  const sheets = useStory((s) => s);
  const { create } = useSheetActions();
  const kind = suggestion.trigger === "@" ? "character" : "world";
  const matches = matchSheets(index, sheets, kind, suggestion.query);
  const newName = newSheetName(kind, suggestion.query, matches);
  const count = matches.length + (newName ? 1 : 0);
  // La ficha nueva nunca va elegida de entrada: Intro la crearía sin querer.
  const [chosen, setChosen] = useState<{ query: string; at: number } | null>(null);
  const active = chosen?.query === suggestion.query ? chosen.at : matches.length > 0 ? 0 : -1;

  const pick = async (at: number) => {
    const match = matches[at];
    if (match) {
      insertMention(editor, suggestion, match.name, match.id);
    } else if (newName) {
      dismissSuggestion(editor);
      const range = followRange(editor, suggestion);
      const id = await create(kind, newName);
      const now = range();
      if (id && now) insertMention(editor, now, newName, id);
    }
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (!editor.view.dom.contains(event.target as Node)) return;
    const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (event.key === "Escape") dismissSuggestion(editor);
    else if (step) setChosen({ query: suggestion.query, at: active < 0 && step < 0 ? count - 1 : (active + step + count) % count });
    else if ((event.key === "Enter" || event.key === "Tab") && active >= 0) void pick(active);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
  const handler = useRef(onKey);
  useEffect(() => {
    handler.current = onKey;
  });
  const open = count > 0;
  useEffect(() => {
    if (!open) return;
    const listen = (event: KeyboardEvent) => handler.current(event);
    window.addEventListener("keydown", listen, true);
    return () => window.removeEventListener("keydown", listen, true);
  }, [open]);

  if (!open) return null;
  const box = coordsAt(editor, suggestion.from);
  const above = box.bottom > window.innerHeight * 0.6;
  return createPortal(
    <ul
      role="listbox"
      aria-label="Fichas"
      className="fixed z-50 max-h-72 overflow-y-auto rounded-lg border border-line bg-surface-0 p-1 shadow-[0_8px_24px_rgb(60_40_20/0.18)]"
      style={{
        width: MENU_WIDTH,
        left: Math.max(8, Math.min(box.left, window.innerWidth - MENU_WIDTH - 8)),
        ...(above ? { bottom: window.innerHeight - box.top + 6 } : { top: box.bottom + 6 }),
      }}
    >
      {matches.map(({ id, name }, i) => (
        <Option key={id} active={i === active} onPick={() => void pick(i)}>
          <NodeIcon node={index.nodes[id]!} />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          {name !== titleOf(index, id) && <span className="truncate text-xs text-ink-muted">{titleOf(index, id)}</span>}
        </Option>
      ))}
      {newName && (
        <Option active={active === matches.length} onPick={() => void pick(matches.length)}>
          <Plus aria-hidden className="size-4 shrink-0 text-accent" />
          <span className="min-w-0 flex-1 truncate">
            {kind === "character" ? "Crear personaje" : "Crear elemento"} «{newName}»
          </span>
        </Option>
      )}
    </ul>,
    document.body,
  );
}

function Option({ active, onPick, children }: { active: boolean; onPick(): void; children: React.ReactNode }) {
  return (
    <li
      role="option"
      aria-selected={active}
      // El foco se queda en el texto.
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      className={`flex min-h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-[13px] ${
        active ? "bg-accent-soft text-accent-strong" : "hover:bg-surface-1"
      }`}
    >
      {children}
    </li>
  );
}

function coordsAt(editor: Editor, pos: number): { left: number; top: number; bottom: number } {
  try {
    return editor.view.coordsAtPos(pos);
  } catch {
    return editor.view.dom.getBoundingClientRect();
  }
}
