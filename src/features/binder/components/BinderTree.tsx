import { TriangleAlert, X } from "lucide-react";
import { useEffect } from "react";

import { ancestorsOf } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { BinderSearchBar } from "./BinderSearchBar";
import { BinderToolbar } from "./BinderToolbar";
import { BinderTreeView } from "./BinderTreeView";
import { CollectionSelector } from "./CollectionSelector";
import { SearchResultList } from "./SearchResultList";

/**
 * Panel del binder: acciones, búsqueda (título / texto completo), selector de
 * colecciones y el árbol. Carga el binder del proyecto abierto al montarse.
 */
export function BinderTree() {
  const store = useBinderStoreApi();
  const status = useBinder((s) => s.status);
  const error = useBinder((s) => s.error);
  const showSearchResults = useBinder((s) => s.searchMode === "text" && s.filter.trim() !== "");

  useEffect(() => {
    if (store.getState().status === "idle") void store.getState().load();
  }, [store]);

  return (
    <nav aria-label="Binder" className="flex h-full min-h-0 flex-col bg-surface-1 text-ink">
      <header className="flex items-center justify-between px-3 pt-3 pb-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">Binder</h2>
      </header>

      <BinderToolbar />
      <BinderSearchBar />
      <CollectionSelector />

      {error && (
        <div role="alert" className="mx-2 mt-2 flex items-start gap-2 rounded-md border border-rose-500/40 bg-rose-500/10 px-2 py-1.5 text-xs text-rose-200">
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          <span className="flex-1">{error.message}</span>
          <button
            type="button"
            aria-label="Descartar error"
            onClick={() => store.getState().dismissError()}
            className="text-rose-200/70 hover:text-rose-100"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {status === "loading" && <p className="px-4 py-6 text-sm text-ink-muted">Cargando binder…</p>}
        {status === "error" && (
          <div className="px-4 py-6 text-sm text-ink-muted">
            No se pudo cargar el binder.{" "}
            <button type="button" className="text-accent underline" onClick={() => void store.getState().load()}>
              Reintentar
            </button>
          </div>
        )}
        {status === "ready" && (showSearchResults ? <SearchResultList /> : <BinderTreeView />)}
      </div>

      <BinderFooter />
    </nav>
  );
}

function BinderFooter() {
  const selected = useBinder((s) => s.selectedIds);
  const totals = useBinder((s) => s.totals);
  const index = useBinder((s) => s.index);
  const manuscript = index.roots.manuscript;

  // Solo los nodos sin antepasado seleccionado: sus totales ya incluyen a los hijos.
  const chosen = new Set(selected);
  const topLevel = selected.filter((id) => !ancestorsOf(index, id).some((a) => chosen.has(a)));
  const words = selected.length > 0
    ? topLevel.reduce((sum, id) => sum + (totals[id] ?? 0), 0)
    : manuscript ? (totals[manuscript] ?? 0) : 0;
  const label = selected.length > 1
    ? `${selected.length} elementos · ${words.toLocaleString("es")} palabras`
    : selected.length === 1
      ? `${words.toLocaleString("es")} palabras`
      : `Manuscrito · ${words.toLocaleString("es")} palabras`;

  return (
    <footer className="border-t border-line px-3 py-1.5 text-xs text-ink-muted tabular-nums">{label}</footer>
  );
}
