import { TriangleAlert, X } from "lucide-react";
import { useEffect } from "react";

import { formatNumber, percent } from "../../stats/statsModel";
import { useStats, useStatsStoreApi } from "../../stats/statsStore";
import { ancestorsOf } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { BinderFilters } from "./BinderFilters";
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
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line pr-1.5 pl-4">
        <h2 className="text-[13px] font-semibold">Binder</h2>
        <BinderToolbar />
      </header>
      <BinderSearchBar />
      <BinderFilters />
      <CollectionSelector />

      {error && (
        <div role="alert" className="mx-2.5 mt-2 flex items-start gap-2 rounded-lg border border-danger-line bg-danger-tint px-2.5 py-2 text-xs text-danger-ink">
          <TriangleAlert aria-hidden className="mt-px size-3.5 shrink-0" />
          <span className="flex-1">{error.message}</span>
          <button
            type="button"
            aria-label="Descartar error"
            onClick={() => store.getState().dismissError()}
            className="text-danger-ink/70 hover:text-danger-ink"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-1 pb-2">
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
    ? `${selected.length} elementos · ${formatNumber(words)} palabras`
    : selected.length === 1
      ? `${formatNumber(words)} palabras`
      : `Manuscrito · ${formatNumber(words)} palabras`;

  return (
    <footer className="space-y-1.5 border-t border-line px-4 py-2.5 text-xs text-ink-muted tabular-nums">
      <ManuscriptProgress />
      <p aria-live="polite" >
        {label}
      </p>
    </footer>
  );
}

/** Tarjeta «Progreso del manuscrito»: palabras frente al objetivo del proyecto. */
function ManuscriptProgress() {
  const stats = useStatsStoreApi();
  const target = useStats((s) => s.stats?.targets.manuscriptWords ?? null);
  const words = useBinder((s) => {
    const root = s.index.roots.manuscript;
    return root ? (s.totals[root] ?? 0) : 0;
  });
  if (!target) {
    return (
      <button
        type="button"
        onClick={() => stats.getState().setPanelOpen(true)}
        className="w-full rounded-lg border border-dashed border-line-strong px-3 py-2.5 text-left text-ink-muted hover:border-accent hover:text-accent-strong"
      >
        Fija un objetivo para el manuscrito
      </button>
    );
  }
  const ratio = Math.min(1, words / target);
  return (
    <section aria-label="Progreso del manuscrito" >
      <div className="flex items-baseline justify-between gap-2">
        <span className="section-label">Progreso manuscrito</span>
        <span className="font-semibold text-ink">{percent(ratio)}</span>
      </div>
      <p className="mt-0.5 text-ink">
        {formatNumber(words)} <span className="text-ink-muted">/ {formatNumber(target)} palabras</span>
      </p>
      <div
        role="progressbar"
        aria-label="Palabras del manuscrito"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div className="progress-gradient h-full rounded-full" style={{ width: percent(ratio) }} />
      </div>
    </section>
  );
}
