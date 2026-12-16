import { beforeEach, describe, expect, it } from "vitest";

import { comboFromEvent, DEFAULT_KEYMAP, findConflicts, isAssignable, matchesAction, resolveKeymap, useKeymap } from "./keymap";

const ev = (code: string, mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {}, key = "") => ({
  code,
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

describe("comboFromEvent", () => {
  it("normaliza modificadores y tecla física", () => {
    expect(comboFromEvent(ev("KeyF", { ctrlKey: true, shiftKey: true }))).toBe("Mod+Shift+F");
    expect(comboFromEvent(ev("KeyS", { metaKey: true, altKey: true }))).toBe("Mod+Alt+S");
    expect(comboFromEvent(ev("Digit3", { ctrlKey: true }))).toBe("Mod+3");
    expect(comboFromEvent(ev("IntlBackslash", { ctrlKey: true }))).toBe("Mod+\\");
  });

  it("ignora los modificadores solos", () => {
    expect(comboFromEvent(ev("ControlLeft", { ctrlKey: true }, "Control"))).toBeNull();
  });

  it("solo admite combinaciones con Ctrl/⌘ o teclas F", () => {
    expect(isAssignable("Mod+J")).toBe(true);
    expect(isAssignable("F6")).toBe(true);
    expect(isAssignable("Shift+J")).toBe(false);
  });
});

describe("conflictos", () => {
  const label = (id: string) => id.toUpperCase();

  it("el mapa de fábrica no tiene conflictos", () => {
    expect(findConflicts({ ...DEFAULT_KEYMAP }, label)).toEqual({});
  });

  it("marca las dos acciones que comparten combinación", () => {
    const map = { ...DEFAULT_KEYMAP, compile: "Mod+1" };
    expect(findConflicts(map, label)).toEqual({ compile: "VIEW-EDITOR", "view-editor": "COMPILE" });
  });

  it("no deja usar combinaciones del texto", () => {
    expect(findConflicts({ ...DEFAULT_KEYMAP, goals: "Mod+B" }, label)).toEqual({ goals: "Negrita" });
  });
});

describe("useKeymap", () => {
  beforeEach(() => {
    localStorage.clear();
    useKeymap.getState().reset();
  });

  it("guarda solo lo que cambia y lo usa al comparar eventos", () => {
    useKeymap.getState().save(resolveKeymap({ compile: "Mod+Alt+P" }));
    expect(useKeymap.getState().overrides).toEqual({ compile: "Mod+Alt+P" });
    expect(JSON.parse(localStorage.getItem("skakespeare.keymap")!)).toEqual({ compile: "Mod+Alt+P" });
    expect(matchesAction(ev("KeyP", { ctrlKey: true, altKey: true }), "compile")).toBe(true);
    expect(matchesAction(ev("KeyE", { ctrlKey: true, shiftKey: true }), "compile")).toBe(false);
  });

  it("restablecer vuelve a la fábrica", () => {
    useKeymap.getState().save(resolveKeymap({ focus: "F11" }));
    useKeymap.getState().reset();
    expect(matchesAction(ev("KeyF", { ctrlKey: true, shiftKey: true }), "focus")).toBe(true);
  });
});
