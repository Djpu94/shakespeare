import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DocumentSaved } from "../../types/backend";
import { AutosaveRegistry, DocumentAutosaver, type SaveState } from "./autosave";

const saved = (nodeId: string, body: string): DocumentSaved => ({
  nodeId,
  wordCount: body.split(/\s+/).filter(Boolean).length,
  savedAt: "2026-12-14T00:00:00Z",
  wordDelta: 0,
  typedDelta: 0,
  today: null,
  indexWarning: null,
});

/** Promesa controlable desde el test. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(baseline = "") {
  let text = baseline;
  const save = vi.fn(async (nodeId: string, body: string) => saved(nodeId, body));
  const states: SaveState["status"][] = [];
  const onRetired = vi.fn();
  const saver = new DocumentAutosaver(
    { nodeId: "n1", save, delayMs: 600, retryMs: 3000, onState: (s) => states.push(s.status), onRetired },
    baseline,
  );
  const source = vi.fn(() => text);
  saver.attach(source, baseline);
  const type = (next: string) => {
    text = next;
    saver.markDirty();
  };
  return { saver, save, states, source, type, onRetired };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("DocumentAutosaver", () => {
  it("agrupa las pulsaciones y guarda tras 600 ms sin escribir", async () => {
    const { save, type, source } = setup();
    type("H");
    await vi.advanceTimersByTimeAsync(300);
    type("Ho");
    await vi.advanceTimersByTimeAsync(300);
    type("Hola");
    expect(save).not.toHaveBeenCalled();
    // Marcar sucio no serializa el documento.
    expect(source).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith("n1", "Hola");
    expect(source).toHaveBeenCalledTimes(1);
  });

  it("flush guarda ya, sin esperar al debounce", async () => {
    const { saver, save, type } = setup();
    type("Hola");
    await saver.flush();
    expect(save).toHaveBeenCalledWith("n1", "Hola");
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("no reescribe si el texto vuelve a ser el guardado", async () => {
    const { saver, save, type, states } = setup("Original");
    type("Original!");
    type("Original");
    await saver.flush();
    expect(save).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe("saved");
  });

  it("nunca hay dos guardados en vuelo y el último texto gana", async () => {
    const { saver, save, type } = setup();
    const first = deferred<DocumentSaved>();
    save.mockImplementationOnce(() => first.promise);

    type("uno");
    void saver.flush();
    type("uno dos");
    const second = saver.flush();
    await vi.advanceTimersByTimeAsync(0);
    // El primero está en vuelo; el segundo espera a que termine.
    expect(save).toHaveBeenCalledTimes(1);

    first.resolve(saved("n1", "uno"));
    await second;
    expect(save.mock.calls.map((c) => c[1])).toEqual(["uno", "uno dos"]);
  });

  it("detach captura el texto al instante aunque el editor desaparezca", async () => {
    const { saver, save, type, source, onRetired } = setup();
    type("última frase");
    const done = saver.detach();
    source.mockImplementation(() => {
      throw new Error("editor destruido");
    });
    await done;
    expect(save).toHaveBeenCalledWith("n1", "última frase");
    expect(onRetired).toHaveBeenCalled();
  });

  it("tras un fallo transitorio conserva el texto y reintenta", async () => {
    const { saver, save, type, states } = setup();
    save.mockRejectedValueOnce({ kind: "io", message: "disco ocupado" });
    type("texto importante");
    await saver.flush();
    expect(states.at(-1)).toBe("error");
    expect(saver.hasPendingChanges).toBe(true);

    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![1]).toBe("texto importante");
    expect(states.at(-1)).toBe("saved");
  });

  it("reintenta también un documento ya cerrado", async () => {
    const { saver, save, type, onRetired } = setup();
    save.mockRejectedValueOnce({ kind: "io", message: "disco ocupado" });
    type("no se pierde");
    await saver.detach();
    expect(onRetired).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(3000);
    expect(save).toHaveBeenLastCalledWith("n1", "no se pierde");
    expect(onRetired).toHaveBeenCalled();
  });

  it("no reintenta si el nodo ya no existe", async () => {
    const { saver, save, type, states } = setup();
    save.mockRejectedValue({ kind: "nodeNotFound", message: "no existe" });
    type("x");
    await saver.flush();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe("error");
  });

  it("solo notifica transiciones de estado, no cada pulsación", async () => {
    const { saver, type, states } = setup();
    for (const text of ["a", "ab", "abc", "abcd"]) type(text);
    await saver.flush();
    expect(states).toEqual(["dirty", "saving", "saved"]);
  });
});

describe("DocumentAutosaver.discard", () => {
  it("olvida lo pendiente: ni el debounce ni el desmontaje lo guardan", async () => {
    const { saver, save, type, states } = setup();
    type("texto que ya no vale");
    saver.discard();
    await vi.advanceTimersByTimeAsync(1000);
    await saver.detach();
    expect(save).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe("saved");
  });
});

describe("AutosaveRegistry", () => {
  it("flushAll guarda todos los documentos pendientes", async () => {
    const registry = new AutosaveRegistry();
    const a = setup();
    const b = setup();
    registry.add(a.saver);
    registry.add(b.saver);
    a.type("texto A");
    b.type("texto B");
    await registry.flushAll();
    expect(a.save).toHaveBeenCalledWith("n1", "texto A");
    expect(b.save).toHaveBeenCalledWith("n1", "texto B");
  });

  it("flushNode solo toca el documento indicado", async () => {
    const registry = new AutosaveRegistry();
    const a = setup();
    registry.add(a.saver);
    a.type("pendiente");
    await registry.flushNode("otro");
    expect(a.save).not.toHaveBeenCalled();
    await registry.flushNode("n1");
    expect(a.save).toHaveBeenCalledTimes(1);
  });
});
