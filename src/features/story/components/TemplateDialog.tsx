import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { useState } from "react";

import type { FieldDef, FieldKind, SheetType } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { IconGlyph } from "../../binder/iconSet";
import { Modal } from "../../shell/Modal";
import { isCustomField, MAX_ALWAYS_VISIBLE, templateOf } from "../sheetTemplates";
import { SHEET_TYPES, sheetIds, sheetTypeInfo, sheetTypeOf, toSheetType, typeIcon, type SheetTypeKey } from "../sheetTypes";
import { useStory, useStoryStoreApi } from "../storyStore";
import {
  addable,
  alwaysCount,
  FIELD_KINDS,
  isRedefined,
  moveRow,
  newRow,
  problemOf,
  rowOf,
  rowsOf,
  setShow,
  toSave,
  type Show,
  type TemplateRow,
} from "../templateModel";

/** Ventana para decidir qué campos tiene un rol o una categoría. */
export function TemplateDialog() {
  const dialog = useStory((s) => s.sheetDialog);
  if (dialog?.kind !== "template") return null;
  const key: SheetTypeKey = `${dialog.sheetType.type}.${dialog.sheetType.value}` as SheetTypeKey;
  return <TemplateEditor key={key} typeKey={key} type={dialog.sheetType} />;
}

function TemplateEditor({ typeKey, type }: { typeKey: SheetTypeKey; type: SheetType }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const data = useStory((s) => s);
  const custom = data.story?.templates;
  const [rows, setRows] = useState(() => rowsOf(type, custom));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const label = sheetTypeInfo(typeKey).label;
  const affected = sheetIds(index).filter((id) => sheetTypeOf(index, data, id) === typeKey).length;
  const problem = problemOf(rows);
  const full = alwaysCount(rows) >= MAX_ALWAYS_VISIBLE;
  const existing = addable(type, rows, custom);
  const isBuiltIn = !(type.type === "character" ? custom?.characters[type.value] : custom?.world[type.value]);

  const close = () => story.getState().openSheetDialog(null);
  const save = async (change: ReturnType<typeof toSave>) => {
    setBusy(true);
    setFailure(null);
    const saved = await story.getState().saveSheetTemplate(type, change.template, change.fields);
    setBusy(false);
    if (saved) close();
    else setFailure(story.getState().error?.message ?? "No se pudo guardar.");
  };
  const patch = (id: string, next: (row: TemplateRow) => TemplateRow) =>
    setRows((all) => all.map((r) => (r.def.id === id ? next(r) : r)));

  /** Otros tipos que enseñan el mismo campo: el cambio de nombre les llega. */
  const sharedWith = (id: string) =>
    SHEET_TYPES.filter((t) => {
      if (t.key === typeKey) return false;
      const template = templateOf(toSheetType(t.key), custom);
      return template.always.includes(id) || template.suggested.includes(id);
    }).map((t) => t.label);

  return (
    <Modal
      width="max-w-2xl"
      closeOnBackdrop={false}
      onClose={close}
      title={
        <span className="flex items-center gap-2">
          <IconGlyph icon={typeIcon(typeKey, data.story?.typeIcons)} className="size-5" />
          Campos de «{label}»
        </span>
      }
      description={`Afecta a ${affected} ${affected === 1 ? "ficha" : "fichas"}. Quitar un campo lo oculta; no borra lo escrito.`}
      footer={
        <>
          {!isBuiltIn && (
            <button
              type="button"
              disabled={busy}
              className="btn btn-ghost"
              onClick={() => void save({ template: null, fields: [] })}
            >
              Volver a los de serie
            </button>
          )}
          <span className="flex-1" />
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || problem !== null}
            onClick={() => void save(toSave(type, rows, custom))}
          >
            Guardar cambios
          </button>
        </>
      }
    >
      <ul className="divide-y divide-line-soft">
        {rows.map((row, i) => (
          <Row
            key={row.def.id}
            row={row}
            canGoUp={rows[i - 1]?.show === row.show}
            canGoDown={rows[i + 1]?.show === row.show}
            canAlways={!full || row.show === "always"}
            sharedWith={!row.isNew && isRedefined(row, custom) ? sharedWith(row.def.id) : []}
            onDef={(def) => patch(row.def.id, (r) => ({ ...r, def: { ...r.def, ...def } }))}
            onDetails={(details) => patch(row.def.id, (r) => ({ ...r, details }))}
            onShow={(show) => setRows((all) => setShow(all, row.def.id, show))}
            onMove={(delta) => setRows((all) => moveRow(all, row.def.id, delta))}
            onRemove={() => setRows((all) => all.filter((r) => r.def.id !== row.def.id))}
          />
        ))}
      </ul>
      {rows.length === 0 && <p className="py-3 text-[13px] text-ink-muted">Este tipo de ficha no tiene campos.</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm" onClick={() => setRows((all) => [...all, newRow()])}>
          <Plus aria-hidden className="size-3.5" /> Nuevo campo
        </button>
        {existing.length > 0 && (
          <select
            aria-label="Añadir un campo que ya existe"
            value=""
            onChange={(e) => {
              const def = existing.find((d) => d.id === e.target.value);
              if (def) setRows((all) => [...all, rowOf(def, "suggested")]);
            }}
            className="field h-8 w-auto max-w-full bg-surface-0 text-xs"
          >
            <option value="">Añadir uno que ya existe…</option>
            <FieldOptions label="Tuyos" defs={existing.filter((d) => isCustomField(d.id))} />
            <FieldOptions label="De serie" defs={existing.filter((d) => !isCustomField(d.id))} />
          </select>
        )}
        <span className="ml-auto text-xs text-ink-muted">
          {alwaysCount(rows)} de {MAX_ALWAYS_VISIBLE} siempre a la vista
        </span>
      </div>
      {problem && <p className="mt-2 text-xs text-ink-muted">{problem}</p>}
      {failure && (
        <p role="alert" className="mt-2 rounded-lg border border-danger-line bg-danger-tint px-2.5 py-2 text-xs text-danger-ink">
          {failure}
        </p>
      )}
    </Modal>
  );
}

function FieldOptions({ label, defs }: { label: string; defs: readonly FieldDef[] }) {
  if (defs.length === 0) return null;
  return (
    <optgroup label={label}>
      {defs.map((def) => (
        <option key={def.id} value={def.id}>
          {def.label}
        </option>
      ))}
    </optgroup>
  );
}

const small = "field h-8 min-h-0 bg-surface-0 px-2 text-xs";

function Row({
  row,
  canGoUp,
  canGoDown,
  canAlways,
  sharedWith,
  onDef,
  onDetails,
  onShow,
  onMove,
  onRemove,
}: {
  row: TemplateRow;
  canGoUp: boolean;
  canGoDown: boolean;
  canAlways: boolean;
  sharedWith: readonly string[];
  onDef(def: Partial<FieldDef>): void;
  onDetails(details: string): void;
  onShow(show: Show): void;
  onMove(delta: -1 | 1): void;
  onRemove(): void;
}) {
  const { def } = row;
  const name = def.label.trim() || "Campo sin nombre";
  const detailsLabel = def.kind === "option" ? "Opciones, separadas por comas" : "Qué se mide, separado por comas";
  return (
    <li aria-label={name} className="space-y-2 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex">
          {([-1, 1] as const).map((delta) => {
            const Icon = delta === -1 ? ArrowUp : ArrowDown;
            return (
              <button
                key={delta}
                type="button"
                aria-label={`${delta === -1 ? "Subir" : "Bajar"} ${name}`}
                disabled={delta === -1 ? !canGoUp : !canGoDown}
                onClick={() => onMove(delta)}
                className="grid size-7 place-items-center rounded text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-25"
              >
                <Icon aria-hidden className="size-3.5" />
              </button>
            );
          })}
        </span>
        <input
          aria-label="Nombre"
          placeholder="Nombre del campo"
          maxLength={60}
          autoFocus={row.isNew}
          value={def.label}
          onChange={(e) => onDef({ label: e.target.value })}
          className={`${small} w-auto min-w-36 flex-1 text-[13px]`}
        />
        {row.isNew ? (
          <select
            aria-label="Tipo"
            value={def.kind}
            onChange={(e) => {
              onDef({ kind: e.target.value as FieldKind });
              onDetails("");
            }}
            className={`${small} w-40`}
          >
            {FIELD_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
        ) : (
          // Ya hay fichas escritas con esta forma: para otra, un campo nuevo.
          <span className="w-40 px-2 text-xs text-ink-muted">{FIELD_KINDS.find((k) => k.value === def.kind)?.label}</span>
        )}
        <select
          aria-label="Se muestra"
          value={row.show}
          onChange={(e) => onShow(e.target.value as Show)}
          className={`${small} w-28`}
        >
          <option value="always" disabled={!canAlways}>
            Siempre
          </option>
          <option value="suggested">Sugerido</option>
        </select>
        <button
          type="button"
          aria-label={`Quitar ${name}`}
          title="Quitar"
          onClick={onRemove}
          className="grid size-7 place-items-center rounded text-ink-muted hover:bg-danger-tint hover:text-danger-ink"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>
      {(def.kind === "option" || def.kind === "scale") && (
        <input
          aria-label={detailsLabel}
          placeholder={def.kind === "option" ? "Opciones: Norte, Sur, Ninguno" : "Qué se mide: Cuerpo, Mente (vacío: los de serie)"}
          value={row.details}
          onChange={(e) => onDetails(e.target.value)}
          className={`${small} ml-16 w-[calc(100%-4rem)]`}
        />
      )}
      {def.kind === "ref" && (
        <select
          aria-label="Enlaza con"
          value={def.to ?? "any"}
          onChange={(e) => onDef({ to: e.target.value as FieldDef["to"] })}
          className={`${small} ml-16 w-52`}
        >
          <option value="any">Cualquier ficha</option>
          <option value="characters">Solo personajes</option>
          <option value="world">Solo mundo</option>
        </select>
      )}
      {sharedWith.length > 0 && (
        <p className="ml-16 text-xs text-warn-ink">También cambia en: {sharedWith.join(", ")}.</p>
      )}
    </li>
  );
}
