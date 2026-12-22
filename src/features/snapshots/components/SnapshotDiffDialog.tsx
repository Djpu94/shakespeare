import { ArchiveRestore, Check, ChevronsUpDown, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import type { DiffLine, SnapshotDiffResult } from "../../../types/backend";
import { matches } from "../../shell/useDrawer";
import { changedWords, foldUnchanged, formatSnapshotDate, pairLines, snapshotTitle } from "../diffView";
import { useSnapshots, useSnapshotStoreApi } from "../snapshotStore";
import { formatNumber } from "../../stats/statsModel";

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
    <div className="overlay fixed inset-0 z-50 grid place-items-center p-2 sm:p-5" onMouseDown={close}>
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
        className="dlg flex h-full w-full max-w-[84rem] flex-col overflow-hidden !bg-canvas outline-none"
      >
        <header className="flex items-center gap-3 border-b border-line px-5 py-3">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">
            {snapshot ? `«${snapshotTitle(snapshot)}» frente al borrador actual` : "Comparar con el borrador actual"}
          </h2>
          <button type="button" aria-label="Cerrar comparación" onClick={close} className="act shrink-0">
            <X className="size-4" aria-hidden /> <span className="max-sm:hidden">Cerrar comparación (Esc)</span>
          </button>
        </header>

        {diff.status === "loading" && <p className="p-6 text-sm text-ink-muted">Comparando…</p>}
        {diff.status === "error" && (
          <p role="alert" className="p-6 text-sm text-danger-ink">
            No se pudo comparar: {diff.error.message}
          </p>
        )}
        {diff.status === "ready" && <DiffBody result={diff.result} />}

        <footer className="flex flex-wrap items-center justify-center gap-2 border-t border-line bg-surface-0 px-4 py-3">
          <span className="min-w-0 flex-1 basis-60 text-xs text-ink-muted">
            Restaurar guarda antes el borrador actual en una instantánea de seguridad.
          </span>
          <button
            type="button"
            disabled={!snapshot || busy || (diff.status === "ready" && isIdentical(diff.result))}
            onClick={() => snapshot && void store.getState().restore(snapshot.id)}
            className="btn disabled:opacity-50"
          >
            <ArchiveRestore className="size-4" aria-hidden />
            Restaurar esta versión
          </button>
          <button type="button" onClick={close} className="btn btn-primary">
            <Check className="size-4" aria-hidden /> Mantener versión actual
          </button>
        </footer>
      </div>
    </div>
  );
}

const isIdentical = (result: SnapshotDiffResult) => result.addedLines === 0 && result.removedLines === 0;

type DiffView = "side" | "unified" | "changes";

const VIEWS: readonly { id: DiffView; label: string }[] = [
  { id: "side", label: "Vista lado a lado" },
  { id: "unified", label: "Vista unificada" },
  { id: "changes", label: "Solo cambios" },
];

function DiffBody({ result }: { result: SnapshotDiffResult }) {
  // Dos columnas no caben en una ventana estrecha.
  const [view, setView] = useState<DiffView>(() => (matches("(max-width: 759px)") ? "unified" : "side"));
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  const rows = useMemo(
    () =>
      view === "changes"
        ? foldUnchanged(result.lines, 1, expanded)
        : result.lines.map((line) => ({ type: "line" as const, line })),
    [result.lines, view, expanded],
  );
  const { snapshot } = result;

  return (
    <>
      <section aria-label="Resumen de la comparación" className="card mx-4 mt-4 shrink-0 px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="truncate text-[13px] font-semibold">
              <span className="uppercase">Instantánea:</span> «{snapshotTitle(snapshot)}»
            </p>
            <p className="mt-1 text-ink-muted tabular-nums">
              {formatNumber(snapshot.wordCount)} palabras • Creada el {formatSnapshotDate(snapshot.createdAt)}
            </p>
          </div>
          <span className="chip h-6 bg-surface-1 font-semibold max-sm:hidden">VS</span>
          <div className="min-w-0 sm:text-right">
            <p className="text-[13px] font-semibold">
              <span className="uppercase">Escritura actual</span> (borrador activo)
            </p>
            <p className="mt-1 text-ink-muted tabular-nums">{formatNumber(result.currentWordCount)} palabras</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line pt-2.5">
          <p className="flex flex-wrap gap-x-1.5 rounded-full border border-line bg-surface-0 px-2.5 py-1 tabular-nums">
            <span>
              <b className="text-accent-strong">+{formatNumber(changedWords(result.lines, "added"))}</b> palabras añadidas
            </span>
            <span aria-hidden>•</span>
            <span>
              <b className="text-danger-ink">−{formatNumber(changedWords(result.lines, "removed"))}</b> palabras eliminadas
            </span>
            <span aria-hidden>•</span>
            <span>
              +{result.addedLines} {result.addedLines === 1 ? "línea añadida" : "líneas añadidas"}
            </span>
            <span aria-hidden>•</span>
            <span>
              −{result.removedLines} {result.removedLines === 1 ? "línea eliminada" : "líneas eliminadas"}
            </span>
          </p>
          <div role="group" aria-label="Forma de comparar" className="flex overflow-hidden rounded-md border border-line">
            {VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={view === v.id}
                onClick={() => setView(v.id)}
                className={`h-7 cursor-pointer border-l border-line px-2.5 first:border-l-0 ${
                  view === v.id ? "bg-surface-2 font-medium" : "bg-surface-0 hover:bg-surface-1"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {isIdentical(result) ? (
        <p className="flex-1 p-6 text-sm text-ink-muted">El borrador actual es idéntico a esta instantánea.</p>
      ) : view === "side" ? (
        <SideBySide lines={result.lines} title={snapshotTitle(snapshot)} />
      ) : (
        <div
          role="table"
          aria-label="Diferencias por línea"
          className="card m-4 min-h-0 flex-1 overflow-auto py-3 font-serif text-[16px] leading-relaxed text-ink-prose select-text"
        >
          {rows.map((row) =>
            row.type === "fold" ? (
              <button
                key={`fold-${row.start}`}
                type="button"
                onClick={() => setExpanded((prev) => new Set(prev).add(row.start))}
                className="flex w-full items-center gap-2 bg-surface-1/60 px-4 py-1 font-sans text-xs text-ink-muted hover:bg-surface-1 hover:text-ink"
              >
                <ChevronsUpDown className="size-3.5" aria-hidden />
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

/** Dos columnas alineadas: lo eliminado a la izquierda y lo añadido en su lugar a la derecha. */
function SideBySide({ lines, title }: { lines: readonly DiffLine[]; title: string }) {
  const pairs = useMemo(() => pairLines(lines), [lines]);
  const head = "section-label sticky top-0 z-10 truncate border-b border-line px-4 py-2 !text-ink";
  return (
    <div
      role="table"
      aria-label="Diferencias lado a lado"
      className="m-4 min-h-0 flex-1 overflow-y-auto rounded-lg border border-line bg-[linear-gradient(to_right,var(--color-surface-0)_50%,var(--color-card)_50%)] select-text"
    >
      <div role="row" className="grid grid-cols-2">
        <div role="columnheader" className={`${head} border-r bg-surface-1`}>
          Instantánea: {title}
        </div>
        <div role="columnheader" className={`${head} bg-card`}>
          Escritura actual
        </div>
      </div>
      <div className="py-4 font-serif text-[17px] leading-[1.55] text-ink-prose">
        {pairs.map((pair, i) => (
          <div role="row" key={i} className="grid grid-cols-2">
            <SideCell line={pair.left} side="left" />
            <SideCell line={pair.right} side="right" />
          </div>
        ))}
      </div>
    </div>
  );
}

function SideCell({ line, side }: { line: DiffLine | null; side: "left" | "right" }) {
  const left = side === "left";
  const changed = line !== null && line.kind !== "unchanged";
  const tone = !changed
    ? "border-transparent"
    : left
      ? "border-danger bg-danger-soft/70 text-danger-ink"
      : "border-ok bg-accent-soft/70 text-accent-strong";
  return (
    <div
      role="cell"
      data-kind={changed ? line.kind : undefined}
      className={`relative min-w-0 border-l-[3px] py-1.5 pr-8 pl-6 break-words whitespace-pre-wrap lg:pl-10 ${
        left ? "border-r border-r-line" : ""
      } ${tone}`}
    >
      {changed && (
        <span aria-label={ROW_STYLES[line.kind].label} className="absolute top-1.5 right-2.5 font-sans select-none">
          {ROW_STYLES[line.kind].sign}
        </span>
      )}
      {line && <LineText line={line} strike={left && changed} />}
    </div>
  );
}

function LineText({ line, strike = false }: { line: DiffLine; strike?: boolean }) {
  if (line.segments.length === 0) return <span className={strike ? "line-through" : ""}>{line.text || " "}</span>;
  return line.segments.map((segment, i) =>
    segment.changed ? (
      <mark key={i} className={`text-inherit ${ROW_STYLES[line.kind].mark} ${strike ? "line-through" : ""}`}>
        {segment.text}
      </mark>
    ) : (
      <span key={i}>{segment.text}</span>
    ),
  );
}

const ROW_STYLES: Record<DiffLine["kind"], { row: string; sign: string; mark: string; label: string }> = {
  unchanged: { row: "", sign: " ", mark: "", label: "sin cambios" },
  added: { row: "bg-accent-soft text-accent-strong", sign: "+", mark: "bg-accent/20 rounded-sm", label: "añadida" },
  removed: { row: "bg-danger-soft text-danger-ink", sign: "−", mark: "bg-danger/20 rounded-sm", label: "eliminada" },
};

function DiffRowView({ line }: { line: DiffLine }) {
  const style = ROW_STYLES[line.kind];
  return (
    <div role="row" data-kind={line.kind} className={`grid grid-cols-[2rem_2rem_1.5rem_1fr] sm:grid-cols-[3rem_3rem_1.5rem_1fr] ${style.row}`}>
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
        <LineText line={line} />
      </span>
    </div>
  );
}
