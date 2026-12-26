// Estado del binder (Zustand). Los componentes solo leen con selectores y
// llaman acciones; toda la coordinación con el backend vive aquí.

import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { toAppError } from "../../lib/tauri/call";
import type {
  AppErrorPayload,
  BinderCollection,
  BinderMutation,
  BinderNodeKind,
  BinderSnapshot,
  CollectionDefinition,
  MetadataPatch,
  SearchHit,
  SmartRule,
  TaxonomyItemInput,
  TaxonomyKind,
} from "../../types/backend";
import { toSheetType, type SheetTypeKey } from "../story/sheetTypes";
import { tauriBinderApi, type BinderApi } from "./binderApi";
import {
  aggregateWordCounts,
  ancestorsOf,
  DEFAULT_TITLES,
  defaultChildKind,
  EMPTY_INDEX,
  indexTree,
  insertionPoint,
  isInTrash,
  rangeBetween,
  resolveDrop,
  type BinderIndex,
  type DropPosition,
} from "./binderModel";

export type BinderStatus = "idle" | "loading" | "ready" | "error";
export type SelectMode = "replace" | "toggle" | "range";
export type SearchMode = "title" | "text";

export interface BinderData {
  status: BinderStatus;
  /** Último error de una operación; la UI lo muestra hasta descartarlo. */
  error: AppErrorPayload | null;
  /** Hay una mutación en curso (deshabilita acciones repetidas). */
  pending: boolean;
  snapshot: BinderSnapshot | null;
  index: BinderIndex;
  /** Palabras por nodo incluyendo descendientes. */
  totals: Record<string, number>;

  expanded: Record<string, boolean>;
  selectedIds: string[];
  /** Origen de la selección por rango (Mayús + clic). */
  anchorId: string | null;
  /** Nodo con el foco de teclado. */
  focusedId: string | null;
  renamingId: string | null;

  filter: string;
  searchMode: SearchMode;
  searchHits: SearchHit[];
  searching: boolean;

  /** Filtros por ficha, etiqueta y estado; se combinan con la búsqueda. */
  facets: BinderFacets;

  activeCollectionId: string | null;
  collectionNodeIds: string[];

  /** Nodos cuyo icono se está cambiando (ventana abierta). */
  iconTargets: string[];
}

export interface BinderFacets {
  /** Se suman entre sí. */
  types: SheetTypeKey[];
  labelId: string | null;
  statusId: string | null;
}

export const NO_FACETS: BinderFacets = { types: [], labelId: null, statusId: null };

export const facetCount = (f: BinderFacets) => f.types.length + (f.labelId ? 1 : 0) + (f.statusId ? 1 : 0);

export interface BinderActions {
  load(): Promise<void>;
  /** Vacía el estado (al cerrar o cambiar de proyecto). */
  reset(): void;
  dismissError(): void;
  /** Confirmación nativa para acciones destructivas. */
  confirmAction(message: string): Promise<boolean>;

  toggleExpanded(id: string): void;
  setExpanded(id: string, expanded: boolean): void;
  collapseAll(): void;
  /** Selecciona `id` y despliega sus antepasados para que sea visible. */
  reveal(id: string): void;

  /** `ordered`: ids en el orden visible actual (para la selección por rango). */
  select(id: string, mode: SelectMode, ordered: string[]): void;
  /** Mueve el foco `delta` filas; con `extend` amplía la selección (Mayús). */
  moveFocus(delta: number, ordered: string[], extend: boolean): void;
  selectAll(ordered: string[]): void;
  clearSelection(): void;

  setFilter(text: string): void;
  setSearchMode(mode: SearchMode): void;
  runSearch(query: string): Promise<void>;
  setFacets(patch: Partial<BinderFacets>): void;
  toggleFacetType(type: SheetTypeKey): void;

  setActiveCollection(collectionId: string | null): Promise<void>;
  /** Vuelve a evaluar la colección abierta (p. ej. al cambiar un rol). */
  refreshActiveCollection(): Promise<void>;

  /** Abre la ventana de iconos (carpetas del sistema, no). Lista vacía: la cierra. */
  chooseIcon(nodeIds: string[]): void;

  startRename(id: string): void;
  cancelRename(): void;
  commitRename(id: string, title: string): Promise<void>;

  createNode(kind?: BinderNodeKind): Promise<void>;
  /**
   * Crea un nodo en un sitio concreto sin tocar la selección ni abrir el
   * renombrado (dividir una escena en el editor). Devuelve su id, o `null` si falló.
   */
  insertNode(parentId: string | null, kind: BinderNodeKind, title: string, position: number): Promise<string | null>;
  /** `select: false`: reordenar desde Corkboard/Outliner sin cambiar lo abierto en el editor. */
  moveNodes(nodeIds: string[], parentId: string | null, position: number, options?: MoveOptions): Promise<void>;
  /** Suelta `draggedIds` respecto a `targetId`; ignora destinos no válidos. */
  dropOn(draggedIds: string[], targetId: string, position: DropPosition, options?: MoveOptions): Promise<void>;
  duplicateSelection(): Promise<void>;
  /** Supr: envía a la papelera; si todo lo seleccionado ya está en ella, borra definitivamente (con confirmación). */
  removeSelection(): Promise<void>;
  restoreSelection(): Promise<void>;
  updateSelectionMetadata(patch: MetadataPatch): Promise<void>;
  /** Como `updateSelectionMetadata`, pero sobre nodos concretos y sin tocar la selección. */
  updateNodeMetadata(nodeIds: string[], patch: MetadataPatch): Promise<void>;
  /** Binder devuelto por otra operación del backend (p. ej. generar escenas desde el Snowflake). */
  adoptSnapshot(snapshot: BinderSnapshot): void;
  /** Recuento propio de un nodo tras guardarlo en el editor (sin recargar el binder). */
  setWordCount(nodeId: string, count: number): void;

  upsertTaxonomyItem(kind: TaxonomyKind, item: TaxonomyItemInput): Promise<void>;
  deleteTaxonomyItem(kind: TaxonomyKind, itemId: string): Promise<void>;

  createCollectionFromSelection(name: string): Promise<void>;
  /** Colección inteligente con la búsqueda y los filtros actuales. */
  saveSearchAsCollection(name: string): Promise<void>;
  addSelectionToCollection(collectionId: string): Promise<void>;
  removeSelectionFromCollection(collectionId: string): Promise<void>;
  deleteCollection(collectionId: string): Promise<void>;
}

export interface MoveOptions {
  /** Seleccionar los nodos movidos (por defecto, sí: es lo esperado al arrastrar en el binder). */
  select?: boolean;
}

export type BinderState = BinderData & BinderActions;
export type BinderStore = StoreApi<BinderState>;

const INITIAL_DATA: BinderData = {
  status: "idle",
  error: null,
  pending: false,
  snapshot: null,
  index: EMPTY_INDEX,
  totals: {},
  expanded: {},
  selectedIds: [],
  anchorId: null,
  focusedId: null,
  renamingId: null,
  filter: "",
  searchMode: "title",
  searchHits: [],
  searching: false,
  facets: NO_FACETS,
  activeCollectionId: null,
  collectionNodeIds: [],
  iconTargets: [],
};

export function createBinderStore(api: BinderApi): BinderStore {
  return createStore<BinderState>()((set, get) => {
    let searchRequest = 0;

    /** Ejecuta una operación del backend registrando el error, sin lanzar. */
    async function run<T>(task: () => Promise<T>): Promise<T | undefined> {
      set({ pending: true });
      try {
        return await task();
      } catch (error) {
        set({ error: toAppError(error) });
        return undefined;
      } finally {
        set({ pending: false });
      }
    }

    function applySnapshot(snapshot: BinderSnapshot) {
      const index = indexTree(snapshot.tree);
      const exists = (id: string | null): id is string => id !== null && id in index.nodes;
      set((s) => ({
        snapshot,
        index,
        totals: aggregateWordCounts(index, snapshot.wordCounts),
        selectedIds: s.selectedIds.filter(exists),
        anchorId: exists(s.anchorId) ? s.anchorId : null,
        focusedId: exists(s.focusedId) ? s.focusedId : null,
        renamingId: exists(s.renamingId) ? s.renamingId : null,
        activeCollectionId: snapshot.collections.collections.some((c) => c.id === s.activeCollectionId)
          ? s.activeCollectionId
          : null,
      }));
    }

    function expandAncestors(ids: string[], extra: Record<string, boolean> = {}) {
      const { index, expanded } = get();
      const next = { ...expanded, ...extra };
      for (const id of ids) for (const a of ancestorsOf(index, id)) next[a] = true;
      set({ expanded: next });
    }

    async function refreshCollection() {
      const id = get().activeCollectionId;
      if (!id) {
        set({ collectionNodeIds: [] });
        return;
      }
      const ids = await api.resolveCollection(id);
      if (get().activeCollectionId === id) set({ collectionNodeIds: ids });
    }

    async function applyMutation(mutation: BinderMutation, selectAffected = true) {
      applySnapshot(mutation.binder);
      const affected = mutation.affectedIds.filter((id) => id in get().index.nodes);
      if (selectAffected && affected.length > 0) {
        expandAncestors(affected);
        set({ selectedIds: affected, anchorId: affected[0]!, focusedId: affected[affected.length - 1]! });
      }
      await refreshCollection();
    }

    function collection(id: string): BinderCollection | undefined {
      return get().snapshot?.collections.collections.find((c) => c.id === id);
    }

    async function saveManual(target: BinderCollection, nodeIds: string[]) {
      await run(async () => {
        const mutation = await api.upsertCollection({
          id: target.id,
          name: target.name,
          color: target.color,
          definition: { type: "manual", nodeIds },
        });
        await applyMutation(mutation, false);
      });
    }

    async function createCollection(name: string, definition: CollectionDefinition) {
      const trimmed = name.trim();
      if (trimmed === "") return;
      await run(async () => {
        const mutation = await api.upsertCollection({ name: trimmed, definition });
        applySnapshot(mutation.binder);
        set({ activeCollectionId: mutation.affectedIds[0] ?? null, filter: "", searchHits: [], facets: NO_FACETS });
        await refreshCollection();
      });
    }

    return {
      ...INITIAL_DATA,

      async load() {
        set({ status: "loading", error: null });
        try {
          const snapshot = await api.getBinder();
          applySnapshot(snapshot);
          if (Object.keys(get().expanded).length === 0) {
            // Primera carga: Manuscrito desplegado hasta el nivel de capítulos.
            const { roots } = get().index;
            set({ expanded: roots.manuscript ? { [roots.manuscript]: true } : {} });
          }
          set({ status: "ready" });
          await refreshCollection();
        } catch (error) {
          set({ status: "error", error: toAppError(error) });
        }
      },

      reset() {
        searchRequest++;
        set({ ...INITIAL_DATA });
      },

      dismissError() {
        set({ error: null });
      },

      confirmAction(message) {
        return api.confirm(message);
      },

      toggleExpanded(id) {
        set((s) => ({ expanded: { ...s.expanded, [id]: !s.expanded[id] } }));
      },

      setExpanded(id, value) {
        set((s) => ({ expanded: { ...s.expanded, [id]: value } }));
      },

      collapseAll() {
        set({ expanded: {} });
      },

      reveal(id) {
        if (!(id in get().index.nodes)) return;
        expandAncestors([id]);
        set({ selectedIds: [id], anchorId: id, focusedId: id });
      },

      select(id, mode, ordered) {
        const { selectedIds, anchorId } = get();
        switch (mode) {
          case "replace":
            set({ selectedIds: [id], anchorId: id, focusedId: id });
            break;
          case "toggle":
            set({
              selectedIds: selectedIds.includes(id)
                ? selectedIds.filter((s) => s !== id)
                : [...selectedIds, id],
              anchorId: id,
              focusedId: id,
            });
            break;
          case "range":
            set({ selectedIds: rangeBetween(ordered, anchorId ?? id, id), focusedId: id });
            break;
        }
      },

      moveFocus(delta, ordered, extend) {
        if (ordered.length === 0) return;
        const { focusedId } = get();
        const current = focusedId ? ordered.indexOf(focusedId) : -1;
        const next = current === -1
          ? (delta > 0 ? 0 : ordered.length - 1)
          : Math.min(ordered.length - 1, Math.max(0, current + delta));
        get().select(ordered[next]!, extend ? "range" : "replace", ordered);
      },

      selectAll(ordered) {
        set({ selectedIds: [...ordered], anchorId: ordered[0] ?? null });
      },

      clearSelection() {
        set({ selectedIds: [], anchorId: null });
      },

      setFilter(text) {
        set({ filter: text, ...(text.trim() === "" ? { searchHits: [], searching: false } : {}) });
      },

      setSearchMode(mode) {
        set({ searchMode: mode, searchHits: [] });
      },

      async runSearch(query) {
        const request = ++searchRequest;
        if (query.trim() === "") {
          set({ searchHits: [], searching: false });
          return;
        }
        set({ searching: true });
        try {
          const hits = await api.search(query);
          if (request === searchRequest) set({ searchHits: hits });
        } catch (error) {
          if (request === searchRequest) set({ error: toAppError(error) });
        } finally {
          if (request === searchRequest) set({ searching: false });
        }
      },

      setFacets(patch) {
        set((s) => ({ facets: { ...s.facets, ...patch } }));
      },

      toggleFacetType(type) {
        const { types } = get().facets;
        get().setFacets({ types: types.includes(type) ? types.filter((t) => t !== type) : [...types, type] });
      },

      async refreshActiveCollection() {
        await run(refreshCollection);
      },

      chooseIcon(nodeIds) {
        const { nodes } = get().index;
        set({ iconTargets: nodeIds.filter((id) => nodes[id] && !nodes[id]!.role) });
      },

      async setActiveCollection(collectionId) {
        set({ activeCollectionId: collectionId, collectionNodeIds: [] });
        await run(refreshCollection);
      },

      startRename(id) {
        set({ renamingId: id, selectedIds: [id], anchorId: id, focusedId: id });
      },

      cancelRename() {
        set({ renamingId: null });
      },

      async commitRename(id, title) {
        set({ renamingId: null });
        const node = get().index.nodes[id];
        const trimmed = title.trim();
        if (!node || trimmed === "" || trimmed === node.title) return;
        await run(async () => applyMutation(await api.renameNode(id, trimmed), false));
      },

      async createNode(kind) {
        const { index, focusedId, selectedIds } = get();
        const anchor = focusedId ?? selectedIds[selectedIds.length - 1] ?? null;
        const point = insertionPoint(index, anchor);
        const nodeKind = kind ?? defaultChildKind(index, point.parentId);
        await run(async () => {
          const mutation = await api.createNode(point.parentId, nodeKind, DEFAULT_TITLES[nodeKind], point.position);
          if (point.parentId) get().setExpanded(point.parentId, true);
          await applyMutation(mutation);
          const created = mutation.affectedIds[0];
          if (created) set({ renamingId: created });
        });
      },

      adoptSnapshot(snapshot) {
        applySnapshot(snapshot);
      },

      async insertNode(parentId, kind, title, position) {
        const created = await run(async () => {
          const mutation = await api.createNode(parentId, kind, title, position);
          await applyMutation(mutation, false);
          return mutation.affectedIds[0] ?? null;
        });
        return created ?? null;
      },

      async moveNodes(nodeIds, parentId, position, options = {}) {
        if (nodeIds.length === 0) return;
        await run(async () => {
          const mutation = await api.moveNodes(nodeIds, parentId, position);
          if (parentId) get().setExpanded(parentId, true);
          await applyMutation(mutation, options.select ?? true);
        });
      },

      async dropOn(draggedIds, targetId, position, options) {
        const target = resolveDrop(get().index, draggedIds, targetId, position);
        if (!target) return;
        await get().moveNodes(draggedIds, target.parentId, target.position, options);
      },

      async duplicateSelection() {
        const ids = movableSelection(get());
        if (ids.length === 0) return;
        await run(async () => applyMutation(await api.duplicateNodes(ids)));
      },

      async removeSelection() {
        const { index } = get();
        const ids = movableSelection(get());
        if (ids.length === 0) return;

        if (ids.every((id) => isInTrash(index, id))) {
          const message = ids.length === 1
            ? `¿Eliminar definitivamente «${index.nodes[ids[0]!]!.title}»? Esta acción no se puede deshacer.`
            : `¿Eliminar definitivamente ${ids.length} elementos? Esta acción no se puede deshacer.`;
          if (!(await api.confirm(message))) return;
          await run(async () => {
            await applyMutation(await api.deleteNodes(ids), false);
            set({ selectedIds: [], anchorId: null, focusedId: null });
          });
          return;
        }

        const toTrash = ids.filter((id) => !isInTrash(index, id));
        const trashed = await run(async () => {
          await applyMutation(await api.trashNodes(toTrash), false);
          set({ selectedIds: [], anchorId: null });
          return true;
        });
        if (trashed && api.announce) {
          const title =
            toTrash.length === 1 ? `«${index.nodes[toTrash[0]!]!.title}» está en la papelera` : `${toTrash.length} elementos en la papelera`;
          api.announce(title, () => void run(async () => applyMutation(await api.restoreNodes(toTrash))));
        }
      },

      async restoreSelection() {
        const { index } = get();
        const ids = get().selectedIds.filter((id) => isInTrash(index, id));
        if (ids.length === 0) return;
        await run(async () => applyMutation(await api.restoreNodes(ids)));
      },

      async updateSelectionMetadata(patch) {
        await get().updateNodeMetadata(get().selectedIds, patch);
      },

      async updateNodeMetadata(nodeIds, patch) {
        if (nodeIds.length === 0) return;
        await run(async () => applyMutation(await api.updateMetadata(nodeIds, patch), false));
      },

      setWordCount(nodeId, count) {
        const { snapshot, index } = get();
        if (!snapshot || !(nodeId in index.nodes) || snapshot.wordCounts[nodeId] === count) return;
        const next = { ...snapshot, wordCounts: { ...snapshot.wordCounts, [nodeId]: count } };
        set({ snapshot: next, totals: aggregateWordCounts(index, next.wordCounts) });
      },

      async upsertTaxonomyItem(kind, item) {
        await run(async () => applyMutation(await api.upsertTaxonomyItem(kind, item), false));
      },

      async deleteTaxonomyItem(kind, itemId) {
        await run(async () => applyMutation(await api.deleteTaxonomyItem(kind, itemId), false));
      },

      async createCollectionFromSelection(name) {
        const definition: CollectionDefinition = { type: "manual", nodeIds: get().selectedIds };
        await createCollection(name, definition);
      },

      async saveSearchAsCollection(name) {
        const { filter, searchMode, facets } = get();
        const query = filter.trim();
        const rules: SmartRule[] = [];
        if (facets.types.length > 0) rules.push({ field: "sheetType", value: facets.types.map(toSheetType) });
        if (facets.labelId) rules.push({ field: "label", value: facets.labelId });
        if (facets.statusId) rules.push({ field: "status", value: facets.statusId });
        if (query) rules.push({ field: searchMode === "text" ? "textMatches" : "titleContains", value: query });
        if (rules.length === 0) return;
        const definition: CollectionDefinition = {
          type: "smart",
          matchMode: "all",
          conditions: rules.map((rule) => ({ negate: false, rule })),
        };
        await createCollection(name, definition);
      },

      async addSelectionToCollection(collectionId) {
        const target = collection(collectionId);
        if (target?.definition.type !== "manual") return;
        const merged = [...target.definition.nodeIds];
        for (const id of get().selectedIds) if (!merged.includes(id)) merged.push(id);
        await saveManual(target, merged);
      },

      async removeSelectionFromCollection(collectionId) {
        const target = collection(collectionId);
        if (target?.definition.type !== "manual") return;
        const selected = new Set(get().selectedIds);
        await saveManual(target, target.definition.nodeIds.filter((id) => !selected.has(id)));
      },

      async deleteCollection(collectionId) {
        await run(async () => applyMutation(await api.deleteCollection(collectionId), false));
      },
    };
  });
}

/** Selección sin carpetas del sistema (que no se pueden mover ni borrar). */
function movableSelection(state: BinderData): string[] {
  return state.selectedIds.filter((id) => state.index.nodes[id] && !state.index.nodes[id]!.role);
}

// ------------------------------------------------------------------- React

const defaultStore = createBinderStore(tauriBinderApi);

/** Permite inyectar otro store (tests, ventanas secundarias). */
export const BinderStoreContext = createContext<BinderStore>(defaultStore);

export function useBinder<T>(selector: (state: BinderState) => T): T {
  return useStore(useContext(BinderStoreContext), selector);
}

export function useBinderStoreApi(): BinderStore {
  return useContext(BinderStoreContext);
}
