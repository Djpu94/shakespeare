import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { SaveState } from "./autosave";

/**
 * Estado del área de edición: qué documento hay en cada panel, cómo se divide
 * la pantalla y el modo foco.
 *
 * El texto de los documentos NO vive aquí: lo posee cada instancia de TipTap.
 * Así una pulsación de tecla nunca atraviesa Zustand (ni re-renderiza nada
 * suscrito a este store); solo cambian aquí transiciones discretas, como
 * «sin guardar» → «guardando» → «guardado».
 */

export type PaneId = "primary" | "secondary";
/** `vertical`: paneles lado a lado; `horizontal`: uno encima del otro. */
export type SplitOrientation = "vertical" | "horizontal";

export interface EditorPrefs {
  orientation: SplitOrientation;
  /** Fracción del espacio para el panel principal (0.2–0.8). */
  splitRatio: number;
  /** Ancho de la columna de texto en modo foco, en px. */
  focusWidth: number;
  typewriter: boolean;
  /** Panel derecho con el inspector del documento activo. */
  inspectorOpen: boolean;
}

export interface EditorData extends EditorPrefs {
  /** Documento abierto en cada panel; `secondary` es `undefined` sin división. */
  panes: { primary: string | null; secondary?: string | null };
  activePane: PaneId;
  focusMode: boolean;
  /** Estado de guardado por id de nodo. */
  saveStates: Record<string, SaveState>;
  /** Se incrementa cuando el texto cambia en disco por otra vía (restaurar): el editor se recarga. */
  revisions: Record<string, number>;
}

export interface EditorActions {
  /** Abre el documento en el panel activo. Si ya está abierto en el otro panel, activa ese. */
  open(nodeId: string): void;
  openInPane(pane: PaneId, nodeId: string | null): void;
  setActivePane(pane: PaneId): void;
  /** Divide la pantalla; el panel nuevo queda activo y vacío hasta elegir un documento. */
  openSplit(orientation?: SplitOrientation): void;
  closeSplit(): void;
  /** Cierra un panel: el secundario desaparece; el principal hereda el secundario. */
  closePane(pane: PaneId): void;
  /** Quita de los paneles los documentos que ya no existen o no tienen texto. */
  pruneMissing(isOpenable: (nodeId: string) => boolean): void;
  setOrientation(orientation: SplitOrientation): void;
  setSplitRatio(ratio: number): void;
  setFocusMode(on: boolean): void;
  setFocusWidth(px: number): void;
  setTypewriter(on: boolean): void;
  setSaveState(nodeId: string, state: SaveState): void;
  /** Vuelve a cargar el documento desde disco en los paneles que lo muestran. */
  reloadDocument(nodeId: string): void;
  setInspectorOpen(open: boolean): void;
  reset(): void;
}

export type EditorState = EditorData & EditorActions;
export type EditorStore = StoreApi<EditorState>;

export const FOCUS_WIDTH_RANGE = { min: 480, max: 1200, step: 20 } as const;
export const SPLIT_RATIO_RANGE = { min: 0.2, max: 0.8 } as const;

export const DEFAULT_PREFS: EditorPrefs = {
  orientation: "vertical",
  splitRatio: 0.5,
  focusWidth: 720,
  typewriter: true,
  inspectorOpen: false,
};

const PREFS_KEY = "skakespeare.editor.prefs";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function sanitizePrefs(raw: unknown): EditorPrefs {
  const p = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<Record<keyof EditorPrefs, unknown>>;
  return {
    orientation: p.orientation === "horizontal" ? "horizontal" : "vertical",
    splitRatio:
      typeof p.splitRatio === "number" && Number.isFinite(p.splitRatio)
        ? clamp(p.splitRatio, SPLIT_RATIO_RANGE.min, SPLIT_RATIO_RANGE.max)
        : DEFAULT_PREFS.splitRatio,
    focusWidth:
      typeof p.focusWidth === "number" && Number.isFinite(p.focusWidth)
        ? clamp(Math.round(p.focusWidth), FOCUS_WIDTH_RANGE.min, FOCUS_WIDTH_RANGE.max)
        : DEFAULT_PREFS.focusWidth,
    typewriter: typeof p.typewriter === "boolean" ? p.typewriter : DEFAULT_PREFS.typewriter,
    inspectorOpen: typeof p.inspectorOpen === "boolean" ? p.inspectorOpen : DEFAULT_PREFS.inspectorOpen,
  };
}

function loadPrefs(storage: Storage | null): EditorPrefs {
  if (!storage) return DEFAULT_PREFS;
  try {
    return sanitizePrefs(JSON.parse(storage.getItem(PREFS_KEY) ?? "null"));
  } catch {
    return DEFAULT_PREFS;
  }
}

function initialData(prefs: EditorPrefs): EditorData {
  return {
    ...prefs,
    panes: { primary: null },
    activePane: "primary",
    focusMode: false,
    saveStates: {},
    revisions: {},
  };
}

export interface EditorStoreOptions {
  /** Dónde recordar las preferencias de diseño; `null` = no persistir. */
  storage?: Storage | null;
}

export function createEditorStore({ storage = null }: EditorStoreOptions = {}): EditorStore {
  const store = createStore<EditorState>()((set, get) => {
    const other = (pane: PaneId): PaneId => (pane === "primary" ? "secondary" : "primary");

    return {
      ...initialData(loadPrefs(storage)),

      open(nodeId) {
        const { panes, activePane } = get();
        const otherPane = other(activePane);
        if (panes[otherPane] === nodeId) {
          set({ activePane: otherPane });
          return;
        }
        if (panes[activePane] !== nodeId) set({ panes: { ...panes, [activePane]: nodeId } });
      },

      openInPane(pane, nodeId) {
        const { panes } = get();
        if (pane === "secondary" && panes.secondary === undefined) return;
        if (nodeId !== null && panes[other(pane)] === nodeId) {
          set({ activePane: other(pane) });
          return;
        }
        set({ panes: { ...panes, [pane]: nodeId }, activePane: pane });
      },

      setActivePane(pane) {
        if (pane === "secondary" && get().panes.secondary === undefined) return;
        if (get().activePane !== pane) set({ activePane: pane });
      },

      openSplit(orientation) {
        const { panes } = get();
        set({
          panes: { primary: panes.primary, secondary: panes.secondary ?? null },
          activePane: "secondary",
          ...(orientation ? { orientation } : {}),
        });
      },

      closeSplit() {
        set({ panes: { primary: get().panes.primary }, activePane: "primary" });
      },

      closePane(pane) {
        const { panes } = get();
        if (panes.secondary === undefined) {
          set({ panes: { primary: null } });
        } else if (pane === "secondary") {
          set({ panes: { primary: panes.primary }, activePane: "primary" });
        } else {
          set({ panes: { primary: panes.secondary ?? null }, activePane: "primary" });
        }
      },

      pruneMissing(isOpenable) {
        const { panes } = get();
        const keep = (id: string | null | undefined) => (id && !isOpenable(id) ? null : id);
        const primary = keep(panes.primary) ?? null;
        const secondary = keep(panes.secondary);
        if (primary !== panes.primary || secondary !== panes.secondary) {
          set({ panes: secondary === undefined ? { primary } : { primary, secondary } });
        }
      },

      setOrientation(orientation) {
        set({ orientation });
      },

      setSplitRatio(ratio) {
        set({ splitRatio: clamp(ratio, SPLIT_RATIO_RANGE.min, SPLIT_RATIO_RANGE.max) });
      },

      setFocusMode(on) {
        if (get().focusMode !== on) set({ focusMode: on });
      },

      setFocusWidth(px) {
        set({ focusWidth: clamp(Math.round(px), FOCUS_WIDTH_RANGE.min, FOCUS_WIDTH_RANGE.max) });
      },

      setTypewriter(on) {
        set({ typewriter: on });
      },

      setSaveState(nodeId, state) {
        set((s) => ({ saveStates: { ...s.saveStates, [nodeId]: state } }));
      },

      reloadDocument(nodeId) {
        set((s) => ({ revisions: { ...s.revisions, [nodeId]: (s.revisions[nodeId] ?? 0) + 1 } }));
      },

      setInspectorOpen(open) {
        if (get().inspectorOpen !== open) set({ inspectorOpen: open });
      },

      reset() {
        const { orientation, splitRatio, focusWidth, typewriter, inspectorOpen } = get();
        set(initialData({ orientation, splitRatio, focusWidth, typewriter, inspectorOpen }));
      },
    };
  });

  if (storage) {
    let last = "";
    store.subscribe((s) => {
      const prefs: EditorPrefs = {
        orientation: s.orientation,
        splitRatio: s.splitRatio,
        focusWidth: s.focusWidth,
        typewriter: s.typewriter,
        inspectorOpen: s.inspectorOpen,
      };
      const json = JSON.stringify(prefs);
      if (json === last) return;
      last = json;
      try {
        storage.setItem(PREFS_KEY, json);
      } catch {
        // Almacenamiento lleno o bloqueado: las preferencias no son críticas.
      }
    });
  }
  return store;
}

const defaultStore = createEditorStore({
  storage: typeof window !== "undefined" ? window.localStorage : null,
});

export const EditorStoreContext = createContext<EditorStore>(defaultStore);

export function useEditorUi<T>(selector: (state: EditorState) => T): T {
  return useStore(useContext(EditorStoreContext), selector);
}

export function useEditorStoreApi(): EditorStore {
  return useContext(EditorStoreContext);
}
