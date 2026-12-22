import { ScrollText } from "lucide-react";

import { FONTS, useDocView } from "../docView";
import { FOCUS_WIDTH_RANGE, useEditorStoreApi, useEditorUi } from "../editorStore";

/** Ancho medio de un carácter de la página de foco (22 px): para dar la columna en «ch». */
const CHAR_PX = 11;

/** Barra inferior del modo foco (lámina 7): ancho de columna, tipografía y salida. */
export function FocusModeBar() {
  const ui = useEditorStoreApi();
  const width = useEditorUi((s) => s.focusWidth);
  const typewriter = useEditorUi((s) => s.typewriter);
  const font = useDocView((s) => s.font);
  const setView = useDocView((s) => s.set);
  const actions = ui.getState();

  return (
    <div
      role="toolbar"
      aria-label="Modo foco"
      className="no-scrollbar absolute inset-x-0 bottom-0 flex h-9 items-center gap-3 overflow-x-auto border-t border-line bg-surface-0 px-4 text-xs whitespace-nowrap text-ink-muted"
    >
      <label className="ml-auto flex items-center gap-2">
        <span className="tabular-nums">Ancho de columna: {Math.round(width / CHAR_PX)} ch</span>
        <input
          type="range"
          min={FOCUS_WIDTH_RANGE.min}
          max={FOCUS_WIDTH_RANGE.max}
          step={FOCUS_WIDTH_RANGE.step}
          value={width}
          onChange={(event) => actions.setFocusWidth(Number(event.target.value))}
          className="w-24 accent-accent opacity-60 hover:opacity-100 focus-visible:opacity-100"
        />
      </label>
      <span aria-hidden>•</span>
      <label className="flex items-center gap-1 hover:text-ink">
        Tipografía:
        <select
          value={font}
          onChange={(event) => setView({ font: FONTS.find((f) => f.id === event.target.value)!.id })}
          className="cursor-pointer bg-surface-0 outline-none"
        >
          {FONTS.map((f) => (
            <option key={f.id} value={f.id}>
              {f.label}
            </option>
          ))}
        </select>
      </label>
      <span aria-hidden>•</span>
      <button
        type="button"
        aria-pressed={typewriter}
        title="Mantiene la línea que escribes en el centro de la pantalla"
        onClick={() => actions.setTypewriter(!typewriter)}
        className={`flex items-center gap-1.5 hover:text-ink ${typewriter ? "text-accent" : ""}`}
      >
        <ScrollText className="size-3.5" aria-hidden />
        Máquina de escribir
      </button>
      <span aria-hidden>•</span>
      <button type="button" onClick={() => actions.setFocusMode(false)} className="mr-auto hover:text-ink">
        Salir del modo foco (Esc)
      </button>
    </div>
  );
}
