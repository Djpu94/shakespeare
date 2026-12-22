import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

import type { PlotCell, PlotLine } from "../../../types/backend";
import { MAX_CELL_SUMMARY, MAX_INTENSITY, PLOT_ROLES } from "../plotGridModel";
import { initialsOf } from "./storyFields";

/**
 * Editor rápido de una celda: papel, resumen de una o dos líneas, intensidad y
 * personajes implicados. Ctrl+Intro guarda, Esc cancela; un clic fuera guarda
 * si hubo cambios.
 */
export function PlotCellEditor({
  cell,
  exists,
  line,
  sceneTitle,
  characters,
  style,
  onSave,
  onClear,
  onClose,
}: {
  cell: PlotCell;
  exists: boolean;
  line: PlotLine;
  sceneTitle: string;
  characters: readonly { id: string; title: string }[];
  style: CSSProperties;
  onSave(cell: PlotCell): void;
  onClear(): void;
  onClose(): void;
}) {
  const [draft, setDraft] = useState(cell);
  const box = useRef<HTMLDivElement>(null);
  const summaryId = useId();
  const dirty = JSON.stringify(draft) !== JSON.stringify(cell);
  const latest = useRef({ draft, dirty, onSave, onClose });
  latest.current = { draft, dirty, onSave, onClose };

  // Un clic fuera cierra (guardando lo cambiado: no se pierde lo escrito).
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (box.current?.contains(event.target as Node)) return;
      const { draft: d, dirty: changed, onSave: save, onClose: close } = latest.current;
      if (changed) save(d);
      else close();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, []);

  const toggleCharacter = (id: string) =>
    setDraft((d) => ({
      ...d,
      characterIds: d.characterIds.includes(id) ? d.characterIds.filter((x) => x !== id) : [...d.characterIds, id],
    }));

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={`Editar «${line.title}» en «${sceneTitle}»`}
      style={style}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
          event.preventDefault();
          onSave(draft);
        }
      }}
      className="popover absolute z-40 w-[22rem] space-y-3.5 p-4"
    >
      <header className="flex items-center gap-2 text-[13px]">
        <span
          aria-hidden
          className="size-2.5 shrink-0 rounded-[3px]"
          style={{ background: line.color ?? "var(--color-accent)" }}
        />
        <span className="truncate font-serif text-[15px] font-semibold">{line.title}</span>
        <span className="text-ink-muted">·</span>
        <span className="truncate text-ink-muted">{sceneTitle}</span>
      </header>

      <fieldset className="space-y-1.5">
        <legend className="section-label mb-1.5">Papel</legend>
        <div className="flex flex-wrap gap-1">
          {PLOT_ROLES.map((role) => {
            const on = draft.role === role.value;
            return (
              <button
                key={role.value}
                type="button"
                aria-pressed={on}
                onClick={() => setDraft((d) => ({ ...d, role: role.value }))}
                className={`h-7 rounded-full border px-2.5 text-xs transition-colors ${
                  on
                    ? `${role.pill} font-semibold ring-1 ring-current ring-inset`
                    : "border-line font-medium text-ink-soft hover:bg-surface-1"
                }`}
              >
                {role.label}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-1">
        <div className="flex items-baseline justify-between">
          <label htmlFor={summaryId} className="section-label">
            Resumen
          </label>
          <span className="text-[11px] text-ink-muted tabular-nums">
            {draft.summary.length}/{MAX_CELL_SUMMARY}
          </span>
        </div>
        <textarea
          id={summaryId}
          autoFocus
          rows={2}
          maxLength={MAX_CELL_SUMMARY}
          value={draft.summary}
          placeholder="Qué avanza esta trama aquí, en una o dos líneas"
          onChange={(e) => setDraft((d) => ({ ...d, summary: e.target.value }))}
          className="field resize-none bg-surface-0 py-2 text-[13px] leading-relaxed"
        />
      </div>

      <fieldset>
        <legend className="section-label mb-1.5">Intensidad</legend>
        <div className="flex items-end gap-1">
          {Array.from({ length: MAX_INTENSITY }, (_, i) => i + 1).map((n) => {
            const on = n <= draft.intensity;
            return (
              <button
                key={n}
                type="button"
                aria-label={`Intensidad ${n}`}
                aria-pressed={draft.intensity === n}
                onClick={() => setDraft((d) => ({ ...d, intensity: n }))}
                className="grid h-8 w-9 place-items-end justify-center rounded-lg pb-1 hover:bg-surface-1"
              >
                <span
                  aria-hidden
                  className={`block w-3 rounded-[3px] ${on ? "" : "bg-surface-2"}`}
                  style={{ height: 4 + n * 3, background: on ? (line.color ?? "var(--color-accent)") : undefined }}
                />
              </button>
            );
          })}
          <span className="ml-1 pb-1 text-[11px] tabular-nums text-ink-muted">{draft.intensity} / 5</span>
        </div>
      </fieldset>

      <fieldset>
        <legend className="section-label mb-1.5">Personajes implicados</legend>
        {characters.length === 0 ? (
          <p className="text-[11px] text-ink-muted">Aún no hay personajes en el binder.</p>
        ) : (
          <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
            {characters.map(({ id, title }) => {
              const on = draft.characterIds.includes(id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleCharacter(id)}
                  className={`flex h-7 items-center gap-1.5 rounded-full border pr-2.5 pl-1 text-xs ${
                    on ? "border-accent-line bg-accent-soft font-medium text-accent-strong" : "border-line text-ink-soft hover:bg-surface-1"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid size-5 place-items-center rounded-full text-[9px] font-bold ${
                      on ? "bg-accent text-white" : "bg-surface-2"
                    }`}
                  >
                    {initialsOf(title)}
                  </span>
                  {title}
                </button>
              );
            })}
          </div>
        )}
      </fieldset>

      <footer className="flex items-center gap-2 border-t border-line-soft pt-3">
        {exists && (
          <button
            type="button"
            onClick={onClear}
            className="btn btn-ghost btn-sm hover:bg-danger-soft! hover:text-danger-ink!"
          >
            Vaciar celda
          </button>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onClose}
          className="btn btn-sm"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => onSave(draft)}
          title="Ctrl+Intro"
          className="btn btn-primary btn-sm"
        >
          Guardar
        </button>
      </footer>
    </div>
  );
}
