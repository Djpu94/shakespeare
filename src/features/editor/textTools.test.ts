import { describe, expect, it } from "vitest";

import { repeatedWords, rhythm, sentences } from "./textTools";

describe("repeatedWords", () => {
  it("cuenta las repeticiones cercanas sin tildes ni mayúsculas y omite las vacías", () => {
    expect(repeatedWords("El farol brillaba. Otro Farol, para nada un farol. Para mí, no.")).toEqual([
      { word: "farol", close: 2, total: 3 },
    ]);
    expect(repeatedWords(`faro ${"x ".repeat(80)} faro`)).toEqual([]);
  });
});

describe("rhythm", () => {
  it("separa las frases y mide su largo", () => {
    const list = sentences("Llegó. ¿Quién vive? —dijo el viejo.\nNadie respondió…");
    expect(list.map((s) => s.words)).toEqual([1, 2, 3, 2]);
    expect(rhythm(list)).toMatchObject({ average: 2, short: 1, long: 0 });
    expect(rhythm([])).toBeNull();
  });
});
