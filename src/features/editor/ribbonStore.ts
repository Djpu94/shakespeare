/**
 * Dónde se pinta la cinta. Vive en una franja a todo el ancho de la ventana,
 * sobre el binder y el inspector, pero la dibuja el editor del panel activo
 * (con un portal): así sus botones actúan siempre sobre ese texto.
 */
import { createContext } from "react";
import { create } from "zustand";

import type { EditorData, PaneId } from "./editorStore";

export type RibbonTab = "home" | "insert" | "view" | "review";

interface RibbonState {
  /** Franja de la ventana; sin ella (pruebas) la cinta va dentro del panel. */
  slot: HTMLElement | null;
  /** Se conserva al cambiar de documento o de panel. */
  tab: RibbonTab;
  setSlot(slot: HTMLElement | null): void;
  setTab(tab: RibbonTab): void;
}

export const useRibbon = create<RibbonState>()((set) => ({
  slot: null,
  tab: "home",
  setSlot: (slot) => set({ slot }),
  setTab: (tab) => set({ tab }),
}));

/** Panel en el que está el editor que lo consulta. */
export const PaneContext = createContext<PaneId>("primary");

/**
 * Panel al que sirve la cinta: el activo si tiene texto y, si no, el otro (al
 * dividir, el panel nuevo está vacío y la cinta no debe desaparecer).
 */
export function ribbonPane({ panes, groups, activePane }: Pick<EditorData, "panes" | "groups" | "activePane">): PaneId | null {
  const hasText = (pane: PaneId) => {
    const mode = groups[pane]?.mode;
    return Boolean(panes[pane]) && mode !== "corkboard" && mode !== "outliner";
  };
  const other: PaneId = activePane === "primary" ? "secondary" : "primary";
  return hasText(activePane) ? activePane : hasText(other) ? other : null;
}
