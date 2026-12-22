import { CornerDownLeft, Search, TextSearch, Zap } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { call } from "../../lib/tauri/call";
import type { SearchHit } from "../../types/backend";
import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { NodeIcon } from "../binder/components/NodeIcon";
import { Highlighted } from "../binder/components/SearchResultList";
import { ancestorsOf, isInTrash, type BinderIndex } from "../binder/binderModel";
import { splitTitle } from "../binder/sceneLabel";
import { formatNumber } from "../stats/statsModel";
import { useStory } from "../story/storyStore";
import { useShortcutActions, type ShellAction } from "./shortcuts";
import { useShell } from "./shellStore";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

type Item =
  | { kind: "doc"; id: string; title: string; nodeId: string }
  | { kind: "text"; id: string; title: string; snippet: string; nodeId: string }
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
  const totals = useBinder((s) => s.totals);
  const statuses = useBinder((s) => s.snapshot?.taxonomy.statuses);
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
    const found = Object.values(index.nodes).filter(
      (n) => !n.role && n.kind !== "folder" && !isInTrash(index, n.id) && (!q || fold(n.title).includes(q)),
    );
    const docs: Item[] = found
      .slice(0, q ? 8 : 5)
      .map((n) => ({ kind: "doc", id: `t:${n.id}`, title: n.title, nodeId: n.id }));
    const text: Item[] = hits.map((h) => ({
      kind: "text",
      id: `x:${h.nodeId}`,
      title: h.title,
      nodeId: h.nodeId,
      snippet: h.snippet,
    }));
    const acts: Item[] = actions
      .filter((a) => a.available !== false && (!q || fold(a.label).includes(q)))
      .map((a: ShellAction) => ({ kind: "action", id: `a:${a.id}`, title: a.label, keys: a.keys, run: a.run }));
    return { docs, found: found.length, text, acts };
  }, [index, hits, actions, query]);

  const flat = [...items.docs, ...items.text, ...items.acts];
  const current = Math.min(cursor, Math.max(0, flat.length - 1));

  useEffect(() => setCursor(0), [query]);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${current}"]`)?.scrollIntoView({ block: "nearest" });
  }, [current]);

  const choose = (item: Item | undefined) => {
    if (!item) return;
    close();
    if (item.kind !== "action") {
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

  const row = (item: Item) => {
    const i = flat.indexOf(item);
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
        className={`flex cursor-default items-start gap-2.5 rounded-md px-2.5 py-2 text-[13px] ${on ? "bg-accent-soft" : ""}`}
      >
        <span className="grid h-5 w-4 shrink-0 place-items-center text-ink-muted">
          {item.kind === "action" ? (
            <Zap className="size-4" strokeWidth={1.6} aria-hidden />
          ) : item.kind === "text" ? (
            <TextSearch className="size-4" strokeWidth={1.6} aria-hidden />
          ) : (
            <NodeIcon node={index.nodes[item.nodeId]!} />
          )}
        </span>
        <span className="min-w-0 flex-1 leading-5">
          {item.kind === "action" && item.title}
          {item.kind === "text" && (
            <span className="line-clamp-2">
              “<Highlighted text={item.snippet} />” — {item.title}
            </span>
          )}
          {item.kind === "doc" && (
            <>
              <span className="line-clamp-2">
                <b className="font-semibold">{item.title}</b>
                {whereIs(index, item.nodeId) && ` — ${whereIs(index, item.nodeId)}`}
                <span className="tabular-nums">
                  {" "}
                  ({formatNumber(totals[item.nodeId] ?? 0)} palabras
                  {statusOf(item.nodeId) && ` • ${statusOf(item.nodeId)}`})
                </span>
              </span>
              {index.nodes[item.nodeId]!.synopsis && (
                <span className="block truncate text-xs text-ink-muted">{index.nodes[item.nodeId]!.synopsis}</span>
              )}
            </>
          )}
        </span>
        <span className="flex h-5 shrink-0 items-center gap-1">
          {item.kind === "action" &&
            item.keys?.map((k) => (
              <span key={k} className="kbd">
                {k}
              </span>
            ))}
          {on && item.kind !== "action" && <CornerDownLeft className="size-3.5 text-ink-soft" aria-label="Intro" />}
        </span>
      </div>
    );
  };
  const statusOf = (id: string) => statuses?.find((t) => t.id === index.nodes[id]?.statusId)?.name;
  const searching = query.trim() !== "";

  return (
    <div
      className="overlay items-start !px-3 pt-[min(12vh,6rem)]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div role="dialog" aria-modal="true" aria-label="Buscar o ir a…" className="dlg w-full max-w-[42rem] overflow-hidden">
        <div className="flex items-center relative border-b border-line bg-canvas p-4 [&>input]:h-10">
          <Search className="pointer-events-none absolute ml-3 size-4 text-ink-muted" aria-hidden />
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
            className="min-w-0 flex-1 rounded-lg border border-focus bg-card pr-28 pl-9 text-[15px] shadow-[0_0_0_3px] shadow-focus/20 outline-none placeholder:text-ink-faint focus-visible:outline-none"
          />
          <span className="pointer-events-none absolute right-7 text-right text-xs text-ink-muted">Esc para cerrar</span>
        </div>
        <div
          ref={list}
          id="palette-list"
          role="listbox"
          aria-label="Resultados"
          className="max-h-[min(30rem,62vh)] overflow-y-auto [&>div+div]:border-t [&>div+div]:border-line"
        >
          <Group title="Documentos y escenas" count={searching ? items.found : null} items={items.docs} row={row} />
          <Group title="Coincidencias en el texto" count={items.text.length} items={items.text} row={row} />
          <Group title="Acciones de la aplicación" count={searching ? items.acts.length : null} items={items.acts} row={row} />
          {flat.length === 0 && <p className="px-3.5 py-8 text-center text-sm text-ink-muted">Nada coincide con «{query}».</p>}
        </div>
        <p className="border-t border-line bg-canvas px-4 py-2.5 text-xs text-ink-muted">
          ↑↓ Navegar • ↵ Abrir • Esc Cancelar • {isMac ? "⌘" : "Ctrl+"}K para buscar en todo el proyecto
        </p>
      </div>
    </div>
  );
}

function Group({
  title,
  count,
  items,
  row,
}: {
  title: string;
  count: number | null;
  items: Item[];
  row(item: Item): React.ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <div role="group" aria-label={title} className="p-1.5">
      <p className="section-label flex justify-between px-2.5 pt-1.5 pb-1.5">
        {title}
        {count !== null && (
          <span className="tracking-normal normal-case">
            {count} {count === 1 ? "coincidencia" : "coincidencias"}
          </span>
        )}
      </p>
      {items.map(row)}
    </div>
  );
}

/** «Acto I › Capítulo 1»: las carpetas por encima, sin la raíz. */
function whereIs(index: BinderIndex, id: string): string {
  const parents = ancestorsOf(index, id);
  const named = parents.filter((a) => index.nodes[a]?.role == null);
  return (named.length > 0 ? named : parents)
    .map((a) => splitTitle(index.nodes[a]?.title ?? ""))
    .map(({ prefix, name }) => prefix ?? name)
    .join(" › ");
}
