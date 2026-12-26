import { SlidersHorizontal } from "lucide-react";
import { useId, useState } from "react";

import type { FieldDef, FieldValue, ScaleValue, SheetFields, SheetType } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { characterIds, titleOf, worldIds } from "../storyModel";
import { layoutFields, SCALE_AXES, SOFT_FIELD_CHARS, templateOf } from "../sheetTemplates";
import { useStory, useStoryStoreApi } from "../storyStore";
import { inputClass, TextField } from "./storyFields";

interface SheetFieldsProps {
  nodeId: string;
  type: SheetType;
  fields: SheetFields;
  onChange(id: string, value: FieldValue | null): void;
}

/** Campos de una ficha según la plantilla de su rol o categoría. */
export function SheetFieldsForm(props: SheetFieldsProps) {
  const template = useStory((s) => templateOf(props.type, s.story?.templates));
  // Al cambiar de plantilla, los campos añadidos en vacío no se arrastran.
  return <Fields key={[props.type.value, ...template.always, "", ...template.suggested].join()} {...props} />;
}

function Fields({ nodeId, type, fields, onChange }: SheetFieldsProps) {
  const story = useStoryStoreApi();
  const custom = useStory((s) => s.story?.templates);
  const template = templateOf(type, custom);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const { visible, addable, stashed } = layoutFields(template, fields, touched, custom?.fields);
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
      <div className="flex flex-wrap items-center gap-2">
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
        <button
          type="button"
          onClick={() => story.getState().openSheetDialog({ kind: "template", sheetType: type })}
          className="btn btn-ghost btn-sm"
        >
          <SlidersHorizontal aria-hidden className="size-3.5" /> Editar campos
        </button>
      </div>
      {stashed.length > 0 && (
        <details className="rounded-lg bg-warn-soft px-3 py-2 text-warn-ink">
          <summary className="cursor-pointer text-[13px] font-medium">
            {stashed.length === 1 ? "1 campo guardado" : `${stashed.length} campos guardados`} que{" "}
            {type.type === "character" ? "este rol" : "esta categoría"} no usa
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
    case "option":
      return (
        <OptionField
          label={def.label}
          options={def.options ?? []}
          value={typeof value === "string" ? value : ""}
          onChange={(choice) => onChange(choice || null)}
        />
      );
    case "date":
      return (
        <DateField
          label={def.label}
          hint={def.hint}
          value={typeof value === "string" ? value : ""}
          onChange={(date) => onChange(date || null)}
        />
      );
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
      return <ScaleField label={def.label} axes={def.axes} value={isScale(value) ? value : {}} onChange={onChange} />;
  }
}

function OptionField({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        <option value="">Sin elegir</option>
        {/* Ya no se ofrece, pero sigue elegida en esta ficha. */}
        {value && !options.includes(value) && <option value={value}>{value}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Texto y no un calendario: cada mundo tiene el suyo. */
function DateField({
  label,
  hint = "Día 12 del deshielo, año 304…",
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <input
        id={id}
        value={value}
        placeholder={hint}
        onChange={(e) => onChange(e.target.value)}
        className={`${inputClass} h-9 px-2.5`}
      />
    </div>
  );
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
  axes: defined = SCALE_AXES,
  value,
  onChange,
}: {
  label: string;
  axes?: readonly string[];
  value: Record<string, ScaleValue>;
  onChange(value: FieldValue | null): void;
}) {
  const axes = [...new Set<string>([...defined, ...Object.keys(value)])];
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
