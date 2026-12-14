import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import type { SaveState } from "./autosave";
import { sameIds, type ViewMode } from "./scrivenings/groupModel";

export type { ViewMode } from "./scrivenings/groupModel";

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
  /** Modo con el que se abren carpetas y selecciones múltiples (el último elegido). */
  preferScrivenings: boolean;
}

/**
 * Varios documentos abiertos juntos en un panel (una carpeta, un capítulo con
 * escenas o una selección múltiple del binder).
 */
export interface DocumentGroup {
  /** Identifica la sesión del editor compuesto: solo cambia si hay que recargarlo. */
  key: string;
  /** Documentos en orden de lectura. */
  nodeIds: string[];
  /** Carpeta o documento contenedor seleccionado; `null` = selección múltiple. */
  sourceId: string | null;
  mode: ViewMode;
}

export interface OpenGroupOptions {
  sourceId?: string | null;
  /** Sin él se usa `preferScrivenings`. */
  mode?: ViewMode;
  /** Documento actual (el que se ve en Single Document); por defecto el primero. */
  current?: string | null;
}

/** Petición de llevar el cursor a un documento dentro de un editor compuesto. */
export interface RevealRequest {
  pane: PaneId;
  nodeId: string;
  seq: number;
}

export interface EditorData extends EditorPrefs {
  /**
   * Documento actual de cada panel; `secondary` es `undefined` sin división.
   * Con un grupo en Scrivenings es el documento donde está el cursor, así el
   * inspector y las instantáneas siguen al fragmento que se está editando.
   */
  panes: { primary: string | null; secondary?: string | null };
  /** Grupo de documentos de cada panel; sin grupo el panel muestra un documento suelto. */
  groups: Partial<Record<PaneId, DocumentGroup>>;
  reveal: RevealRequest | null;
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
  /**
   * Abre un grupo de documentos en el panel activo. Un documento nunca se
   * muestra en dos paneles a la vez (dos editores lo sobrescribirían): si el
   * otro panel enseña alguno, se vacía (o, en Single Document, se activa).
   */
  openGroup(nodeIds: string[], options?: OpenGroupOptions): void;
  /** Alterna Single Document / Scrivenings en un panel con grupo. */
  setViewMode(pane: PaneId, mode: ViewMode): void;
  /** El cursor pasó a otro documento del editor compuesto. */
  setCurrent(pane: PaneId, nodeId: string): void;
  /** Una escena nueva (al dividir) entra en el grupo tras `afterId`, sin recargar el editor. */
  insertIntoGroup(pane: PaneId, afterId: string, nodeId: string): void;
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
  preferScrivenings: true,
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
    preferScrivenings:
      typeof p.preferScrivenings === "boolean" ? p.preferScrivenings : DEFAULT_PREFS.preferScrivenings,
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
    groups: {},
    reveal: null,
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
    let groupSeq = 0;
    let revealSeq = 0;
    const newKey = () => `g${++groupSeq}`;

    /** Documentos que el panel tiene en pantalla. */
    const shownIn = (pane: PaneId): string[] => {
      const { panes, groups } = get();
      const group = groups[pane];
      if (group?.mode === "scrivenings") return group.nodeIds;
      const id = panes[pane];
      return id ? [id] : [];
    };
    const isSplit = () => get().panes.secondary !== undefined;
    const withoutGroup = (pane: PaneId) => {
      const groups = { ...get().groups };
      delete groups[pane];
      return groups;
    };
    /** Activa `pane`, que ya muestra `nodeId`, y lleva el cursor allí. */
    const focusExisting = (pane: PaneId, nodeId: string) => {
      const { panes, groups } = get();
      const group = groups[pane];
      if (group?.mode === "scrivenings") {
        set({
          activePane: pane,
          panes: { ...panes, [pane]: nodeId },
          reveal: { pane, nodeId, seq: ++revealSeq },
        });
      } else {
        set({ activePane: pane });
      }
    };

    return {
      ...initialData(loadPrefs(storage)),

      open(nodeId) {
        const { panes, activePane } = get();
        const otherPane = other(activePane);
        if (isSplit() && shownIn(otherPane).includes(nodeId)) {
          focusExisting(otherPane, nodeId);
          return;
        }
        if (panes[activePane] !== nodeId || get().groups[activePane]) {
          set({ panes: { ...panes, [activePane]: nodeId }, groups: withoutGroup(activePane) });
        }
      },

      openGroup(nodeIds, options = {}) {
        const ids = [...new Set(nodeIds)];
        const sourceId = options.sourceId ?? null;
        const { activePane: pane, panes, groups, preferScrivenings } = get();
        const existing = groups[pane];
        const same = existing !== undefined && existing.sourceId === sourceId && sameIds(existing.nodeIds, ids);
        const mode = same ? existing.mode : options.mode ?? (preferScrivenings ? "scrivenings" : "single");
        const kept = same ? panes[pane] : null;
        let current: string | null = ids[0] ?? null;
        if (options.current && ids.includes(options.current)) current = options.current;
        else if (kept && ids.includes(kept)) current = kept;

        const otherPane = other(pane);
        const shown = mode === "scrivenings" ? ids : current ? [current] : [];
        const clash = isSplit() && shown.some((id) => shownIn(otherPane).includes(id));
        if (clash && mode === "single" && current) {
          // Como al abrir un documento suelto: se va al panel que ya lo muestra.
          focusExisting(otherPane, current);
          return;
        }

        const group: DocumentGroup = { key: same ? existing.key : newKey(), nodeIds: ids, sourceId, mode };
        const nextPanes = { ...panes, [pane]: current };
        const nextGroups = { ...groups, [pane]: group };
        if (clash) {
          nextPanes[otherPane] = null;
          delete nextGroups[otherPane];
        }
        set({ panes: nextPanes, groups: nextGroups });
      },

      setViewMode(pane, mode) {
        const { groups, panes } = get();
        const group = groups[pane];
        if (!group || group.mode === mode) return;
        const nextGroups = { ...groups, [pane]: { ...group, mode } };
        const nextPanes = { ...panes, [pane]: panes[pane] ?? group.nodeIds[0] ?? null };
        const otherPane = other(pane);
        if (mode === "scrivenings" && isSplit() && group.nodeIds.some((id) => shownIn(otherPane).includes(id))) {
          nextPanes[otherPane] = null;
          delete nextGroups[otherPane];
        }
        set({ groups: nextGroups, panes: nextPanes, activePane: pane, preferScrivenings: mode === "scrivenings" });
      },

      setCurrent(pane, nodeId) {
        const { panes, groups } = get();
        if (panes[pane] === nodeId || !groups[pane]?.nodeIds.includes(nodeId)) return;
        set({ panes: { ...panes, [pane]: nodeId } });
      },

      insertIntoGroup(pane, afterId, nodeId) {
        const group = get().groups[pane];
        if (!group || group.nodeIds.includes(nodeId)) return;
        const at = group.nodeIds.indexOf(afterId);
        const nodeIds = [...group.nodeIds];
        nodeIds.splice(at === -1 ? nodeIds.length : at + 1, 0, nodeId);
        set({ groups: { ...get().groups, [pane]: { ...group, nodeIds } } });
      },

      openInPane(pane, nodeId) {
        const { panes } = get();
        if (pane === "secondary" && panes.secondary === undefined) return;
        if (nodeId !== null && shownIn(other(pane)).includes(nodeId)) {
          focusExisting(other(pane), nodeId);
          return;
        }
        set({ panes: { ...panes, [pane]: nodeId }, groups: withoutGroup(pane), activePane: pane });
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
        set({ panes: { primary: get().panes.primary }, groups: withoutGroup("secondary"), activePane: "primary" });
      },

      closePane(pane) {
        const { panes, groups } = get();
        if (panes.secondary === undefined) {
          set({ panes: { primary: null }, groups: {} });
        } else if (pane === "secondary") {
          set({ panes: { primary: panes.primary }, groups: withoutGroup("secondary"), activePane: "primary" });
        } else {
          const promoted = groups.secondary;
          set({
            panes: { primary: panes.secondary ?? null },
            groups: promoted ? { primary: promoted } : {},
            activePane: "primary",
          });
        }
      },

      pruneMissing(isOpenable) {
        const { panes, groups } = get();
        let changed = false;
        const nextGroups: Partial<Record<PaneId, DocumentGroup>> = {};
        for (const pane of ["primary", "secondary"] as const) {
          const group = groups[pane];
          if (!group) continue;
          const nodeIds = group.nodeIds.filter(isOpenable);
          if (nodeIds.length === group.nodeIds.length) {
            nextGroups[pane] = group;
          } else {
            changed = true;
            // Otros documentos: el editor compuesto se recarga sin los que faltan.
            if (nodeIds.length > 0 || group.sourceId) nextGroups[pane] = { ...group, nodeIds, key: newKey() };
          }
        }
        const keep = (id: string | null | undefined) => (id && !isOpenable(id) ? null : id);
        const fallback = (pane: PaneId, id: string | null | undefined) =>
          id === null && nextGroups[pane] ? nextGroups[pane]!.nodeIds[0] ?? null : id;
        const primary = fallback("primary", keep(panes.primary) ?? null) ?? null;
        const secondary = panes.secondary === undefined ? undefined : fallback("secondary", keep(panes.secondary));
        if (changed || primary !== panes.primary || secondary !== panes.secondary) {
          set({ panes: secondary === undefined ? { primary } : { primary, secondary }, groups: nextGroups });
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
        const { orientation, splitRatio, focusWidth, typewriter, inspectorOpen, preferScrivenings } = get();
        set(initialData({ orientation, splitRatio, focusWidth, typewriter, inspectorOpen, preferScrivenings }));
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
        preferScrivenings: s.preferScrivenings,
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
