import { describe, expect, it } from "vitest";

import type { ActItem, BeatItem, EscaletaState } from "../../types/backend";
import { indexTree } from "../binder/binderModel";
import { sampleNodes } from "../binder/testing/fixtures";
import {
  actMetrics,
  actUpdate,
  actShares,
  applyEscaletaUpdate,
  beatTone,
  beatUpdate,
  beatsForNode,
  estimateFit,
  linkStatus,
  moveTarget,
  orphanCount,
} from "./escaletaModel";

const beat = (id: string, extra: Partial<BeatItem> = {}): BeatItem => ({
  id,
  title: id,
  description: "",
  order: 0,
  linkedNodeIds: [],
  tag: "",
  goal: "",
  conflict: "",
  outcome: "",
  povCharacterId: null,
  locationId: null,
  storyTime: "",
  estimatedWords: null,
  ...extra,
});

const act = (id: string, share: number | null, sequences: [string, BeatItem[]][]): ActItem => ({
  id,
  title: id,
  description: "",
  order: 0,
  targetSharePercent: share,
  sequences: sequences.map(([sid, beats]) => ({ id: sid, title: sid, description: "", order: 0, beats })),
});

const state: EscaletaState = {
  formatVersion: 1,
  template: "three_act",
  acts: [
    act("a1", 25, [["s1", [beat("b1", { estimatedWords: 1000, linkedNodeIds: ["e1"] }), beat("b2")]]]),
    act("a2", null, [
      ["s2", [beat("b3", { linkedNodeIds: ["e1", "fantasma", "old"] })]],
      ["s3", []],
    ]),
    act("a3", null, []),
  ],
};

const index = indexTree({ formatVersion: 1, nodes: sampleNodes() });

describe("escaletaModel", () => {
  it("reparte entre los actos sin peso lo que no se ha fijado", () => {
    expect(actShares(state.acts)).toEqual([25, 37.5, 37.5]);
    expect(actShares([act("x", 80, []), act("y", 40, []), act("z", null, [])])).toEqual([80, 40, 0]);
  });

  it("mide cada acto: rango, objetivo, estimado y escrito (sin escenas huérfanas)", () => {
    const [first, second] = actMetrics(state, 80_000, { e1: 1200, old: 500 }, index);
    expect(first).toMatchObject({
      share: 25,
      range: [0, 25],
      targetWords: 20_000,
      estimatedWords: 1000,
      writtenWords: 1200,
      beats: 2,
      developed: 1,
    });
    expect(second).toMatchObject({ range: [25, 62.5], writtenWords: 1200, developed: 1 });
    expect(actMetrics(state, null, {}, index)[0]!.targetWords).toBeNull();
  });

  it("compara lo estimado con el objetivo", () => {
    expect(estimateFit(0, 1000)).toBe("none");
    expect(estimateFit(500, 1000)).toBe("under");
    expect(estimateFit(1100, 1000)).toBe("ok");
    expect(estimateFit(2000, 1000)).toBe("over");
  });

  it("distingue escenas vivas, en la papelera y borradas", () => {
    expect(linkStatus(index, "e1")).toBe("ok");
    expect(linkStatus(index, "old")).toBe("trashed");
    expect(linkStatus(index, "fantasma")).toBe("missing");
    expect(orphanCount(state, index)).toBe(2);
    expect(beatsForNode(state, "e1").map((b) => b.id)).toEqual(["b1", "b3"]);
  });

  it("subir/bajar cruza al contenedor vecino en los bordes", () => {
    expect(moveTarget(state, "beat", "b2", -1)).toEqual({ kind: "beat", id: "b2", parentId: "s1", position: 0 });
    expect(moveTarget(state, "beat", "b2", 1)).toEqual({ kind: "beat", id: "b2", parentId: "s2", position: 0 });
    expect(moveTarget(state, "beat", "b3", -1)).toEqual({ kind: "beat", id: "b3", parentId: "s1", position: 2 });
    expect(moveTarget(state, "beat", "b3", 1)).toEqual({ kind: "beat", id: "b3", parentId: "s3", position: 0 });
    expect(moveTarget(state, "beat", "b1", -1)).toBeNull();
    expect(moveTarget(state, "sequence", "s3", 1)).toEqual({ kind: "sequence", id: "s3", parentId: "a3", position: 0 });
    expect(moveTarget(state, "act", "a1", -1)).toBeNull();
    expect(moveTarget(state, "act", "a1", 1)).toEqual({ kind: "act", id: "a1", parentId: null, position: 1 });
  });

  it("aplica una edición sin tocar hijos ni escenas enlazadas", () => {
    const b3 = state.acts[1]!.sequences[0]!.beats[0]!;
    const next = applyEscaletaUpdate(state, { ...beatUpdate(b3), goal: "Huir" } as ReturnType<typeof beatUpdate>);
    const edited = next.acts[1]!.sequences[0]!.beats[0]!;
    expect(edited.goal).toBe("Huir");
    expect(edited.linkedNodeIds).toEqual(b3.linkedNodeIds);
    expect(beatUpdate(b3)).not.toHaveProperty("linkedNodeIds");
  });

  it("colorea las etiquetas de las tres plantillas", () => {
    expect(beatTone("Inciting Incident")).toBe("twist");
    expect(beatTone("Ordinary World")).toBe("setup");
    expect(beatTone("Return with the Elixir")).toBe("payoff");
    expect(beatTone("Otra cosa")).toBe("neutral");
  });
});

describe("escaletaModel · límites", () => {
  it("el margen del ±15 % incluye los extremos", () => {
    expect(estimateFit(850, 1000)).toBe("ok");
    expect(estimateFit(849, 1000)).toBe("under");
    expect(estimateFit(1150, 1000)).toBe("ok");
    expect(estimateFit(1151, 1000)).toBe("over");
    expect(estimateFit(900, null)).toBe("none");
  });

  it("los rangos de los actos son contiguos y suman el 100 %", () => {
    const metrics = actMetrics(state, 90_000, {}, index);
    metrics.forEach((m, i) => {
      expect(m.range[1] - m.range[0]).toBeCloseTo(m.share);
      if (i > 0) expect(m.range[0]).toBe(metrics[i - 1]!.range[1]);
    });
    expect(metrics.at(-1)!.range[1]).toBeCloseTo(100);
  });

  it("una edición de un id inexistente o de un acto no muta el estado original", () => {
    const frozen = structuredClone(state);
    const ghost = applyEscaletaUpdate(state, { ...beatUpdate(beat("nadie")), title: "x" });
    expect(ghost).toEqual(state);
    const a1 = applyEscaletaUpdate(state, actUpdate({ ...state.acts[0]!, targetSharePercent: 50 }));
    expect(a1.acts[0]!.targetSharePercent).toBe(50);
    expect(a1.acts[0]!.sequences).toBe(state.acts[0]!.sequences);
    expect(state).toEqual(frozen);
  });

  it("subir/bajar de un id desconocido no hace nada", () => {
    expect(moveTarget(state, "beat", "nadie", 1)).toBeNull();
    expect(moveTarget(state, "sequence", "nadie", -1)).toBeNull();
    expect(moveTarget(state, "act", "a3", 1)).toBeNull();
  });
});
