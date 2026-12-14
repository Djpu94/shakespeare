import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { toAppError } from "../../lib/tauri/call";
import type {
  AppErrorPayload,
  SnapshotDiffResult,
  SnapshotMeta,
  SnapshotRestoreResult,
} from "../../types/backend";
import { tauriSnapshotApi, type SnapshotApi } from "./snapshotApi";
import { snapshotTitle } from "./diffView";

/**
 * Integración con el editor, inyectada para que este store no dependa de él:
 * - `prepare`: guarda lo pendiente del editor, para que instantáneas y diffs
 *   usen el borrador real y no lo último que llegó a disco.
 * - `afterRestore`: el texto cambió en disco por otra vía; el editor debe
 *   olvidar lo pendiente y recargarse.
 */
export interface SnapshotHooks {
  prepare(nodeId: string): Promise<void>;
  afterRestore(result: SnapshotRestoreResult): void;
}

export type DiffState =
  | { status: "loading"; snapshotId: string }
  | { status: "ready"; snapshotId: string; result: SnapshotDiffResult }
  | { status: "error"; snapshotId: string; error: AppErrorPayload };

export interface SnapshotData {
  nodeId: string | null;
  snapshots: SnapshotMeta[];
  loading: boolean;
  /** Creando o restaurando: deshabilita acciones que escriben. */
  busy: boolean;
  error: AppErrorPayload | null;
  /** Mensaje tras una acción (p. ej. dónde quedó el borrador anterior). */
  notice: string | null;
  diff: DiffState | null;
}

export interface SnapshotActions {
  /** Lista las instantáneas del documento (y lo recuerda como documento actual). */
  load(nodeId: string | null): Promise<void>;
  create(label: string): Promise<SnapshotMeta | undefined>;
  openDiff(snapshotId: string): Promise<void>;
  closeDiff(): void;
  /** Pide confirmación, restaura y recarga el editor. `true` si se restauró. */
  restore(snapshotId: string): Promise<boolean>;
  dismissMessages(): void;
}

export type SnapshotState = SnapshotData & SnapshotActions;
export type SnapshotStore = StoreApi<SnapshotState>;

const INITIAL: SnapshotData = {
  nodeId: null,
  snapshots: [],
  loading: false,
  busy: false,
  error: null,
  notice: null,
  diff: null,
};

const NO_HOOKS: SnapshotHooks = { prepare: async () => {}, afterRestore: () => {} };

export function createSnapshotStore(api: SnapshotApi, hooks: SnapshotHooks = NO_HOOKS): SnapshotStore {
  return createStore<SnapshotState>()((set, get) => {
    // Respuestas que llegan tarde (se cambió de documento entre medias) se descartan.
    let listRequest = 0;
    let diffRequest = 0;

    async function refreshList(nodeId: string) {
      const request = ++listRequest;
      set({ loading: true });
      try {
        const snapshots = await api.list(nodeId);
        if (request === listRequest && get().nodeId === nodeId) set({ snapshots, error: null });
      } catch (error) {
        if (request === listRequest) set({ error: toAppError(error) });
      } finally {
        if (request === listRequest) set({ loading: false });
      }
    }

    return {
      ...INITIAL,

      async load(nodeId) {
        if (nodeId === get().nodeId && nodeId !== null) return refreshList(nodeId);
        set({ ...INITIAL, nodeId });
        if (nodeId) await refreshList(nodeId);
      },

      async create(label) {
        const { nodeId, busy } = get();
        if (!nodeId || busy) return undefined;
        set({ busy: true, error: null, notice: null });
        try {
          await hooks.prepare(nodeId);
          const created = await api.create(nodeId, label.trim() || null);
          if (get().nodeId === nodeId) {
            set((s) => ({ snapshots: [created, ...s.snapshots.filter((x) => x.id !== created.id)] }));
          }
          return created;
        } catch (error) {
          set({ error: toAppError(error) });
          return undefined;
        } finally {
          set({ busy: false });
        }
      },

      async openDiff(snapshotId) {
        const request = ++diffRequest;
        set({ diff: { status: "loading", snapshotId } });
        try {
          const nodeId = get().snapshots.find((s) => s.id === snapshotId)?.nodeId ?? get().nodeId;
          if (nodeId) await hooks.prepare(nodeId);
          const result = await api.diff(snapshotId);
          if (request === diffRequest) set({ diff: { status: "ready", snapshotId, result } });
        } catch (error) {
          if (request === diffRequest) set({ diff: { status: "error", snapshotId, error: toAppError(error) } });
        }
      },

      closeDiff() {
        diffRequest++;
        set({ diff: null });
      },

      async restore(snapshotId) {
        const { busy, snapshots, diff } = get();
        if (busy) return false;
        const target =
          snapshots.find((s) => s.id === snapshotId) ??
          (diff?.status === "ready" && diff.result.snapshot.id === snapshotId ? diff.result.snapshot : undefined);
        if (!target) return false;

        const confirmed = await api.confirm(
          `¿Restaurar «${snapshotTitle(target)}»?\n\n` +
            "El texto actual del documento se guardará antes en una instantánea de seguridad.",
        );
        if (!confirmed) return false;

        set({ busy: true, error: null, notice: null });
        try {
          await hooks.prepare(target.nodeId);
          const result = await api.restore(snapshotId);
          hooks.afterRestore(result);
          diffRequest++;
          set({
            diff: null,
            notice: result.safetySnapshot
              ? `Restaurada. El borrador anterior está en «${snapshotTitle(result.safetySnapshot)}».`
              : "Restaurada. El borrador ya coincidía con esa instantánea.",
            ...(get().nodeId === target.nodeId ? { snapshots: result.snapshots } : {}),
          });
          return true;
        } catch (error) {
          set({ error: toAppError(error) });
          return false;
        } finally {
          set({ busy: false });
        }
      },

      dismissMessages() {
        set({ error: null, notice: null });
      },
    };
  });
}

const defaultStore = createSnapshotStore(tauriSnapshotApi);

export const SnapshotStoreContext = createContext<SnapshotStore>(defaultStore);

export function useSnapshots<T>(selector: (state: SnapshotState) => T): T {
  return useStore(useContext(SnapshotStoreContext), selector);
}

export function useSnapshotStoreApi(): SnapshotStore {
  return useContext(SnapshotStoreContext);
}
