// Edición de los campos de un tipo de ficha, sin React.

import type { FieldDef, FieldKind, SheetTemplates, SheetType } from "../../types/backend";
import {
  builtInFieldIds,
  builtInTemplate,
  fieldDef,
  isCustomField,
  MAX_ALWAYS_VISIBLE,
  SCALE_AXES,
  templateOf,
  type SheetTemplate,
} from "./sheetTemplates";

export type Show = "always" | "suggested";

export interface TemplateRow {
  def: FieldDef;
  show: Show;
  /** Opciones o atributos tal como se escriben, separados por comas. */
  details: string;
  /** Sin guardar aún: todavía se puede cambiar su tipo. */
  isNew: boolean;
}

export const FIELD_KINDS: readonly { value: FieldKind; label: string }[] = [
  { value: "text", label: "Texto" },
  { value: "list", label: "Lista" },
  { value: "option", label: "Opción" },
  { value: "scale", label: "Escala 1–5" },
  { value: "ref", label: "Otra ficha" },
  { value: "date", label: "Fecha de la historia" },
];

export function rowOf(def: FieldDef, show: Show): TemplateRow {
  const words = def.kind === "option" ? def.options : def.kind === "scale" ? (def.axes ?? SCALE_AXES) : undefined;
  return { def, show, details: (words ?? []).join(", "), isNew: false };
}

export function newRow(): TemplateRow {
  return {
    def: { id: `custom-${crypto.randomUUID()}`, label: "", kind: "text" },
    show: "suggested",
    details: "",
    isNew: true,
  };
}

/** Primero los que se ven siempre, después los sugeridos. */
export function rowsOf(type: SheetType, custom: SheetTemplates | undefined): TemplateRow[] {
  const template = templateOf(type, custom);
  const rows = (ids: readonly string[], show: Show) =>
    ids.map((id) => rowOf(fieldDef(id, undefined, custom?.fields), show));
  return [...rows(template.always, "always"), ...rows(template.suggested, "suggested")];
}

export const alwaysCount = (rows: readonly TemplateRow[]): number => rows.filter((r) => r.show === "always").length;

/** Cambia el campo de grupo y lo deja al final del nuevo. */
export function setShow(rows: readonly TemplateRow[], id: string, show: Show): TemplateRow[] {
  const row = rows.find((r) => r.def.id === id);
  if (!row || row.show === show) return [...rows];
  const all = [...rows.filter((r) => r !== row), { ...row, show }];
  return [...all.filter((r) => r.show === "always"), ...all.filter((r) => r.show === "suggested")];
}

/** Sube o baja un puesto dentro de su grupo. */
export function moveRow(rows: readonly TemplateRow[], id: string, delta: -1 | 1): TemplateRow[] {
  const next = [...rows];
  const at = next.findIndex((r) => r.def.id === id);
  const row = next[at];
  const other = next[at + delta];
  if (!row || other?.show !== row.show) return next;
  next[at] = other;
  next[at + delta] = row;
  return next;
}

const words = (details: string): string[] => [
  ...new Set(
    details
      .split(",")
      .map((w) => w.trim())
      .filter(Boolean),
  ),
];

const nameOf = (row: TemplateRow) => row.def.label.trim().toLocaleLowerCase("es");

/** Por qué no se puede guardar todavía; `null` si está todo bien. */
export function problemOf(rows: readonly TemplateRow[]): string | null {
  if (rows.some((r) => !nameOf(r))) return "Pon nombre a cada campo.";
  const repeated = rows.find((r, i) => rows.findIndex((o) => nameOf(o) === nameOf(r)) !== i);
  if (repeated) return `Hay dos campos llamados «${repeated.def.label.trim()}».`;
  const empty = rows.find((r) => r.def.kind === "option" && words(r.details).length < 2);
  if (empty) return `«${empty.def.label.trim()}» necesita al menos dos opciones, separadas por comas.`;
  if (alwaysCount(rows) > MAX_ALWAYS_VISIBLE) return "Como mucho cinco campos pueden verse siempre.";
  return null;
}

function definitionOf(row: TemplateRow): FieldDef {
  const { options: _options, axes: _axes, to, ...rest } = row.def;
  const def: FieldDef = { ...rest, label: row.def.label.trim() };
  if (def.kind === "option") def.options = words(row.details);
  if (def.kind === "scale") def.axes = words(row.details);
  if (def.kind === "ref") def.to = to ?? "any";
  return def;
}

/** ¿Cambia lo que el campo es, y no solo su sitio? */
export function isRedefined(row: TemplateRow, custom: SheetTemplates | undefined): boolean {
  if (row.isNew) return true;
  const before = rowOf(fieldDef(row.def.id, undefined, custom?.fields), row.show);
  return (
    row.def.label.trim() !== before.def.label ||
    words(row.details).join() !== words(before.details).join() ||
    row.def.to !== before.def.to
  );
}

/** Lo que hay que guardar. `template: null`: coincide con la de serie. */
export function toSave(
  type: SheetType,
  rows: readonly TemplateRow[],
  custom: SheetTemplates | undefined,
): { template: SheetTemplate | null; fields: FieldDef[] } {
  const ids = (show: Show) => rows.filter((r) => r.show === show).map((r) => r.def.id);
  const template = { always: ids("always"), suggested: ids("suggested") };
  const builtIn = builtInTemplate(type);
  const same = (["always", "suggested"] as const).every((show) => template[show].join() === builtIn[show].join());
  return {
    template: same ? null : template,
    fields: rows.filter((r) => isRedefined(r, custom)).map(definitionOf),
  };
}

/** Campos que ya existen y no están en la lista: los propios y los de serie de ese grupo. */
export function addable(
  type: SheetType,
  rows: readonly TemplateRow[],
  custom: SheetTemplates | undefined,
): FieldDef[] {
  const taken = new Set(rows.map((r) => r.def.id));
  const own = (custom?.fields ?? []).filter((f) => isCustomField(f.id)).map((f) => f.id);
  return [...own, ...builtInFieldIds(type)]
    .filter((id) => !taken.has(id))
    .map((id) => fieldDef(id, undefined, custom?.fields));
}
