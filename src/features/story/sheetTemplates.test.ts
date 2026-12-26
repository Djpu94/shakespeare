import { describe, expect, it } from "vitest";

import { CHARACTER_TEMPLATES, layoutFields, MAX_ALWAYS_VISIBLE, withField, WORLD_TEMPLATES } from "./sheetTemplates";

const ids = (defs: { id: string }[]) => defs.map((d) => d.id);
const none = new Set<string>();

describe("plantillas de ficha", () => {
  it("ninguna ficha nueva enseña más de cinco campos", () => {
    for (const template of [...Object.values(CHARACTER_TEMPLATES), ...Object.values(WORLD_TEMPLATES)]) {
      expect(template.always.length).toBeLessThanOrEqual(MAX_ALWAYS_VISIBLE);
      const all = [...template.always, ...template.suggested];
      expect(new Set(all).size).toBe(all.length);
    }
  });

  it("los campos que ya existían en el formato 1 caben en cualquier rol y categoría", () => {
    for (const template of Object.values(CHARACTER_TEMPLATES)) {
      const { stashed } = layoutFields(template, { motivation: "a", goal: "b", conflict: "c", arc: "d" }, none);
      expect(stashed).toEqual([]);
    }
    for (const template of Object.values(WORLD_TEMPLATES)) {
      expect(layoutFields(template, { description: "a" }, none).stashed).toEqual([]);
    }
  });

  it("enseña los sugeridos solo si tienen valor o se han añadido", () => {
    const t = CHARACTER_TEMPLATES.protagonist;
    expect(ids(layoutFields(t, {}, none).visible)).toEqual([...t.always]);
    expect(ids(layoutFields(t, {}, none).addable)).toEqual([...t.suggested]);
    const { visible, addable } = layoutFields(t, { secret: "Mató a alguien" }, new Set(["limits"]));
    expect(ids(visible)).toEqual(expect.arrayContaining(["secret", "limits"]));
    expect(ids(addable)).not.toContain("secret");
  });

  it("al cambiar de rol, lo que no encaja se aparta sin perderse", () => {
    const fields = { goal: "Volver", wound: "Huyó" };
    expect(layoutFields(CHARACTER_TEMPLATES.protagonist, fields, none).stashed).toEqual([]);
    expect(ids(layoutFields(CHARACTER_TEMPLATES.antagonist, fields, none).stashed)).toEqual(["wound"]);
  });

  it("un campo desconocido se conserva a la vista", () => {
    const [def] = layoutFields(CHARACTER_TEMPLATES.minor, { deuda: ["x"] }, none).stashed;
    expect(def).toMatchObject({ id: "deuda", label: "deuda", kind: "list" });
  });

  it("quitar el valor borra la clave", () => {
    expect(withField({ a: "1", b: "2" }, "a", null)).toEqual({ b: "2" });
    expect(withField({ a: "1" }, "a", "")).toEqual({ a: "" });
  });
});
