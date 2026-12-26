import { open } from "@tauri-apps/plugin-dialog";
import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { call, toAppError } from "../../lib/tauri/call";
import type {
  AppErrorPayload,
  BinderSnapshot,
  BookSheets,
  CharacterSheet,
  DocumentMentions,
  EscaletaItemCreated,
  EscaletaKind,
  EscaletaOrphansCleaned,
  EscaletaState,
  EscaletaTemplate,
  EscaletaUpdate,
  FieldDef,
  ImageNotes,
  ImagesImported,
  NodeIcon,
  PlotCell,
  PlotLine,
  PlotLineInput,
  PlotLineSaved,
  PlotRowsReordered,
  Relation,
  SceneFromBeatCreated,
  SnowflakeOutlineGenerated,
  SnowflakeScenesGenerated,
  SheetsCopied,
  SheetTemplate,
  SheetType,
  SnowflakeState,
  StoryBible,
  WorldEntry,
} from "../../types/backend";
import { applyEscaletaUpdate } from "./escaletaModel";
import { applyCellEdit, cellKey } from "./plotGridModel";
import { emptyCharacter, emptyWorldEntry } from "./storyModel";

/** Backend de la biblia, las tramas y el Snowflake. Inyectable para tests. */
export interface StoryApi {
  load(): Promise<StoryBible>;
  saveCharacter(sheet: CharacterSheet): Promise<StoryBible>;
  saveWorldEntry(entry: WorldEntry): Promise<StoryBible>;
  setTypeIcon(sheetType: SheetType, icon: NodeIcon | null): Promise<StoryBible>;
  saveSheetTemplate(sheetType: SheetType, template: SheetTemplate | null, fields: FieldDef[]): Promise<StoryBible>;
  /** Pide la carpeta de otro libro; `null` si se cancela. */
  pickBook(): Promise<string | null>;
  listBookSheets(path: string): Promise<BookSheets>;
  copyBookSheets(path: string, nodeIds: string[], withTemplates: boolean): Promise<SheetsCopied>;
  saveRelation(relation: Relation): Promise<StoryBible>;
  deleteRelation(relationId: string): Promise<StoryBible>;
  getMentions(): Promise<DocumentMentions[]>;
  ignoreMention(nodeId: string, targetId: string, ignored: boolean): Promise<DocumentMentions[]>;
  /** Diálogo nativo para elegir imágenes; vacío si se cancela. */
  pickImages(): Promise<string[]>;
  importImages(paths: string[]): Promise<ImagesImported>;
  updateImageNotes(asset: string, notes: ImageNotes): Promise<StoryBible>;
  removeUnusedImages(): Promise<StoryBible>;
  upsertPlotLine(input: PlotLineInput): Promise<PlotLineSaved>;
  deletePlotLine(lineId: string): Promise<StoryBible>;
  reorderPlotLines(lineIds: string[]): Promise<StoryBible>;
  saveSnowflake(snowflake: SnowflakeState): Promise<StoryBible>;
  generateScenes(parentId: string | null): Promise<SnowflakeScenesGenerated>;
  generateOutline(): Promise<SnowflakeOutlineGenerated>;
  applyEscaletaTemplate(template: EscaletaTemplate): Promise<StoryBible>;
  createEscaletaItem(
    kind: EscaletaKind,
    parentId: string | null,
    position: number | null,
    title: string,
  ): Promise<EscaletaItemCreated>;
  updateEscaletaItem(update: EscaletaUpdate): Promise<StoryBible>;
  deleteEscaletaItem(kind: EscaletaKind, id: string): Promise<StoryBible>;
  moveEscaletaItem(kind: EscaletaKind, id: string, parentId: string | null, position: number): Promise<StoryBible>;
  linkBeatScene(beatId: string, nodeId: string, linked: boolean): Promise<StoryBible>;
  createSceneFromBeat(beatId: string, parentId: string | null): Promise<SceneFromBeatCreated>;
  cleanEscaletaOrphans(): Promise<EscaletaOrphansCleaned>;
  upsertPlotCell(cell: PlotCell): Promise<StoryBible>;
  reorderPlotRows(nodeIds: string[]): Promise<PlotRowsReordered>;
}

export const tauriStoryApi: StoryApi = {
  load: () => call("get_story_bible", {}),
  saveCharacter: (sheet) => call("save_character_sheet", { sheet }),
  saveWorldEntry: (entry) => call("save_world_entry", { entry }),
  setTypeIcon: (sheetType, icon) => call("set_type_icon", { sheetType, icon }),
  saveSheetTemplate: (sheetType, template, fields) => call("save_sheet_template", { sheetType, template, fields }),
  pickBook: () => open({ directory: true, title: "Elegir el otro libro (carpeta .skakespeare)" }),
  listBookSheets: (path) => call("list_book_sheets", { path }),
  copyBookSheets: (path, nodeIds, withTemplates) => call("copy_book_sheets", { path, nodeIds, withTemplates }),
  saveRelation: (relation) => call("save_relation", { relation }),
  deleteRelation: (relationId) => call("delete_relation", { relationId }),
  getMentions: () => call("get_mentions", {}),
  ignoreMention: (nodeId, targetId, ignored) => call("ignore_mention", { nodeId, targetId, ignored }),
  pickImages: async () =>
    (await open({
      multiple: true,
      title: "Elegir imágenes",
      filters: [{ name: "Imágenes", extensions: ["jpg", "jpeg", "png", "webp"] }],
    })) ?? [],
  importImages: (paths) => call("import_images", { paths }),
  updateImageNotes: (asset, notes) => call("update_image_notes", { asset, notes }),
  removeUnusedImages: () => call("remove_unused_images", {}),
  upsertPlotLine: (input) => call("upsert_plot_line", { input }),
  deletePlotLine: (lineId) => call("delete_plot_line", { lineId }),
  reorderPlotLines: (lineIds) => call("reorder_plot_lines", { lineIds }),
  saveSnowflake: (snowflake) => call("save_snowflake", { snowflake }),
  generateScenes: (parentId) => call("generate_snowflake_scenes", { parentId }),
  generateOutline: () => call("generate_snowflake_outline", {}),
  applyEscaletaTemplate: (template) => call("apply_escaleta_template", { template }),
  createEscaletaItem: (kind, parentId, position, title) =>
    call("create_escaleta_item", { kind, parentId, position, title }),
  updateEscaletaItem: (update) => call("update_escaleta_item", { update }),
  deleteEscaletaItem: (kind, id) => call("delete_escaleta_item", { kind, id }),
  moveEscaletaItem: (kind, id, parentId, position) => call("move_escaleta_item", { kind, id, parentId, position }),
  linkBeatScene: (beatId, nodeId, linked) => call("link_beat_scene", { beatId, nodeId, linked }),
  createSceneFromBeat: (beatId, parentId) => call("create_scene_from_beat", { beatId, parentId }),
  cleanEscaletaOrphans: () => call("clean_escaleta_orphans", {}),
  upsertPlotCell: (cell) => call("upsert_plot_cell", { cell }),
  reorderPlotRows: (nodeIds) => call("reorder_plot_rows", { nodeIds }),
};

/** Sección principal de la ventana: el editor o una de las vistas de la historia. */
export type StorySection = "writing" | "plotgrid" | "escaleta" | "characters" | "world" | "snowflake";

/** Elemento a resaltar al saltar entre vistas (`seq` cambia en cada salto). */
export interface StoryFocus {
  kind: "beat" | "row";
  id: string;
  seq: number;
}

/** Ficha abierta en la vista rápida, junto a un punto de la ventana. */
export interface Peek {
  nodeId: string;
  x: number;
  y: number;
}

/** Ventana de las fichas abierta: los campos de un tipo, o copiar de otro libro. */
export type SheetDialog = { kind: "template"; sheetType: SheetType } | { kind: "copy" };

export interface StoryData {
  story: StoryBible | null;
  /** Fichas nombradas en cada documento, según lo último guardado. */
  mentions: readonly DocumentMentions[];
  peek: Peek | null;
  sheetDialog: SheetDialog | null;
  error: AppErrorPayload | null;
  section: StorySection;
  selectedCharacterId: string | null;
  selectedWorldId: string | null;
  selectedLineId: string | null;
  /** Ediciones aún no confirmadas por el backend; tienen prioridad sobre `story`. */
  characterDrafts: Record<string, CharacterSheet>;
  worldDrafts: Record<string, WorldEntry>;
  snowflakeDraft: SnowflakeState | null;
  /** Beat o fila del Plot Grid al que se acaba de saltar. */
  focus: StoryFocus | null;
  /** Resultado de la última generación del Snowflake (para mostrarlo). */
  notice: string | null;
  busy: boolean;
}

export interface StoryActions {
  load(): Promise<void>;
  reset(): void;
  setSection(section: StorySection): void;
  selectCharacter(nodeId: string | null): void;
  selectWorld(nodeId: string | null): void;
  selectLine(lineId: string | null): void;

  /** Edita la ficha (se ve al instante y se guarda tras una pausa). */
  updateCharacter(nodeId: string, patch: Partial<CharacterSheet>): void;
  updateWorld(nodeId: string, patch: Partial<WorldEntry>): void;
  /** Icono de un rol o categoría; `null` vuelve al de serie. */
  setTypeIcon(sheetType: SheetType, icon: NodeIcon | null): Promise<void>;
  openSheetDialog(dialog: SheetDialog | null): void;
  /** Campos de un rol o categoría (`null`: los de serie). `false` si falla. */
  saveSheetTemplate(sheetType: SheetType, template: SheetTemplate | null, fields: FieldDef[]): Promise<boolean>;
  pickBook(): Promise<string | null>;
  /** Fichas de otro libro. Rechaza con el motivo si no se puede leer. */
  listBookSheets(path: string): Promise<BookSheets>;
  /** Copia fichas de otro libro a este; `null` si falla. */
  copyBookSheets(path: string, nodeIds: string[], withTemplates: boolean): Promise<SheetsCopied | null>;
  /** Crea (sin `id`) o cambia una relación entre dos fichas. */
  saveRelation(relation: Relation): Promise<void>;
  deleteRelation(relationId: string): Promise<void>;
  /** Vuelve a leer las menciones; llamar cuando cambian los textos o los nombres. */
  loadMentions(): Promise<void>;
  /** Descarta (o vuelve a proponer) los nombres detectados de una ficha en un documento. */
  ignoreMention(nodeId: string, targetId: string, ignored: boolean): Promise<void>;
  openPeek(peek: Peek): void;
  closePeek(): void;
  /** Elige imágenes del ordenador y las copia al proyecto; `null` si se cancela o falla. */
  importImages(): Promise<Pick<ImagesImported, "assets" | "failed"> | null>;
  updateImageNotes(asset: string, notes: ImageNotes): Promise<void>;
  removeUnusedImages(): Promise<void>;
  updateSnowflake(patch: Partial<SnowflakeState>): void;
  /** Edita un acto, secuencia o beat (se ve al instante y se guarda tras una pausa). */
  updateEscaletaItem(update: EscaletaUpdate): void;
  applyEscaletaTemplate(template: EscaletaTemplate): Promise<void>;
  /** Crea un elemento; devuelve su id. */
  createEscaletaItem(kind: EscaletaKind, parentId: string | null, title: string): Promise<string | null>;
  deleteEscaletaItem(kind: EscaletaKind, id: string): Promise<void>;
  moveEscaletaItem(kind: EscaletaKind, id: string, parentId: string | null, position: number): Promise<void>;
  linkBeatScene(beatId: string, nodeId: string, linked: boolean): Promise<void>;
  /** Crea la escena en el binder y la enlaza; devuelve su id. */
  createSceneFromBeat(beatId: string): Promise<string | null>;
  cleanEscaletaOrphans(): Promise<void>;
  /** Abre la escaleta y resalta el beat. */
  revealBeat(beatId: string): void;
  /** Abre el Plot Grid y resalta la fila de la escena. */
  revealPlotRow(nodeId: string): void;
  /** Guarda ya todo lo pendiente. Nunca rechaza. */
  flush(): Promise<void>;

  /** Crea (`id: null`) o edita una trama; devuelve su id. */
  savePlotLine(input: PlotLineInput): Promise<string | null>;
  deletePlotLine(lineId: string): Promise<void>;
  movePlotLine(lineId: string, delta: -1 | 1): Promise<void>;
  /** Crea, cambia o vacía una celda (se ve al instante; se confirma después). */
  upsertPlotCell(cell: PlotCell): Promise<void>;
  /** Nuevo orden narrativo de las filas; se aplica al binder. */
  reorderPlotRows(nodeIds: string[]): Promise<boolean>;

  generateScenes(parentId: string | null): Promise<string[]>;
  generateOutline(): Promise<void>;
  dismissNotice(): void;
}

export type StoryState = StoryData & StoryActions;
export type StoryStore = StoreApi<StoryState>;

export interface StoryStoreOptions {
  /** El backend devolvió un binder nuevo (escenas generadas). */
  onBinder?(snapshot: BinderSnapshot): void;
  /** Pausa sin cambios antes de guardar una ficha. */
  delayMs?: number;
}

const INITIAL: StoryData = {
  story: null,
  mentions: [],
  peek: null,
  sheetDialog: null,
  error: null,
  section: "writing",
  selectedCharacterId: null,
  selectedWorldId: null,
  selectedLineId: null,
  characterDrafts: {},
  worldDrafts: {},
  snowflakeDraft: null,
  focus: null,
  notice: null,
  busy: false,
};

export const STORY_SAVE_DELAY_MS = 700;

// Valores por defecto estables: un selector que devolviera un objeto nuevo en
// cada lectura haría que React re-renderizase sin fin.
const emptyCharacters = new Map<string, CharacterSheet>();
const emptyWorld = new Map<string, WorldEntry>();
const NO_LINES: readonly PlotLine[] = [];
const NO_CELLS: readonly PlotCell[] = [];
const NO_RELATIONS: readonly Relation[] = [];

function cached<T>(cache: Map<string, T>, key: string, make: (key: string) => T): T {
  let value = cache.get(key);
  if (!value) {
    value = make(key);
    cache.set(key, value);
  }
  return value;
}

/** Lo que hace falta para leer una ficha con sus cambios sin guardar. */
export type SheetData = Pick<StoryData, "story" | "characterDrafts" | "worldDrafts">;

/** La ficha tal como se ve: el borrador, si lo hay; si no, la guardada (o una vacía). */
export function characterOf(state: SheetData, nodeId: string): CharacterSheet {
  return (
    state.characterDrafts[nodeId] ??
    state.story?.characters.find((c) => c.nodeId === nodeId) ??
    cached(emptyCharacters, nodeId, emptyCharacter)
  );
}

export function worldEntryOf(state: SheetData, nodeId: string): WorldEntry {
  return (
    state.worldDrafts[nodeId] ??
    state.story?.world.find((e) => e.nodeId === nodeId) ??
    cached(emptyWorld, nodeId, emptyWorldEntry)
  );
}

export const plotLinesOf = (state: StoryData): readonly PlotLine[] => state.story?.plotLines ?? NO_LINES;
export const plotCellsOf = (state: SheetData): readonly PlotCell[] => state.story?.plotCells ?? NO_CELLS;
export const relationsOf = (state: StoryData): readonly Relation[] => state.story?.relations ?? NO_RELATIONS;

export function snowflakeOf(state: StoryData): SnowflakeState | null {
  return state.snowflakeDraft ?? state.story?.snowflake ?? null;
}

export function escaletaOf(state: SheetData): EscaletaState | null {
  return state.story?.escaleta ?? null;
}

export function createStoryStore(api: StoryApi = tauriStoryApi, options: StoryStoreOptions = {}): StoryStore {
  const delay = options.delayMs ?? STORY_SAVE_DELAY_MS;
  /** Guardados programados por clave («c:<id>», «w:<id>», «snowflake»). */
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const tasks = new Map<string, () => Promise<void>>();
  /** Guardados de uno en uno: el backend relee y reescribe archivos enteros. */
  let chain: Promise<void> = Promise.resolve();
  /** Cambia al reiniciar: las respuestas de un proyecto anterior se ignoran. */
  let generation = 0;
  /** Celdas editadas aún sin confirmar: se superponen a cada respuesta. */
  const pendingCells = new Map<string, PlotCell>();
  /** Ediciones de la escaleta aún sin confirmar (por id de elemento). */
  const pendingEscaleta = new Map<string, EscaletaUpdate>();
  const withPending = (story: StoryBible): StoryBible => {
    let next = story;
    if (pendingCells.size > 0) {
      next = { ...next, plotCells: [...pendingCells.values()].reduce(applyCellEdit, next.plotCells) };
    }
    if (pendingEscaleta.size > 0) {
      next = { ...next, escaleta: [...pendingEscaleta.values()].reduce(applyEscaletaUpdate, next.escaleta) };
    }
    return next;
  };
  let focusSeq = 0;
  let mentionsSeq = 0;

  return createStore<StoryState>()((set, get) => {
    const enqueue = <T>(task: () => Promise<T>): Promise<T> => {
      const run = chain.then(task);
      chain = run.then(
        () => undefined,
        () => undefined,
      );
      return run;
    };

    /** Ejecuta en cola; aplica la biblia devuelta si sigue siendo el mismo proyecto. */
    const perform = async <T>(task: () => Promise<T>, story: (result: T) => StoryBible): Promise<T | null> => {
      const mine = generation;
      try {
        // En cola desde antes de cambiar de proyecto: no se envía al nuevo.
        const result = await enqueue(() => (mine === generation ? task() : Promise.reject(new Error("stale"))));
        if (mine === generation) set({ story: story(result), error: null });
        return result;
      } catch (error) {
        if (mine === generation) set({ error: toAppError(error) });
        return null;
      }
    };

    /** Solo cuenta la última petición; si no cambia nada, nadie se vuelve a pintar. */
    const readMentions = async (task: () => Promise<DocumentMentions[]>) => {
      const mine = generation;
      const seq = ++mentionsSeq;
      const current = () => mine === generation && seq === mentionsSeq;
      try {
        const mentions = await enqueue(() => (current() ? task() : Promise.reject(new Error("stale"))));
        if (current() && JSON.stringify(mentions) !== JSON.stringify(get().mentions)) set({ mentions });
      } catch (error) {
        if (current()) set({ error: toAppError(error) });
      }
    };

    const schedule = (key: string, save: () => Promise<void>) => {
      const existing = timers.get(key);
      if (existing) clearTimeout(existing);
      tasks.set(key, save);
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          const task = tasks.get(key);
          tasks.delete(key);
          void task?.();
        }, delay),
      );
    };

    /** Guarda el borrador `sent`; si al volver no ha cambiado, deja de serlo. */
    const saveCharacter = async (sent: CharacterSheet) => {
      await perform(
        () => api.saveCharacter(sent),
        (story) => story,
      );
      const { characterDrafts } = get();
      if (characterDrafts[sent.nodeId] === sent) {
        const { [sent.nodeId]: _done, ...rest } = characterDrafts;
        set({ characterDrafts: rest });
      }
    };

    const saveWorld = async (sent: WorldEntry) => {
      await perform(
        () => api.saveWorldEntry(sent),
        (story) => story,
      );
      const { worldDrafts } = get();
      if (worldDrafts[sent.nodeId] === sent) {
        const { [sent.nodeId]: _done, ...rest } = worldDrafts;
        set({ worldDrafts: rest });
      }
    };

    const saveSnowflake = async (sent: SnowflakeState) => {
      await perform(
        () => api.saveSnowflake(sent),
        (story) => story,
      );
      if (get().snowflakeDraft === sent) set({ snowflakeDraft: null });
    };

    const saveEscaletaItem = async (sent: EscaletaUpdate) => {
      const done = () => {
        if (pendingEscaleta.get(sent.id) === sent) pendingEscaleta.delete(sent.id);
      };
      const mine = generation;
      const result = await perform(
        () => api.updateEscaletaItem(sent),
        (story) => {
          done();
          return withPending(story);
        },
      );
      // Descartada por cambiar de proyecto: no hay nada que releer.
      if (!result && mine === generation) {
        // Rechazada (p. ej. un punto de vista que ya no existe): se relee lo guardado.
        done();
        const error = get().error;
        await get().load();
        if (error) set({ error });
      }
    };

    /** Operación estructural: primero se guarda lo pendiente para no pisarlo. */
    const structural = async <T>(task: () => Promise<T>, story: (result: T) => StoryBible): Promise<T | null> => {
      await flushAll();
      return perform(task, (result) => withPending(story(result)));
    };

    const flushAll = async () => {
      const pending = [...tasks.values()];
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      tasks.clear();
      await Promise.all(pending.map((task) => task()));
      await chain;
    };

    return {
      ...INITIAL,

      async load() {
        const mine = generation;
        try {
          const story = await api.load();
          if (mine === generation) set({ story, error: null });
        } catch (error) {
          if (mine === generation) set({ error: toAppError(error) });
        }
      },

      reset() {
        generation += 1;
        pendingCells.clear();
        pendingEscaleta.clear();
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
        tasks.clear();
        set({ ...INITIAL, section: get().section });
      },

      setSection(section) {
        if (get().section !== section) set({ section });
      },
      selectCharacter: (selectedCharacterId) => set({ selectedCharacterId }),
      selectWorld: (selectedWorldId) => set({ selectedWorldId }),
      selectLine: (selectedLineId) => set({ selectedLineId }),

      updateCharacter(nodeId, patch) {
        const next = { ...characterOf(get(), nodeId), ...patch, nodeId };
        set({ characterDrafts: { ...get().characterDrafts, [nodeId]: next } });
        schedule(`c:${nodeId}`, () => saveCharacter(next));
      },

      updateWorld(nodeId, patch) {
        const next = { ...worldEntryOf(get(), nodeId), ...patch, nodeId };
        set({ worldDrafts: { ...get().worldDrafts, [nodeId]: next } });
        schedule(`w:${nodeId}`, () => saveWorld(next));
      },

      async setTypeIcon(sheetType, icon) {
        await structural(
          () => api.setTypeIcon(sheetType, icon),
          (story) => story,
        );
      },

      openSheetDialog: (sheetDialog) => set({ sheetDialog }),

      async saveSheetTemplate(sheetType, template, fields) {
        const saved = await structural(
          () => api.saveSheetTemplate(sheetType, template, fields),
          (story) => story,
        );
        return saved !== null;
      },

      pickBook: () => api.pickBook(),
      listBookSheets: (path) => api.listBookSheets(path),

      async copyBookSheets(path, nodeIds, withTemplates) {
        const copied = await structural(
          () => api.copyBookSheets(path, nodeIds, withTemplates),
          (r) => r.story,
        );
        if (copied) options.onBinder?.(copied.binder);
        return copied;
      },

      async saveRelation(relation) {
        await structural(
          () => api.saveRelation(relation),
          (story) => story,
        );
      },

      async deleteRelation(relationId) {
        await structural(
          () => api.deleteRelation(relationId),
          (story) => story,
        );
      },

      loadMentions: () => readMentions(() => api.getMentions()),
      ignoreMention: (nodeId, targetId, ignored) => readMentions(() => api.ignoreMention(nodeId, targetId, ignored)),
      openPeek: (peek) => set({ peek }),
      closePeek: () => {
        if (get().peek) set({ peek: null });
      },

      async importImages() {
        let paths: string[];
        try {
          paths = await api.pickImages();
        } catch (error) {
          set({ error: toAppError(error) });
          return null;
        }
        if (paths.length === 0) return null;
        return structural(
          () => api.importImages(paths),
          (r) => r.story,
        );
      },

      async updateImageNotes(asset, notes) {
        await structural(
          () => api.updateImageNotes(asset, notes),
          (story) => story,
        );
      },

      async removeUnusedImages() {
        await structural(
          () => api.removeUnusedImages(),
          (story) => story,
        );
      },

      updateSnowflake(patch) {
        const current = snowflakeOf(get());
        if (!current) return;
        const next = { ...current, ...patch };
        set({ snowflakeDraft: next });
        schedule("snowflake", () => saveSnowflake(next));
      },

      updateEscaletaItem(update) {
        pendingEscaleta.set(update.id, update);
        const current = get().story;
        if (current) set({ story: { ...current, escaleta: applyEscaletaUpdate(current.escaleta, update) } });
        schedule(`e:${update.id}`, () => saveEscaletaItem(update));
      },

      async applyEscaletaTemplate(template) {
        await structural(
          () => api.applyEscaletaTemplate(template),
          (story) => story,
        );
      },

      async createEscaletaItem(kind, parentId, title) {
        const result = await structural(
          () => api.createEscaletaItem(kind, parentId, null, title),
          (r) => r.story,
        );
        return result?.id ?? null;
      },

      async deleteEscaletaItem(kind, id) {
        await structural(
          () => api.deleteEscaletaItem(kind, id),
          (story) => story,
        );
      },

      async moveEscaletaItem(kind, id, parentId, position) {
        await structural(
          () => api.moveEscaletaItem(kind, id, parentId, position),
          (story) => story,
        );
      },

      async linkBeatScene(beatId, nodeId, linked) {
        await structural(
          () => api.linkBeatScene(beatId, nodeId, linked),
          (story) => story,
        );
      },

      async createSceneFromBeat(beatId) {
        const result = await structural(
          () => api.createSceneFromBeat(beatId, null),
          (r) => r.story,
        );
        if (!result) return null;
        options.onBinder?.(result.binder);
        set({ notice: "Escena creada en el binder y vinculada al beat." });
        return result.nodeId;
      },

      async cleanEscaletaOrphans() {
        const result = await structural(
          () => api.cleanEscaletaOrphans(),
          (r) => r.story,
        );
        if (result) {
          const n = result.removed;
          set({
            notice:
              n === 0
                ? "No había referencias huérfanas."
                : `${n} ${n === 1 ? "referencia huérfana quitada" : "referencias huérfanas quitadas"} de la escaleta.`,
          });
        }
      },

      revealBeat(beatId) {
        focusSeq += 1;
        set({ section: "escaleta", focus: { kind: "beat", id: beatId, seq: focusSeq } });
      },

      revealPlotRow(nodeId) {
        focusSeq += 1;
        set({ section: "plotgrid", focus: { kind: "row", id: nodeId, seq: focusSeq } });
      },

      flush: flushAll,

      async savePlotLine(input) {
        const saved = await perform(
          () => api.upsertPlotLine(input),
          (result) => result.story,
        );
        if (saved) set({ selectedLineId: saved.lineId });
        return saved?.lineId ?? null;
      },

      async deletePlotLine(lineId) {
        await flushAll();
        await perform(
          () => api.deletePlotLine(lineId),
          (story) => story,
        );
        if (get().selectedLineId === lineId) set({ selectedLineId: null });
      },

      async movePlotLine(lineId, delta) {
        const ids = get().story?.plotLines.map((l) => l.id) ?? [];
        const from = ids.indexOf(lineId);
        const to = from + delta;
        if (from === -1 || to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to]!, ids[from]!];
        await perform(
          () => api.reorderPlotLines(ids),
          (story) => story,
        );
      },

      async upsertPlotCell(cell) {
        const key = cellKey(cell.nodeId, cell.lineId);
        pendingCells.set(key, cell);
        const current = get().story;
        if (current) set({ story: { ...current, plotCells: applyCellEdit(current.plotCells, cell) } });
        const done = () => {
          if (pendingCells.get(key) === cell) pendingCells.delete(key);
        };
        const mine = generation;
        const result = await perform(
          () => api.upsertPlotCell(cell),
          (story) => {
            done();
            return withPending(story);
          },
        );
        // Descartada por cambiar de proyecto: no hay nada que releer.
        if (!result && mine === generation) {
          // Rechazada: se descarta lo optimista y se relee lo guardado (sin perder el aviso).
          done();
          const error = get().error;
          await get().load();
          if (error) set({ error });
        }
      },

      async reorderPlotRows(nodeIds) {
        const result = await perform(
          () => api.reorderPlotRows(nodeIds),
          (r) => withPending(r.story),
        );
        if (result) options.onBinder?.(result.binder);
        return result !== null;
      },

      async generateScenes(parentId) {
        set({ busy: true });
        await flushAll();
        const result = await perform(
          () => api.generateScenes(parentId),
          (r) => r.story,
        );
        set({ busy: false });
        if (!result) return [];
        options.onBinder?.(result.binder);
        const n = result.createdIds.length;
        set({
          notice:
            n === 0
              ? "No había escenas nuevas: se actualizaron las existentes."
              : `${n} ${n === 1 ? "escena creada" : "escenas creadas"} en el binder.`,
        });
        return result.createdIds;
      },

      async generateOutline() {
        set({ busy: true });
        await flushAll();
        const result = await perform(
          () => api.generateOutline(),
          (r) => r.story,
        );
        set({ busy: false });
        if (result) {
          set({ notice: `Escaleta actualizada (${result.beats} beats) y trama principal lista.` });
        }
      },

      dismissNotice: () => set({ notice: null }),
    };
  });
}

const defaultStore = createStoryStore();

export const StoryStoreContext = createContext<StoryStore>(defaultStore);

export function useStory<T>(selector: (state: StoryState) => T): T {
  return useStore(useContext(StoryStoreContext), selector);
}

export function useStoryStoreApi(): StoryStore {
  return useContext(StoryStoreContext);
}
