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
});
