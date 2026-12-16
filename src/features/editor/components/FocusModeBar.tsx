import { Minimize2, ScrollText } from "lucide-react";

import { FOCUS_WIDTH_RANGE, useEditorStoreApi, useEditorUi } from "../editorStore";
import { IconButton } from "./IconButton";

/**
 * Controles del modo foco. Casi invisibles hasta pasar el ratón por encima,
 * para no distraer mientras se escribe.
 */
export function FocusModeBar() {
  const ui = useEditorStoreApi();
  const width = useEditorUi((s) => s.focusWidth);
  const typewriter = useEditorUi((s) => s.typewriter);
  const actions = ui.getState();

  return (
    <div
      role="toolbar"
      aria-label="Modo foco"
      className="absolute top-3 right-5 flex items-center gap-2 rounded-full border border-line bg-surface-1/90 py-1 pr-1 pl-3.5 text-xs text-ink-muted shadow-[var(--shadow-pop)] backdrop-blur opacity-25 transition-opacity duration-300 hover:opacity-100 focus-within:opacity-100"
    >
      <label className="flex items-center gap-2">
        Ancho
        <input
          type="range"
          min={FOCUS_WIDTH_RANGE.min}
          max={FOCUS_WIDTH_RANGE.max}
          step={FOCUS_WIDTH_RANGE.step}
          value={width}
          onChange={(event) => actions.setFocusWidth(Number(event.target.value))}
          className="w-28 accent-accent"
        />
        <span className="w-12 tabular-nums">{width} px</span>
      </label>
      <IconButton
        label="Desplazamiento de máquina de escribir"
        pressed={typewriter}
        onClick={() => actions.setTypewriter(!typewriter)}
      >
        <ScrollText className="size-4" />
      </IconButton>
      <IconButton label="Salir del modo foco (Esc)" onClick={() => actions.setFocusMode(false)}>
        <Minimize2 className="size-4" />
      </IconButton>
    </div>
  );
}
