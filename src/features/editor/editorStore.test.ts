import { describe, expect, it } from "vitest";

import { createEditorStore, DEFAULT_PREFS } from "./editorStore";

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, v),
  };
}

describe("editorStore", () => {
  it("abre en el panel activo", () => {
    const store = createEditorStore();
    store.getState().open("e1");
    expect(store.getState().panes).toEqual({ primary: "e1" });
    store.getState().open("e2");
    expect(store.getState().panes.primary).toBe("e2");
  });

  it("al dividir, el panel nuevo queda activo y vacío", () => {
    const store = createEditorStore();
    store.getState().open("e1");
    store.getState().openSplit("horizontal");
    const s = store.getState();
    expect(s.panes).toEqual({ primary: "e1", secondary: null });
    expect(s.activePane).toBe("secondary");
    expect(s.orientation).toBe("horizontal");

    store.getState().open("aria");
    expect(store.getState().panes).toEqual({ primary: "e1", secondary: "aria" });
  });

  it("no abre el mismo documento en dos paneles: activa el que ya lo tiene", () => {
    const store = createEditorStore();
    store.getState().open("e1");
    store.getState().openSplit();
    store.getState().open("aria");
    store.getState().open("e1");
    expect(store.getState().panes).toEqual({ primary: "e1", secondary: "aria" });
    expect(store.getState().activePane).toBe("primary");
  });

  it("cerrar el principal promueve el secundario", () => {
    const store = createEditorStore();
    store.getState().open("e1");
    store.getState().openSplit();
    store.getState().open("aria");
    store.getState().closePane("primary");
    expect(store.getState().panes).toEqual({ primary: "aria" });
    expect(store.getState().activePane).toBe("primary");
  });

  it("descarta documentos que ya no existen", () => {
    const store = createEditorStore();
    store.getState().open("e1");
    store.getState().openSplit();
    store.getState().open("aria");
    store.getState().pruneMissing((id) => id !== "aria");
    expect(store.getState().panes).toEqual({ primary: "e1", secondary: null });
  });

  it("limita la proporción de la división y el ancho del modo foco", () => {
    const store = createEditorStore();
    store.getState().setSplitRatio(0.95);
    store.getState().setFocusWidth(5000);
    expect(store.getState().splitRatio).toBe(0.8);
    expect(store.getState().focusWidth).toBe(1200);
  });

  it("recuerda las preferencias de diseño, no los documentos abiertos", () => {
    const storage = memoryStorage();
    const first = createEditorStore({ storage });
    first.getState().open("e1");
    first.getState().setFocusWidth(900);
    first.getState().setTypewriter(false);
    first.getState().setOrientation("horizontal");

    const second = createEditorStore({ storage });
    expect(second.getState()).toMatchObject({ focusWidth: 900, typewriter: false, orientation: "horizontal" });
    expect(second.getState().panes).toEqual({ primary: null });
  });

  it("ignora preferencias guardadas corruptas", () => {
    const storage = memoryStorage({ "skakespeare.editor.prefs": '{"focusWidth":"ancho","splitRatio":9' });
    expect(createEditorStore({ storage }).getState()).toMatchObject(DEFAULT_PREFS);
    const odd = memoryStorage({ "skakespeare.editor.prefs": '{"focusWidth":-3,"orientation":"diagonal"}' });
    expect(createEditorStore({ storage: odd }).getState()).toMatchObject({ focusWidth: 480, orientation: "vertical" });
  });

  it("reset vacía los paneles pero conserva las preferencias", () => {
    const store = createEditorStore();
    store.getState().setFocusWidth(1000);
    store.getState().open("e1");
    store.getState().setFocusMode(true);
    store.getState().reset();
    expect(store.getState()).toMatchObject({ panes: { primary: null }, focusMode: false, focusWidth: 1000 });
  });

  describe("grupos (Scrivenings)", () => {
    it("abre un grupo en el panel activo con el modo preferido y el primer documento como actual", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"], { sourceId: "cap1" });
      const s = store.getState();
      expect(s.groups.primary).toMatchObject({ nodeIds: ["e1", "e2"], sourceId: "cap1", mode: "scrivenings" });
      expect(s.panes.primary).toBe("e1");
    });

    it("volver a abrir el mismo grupo conserva sesión, modo y documento actual", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"], { sourceId: "cap1" });
      const { key } = store.getState().groups.primary!;
      store.getState().setViewMode("primary", "single");
      store.getState().setCurrent("primary", "e2");
      store.getState().openGroup(["e1", "e2"], { sourceId: "cap1" });
      expect(store.getState().groups.primary).toMatchObject({ key, mode: "single" });
      expect(store.getState().panes.primary).toBe("e2");
    });

    it("el modo elegido se recuerda para los grupos siguientes", () => {
      const storage = memoryStorage();
      const store = createEditorStore({ storage });
      store.getState().openGroup(["e1", "e2"]);
      store.getState().setViewMode("primary", "single");
      store.getState().openGroup(["aria", "e1"]);
      expect(store.getState().groups.primary!.mode).toBe("single");
      expect(createEditorStore({ storage }).getState().groupMode).toBe("single");
    });

    it("un documento suelto sustituye al grupo", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"]);
      store.getState().open("aria");
      expect(store.getState().groups).toEqual({});
      expect(store.getState().panes.primary).toBe("aria");
    });

    it("un documento nunca se muestra en dos paneles: Scrivenings vacía el otro panel si se solapan", () => {
      const store = createEditorStore();
      store.getState().open("e2");
      store.getState().openSplit();
      store.getState().openGroup(["e1", "e2"], { mode: "scrivenings" });
      expect(store.getState().panes).toEqual({ primary: null, secondary: "e1" });
    });

    it("abrir un documento que el otro panel tiene en Scrivenings lleva allí el cursor", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"], { mode: "scrivenings" });
      store.getState().openSplit();
      store.getState().open("e2");
      const s = store.getState();
      expect(s.activePane).toBe("primary");
      expect(s.panes).toEqual({ primary: "e2", secondary: null });
      expect(s.reveal).toMatchObject({ pane: "primary", nodeId: "e2" });
    });

    it("migra la preferencia antigua de Scrivenings", () => {
      const storage = memoryStorage({ "skakespeare.editor.prefs": '{"preferScrivenings":false}' });
      expect(createEditorStore({ storage }).getState().groupMode).toBe("single");
    });

    it("Corkboard y Outliner no editan texto: no vacían el otro panel", () => {
      const store = createEditorStore();
      store.getState().open("e2");
      store.getState().openSplit();
      store.getState().openGroup(["e1", "e2"], { sourceId: "cap1", mode: "corkboard" });
      expect(store.getState().panes).toEqual({ primary: "e2", secondary: "e1" });
      expect(store.getState().groups.secondary).toMatchObject({ mode: "corkboard", items: ["cap1"] });
    });

    it("resincronizar tras reordenar en el binder conserva la sesión", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"], { sourceId: "cap1" });
      const { key } = store.getState().groups.primary!;
      store.getState().syncGroup("primary", ["e2", "e1"]);
      expect(store.getState().groups.primary).toMatchObject({ key, nodeIds: ["e2", "e1"] });
    });

    it("dividir una escena la añade al grupo sin cambiar la sesión", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"]);
      const { key } = store.getState().groups.primary!;
      store.getState().insertIntoGroup("primary", "e1", "nueva");
      expect(store.getState().groups.primary).toMatchObject({ key, nodeIds: ["e1", "nueva", "e2"] });
    });

    it("quitar documentos borrados recarga el grupo sin ellos", () => {
      const store = createEditorStore();
      store.getState().openGroup(["e1", "e2"]);
      const { key } = store.getState().groups.primary!;
      store.getState().pruneMissing((id) => id !== "e1");
      const s = store.getState();
      expect(s.groups.primary!.nodeIds).toEqual(["e2"]);
      expect(s.groups.primary!.key).not.toBe(key);
      expect(s.panes.primary).toBe("e2");
    });

    it("cerrar el principal promueve también el grupo del secundario", () => {
      const store = createEditorStore();
      store.getState().open("aria");
      store.getState().openSplit();
      store.getState().openGroup(["e1", "e2"]);
      store.getState().closePane("primary");
      expect(store.getState().groups.primary?.nodeIds).toEqual(["e1", "e2"]);
      expect(store.getState().groups.secondary).toBeUndefined();
    });
  });
});
