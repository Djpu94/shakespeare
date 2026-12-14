import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import type { TaxonomyItem } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { formatNumber, percent } from "../../stats/statsModel";

/**
 * Sinopsis editable en el sitio (tarjeta o celda). Se guarda al salir del
 * campo o con Ctrl+Intro; Esc descarta. Escribe en `tree.json` a través del
 * binder, así que binder, inspector y Plot Grid ven el mismo texto.
 */
export function InlineSynopsis({
  nodeId,
  className = "",
  placeholder = "Sin sinopsis",
}: {
  nodeId: string;
  className?: string;
  placeholder?: string;
}) {
  const binder = useBinderStoreApi();
  const stored = useBinder((s) => s.index.nodes[nodeId]?.synopsis ?? "");
  const [draft, setDraft] = useState(stored);
  const editing = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!editing.current) setDraft(stored);
  }, [stored]);

  const commit = () => {
    editing.current = false;
    const current = binder.getState().index.nodes[nodeId]?.synopsis;
    if (current !== undefined && draft !== current) {
      void binder.getState().updateNodeMetadata([nodeId], { synopsis: draft });
    }
  };

  return (
    <textarea
      ref={area}
      value={draft}
      aria-label="Sinopsis"
      placeholder={placeholder}
      spellCheck
      lang="es"
      onFocus={() => (editing.current = true)}
      onBlur={commit}
      onChange={(event) => setDraft(event.target.value)}
      // Editar no debe arrastrar la tarjeta ni activar los atajos de la vista.
      onKeyDown={(event: KeyboardEvent<HTMLTextAreaElement>) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          setDraft(stored);
          editing.current = false;
          requestAnimationFrame(() => area.current?.blur());
        } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          area.current?.blur();
        }
      }}
      onDragStart={(event) => event.preventDefault()}
      className={`block w-full resize-none bg-transparent outline-none placeholder:italic placeholder:text-ink-muted/50 focus:rounded focus:bg-surface-2 focus:ring-1 focus:ring-accent/60 ${className}`}
    />
  );
}

/**
 * Número de palabras editable (objetivos). Vacío o 0 = sin objetivo. Se
 * confirma con Intro o al salir; Esc descarta.
 */
export function TargetInput({
  value,
  onCommit,
  label,
  className = "",
  placeholder = "—",
}: {
  value: number | null | undefined;
  onCommit(value: number | null): void;
  label: string;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(value ? String(value) : "");
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setDraft(value ? String(value) : "");
  }, [value]);

  const commit = () => {
    focused.current = false;
    const digits = draft.replace(/[^\d]/g, "");
    const parsed = digits === "" ? null : Number.parseInt(digits, 10) || null;
    setDraft(parsed ? String(parsed) : "");
    if (parsed !== (value || null)) onCommit(parsed);
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      title={label}
      value={draft}
      placeholder={placeholder}
      onFocus={() => (focused.current = true)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(value ? String(value) : "");
          focused.current = false;
          event.currentTarget.blur();
        }
      }}
      className={`w-full rounded bg-transparent px-1 text-right tabular-nums outline-none placeholder:text-ink-muted/50 hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/60 ${className}`}
    />
  );
}

/** Punto de color + nombre (etiqueta, estado o palabra clave). */
export function TaxonomyChip({ item, onRemove }: { item: TaxonomyItem; onRemove?: () => void }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-surface-2 px-1.5 py-px text-[11px] leading-4 text-ink">
      <span
        aria-hidden
        className="size-1.5 shrink-0 rounded-full"
        style={{ background: item.color ?? "var(--color-ink-muted)" }}
      />
      <span className="truncate">{item.name}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Quitar ${item.name}`}
          onClick={onRemove}
          className="-mr-0.5 rounded-full px-0.5 text-ink-muted hover:text-ink"
        >
          ×
        </button>
      )}
    </span>
  );
}

/** Barra de progreso frente a un objetivo. Pasado el 100 % se pinta completa en verde. */
export function ProgressBar({ ratio, label, className = "" }: { ratio: number | null; label?: string; className?: string }) {
  if (ratio === null) return <span className={`text-xs text-ink-muted/60 ${className}`}>—</span>;
  const done = ratio >= 1;
  return (
    <span className={`flex items-center gap-2 ${className}`}>
      <span
        role="progressbar"
        aria-label={label ?? "Progreso"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(ratio * 100))}
        className="h-1.5 min-w-8 flex-1 overflow-hidden rounded-full bg-surface-3"
      >
        <span
          className={`block h-full rounded-full ${done ? "bg-emerald-400" : "progress-gradient"}`}
          style={{ width: `${Math.min(100, ratio * 100)}%` }}
        />
      </span>
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-ink-muted">{percent(ratio)}</span>
    </span>
  );
}

/** «1.450 palabras» o «1.450 / 2.000». */
export function wordsLabel(words: number, target: number | null): string {
  return target ? `${formatNumber(words)} / ${formatNumber(target)}` : `${formatNumber(words)} ${words === 1 ? "palabra" : "palabras"}`;
}
