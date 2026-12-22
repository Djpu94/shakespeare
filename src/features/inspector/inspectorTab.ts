import { create } from "zustand";

export type InspectorTab = "metadata" | "synopsis" | "plots" | "cast" | "snapshots";

/** Pestaña del inspector: se conserva al cambiar de documento. */
export const useInspectorTab = create<{ tab: InspectorTab; setTab(tab: InspectorTab): void }>()((set) => ({
  tab: "metadata",
  setTab: (tab) => set({ tab }),
}));
