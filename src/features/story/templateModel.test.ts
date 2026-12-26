import { describe, expect, it } from "vitest";

import { builtInTemplate, fieldDef, layoutFields, templateOf } from "./sheetTemplates";
import { addable, moveRow, newRow, problemOf, rowsOf, setShow, toSave } from "./templateModel";

const role = { type: "character", value: "minor" } as const;
const none = { fields: [], characters: {}, world: {} };
const ids = (rows: { def: { id: string } }[]) => rows.map((r) => r.def.id);

describe("plantillas cambiadas por el autor", () => {
  it("un tipo usa la suya; los demás, la de serie", () => {
    const own = { always: ["custom-1"], suggested: [] };
    const custom = { ...none, characters: { minor: own } };
    expect(templateOf(role, custom)).toBe(own);
    expect(templateOf({ type: "world", value: "place" }, custom)).toBe(builtInTemplate({ type: "world", value: "place" }));
    expect(templateOf(role, undefined).always).toContain("trait");
  });

  it("una opción o una fecha guardadas no se vuelven texto largo; un valor de otra forma manda", () => {
    const defs = [
      { id: "custom-1", label: "Bando", kind: "option" as const, options: ["Norte", "Sur"] },
      { id: "goal", label: "Objetivo", kind: "text" as const },
    ];
    expect(fieldDef("custom-1", "Norte", defs).kind).toBe("option");
    expect(fieldDef("custom-1", ["a"], defs).kind).toBe("list");
    expect(fieldDef("goal", undefined, defs).label).toBe("Objetivo");
    const { stashed } = layoutFields({ always: [], suggested: [] }, { "custom-1": "Sur" }, new Set(), defs);
    expect(stashed[0]).toMatchObject({ label: "Bando", kind: "option" });
  });
});

describe("editor de campos", () => {
  it("guardar sin cambios vuelve a la plantilla de serie", () => {
    expect(toSave(role, rowsOf(role, none), none)).toEqual({ template: null, fields: [] });
  });

  it("guarda el orden, los campos nuevos y los renombrados, y nada más", () => {
    let rows = rowsOf(role, none);
    rows = rows.map((r) => (r.def.id === "trait" ? { ...r, def: { ...r.def, label: "Detalle" } } : r));
    const added = newRow();
    rows = [...rows, { ...added, def: { ...added.def, label: "Bando", kind: "option" }, details: "Norte, Sur, " }];
    rows = setShow(rows, added.def.id, "always");
    rows = moveRow(rows, added.def.id, -1);
    const { template, fields } = toSave(role, rows, none);
    expect(added.def.id).toMatch(/^custom-/);
    expect(template!.always).toEqual(["trait", added.def.id, "contribution"]);
    expect(template!.suggested).toEqual(builtInTemplate(role).suggested);
    expect(fields.map((f) => [f.id, f.label])).toEqual([["trait", "Detalle"], [added.def.id, "Bando"]]);
    expect(fields[1]!.options).toEqual(["Norte", "Sur"]);
  });

  it("un campo no sale de su grupo al moverlo y pasa al final al cambiar de grupo", () => {
    const rows = rowsOf(role, none);
    expect(ids(moveRow(rows, "contribution", 1))).toEqual(ids(rows));
    expect(ids(moveRow(rows, "trait", 1)).slice(0, 2)).toEqual(["contribution", "trait"]);
    expect(ids(setShow(rows, "trait", "suggested")).at(-1)).toBe("trait");
  });

  it("no deja guardar campos sin nombre, repetidos o sin opciones, ni más de cinco a la vista", () => {
    const rows = rowsOf(role, none);
    expect(problemOf(rows)).toBeNull();
    const added = newRow();
    expect(problemOf([...rows, added])).toMatch(/nombre/);
    const named = (label: string, kind: "text" | "option") => ({ ...added, def: { ...added.def, label, kind } });
    expect(problemOf([...rows, named("Bando", "option")])).toMatch(/dos opciones/);
    expect(problemOf([...rows, named(" voz ", "text")])).toMatch(/Voz|voz/);
    const all = rows.map((r) => ({ ...r, show: "always" as const }));
    expect(problemOf(all)).toMatch(/cinco/);
  });

  it("ofrece los campos que ya existen para ese grupo de fichas", () => {
    const custom = { ...none, fields: [{ id: "custom-1", label: "Deuda", kind: "text" as const }] };
    const rows = rowsOf(role, custom).filter((r) => r.def.id !== "voice");
    const offered = addable(role, rows, custom).map((d) => d.id);
    expect(offered).toEqual(expect.arrayContaining(["custom-1", "voice", "need"]));
    expect(offered).not.toContain("trait");
    expect(offered).not.toContain("ruler");
  });
});
