import { createContext, useContext } from "react";
import { useStore } from "zustand";
import { createStore, type StoreApi } from "zustand/vanilla";

import { call, toAppError } from "../../lib/tauri/call";
import type {
  AppErrorPayload,
  BinderSnapshot,
  CharacterSheet,
  EscaletaState,
  PlotCell,
  PlotLine,
  PlotLineInput,
  PlotLineSaved,
  PlotRowsReordered,
  SnowflakeOutlineGenerated,
  SnowflakeScenesGenerated,
  SnowflakeState,
  StoryBible,
  WorldEntry,
} from "../../types/backend";
import { applyCellEdit, cellKey } from "./plotGridModel";
import { emptyCharacter, emptyWorldEntry } from "./storyModel";

/** Backend de la biblia, las tramas y el Snowflake. Inyectable para tests. */
export interface StoryApi {
  load(): Promise<StoryBible>;
  saveCharacter(sheet: CharacterSheet): Promise<StoryBible>;
  saveWorldEntry(entry: WorldEntry): Promise<StoryBible>;
  upsertPlotLine(input: PlotLineInput): Promise<PlotLineSaved>;
  deletePlotLine(lineId: string): Promise<StoryBible>;
  reorderPlotLines(lineIds: string[]): Promise<StoryBible>;
  saveSnowflake(snowflake: SnowflakeState): Promise<StoryBible>;
  generateScenes(parentId: string | null): Promise<SnowflakeScenesGenerated>;
  generateOutline(): Promise<SnowflakeOutlineGenerated>;
  saveEscaleta(escaleta: EscaletaState): Promise<StoryBible>;
  upsertPlotCell(cell: PlotCell): Promise<StoryBible>;
  reorderPlotRows(nodeIds: string[]): Promise<PlotRowsReordered>;
}

export const tauriStoryApi: StoryApi = {
  load: () => call("get_story_bible", {}),
  saveCharacter: (sheet) => call("save_character_sheet", { sheet }),
  saveWorldEntry: (entry) => call("save_world_entry", { entry }),
  upsertPlotLine: (input) => call("upsert_plot_line", { input }),
  deletePlotLine: (lineId) => call("delete_plot_line", { lineId }),
  reorderPlotLines: (lineIds) => call("reorder_plot_lines", { lineIds }),
  saveSnowflake: (snowflake) => call("save_snowflake", { snowflake }),
  generateScenes: (parentId) => call("generate_snowflake_scenes", { parentId }),
  generateOutline: () => call("generate_snowflake_outline", {}),
  saveEscaleta: (escaleta) => call("save_escaleta", { escaleta }),
  upsertPlotCell: (cell) => call("upsert_plot_cell", { cell }),
  reorderPlotRows: (nodeIds) => call("reorder_plot_rows", { nodeIds }),
};

/** Sección principal de la ventana: el editor o una de las vistas de la historia. */
export type StorySection = "writing" | "plotgrid" | "escaleta" | "characters" | "world" | "snowflake";

export interface StoryData {
  story: StoryBible | null;
  error: AppErrorPayload | null;
  section: StorySection;
  selectedCharacterId: string | null;
  selectedWorldId: string | null;
  selectedLineId: string | null;
  /** Ediciones aún no confirmadas por el backend; tienen prioridad sobre `story`. */
  characterDrafts: Record<string, CharacterSheet>;
  worldDrafts: Record<string, WorldEntry>;
  snowflakeDraft: SnowflakeState | null;
  escaletaDraft: EscaletaState | null;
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
  updateSnowflake(patch: Partial<SnowflakeState>): void;
  /** Sustituye la escaleta (se guarda tras una pausa). */
  updateEscaleta(next: EscaletaState): void;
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
  error: null,
  section: "writing",
  selectedCharacterId: null,
  selectedWorldId: null,
  selectedLineId: null,
  characterDrafts: {},
  worldDrafts: {},
  snowflakeDraft: null,
  escaletaDraft: null,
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
const NO_WORLD: readonly WorldEntry[] = [];

function cached<T>(cache: Map<string, T>, key: string, make: (key: string) => T): T {
  let value = cache.get(key);
  if (!value) {
    value = make(key);
    cache.set(key, value);
  }
  return value;
}

/** La ficha tal como se ve: el borrador, si lo hay; si no, la guardada (o una vacía). */
export function characterOf(state: StoryData, nodeId: string): CharacterSheet {
  return (
    state.characterDrafts[nodeId] ??
    state.story?.characters.find((c) => c.nodeId === nodeId) ??
    cached(emptyCharacters, nodeId, emptyCharacter)
  );
}

export function worldEntryOf(state: StoryData, nodeId: string): WorldEntry {
  return (
    state.worldDrafts[nodeId] ??
    state.story?.world.find((e) => e.nodeId === nodeId) ??
    cached(emptyWorld, nodeId, emptyWorldEntry)
  );
}

export const plotLinesOf = (state: StoryData): readonly PlotLine[] => state.story?.plotLines ?? NO_LINES;
export const plotCellsOf = (state: StoryData): readonly PlotCell[] => state.story?.plotCells ?? NO_CELLS;
export const worldEntriesOf = (state: StoryData): readonly WorldEntry[] => state.story?.world ?? NO_WORLD;

export function snowflakeOf(state: StoryData): SnowflakeState | null {
  return state.snowflakeDraft ?? state.story?.snowflake ?? null;
}

export function escaletaOf(state: StoryData): EscaletaState | null {
  return state.escaletaDraft ?? state.story?.escaleta ?? null;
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
  const withPendingCells = (story: StoryBible): StoryBible =>
    pendingCells.size === 0
      ? story
      : { ...story, plotCells: [...pendingCells.values()].reduce(applyCellEdit, story.plotCells) };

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
      await perform(() => api.saveCharacter(sent), (story) => story);
      const { characterDrafts } = get();
      if (characterDrafts[sent.nodeId] === sent) {
        const { [sent.nodeId]: _done, ...rest } = characterDrafts;
        set({ characterDrafts: rest });
      }
    };

    const saveWorld = async (sent: WorldEntry) => {
      await perform(() => api.saveWorldEntry(sent), (story) => story);
      const { worldDrafts } = get();
      if (worldDrafts[sent.nodeId] === sent) {
        const { [sent.nodeId]: _done, ...rest } = worldDrafts;
        set({ worldDrafts: rest });
      }
    };

    const saveSnowflake = async (sent: SnowflakeState) => {
      await perform(() => api.saveSnowflake(sent), (story) => story);
      if (get().snowflakeDraft === sent) set({ snowflakeDraft: null });
    };

    const saveEscaleta = async (sent: EscaletaState) => {
      await perform(() => api.saveEscaleta(sent), (story) => story);
      if (get().escaletaDraft === sent) set({ escaletaDraft: null });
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

      updateSnowflake(patch) {
        const current = snowflakeOf(get());
        if (!current) return;
        const next = { ...current, ...patch };
        set({ snowflakeDraft: next });
        schedule("snowflake", () => saveSnowflake(next));
      },

      updateEscaleta(next) {
        set({ escaletaDraft: next });
        schedule("escaleta", () => saveEscaleta(next));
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
        await perform(() => api.deletePlotLine(lineId), (story) => story);
        if (get().selectedLineId === lineId) set({ selectedLineId: null });
      },

      async movePlotLine(lineId, delta) {
        const ids = get().story?.plotLines.map((l) => l.id) ?? [];
        const from = ids.indexOf(lineId);
        const to = from + delta;
        if (from === -1 || to < 0 || to >= ids.length) return;
        [ids[from], ids[to]] = [ids[to]!, ids[from]!];
        await perform(() => api.reorderPlotLines(ids), (story) => story);
      },

      async upsertPlotCell(cell) {
        const key = cellKey(cell.nodeId, cell.lineId);
        pendingCells.set(key, cell);
        const current = get().story;
        if (current) set({ story: { ...current, plotCells: applyCellEdit(current.plotCells, cell) } });
        const done = () => {
          if (pendingCells.get(key) === cell) pendingCells.delete(key);
        };
        const result = await perform(
          () => api.upsertPlotCell(cell),
          (story) => {
            done();
            return withPendingCells(story);
          },
        );
        if (!result) {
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
          (r) => withPendingCells(r.story),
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
