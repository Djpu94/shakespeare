import { CornerDownLeft, FileText, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { call } from "../../lib/tauri/call";
import type { SearchHit } from "../../types/backend";
import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { NodeIcon } from "../binder/components/NodeIcon";
import { Highlighted } from "../binder/components/SearchResultList";
import { isInTrash } from "../binder/binderModel";
import { useStory } from "../story/storyStore";
import { useShortcutActions, type ShellAction } from "./shortcuts";
import { useShell } from "./shellStore";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

type Item =
  | { kind: "doc"; id: string; title: string; detail?: ReactNode; nodeId: string }
  | { kind: "action"; id: string; title: string; keys?: string[]; run(): void };

/** Normaliza para buscar sin tildes ni mayúsculas. */
function fold(text: string) {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

/**
 * Búsqueda rápida y comandos (Ctrl/⌘ K): documentos por título, coincidencias
 * en el texto (FTS) y acciones de la ventana (tablero p14).
 */
export function CommandPalette() {
  const close = useShell((s) => s.close);
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const actions = useShortcutActions();
  const writing = useStory((s) => s.section === "writing");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [cursor, setCursor] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const previous = useRef<HTMLElement | null>(typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null));

  // Texto completo con un pequeño retardo; descarta respuestas viejas.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    let live = true;
    const timer = setTimeout(() => {
      call("search_binder", { query: q, limit: 6 }).then(
        (result) => live && setHits(result),
        () => live && setHits([]),
      );
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  const items = useMemo(() => {
    const q = fold(query.trim());
    const titles: Item[] = Object.values(index.nodes)
      .filter((n) => !n.role && n.kind !== "folder" && !isInTrash(index, n.id) && (!q || fold(n.title).includes(q)))
      .slice(0, q ? 8 : 5)
      .map((n) => ({ kind: "doc", id: `t:${n.id}`, title: n.title, nodeId: n.id }));
    const seen = new Set(titles.map((t) => (t.kind === "doc" ? t.nodeId : "")));
    const text: Item[] = hits
      .filter((h) => !seen.has(h.nodeId))
      .map((h) => ({ kind: "doc", id: `x:${h.nodeId}`, title: h.title, nodeId: h.nodeId, detail: <Highlighted text={h.snippet} /> }));
    const acts: Item[] = actions
      .filter((a) => a.available !== false && (!q || fold(a.label).includes(q)))
      .map((a: ShellAction) => ({ kind: "action", id: `a:${a.id}`, title: a.label, keys: a.keys, run: a.run }));
    return { docs: [...titles, ...text], acts };
  }, [index, hits, actions, query]);

  const flat = [...items.docs, ...items.acts];
  const current = Math.min(cursor, Math.max(0, flat.length - 1));

  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    close();
    if (item.kind === "doc") {
      if (!writing) actions.find((a) => a.id === "view-editor")?.run();
      binder.getState().select(item.nodeId, "replace", [item.nodeId]);
    } else {
      // Tras cerrar: algunas acciones abren otro diálogo.
      queueMicrotask(item.run);
    }
  };

  // Foco al campo al montar (también tras el doble montaje de StrictMode) y
  // de vuelta a donde estaba al cerrar.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    const back = previous.current;
    return () => back?.focus?.();
  }, []);

  let n = -1;
  const row = (item: Item) => {
    n += 1;
    const i = n;
    const on = i === current;
    return (
      <div
        key={item.id}
        role="option"
        aria-selected={on}
        data-index={i}
        onMouseMove={() => setCursor(i)}
        onMouseDown={(e) => {
          e.preventDefault();
          choose(item);
        }}
        className={`flex min-h-11 cursor-default items-center gap-3 rounded-[10px] px-3.5 py-2 text-sm ${on ? "bg-accent-soft" : ""}`}
      >
        {item.kind === "doc" ? (
          <>
            {index.nodes[item.nodeId] ? <NodeIcon node={index.nodes[item.nodeId]!} /> : <FileText className="size-4 text-ink-faint" />}
            <b className="shrink-0 font-semibold">{item.title}</b>
            {item.detail && <span className="min-w-0 truncate text-[13px] text-ink-soft">{item.detail}</span>}
            {!item.detail && <Path id={item.nodeId} />}
          </>
        ) : (
          <span>{item.title}</span>
        )}
        <span className="ml-auto flex shrink-0 gap-1">
          {item.kind === "action" && item.keys?.map((k) => <span key={k} className="kbd">{k}</span>)}
          {on && item.kind === "doc" && (
            <span className="kbd">
              <CornerDownLeft className="size-3" aria-label="Intro" />
            </span>
          )}
        </span>
      </div>
    );
  };

  return (
    <div
      className="overlay items-start pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Buscar o ir a…" className="dlg w-full max-w-[42rem] overflow-hidden">
        <div className="flex h-15 items-center gap-3 border-b border-line px-5">
          <Search className="size-[18px] shrink-0 text-ink-muted" aria-hidden />
          <input
            ref={input}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(flat.length - 1, c + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(flat[current]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
            }}
            placeholder="Buscar documentos, texto o acciones…"
            aria-label="Buscar documentos, texto o acciones"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            className="h-full min-w-0 flex-1 bg-transparent text-[17px] outline-none placeholder:text-ink-faint focus-visible:outline-none"
          />
          <span className="kbd">Esc</span>
        </div>
        <div ref={list} id="palette-list" role="listbox" aria-label="Resultados" className="flex max-h-[min(28rem,60vh)] flex-col gap-0.5 overflow-y-auto p-2.5">
          {items.docs.length > 0 && <p className="section-label px-3.5 pt-1.5 pb-1">{query.trim() ? "Documentos y texto" : "Documentos"}</p>}
          {items.docs.map(row)}
          {items.acts.length > 0 && <p className="section-label px-3.5 pt-2.5 pb-1">Acciones</p>}
          {items.acts.map(row)}
          {flat.length === 0 && <p className="px-3.5 py-6 text-center text-sm text-ink-muted">Nada coincide con «{query}».</p>}
        </div>
        <div className="flex items-center gap-4 border-t border-line-soft bg-panel px-5 py-2 text-xs text-ink-muted">
          <span>
            <span className="kbd">↑</span> <span className="kbd">↓</span> moverse
          </span>
          <span>
            <span className="kbd">↵</span> abrir
          </span>
          <span className="ml-auto">{isMac ? "⌘" : "Ctrl"} K en cualquier momento</span>
        </div>
      </div>
    </div>
  );
}

function Path({ id }: { id: string }) {
  const index = useBinder((s) => s.index);
  const parent = index.nodes[id]?.parentId;
  const title = parent ? index.nodes[parent]?.title : null;
  return title ? <span className="truncate text-[13px] text-ink-muted">{title}</span> : null;
}
