import { BookmarkPlus, Search, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { useBinder, useBinderStoreApi, type SearchMode } from "../binderStore";
import { NameInput } from "./NameInput";

const SEARCH_DEBOUNCE_MS = 250;

const MODES: { mode: SearchMode; label: string; hint: string }[] = [
  { mode: "title", label: "Título", hint: "Filtrar el árbol por título" },
  { mode: "text", label: "Texto", hint: "Buscar en todo el texto (FTS5)" },
];

/** Filtro rápido por título o búsqueda de texto completo, con opción de guardarla como colección. */
export function BinderSearchBar() {
  const store = useBinderStoreApi();
  const filter = useBinder((s) => s.filter);
  const searchMode = useBinder((s) => s.searchMode);
  const [naming, setNaming] = useState(false);

  // Búsqueda FTS con debounce; el store descarta respuestas obsoletas.
  useEffect(() => {
    if (searchMode !== "text") return;
    const timer = setTimeout(() => void store.getState().runSearch(filter), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [filter, searchMode, store]);

  const actions = store.getState();
  const hasQuery = filter.trim() !== "";

  return (
    <div className="flex flex-col gap-1.5 px-3 pb-2">
      <div className="flex items-center gap-1.5 rounded-md border border-line bg-surface-0 px-2 focus-within:border-accent/60">
        <Search aria-hidden className="size-3.5 shrink-0 text-ink-muted" />
        <input
          type="search"
          value={filter}
          onChange={(e) => actions.setFilter(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && actions.setFilter("")}
          placeholder={searchMode === "title" ? "Filtrar por título…" : "Buscar en el texto…"}
          aria-label="Buscar en el binder"
          className="h-7 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-muted [&::-webkit-search-cancel-button]:hidden"
        />
        {hasQuery && (
          <>
            <IconButton label="Guardar búsqueda como colección" onClick={() => setNaming(true)}>
              <BookmarkPlus className="size-3.5" />
            </IconButton>
            <IconButton label="Limpiar búsqueda" onClick={() => actions.setFilter("")}>
              <X className="size-3.5" />
            </IconButton>
          </>
        )}
      </div>

      {naming && (
        <NameInput
          initialValue={filter}
          ariaLabel="Nombre de la colección inteligente"
          placeholder="Nombre de la colección"
          onCommit={(name) => {
            setNaming(false);
            void actions.saveSearchAsCollection(name);
          }}
          onCancel={() => setNaming(false)}
        />
      )}

      <div role="radiogroup" aria-label="Modo de búsqueda" className="flex gap-1 text-xs">
        {MODES.map(({ mode, label, hint }) => (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={searchMode === mode}
            title={hint}
            onClick={() => actions.setSearchMode(mode)}
            className={`rounded px-2 py-0.5 ${searchMode === mode ? "bg-surface-3 text-ink" : "text-ink-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function IconButton({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="grid size-5 place-items-center rounded text-ink-muted hover:bg-surface-2 hover:text-ink"
    >
      {children}
    </button>
  );
}
