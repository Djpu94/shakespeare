import { open } from "@tauri-apps/plugin-dialog";
import { create } from "zustand";

import { call, toAppError } from "../../lib/tauri/call";
import { autosaveRegistry } from "../editor/autosave";
import { useShell } from "../shell/shellStore";
import type { AppErrorPayload, EscaletaTemplate, ProjectSummary } from "../../types/backend";
import {
  forgetProject,
  loadRecents,
  rememberProject,
  sortRecents,
  updateRecent,
  type ProjectKind,
  type RecentProject,
} from "./recentProjects";

/** Lo que pide el asistente «Nuevo proyecto». */
export interface NewProjectOptions {
  title: string;
  parentDir: string;
  kind: ProjectKind;
  /** Premisa de Snowflake (una línea). */
  premise: string;
  /** Estructura inicial de la Escaleta; `custom` la deja vacía. */
  template: EscaletaTemplate;
  /** Meta de palabras del manuscrito. */
  targetWords: number | null;
  /** Al abrirlo, mostrar la primera escena del Manuscrito en el editor. */
  openFirstScene?: boolean;
}

interface ProjectState {
  project: ProjectSummary | null;
  busy: boolean;
  error: AppErrorPayload | null;
  recents: RecentProject[];
  /** El proyecto recién creado debe abrirse en su primera escena (lo consume App). */
  openFirstScene: boolean;
  consumeOpenFirstScene(): boolean;
  /** Pide una carpeta `*.skakespeare` y la abre. */
  openWithDialog(): Promise<void>;
  /** Abre una ruta conocida (proyecto reciente). Si no existe, la marca como perdida. */
  openPath(path: string): Promise<void>;
  /** Pide la carpeta contenedora y crea `<título>.skakespeare` dentro. */
  createWithDialog(title: string): Promise<void>;
  /** Crea el proyecto con las opciones del asistente y lo abre. */
  createProject(options: NewProjectOptions): Promise<boolean>;
  /** Pide una carpeta (sin abrir nada). */
  pickFolder(title: string): Promise<string | null>;
  /** Guarda lo pendiente y vuelve al lanzador. */
  closeProject(): Promise<void>;
  togglePinned(path: string): void;
  toggleArchived(path: string): void;
  forget(path: string): void;
  dismissError(): void;
}

const MISSING: readonly AppErrorPayload["kind"][] = ["notAProject", "directoryNotFound", "io"];

export const useProjectStore = create<ProjectState>()((set, get) => {
  async function run(task: () => Promise<ProjectSummary | null>, kind?: ProjectKind): Promise<boolean> {
    set({ busy: true, error: null });
    try {
      // El backend cambia de proyecto al abrir otro: antes, guardar lo pendiente.
      await autosaveRegistry.flushAll();
      const project = await task();
      if (project) {
        set({ project, recents: rememberProject({ path: project.path, title: project.meta.title, kind }) });
        if (project.migrationBackup) {
          useShell.getState().notify(
            {
              tone: "info",
              title: "Fichas convertidas al formato nuevo",
              body: `Copia de los originales en ${project.migrationBackup}`,
            },
            15_000,
          );
        }
        return true;
      }
      return false;
    } catch (error) {
      set({ error: toAppError(error) });
      return false;
    } finally {
      set({ busy: false });
    }
  }

  return {
    project: null,
    busy: false,
    error: null,
    recents: sortRecents(loadRecents()),
    openFirstScene: false,

    consumeOpenFirstScene: () => {
      const pending = get().openFirstScene;
      if (pending) set({ openFirstScene: false });
      return pending;
    },

    openWithDialog: async () => {
      await run(async () => {
        const path = await open({ directory: true, title: "Abrir proyecto (.skakespeare)" });
        return typeof path === "string" ? call("open_project", { path }) : null;
      });
    },

    openPath: async (path) => {
      const ok = await run(() => call("open_project", { path }));
      const error = get().error;
      if (!ok && error && MISSING.includes(error.kind)) set({ recents: updateRecent(path, { missing: true }) });
      else if (ok) set({ recents: updateRecent(path, { missing: false }) });
    },

    createWithDialog: async (title) => {
      await run(async () => {
        const parentDir = await open({ directory: true, title: "Carpeta donde crear el proyecto" });
        return typeof parentDir === "string" ? call("create_project", { parentDir, title }) : null;
      });
    },

    createProject: (options) =>
      run(async () => {
        const project = await call("create_project", { parentDir: options.parentDir, title: options.title.trim() });
        // Lo opcional no debe impedir abrir el proyecto recién creado.
        try {
          if (options.template !== "custom") await call("apply_escaleta_template", { template: options.template });
          const premise = options.premise.trim();
          if (premise) {
            const bible = await call("get_story_bible", {});
            await call("save_snowflake", { snowflake: { ...bible.snowflake, premise } });
          }
          if (options.targetWords && options.targetWords > 0) {
            await call("update_project_targets", {
              targets: { ...project.meta.targets, manuscriptWords: Math.round(options.targetWords) },
            });
          }
        } catch (error) {
          console.warn("Ajustes iniciales del proyecto no aplicados", error);
        }
        set({ openFirstScene: options.openFirstScene ?? false });
        return project;
      }, options.kind),

    pickFolder: async (title) => {
      try {
        const path = await open({ directory: true, title });
        return typeof path === "string" ? path : null;
      } catch (error) {
        set({ error: toAppError(error) });
        return null;
      }
    },

    closeProject: async () => {
      await autosaveRegistry.flushAll();
      set({ project: null, recents: sortRecents(loadRecents()) });
    },

    togglePinned: (path) => {
      const entry = get().recents.find((r) => r.path === path);
      set({ recents: updateRecent(path, { pinned: !entry?.pinned }) });
    },

    toggleArchived: (path) => {
      const entry = get().recents.find((r) => r.path === path);
      set({ recents: updateRecent(path, { archived: !entry?.archived, pinned: false }) });
    },

    forget: (path) => set({ recents: forgetProject(path) }),

    dismissError: () => set({ error: null }),
  };
});
