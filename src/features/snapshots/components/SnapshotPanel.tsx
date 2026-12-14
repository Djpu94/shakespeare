import { ArchiveRestore, Camera, GitCompareArrows, ShieldCheck, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import type { SnapshotMeta } from "../../../types/backend";
import { formatSnapshotDate } from "../diffView";
import { useSnapshots, useSnapshotStoreApi } from "../snapshotStore";

/** Instantáneas del documento: tomar una, compararla con el borrador o restaurarla. */
export function SnapshotPanel({ nodeId, currentWords }: { nodeId: string; currentWords: number | undefined }) {
  const store = useSnapshotStoreApi();
  const snapshots = useSnapshots((s) => s.snapshots);
  const loading = useSnapshots((s) => s.loading);
  const busy = useSnapshots((s) => s.busy);
  const error = useSnapshots((s) => s.error);
  const notice = useSnapshots((s) => s.notice);
  const [label, setLabel] = useState("");

  useEffect(() => {
    void store.getState().load(nodeId);
  }, [store, nodeId]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await store.getState().create(label)) setLabel("");
  };

  return (
    <section aria-labelledby="snapshots-heading" className="flex min-h-0 flex-col gap-3">
      <h2 id="snapshots-heading" className="text-xs font-semibold tracking-wide text-ink-muted uppercase">
        Instantáneas
      </h2>

      <form onSubmit={(e) => void submit(e)} className="flex gap-1.5">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={120}
          placeholder="Etiqueta (opcional)"
          aria-label="Etiqueta de la instantánea"
          className="min-w-0 flex-1 rounded-md border border-line bg-surface-0 px-2 py-1 text-sm outline-none focus:border-accent"
        />
        <button
          type="submit"
          disabled={busy}
          className="flex shrink-0 items-center gap-1.5 rounded-md bg-accent/90 px-2.5 py-1 text-sm font-medium text-white hover:bg-accent disabled:opacity-50"
        >
          <Camera className="size-4" />
          Tomar
        </button>
      </form>

      {(error || notice) && (
        <p
          role={error ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-md px-2 py-1.5 text-xs ${
            error ? "bg-rose-500/10 text-rose-200" : "bg-emerald-500/10 text-emerald-200"
          }`}
        >
          <span className="flex-1">{error?.message ?? notice}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => store.getState().dismissMessages()}>
            <X className="size-3.5" />
          </button>
        </p>
      )}

      {snapshots.length === 0 ? (
        <p className="text-sm text-ink-muted">
          {loading
            ? "Cargando…"
            : "Aún no hay instantáneas. Toma una antes de reescribir: podrás compararla y volver a ella cuando quieras."}
        </p>
      ) : (
        <ol aria-label="Instantáneas del documento" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
          {snapshots.map((snapshot) => (
            <SnapshotItem key={snapshot.id} snapshot={snapshot} currentWords={currentWords} busy={busy} />
          ))}
        </ol>
      )}
    </section>
  );
}

function SnapshotItem({
  snapshot,
  currentWords,
  busy,
}: {
  snapshot: SnapshotMeta;
  currentWords: number | undefined;
  busy: boolean;
}) {
  const store = useSnapshotStoreApi();
  const date = formatSnapshotDate(snapshot.createdAt);
  const delta = currentWords === undefined ? null : currentWords - snapshot.wordCount;

  return (
    <li className="group rounded-md border border-transparent px-2 py-1.5 hover:border-line hover:bg-surface-2">
      <div className="flex items-center gap-1.5">
        {snapshot.kind === "safety" && (
          <ShieldCheck aria-label="Copia de seguridad automática" className="size-3.5 shrink-0 text-amber-300" />
        )}
        <span className="truncate text-sm">{snapshot.label ?? date}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
        {snapshot.label && <span className="truncate">{date} ·</span>}
        <span className="shrink-0">{snapshot.wordCount.toLocaleString("es")} palabras</span>
        {delta !== null && delta !== 0 && (
          <span
            title="Diferencia con el borrador actual"
            className={`shrink-0 ${delta > 0 ? "text-emerald-300" : "text-rose-300"}`}
          >
            ({delta > 0 ? "+" : "−"}
            {Math.abs(delta).toLocaleString("es")} ahora)
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          title="Comparar con el borrador actual"
          aria-label={`Comparar «${snapshot.label ?? date}» con el borrador actual`}
          onClick={() => void store.getState().openDiff(snapshot.id)}
          className="grid size-6 place-items-center rounded hover:bg-surface-3 hover:text-ink"
        >
          <GitCompareArrows className="size-3.5" />
        </button>
        <button
          type="button"
          title="Restaurar esta versión"
          aria-label={`Restaurar «${snapshot.label ?? date}»`}
          disabled={busy}
          onClick={() => void store.getState().restore(snapshot.id)}
          className="grid size-6 place-items-center rounded hover:bg-surface-3 hover:text-ink disabled:opacity-40"
        >
          <ArchiveRestore className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
