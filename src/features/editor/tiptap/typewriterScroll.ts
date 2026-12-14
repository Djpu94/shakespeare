import { Extension } from "@tiptap/core";

export interface TypewriterScrollOptions {
  /**
   * Se consulta en cada movimiento del cursor. Es una función (y no una opción
   * fija) para activarla y desactivarla sin recrear el editor.
   */
  isEnabled: () => boolean;
  /** Altura relativa del contenedor donde se mantiene la línea activa (0.5 = centro). */
  anchor: number;
}

/** Contenedor con scroll del editor; lo marca `<RichEditor>`. */
export const SCROLL_CONTAINER_ATTR = "data-editor-scroll";

/**
 * *Typewriter scrolling*: mantiene la línea del cursor a una altura fija del
 * contenedor, como el rodillo de una máquina de escribir. Solo desplaza el
 * contenedor; no toca el documento ni provoca transacciones.
 */
export const TypewriterScroll = Extension.create<TypewriterScrollOptions>({
  name: "typewriterScroll",

  addOptions() {
    return { isEnabled: () => false, anchor: 0.5 };
  },

  onSelectionUpdate() {
    this.storage.schedule?.();
  },

  onUpdate() {
    this.storage.schedule?.();
  },

  addStorage() {
    return { schedule: null as null | (() => void) };
  },

  onCreate() {
    let frame = 0;
    this.storage.schedule = () => {
      if (!this.options.isEnabled() || frame) return;
      // Tras el pintado: las coordenadas ya reflejan el texto recién escrito.
      frame = requestAnimationFrame(() => {
        frame = 0;
        centerCaret(this.editor.view.dom, () => {
          const { head } = this.editor.state.selection;
          return this.editor.view.coordsAtPos(head);
        }, this.options.anchor);
      });
    };
  },

  onDestroy() {
    this.storage.schedule = null;
  },
});

export function centerCaret(dom: Element, caret: () => { top: number; bottom: number }, anchor: number): void {
  const container = dom.closest<HTMLElement>(`[${SCROLL_CONTAINER_ATTR}]`);
  if (!container) return;
  let coords: { top: number; bottom: number };
  try {
    coords = caret();
  } catch {
    return; // Sin layout (p. ej. el editor está oculto).
  }
  const box = container.getBoundingClientRect();
  const caretMiddle = (coords.top + coords.bottom) / 2;
  const delta = caretMiddle - (box.top + box.height * anchor);
  if (Math.abs(delta) > 1) container.scrollTop += delta;
}
