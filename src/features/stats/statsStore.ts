import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { call, toAppError } from "../../lib/tauri/call";
import type { AppErrorPayload, DocumentSaved, ProjectTargets, WritingStats } from "../../types/backend";
import { upsertDay } from "./statsModel";

/** Lo que el panel de estadísticas necesita del backend. Inyectable para tests. */
export interface StatsApi {
  load(): Promise<WritingStats>;
  updateTargets(targets: ProjectTargets): Promise<WritingStats>;
}

export const tauriStatsApi: StatsApi = {
  load: () => call("get_writing_stats", {}),
  updateTargets: (targets) => call("update_project_targets", { targets }),
};

export interface StatsData {
  stats: WritingStats | null;
  error: AppErrorPayload | null;
  /** Palabras netas desde que se abrió el proyecto (la «sesión» del objetivo de sesión). */
  sessionWords: number;
  panelOpen: boolean;
}

export interface StatsActions {
  load(): Promise<void>;
  /** Cambia algunos objetivos; `null` o 0 los quita. */
  setTargets(patch: Partial<ProjectTargets>): Promise<void>;
  /** Cada guardado del editor: suma a la sesión y actualiza el día de hoy. */
  recordSave(saved: DocumentSaved): void;
  setPanelOpen(open: boolean): void;
  /** Al cerrar o cambiar de proyecto. */
  reset(): void;
}

export type StatsState = StatsData & StatsActions;
export type StatsStore = StoreApi<StatsState>;

const INITIAL: Omit<StatsData, "panelOpen"> = { stats: null, error: null, sessionWords: 0 };

export function createStatsStore(api: StatsApi = tauriStatsApi): StatsStore {
  return createStore<StatsState>()((set, get) => ({
    ...INITIAL,
    panelOpen: false,

    async load() {
      try {
        set({ stats: await api.load(), error: null });
      } catch (error) {
        set({ error: toAppError(error) });
      }
    },

    async setTargets(patch) {
      const current = get().stats?.targets ?? { manuscriptWords: null, dailyWords: null, sessionWords: null };
      const targets = { ...current, ...patch };
      try {
        set({ stats: await api.updateTargets(targets), error: null });
      } catch (error) {
        set({ error: toAppError(error) });
      }
    },

    recordSave(saved) {
      if (saved.wordDelta === 0 && !saved.today) return;
      const { stats, sessionWords } = get();
      set({
        sessionWords: sessionWords + saved.wordDelta,
        ...(stats && saved.today ? { stats: { ...stats, days: upsertDay(stats.days, saved.today) } } : {}),
      });
    },

    setPanelOpen(open) {
      if (get().panelOpen !== open) set({ panelOpen: open });
    },

    reset() {
      set(INITIAL);
    },
  }));
}

const defaultStore = createStatsStore();

export const StatsStoreContext = createContext<StatsStore>(defaultStore);

export function useStats<T>(selector: (state: StatsState) => T): T {
  return useStore(useContext(StatsStoreContext), selector);
}

export function useStatsStoreApi(): StatsStore {
  return useContext(StatsStoreContext);
}
