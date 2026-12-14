import { ArchiveRestore, ChevronsUpDown, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { DiffLine, SnapshotDiffResult } from "../../../types/backend";
import { foldUnchanged, snapshotTitle } from "../diffView";
import { useSnapshots, useSnapshotStoreApi } from "../snapshotStore";

/**
 * Comparación de una instantánea con el borrador actual. Se monta una vez en
 * la app y se muestra cuando el store tiene un diff abierto.
 */
export function SnapshotDiffDialog() {
  const diff = useSnapshots((s) => s.diff);
  if (!diff) return null;
  return <DiffDialog key={diff.snapshotId} />;
}

function DiffDialog() {
  const store = useSnapshotStoreApi();
  const diff = useSnapshots((s) => s.diff)!;
  const busy = useSnapshots((s) => s.busy);
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);

  // Foco dentro del diálogo y de vuelta donde estaba al cerrarlo.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const close = () => store.getState().closeDiff();
  const snapshot = diff.status === "ready" ? diff.result.snapshot : undefined;

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6" onMouseDown={close}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            close();
          }
        }}
        className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-surface-1 shadow-2xl outline-none"
      >
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <h2 id={titleId} className="min-w-0 flex-1 truncate font-medium">
            {snapshot ? `«${snapshotTitle(snapshot)}» frente al borrador actual` : "Comparar con el borrador actual"}
          </h2>
          <button
            type="button"
            aria-label="Cerrar comparación"
            onClick={close}
            className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </header>

        {diff.status === "loading" && <p className="p-6 text-sm text-ink-muted">Comparando…</p>}
        {diff.status === "error" && (
          <p role="alert" className="p-6 text-sm text-rose-300">
            No se pudo comparar: {diff.error.message}
          </p>
        )}
        {diff.status === "ready" && <DiffBody result={diff.result} />}

        <footer className="flex items-center gap-2 border-t border-line px-4 py-3">
          <span className="flex-1 text-xs text-ink-muted">
            Restaurar guarda antes el borrador actual en una instantánea de seguridad.
          </span>
          <button
            type="button"
            onClick={close}
            className="rounded-md px-3 py-1.5 text-sm text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={!snapshot || busy || (diff.status === "ready" && isIdentical(diff.result))}
            onClick={() => snapshot && void store.getState().restore(snapshot.id)}
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:bg-accent/90 disabled:opacity-50"
          >
            <ArchiveRestore className="size-4" />
            Restaurar esta versión
          </button>
        </footer>
      </div>
    </div>
  );
}

const isIdentical = (result: SnapshotDiffResult) => result.addedLines === 0 && result.removedLines === 0;

function DiffBody({ result }: { result: SnapshotDiffResult }) {
  const [onlyChanges, setOnlyChanges] = useState(true);
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const rows = useMemo(
    () =>
      onlyChanges
        ? foldUnchanged(result.lines, 2, expanded)
        : result.lines.map((line) => ({ type: "line" as const, line })),
    [result.lines, onlyChanges, expanded],
  );
  const words = result.currentWordCount - result.snapshot.wordCount;

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-line px-4 py-2 text-xs">
        <span className="text-emerald-300">
          +{result.addedLines} {result.addedLines === 1 ? "línea añadida" : "líneas añadidas"}
        </span>
        <span className="text-rose-300">
          −{result.removedLines} {result.removedLines === 1 ? "línea eliminada" : "líneas eliminadas"}
        </span>
        <span className="text-ink-muted">
          {result.snapshot.wordCount.toLocaleString("es")} → {result.currentWordCount.toLocaleString("es")} palabras
          {words !== 0 && ` (${words > 0 ? "+" : "−"}${Math.abs(words).toLocaleString("es")})`}
        </span>
        <span className="flex-1" />
        <span className="text-ink-muted">− en la instantánea · + en el borrador</span>
        <label className="flex items-center gap-1.5 text-ink-muted">
          <input type="checkbox" checked={onlyChanges} onChange={(e) => setOnlyChanges(e.target.checked)} />
          Solo cambios
        </label>
      </div>

      {isIdentical(result) ? (
        <p className="p-6 text-sm text-ink-muted">El borrador actual es idéntico a esta instantánea.</p>
      ) : (
        <div
          role="table"
          aria-label="Diferencias por línea"
          className="min-h-0 flex-1 overflow-auto py-2 font-serif text-[0.95rem] leading-relaxed select-text"
        >
          {rows.map((row) =>
            row.type === "fold" ? (
              <button
                key={`fold-${row.start}`}
                type="button"
                onClick={() => setExpanded((prev) => new Set(prev).add(row.start))}
                className="flex w-full items-center gap-2 bg-surface-2/50 px-4 py-1 font-sans text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
              >
                <ChevronsUpDown className="size-3.5" />
                {row.count} líneas sin cambios
              </button>
            ) : (
              <DiffRowView key={`${row.line.oldLine ?? "-"}:${row.line.newLine ?? "-"}`} line={row.line} />
            ),
          )}
        </div>
      )}
    </>
  );
}

const ROW_STYLES: Record<DiffLine["kind"], { row: string; sign: string; mark: string; label: string }> = {
  unchanged: { row: "", sign: " ", mark: "", label: "sin cambios" },
  added: { row: "bg-emerald-500/10 text-emerald-50", sign: "+", mark: "bg-emerald-400/30 rounded-sm", label: "añadida" },
  removed: { row: "bg-rose-500/10 text-rose-50", sign: "−", mark: "bg-rose-400/30 rounded-sm", label: "eliminada" },
};

function DiffRowView({ line }: { line: DiffLine }) {
  const style = ROW_STYLES[line.kind];
  return (
    <div role="row" data-kind={line.kind} className={`grid grid-cols-[3rem_3rem_1.5rem_1fr] ${style.row}`}>
      <span role="cell" className="pr-2 text-right font-sans text-xs leading-7 text-ink-muted/60 select-none">
        {line.oldLine ?? ""}
      </span>
      <span role="cell" className="pr-2 text-right font-sans text-xs leading-7 text-ink-muted/60 select-none">
        {line.newLine ?? ""}
      </span>
      <span role="cell" aria-label={style.label} className="text-center font-sans text-ink-muted select-none">
        {style.sign}
      </span>
      <span role="cell" className="pr-4 break-words whitespace-pre-wrap">
        {line.segments.length > 0
          ? line.segments.map((segment, i) =>
              segment.changed ? (
                <mark key={i} className={`text-inherit ${style.mark}`}>
                  {segment.text}
                </mark>
              ) : (
                <span key={i}>{segment.text}</span>
              ),
            )
          : line.text || " "}
      </span>
    </div>
  );
}
