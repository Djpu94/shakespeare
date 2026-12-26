import { Columns2, IdCard } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import type { FieldValue } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { SheetPortrait } from "../../media/components/SheetPortrait";
import { mediaUrl } from "../../media/mediaModel";
import { useOpenSheet } from "../../story/components/storyFields";
import { fieldDef, templateOf } from "../../story/sheetTemplates";
import { sheetTypeInfo, sheetTypeOf } from "../../story/sheetTypes";
import { titleOf } from "../../story/storyModel";
import { characterOf, useStory, useStoryStoreApi, worldEntryOf, type Peek } from "../../story/storyStore";
import { useSheetActions } from "../useSheetActions";

/** Lo justo de una ficha para seguir escribiendo; Esc o seguir tecleando la cierra. */
export function QuickView() {
  const peek = useStory((s) => s.peek);
  const known = useBinder((s) => peek !== null && peek.nodeId in s.index.nodes);
  return peek && known ? <Card key={`${peek.nodeId}-${peek.x}-${peek.y}`} peek={peek} /> : null;
}

const MARGIN = 8;
const WIDTH = 320;
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

function Card({ peek: { nodeId, x, y } }: { peek: Peek }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const type = useStory((s) => sheetTypeOf(index, s, nodeId));
  const character = useStory((s) => characterOf(s, nodeId));
  const entry = useStory((s) => worldEntryOf(s, nodeId));
  const custom = useStory((s) => s.story?.templates);
  const openSheet = useOpenSheet();
  const { openBeside } = useSheetActions();
  const card = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(y + MARGIN);

  // Si no cabe debajo, sube lo necesario.
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight ?? 0;
    setTop(Math.max(MARGIN, Math.min(y + MARGIN, window.innerHeight - height - MARGIN)));
  }, [y]);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const close = () => story.getState().closePeek();
    const onPointer = (event: PointerEvent) => {
      if (!card.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      const inside = card.current?.contains(target) ?? false;
      if (event.key === "Escape" || (event.key === " " && target.getAttribute("role") === "tree")) {
        event.preventDefault();
        event.stopPropagation();
        close();
        if (inside) before?.focus?.();
      } else if (event.key === "Tab" && !inside && !event.shiftKey) {
        event.preventDefault();
        event.stopPropagation();
        card.current?.querySelector("button")?.focus();
      } else if (!inside && !MODIFIERS.has(event.key)) {
        close();
      }
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [story]);

  const node = index.nodes[nodeId]!;
  const isCharacter = type?.startsWith("character.") ?? false;
  const fields = isCharacter ? character.fields : entry.fields;
  const show = isCharacter ? ["voice", "limits"] : templateOf({ type: "world", value: entry.category }, custom).always;
  const rows = show.map((id) => ({ label: fieldDef(id, undefined, custom?.fields).label, text: plain(fields[id], (ref) => titleOf(index, ref)) }));
  if (!isCharacter) rows.push({ label: "Reglas", text: entry.rules });
  const filled = rows.filter((r) => r.text);
  const cover = isCharacter ? undefined : entry.media.images[0];

  return (
    <div
      ref={card}
      role="dialog"
      aria-label={`Vista rápida: ${node.title}`}
      className="fixed z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-line bg-surface-0 shadow-[0_12px_32px_rgb(60_40_20/0.22)]"
      style={{ width: WIDTH, maxWidth: `calc(100vw - ${2 * MARGIN}px)`, top, left: Math.max(MARGIN, Math.min(x, window.innerWidth - WIDTH - MARGIN)) }}
    >
      {cover && <img alt="" src={mediaUrl(cover)} className="h-28 w-full object-cover" />}
      <div className="space-y-3 p-4">
        <header className="flex items-center gap-3">
          {isCharacter ? <SheetPortrait nodeId={nodeId} name={node.title} className="size-12 text-base" /> : <NodeIcon node={node} />}
          <div className="min-w-0 flex-1">
            <p className="font-serif text-lg leading-tight font-semibold [overflow-wrap:anywhere]">{node.title}</p>
            {type && <p className="text-xs text-ink-muted">{sheetTypeInfo(type).label}</p>}
          </div>
        </header>
        {node.synopsis && <p className="text-[13px] leading-relaxed">{node.synopsis}</p>}
        {filled.length > 0 && (
          <dl className="space-y-2 text-[13px]">
            {filled.map((r) => (
              <div key={r.label}>
                <dt className="section-label">{r.label}</dt>
                <dd className="line-clamp-4 leading-relaxed whitespace-pre-line">{r.text}</dd>
              </div>
            ))}
          </dl>
        )}
        {!node.synopsis && filled.length === 0 && <p className="text-xs text-ink-muted">La ficha aún está vacía.</p>}
        <footer className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              story.getState().closePeek();
              openSheet(nodeId);
            }}
          >
            <IdCard aria-hidden className="size-3.5" /> Abrir ficha
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openBeside(nodeId)}>
            <Columns2 aria-hidden className="size-3.5" /> Abrir al lado
          </button>
        </footer>
      </div>
    </div>
  );
}

function plain(value: FieldValue | undefined, title: (nodeId: string) => string): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.join("\n");
  return "nodeId" in value && typeof value.nodeId === "string" ? title(value.nodeId) : "";
}
