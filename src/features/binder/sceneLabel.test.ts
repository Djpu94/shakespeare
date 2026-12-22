import { describe, expect, it } from "vitest";

import { splitTitle } from "./sceneLabel";

describe("splitTitle", () => {
  it("separa el número del nombre y respeta los títulos sin número", () => {
    expect(splitTitle("Escena 1: La llegada al faro")).toEqual({ prefix: "Escena 1", name: "La llegada al faro" });
    expect(splitTitle("Acto II — El secreto")).toEqual({ prefix: "Acto II", name: "El secreto" });
    expect(splitTitle("Huida")).toEqual({ prefix: null, name: "Huida" });
    expect(splitTitle("Capítulo 3")).toEqual({ prefix: null, name: "Capítulo 3" });
  });
});
