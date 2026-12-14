import { open } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";

import { call, toAppError } from "../../lib/tauri/call";
import { autosaveRegistry } from "../editor/autosave";
import type { AppErrorPayload, ProjectSummary } from "../../types/backend";

interface ProjectState {
  project: ProjectSummary | null;
  busy: boolean;
  error: AppErrorPayload | null;
  /** Pide una carpeta `*.skakespeare` y la abre. */
  openWithDialog(): Promise<void>;
  /** Pide la carpeta contenedora y crea `<título>.skakespeare` dentro. */
  createWithDialog(title: string): Promise<void>;
  dismissError(): void;
}

export const useProjectStore = create<ProjectState>()((set) => {
  async function run(task: () => Promise<ProjectSummary | null>) {
    set({ busy: true, error: null });
    try {
      // El backend cambia de proyecto al abrir otro: antes, guardar lo pendiente.
      await autosaveRegistry.flushAll();
      const project = await task();
      if (project) set({ project });
    } catch (error) {
      set({ error: toAppError(error) });
    } finally {
      set({ busy: false });
    }
  }

  return {
    project: null,
    busy: false,
    error: null,

    openWithDialog: () =>
      run(async () => {
        const path = await open({ directory: true, title: "Abrir proyecto (.skakespeare)" });
        return typeof path === "string" ? call("open_project", { path }) : null;
      }),

    createWithDialog: (title) =>
      run(async () => {
        const parentDir = await open({ directory: true, title: "Carpeta donde crear el proyecto" });
        return typeof parentDir === "string" ? call("create_project", { parentDir, title }) : null;
      }),

    dismissError: () => set({ error: null }),
  };
});
