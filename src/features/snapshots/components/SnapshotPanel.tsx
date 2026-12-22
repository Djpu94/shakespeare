import { ArchiveRestore, Camera, GitCompareArrows, ShieldCheck, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";

import type { SnapshotMeta } from "../../../types/backend";
import { useShell } from "../../shell/shellStore";
import { formatSnapshotDate } from "../diffView";
import { useSnapshots, useSnapshotStoreApi } from "../snapshotStore";
import { formatNumber } from "../../stats/statsModel";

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
      <h2 id="snapshots-heading" className="section-label">
        Instantáneas
      </h2>

      <form onSubmit={(e) => void submit(e)} className="flex gap-2">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={120}
          placeholder="Etiqueta (opcional)"
          aria-label="Etiqueta de la instantánea"
          className="field h-9 min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary shrink-0 px-3"
        >
          <Camera className="size-4" />
          Tomar
        </button>
      </form>

      {(error || notice) && (
        <p
          role={error ? "alert" : "status"}
          className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
            error ? "border-danger-line bg-danger-tint text-danger-ink" : "border-accent-line bg-accent-soft text-accent-strong"
          }`}
        >
          <span className="flex-1">{error?.message ?? notice}</span>
          <button type="button" aria-label="Cerrar aviso" onClick={() => store.getState().dismissMessages()}>
            <X className="size-3.5" />
          </button>
        </p>
      )}

      {snapshots.length === 0 ? (
        loading ? (
          <p className="px-1 py-4 text-center text-[13px] text-ink-muted">Cargando…</p>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong px-4 py-6 text-center">
            <span aria-hidden className="grid size-12 place-items-center rounded-2xl bg-surface-1 text-ink-muted">
              <Camera className="size-5" strokeWidth={1.6} />
            </span>
            <p className="font-serif text-[16px] font-semibold">Aún no hay versiones guardadas</p>
            <p className="text-[12.5px] leading-relaxed text-ink-muted">
              Antes de reescribir, guarda un snapshot. Siempre podrás compararlo o volver a él.
            </p>
            <button type="button" className="btn btn-sm btn-primary mt-1" onClick={() => useShell.getState().open("snapshot")}>
              Crear el primer snapshot
            </button>
          </div>
        )
      ) : (
        <ol aria-label="Instantáneas del documento" className="flex min-h-0 flex-col gap-1.5 overflow-y-auto">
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
    <li className="group rounded-lg border border-line bg-surface-0 px-3 py-2 hover:border-line-strong">
      <div className="flex items-center gap-1.5">
        {snapshot.kind === "safety" && (
          <ShieldCheck aria-label="Copia de seguridad automática" className="size-3.5 shrink-0 text-warn-ink" />
        )}
        <span className="truncate text-[13px] font-medium">{snapshot.label ?? date}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1 text-xs text-ink-muted">
        {snapshot.label && <span className="truncate">{date} ·</span>}
        <span className="shrink-0">{formatNumber(snapshot.wordCount)} palabras</span>
        {delta !== null && delta !== 0 && (
          <span
            title="Diferencia con el borrador actual"
            className={`shrink-0 ${delta > 0 ? "text-accent-strong" : "text-danger-ink"}`}
          >
            ({delta > 0 ? "+" : "−"}
            {formatNumber(Math.abs(delta))} ahora)
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          title="Comparar con el borrador actual"
          aria-label={`Comparar «${snapshot.label ?? date}» con el borrador actual`}
          onClick={() => void store.getState().openDiff(snapshot.id)}
          className="grid size-7 place-items-center rounded-md hover:bg-surface-2 hover:text-ink"
        >
          <GitCompareArrows className="size-3.5" />
        </button>
        <button
          type="button"
          title="Restaurar esta versión"
          aria-label={`Restaurar «${snapshot.label ?? date}»`}
          disabled={busy}
          onClick={() => void store.getState().restore(snapshot.id)}
          className="grid size-7 place-items-center rounded-md hover:bg-surface-2 hover:text-ink disabled:opacity-40"
        >
          <ArchiveRestore className="size-3.5" />
        </button>
      </div>
    </li>
  );
}
