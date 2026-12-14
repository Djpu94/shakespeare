import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { call, toAppError } from "../../lib/tauri/call";
import type { AppErrorPayload, DocumentSaved, ProjectTargets, WritingDay, WritingStats } from "../../types/backend";
import { ActivityClock } from "./activityClock";
import { upsertDay } from "./statsModel";

/** Lo que el panel de estadísticas necesita del backend. Inyectable para tests. */
export interface StatsApi {
  load(): Promise<WritingStats>;
  updateTargets(targets: ProjectTargets): Promise<WritingStats>;
  recordTime(activeSeconds: number, newSession: boolean): Promise<WritingDay>;
}

export const tauriStatsApi: StatsApi = {
  load: () => call("get_writing_stats", {}),
  updateTargets: (targets) => call("update_project_targets", { targets }),
  recordTime: (activeSeconds, newSession) => call("record_writing_time", { activeSeconds, newSession }),
};

export const NO_TARGETS: ProjectTargets = {
  manuscriptWords: null,
  dailyWords: null,
  dailyMinutes: null,
  sessionWords: null,
  restDaysPerWeek: 0,
};

export interface StatsData {
  stats: WritingStats | null;
  error: AppErrorPayload | null;
  /** Palabras tecleadas (netas) en la sesión actual; pegar o mover no cuenta. */
  sessionWords: number;
  /** Segundos activos de la sesión actual. */
  sessionSeconds: number;
  /** Segundos activos de hoy aún no anotados en el registro. */
  pendingSeconds: number;
  panelOpen: boolean;
}

export interface StatsActions {
  load(): Promise<void>;
  /** Cambia algunos objetivos; `null` o 0 los quita. */
  setTargets(patch: Partial<ProjectTargets>): Promise<void>;
  /** Cada guardado del editor: suma a la sesión y actualiza el día de hoy. */
  recordSave(saved: DocumentSaved): void;
  /** Una interacción del usuario (teclear, clic, desplazarse). */
  recordActivity(): void;
  /** Publica el reloj (sesión y tiempo pendiente) para la interfaz. */
  tick(): void;
  /** Anota en el registro el tiempo activo pendiente. Nunca rechaza. */
  flushTime(): Promise<void>;
  setPanelOpen(open: boolean): void;
  /** Al cerrar o cambiar de proyecto. */
  reset(): void;
}

export type StatsState = StatsData & StatsActions;
export type StatsStore = StoreApi<StatsState>;

const INITIAL: Omit<StatsData, "panelOpen"> = {
  stats: null,
  error: null,
  sessionWords: 0,
  sessionSeconds: 0,
  pendingSeconds: 0,
};

export function createStatsStore(api: StatsApi = tauriStatsApi, now: () => number = Date.now): StatsStore {
  let clock = new ActivityClock(now);
  let flushing: Promise<void> = Promise.resolve();

  return createStore<StatsState>()((set, get) => {
    const upsert = (day: WritingDay) => {
      const { stats } = get();
      if (stats) set({ stats: { ...stats, days: upsertDay(stats.days, day) } });
    };

    return {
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
        const targets = { ...NO_TARGETS, ...get().stats?.targets, ...patch };
        try {
          set({ stats: await api.updateTargets(targets), error: null });
        } catch (error) {
          set({ error: toAppError(error) });
        }
      },

      recordSave(saved) {
        if (saved.typedDelta !== 0) set({ sessionWords: get().sessionWords + saved.typedDelta });
        if (saved.today) upsert(saved.today);
      },

      recordActivity() {
        if (clock.activity() === "newSession") {
          // Lo pendiente de la sesión anterior se anota antes de empezar otra.
          void get().flushTime();
          set({ sessionWords: 0, sessionSeconds: 0 });
        }
      },

      tick() {
        const { sessionSeconds, pendingSeconds } = clock;
        if (sessionSeconds !== get().sessionSeconds || pendingSeconds !== get().pendingSeconds) {
          set({ sessionSeconds, pendingSeconds });
        }
      },

      flushTime() {
        // De una en una: dos anotaciones simultáneas contarían dos sesiones.
        // Se toma ya (no en la cadena): un `reset` inmediato no lo pierde.
        const owner = clock;
        const pending = owner.take();
        if (!pending) return flushing;
        flushing = flushing.then(async () => {
          try {
            const day = await api.recordTime(pending.activeSeconds, pending.newSession);
            if (owner === clock) upsert(day);
          } catch {
            // Sin proyecto o sin disco: se reintenta en la próxima anotación.
            if (owner === clock) owner.restore(pending);
          }
          if (owner === clock) get().tick();
        });
        return flushing;
      },

      setPanelOpen(open) {
        if (get().panelOpen !== open) set({ panelOpen: open });
      },

      reset() {
        clock = new ActivityClock(now);
        set(INITIAL);
      },
    };
  });
}

const defaultStore = createStatsStore();

export const StatsStoreContext = createContext<StatsStore>(defaultStore);

export function useStats<T>(selector: (state: StatsState) => T): T {
  return useStore(useContext(StatsStoreContext), selector);
}

export function useStatsStoreApi(): StatsStore {
  return useContext(StatsStoreContext);
}
