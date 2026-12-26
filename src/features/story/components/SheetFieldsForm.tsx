import { useId, useState } from "react";

import type { FieldValue, ScaleValue, SheetFields } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { characterIds, titleOf, worldIds } from "../storyModel";
import { layoutFields, SCALE_AXES, SOFT_FIELD_CHARS, type FieldDef, type SheetTemplate } from "../sheetTemplates";
import { inputClass, TextField } from "./storyFields";

/**
 * Campos de una ficha según su plantilla. Montar con `key` = rol o categoría:
 * así los campos añadidos en vacío no se arrastran al cambiar.
 */
export function SheetFieldsForm({
  nodeId,
  template,
  fields,
  stashLabel,
  onChange,
}: {
  nodeId: string;
  template: SheetTemplate;
  fields: SheetFields;
  /** De dónde vienen los apartados: «de otro rol», «de otra categoría». */
  stashLabel: string;
  onChange(id: string, value: FieldValue | null): void;
}) {
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const { visible, addable, stashed } = layoutFields(template, fields, touched);
  const touch = (id: string) => setTouched((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  const editor = (def: FieldDef) => (
    <div key={def.id} className={def.kind === "scale" ? "sm:col-span-2" : undefined}>
      <FieldEditor
        nodeId={nodeId}
        def={def}
        value={fields[def.id]}
        onChange={(value) => {
          // Un campo que se vacía sigue a la vista mientras se edita la ficha.
          touch(def.id);
          onChange(def.id, value);
        }}
      />
    </div>
  );

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">{visible.map(editor)}</div>
      {addable.length > 0 && (
        <select
          aria-label="Añadir campo"
          value=""
          onChange={(e) => e.target.value && touch(e.target.value)}
          className="field h-8 w-auto bg-surface-0 text-xs"
        >
          <option value="">Añadir campo…</option>
          {addable.map((def) => (
            <option key={def.id} value={def.id}>
              {def.label}
            </option>
          ))}
        </select>
      )}
      {stashed.length > 0 && (
        <details className="rounded-lg bg-warn-soft px-3 py-2 text-warn-ink">
          <summary className="cursor-pointer text-[13px] font-medium">
            {stashed.length === 1 ? "1 campo guardado" : `${stashed.length} campos guardados`} {stashLabel}
          </summary>
          <p className="mt-1 text-xs">No encajan en la ficha actual, pero no se han borrado.</p>
          <div className="mt-3 grid gap-4 pb-1 sm:grid-cols-2">{stashed.map(editor)}</div>
        </details>
      )}
    </>
  );
}

function FieldEditor({
  nodeId,
  def,
  value,
  onChange,
}: {
  nodeId: string;
  def: FieldDef;
  value: FieldValue | undefined;
  onChange(value: FieldValue | null): void;
}) {
  switch (def.kind) {
    case "text": {
      const text = typeof value === "string" ? value : "";
      return (
        <TextField
          label={def.label}
          rows={2}
          value={text}
          placeholder={def.hint}
          hint={text.length > SOFT_FIELD_CHARS ? "Se está alargando: quizá va mejor en su documento." : undefined}
          onChange={onChange}
        />
      );
    }
    case "list":
      return (
        <TextField
          label={def.label}
          rows={3}
          value={Array.isArray(value) ? value.join("\n") : ""}
          placeholder={def.hint}
          onChange={(text) => onChange(text ? text.split("\n") : null)}
        />
      );
    case "ref":
      return (
        <RefField
          nodeId={nodeId}
          def={def}
          value={isRef(value) ? value.nodeId : ""}
          onChange={(target) => onChange(target ? { nodeId: target } : null)}
        />
      );
    case "scale":
      return <ScaleField label={def.label} value={isScale(value) ? value : {}} onChange={onChange} />;
  }
}

const isRef = (value: FieldValue | undefined): value is { nodeId: string } =>
  typeof value === "object" && !Array.isArray(value) && typeof value.nodeId === "string";

const isScale = (value: FieldValue | undefined): value is Record<string, ScaleValue> =>
  typeof value === "object" && !Array.isArray(value) && !isRef(value);

function RefField({
  nodeId,
  def,
  value,
  onChange,
}: {
  nodeId: string;
  def: FieldDef;
  value: string;
  onChange(target: string): void;
}) {
  const id = useId();
  const index = useBinder((s) => s.index);
  const targets = [
    ...(def.to === "world" ? [] : characterIds(index)),
    ...(def.to === "characters" ? [] : worldIds(index)),
  ].filter((target) => target !== nodeId);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
        {def.label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Sin elegir</option>
        {/* En la papelera: sigue enlazado y vuelve al restaurarlo. */}
        {value && !targets.includes(value) && <option value={value}>{titleOf(index, value)}</option>}
        {targets.map((target) => (
          <option key={target} value={target}>
            {titleOf(index, target)}
          </option>
        ))}
      </select>
    </div>
  );
}

const LEVELS = [1, 2, 3, 4, 5];

/** Atributos de 1 a 5 al empezar y al terminar: resumen el arco, no una tirada. */
function ScaleField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Record<string, ScaleValue>;
  onChange(value: FieldValue | null): void;
}) {
  const axes = [...new Set<string>([...SCALE_AXES, ...Object.keys(value)])];
  const set = (axis: string, next: ScaleValue | null) => {
    const { [axis]: _previous, ...rest } = value;
    const all = next ? { ...rest, [axis]: next } : rest;
    onChange(Object.keys(all).length ? all : null);
  };
  return (
    <fieldset className="space-y-2">
      <legend className="section-label mb-1">{label} (1–5)</legend>
      {axes.map((axis) => {
        const current = value[axis];
        const level = (key: "from" | "to", name: string) => (
          <label className="flex items-center gap-1.5 text-xs text-ink-muted">
            {name}
            <select
              aria-label={`${axis} ${name}`}
              value={current?.[key] ?? ""}
              onChange={(e) => {
                const n = Number(e.target.value);
                if (!n) return set(axis, null);
                set(axis, current ? { ...current, [key]: n } : { from: n, to: n, why: "" });
              }}
              className="field h-8 w-14 bg-surface-0 px-2 text-xs"
            >
              <option value="">–</option>
              {LEVELS.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        );
        return (
          <div key={axis} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="w-20 text-[13.5px] font-medium">{axis}</span>
            {level("from", "al empezar")}
            {level("to", "al terminar")}
            <input
              aria-label={`Por qué cambia ${axis}`}
              placeholder="Por qué cambia"
              value={current?.why ?? ""}
              disabled={!current}
              onChange={(e) => current && set(axis, { ...current, why: e.target.value })}
              className="field h-8 min-w-40 flex-1 bg-surface-0 px-2.5 text-xs disabled:opacity-50"
            />
          </div>
        );
      })}
    </fieldset>
  );
}
