import { Copy, Trash2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import type {
  BinderSnapshot,
  CompileConfig,
  PageSize,
  SectionLayout,
  Separator,
} from "../../../types/backend";
import {
  duplicateLayout,
  FORMAT_INFO,
  FORMATS,
  layoutUsage,
  NUMBER_STYLES,
  removeLayout,
  scopeTargets,
  SECTION_TYPES,
  updateLayout,
} from "../compileModel";

const INPUT =
  "w-full min-w-0 rounded-md border border-line bg-surface-2 px-2 py-1 text-sm text-ink outline-none focus:border-accent/60 disabled:opacity-50";

export interface OptionsProps {
  config: CompileConfig;
  onChange(config: CompileConfig): void;
  binder: BinderSnapshot | null;
  selectedLayout: string;
  onSelectLayout(id: string): void;
}

/** Panel izquierdo del diálogo: todo lo que se puede configurar. */
export function CompileOptions(props: OptionsProps) {
  return (
    <div className="flex flex-col gap-5 p-4">
      <FormatPicker {...props} />
      <ScopePicker {...props} />
      <FilterPicker {...props} />
      <LayoutEditor {...props} />
      <DocumentForm {...props} />
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="section-label">
        {title}
      </h3>
      {hint && <p className="-mt-1 text-xs text-ink-muted">{hint}</p>}
      {children}
    </section>
  );
}

function Field({ label, children, inline = false }: { label: string; children: ReactNode; inline?: boolean }) {
  return (
    <label className={inline ? "flex items-center gap-2 text-sm" : "flex flex-col gap-1 text-xs text-ink-muted"}>
      {inline ? children : <span>{label}</span>}
      {inline ? <span>{label}</span> : children}
    </label>
  );
}

function Check({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange(v: boolean): void; disabled?: boolean }) {
  return (
    <Field label={label} inline>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="accent-[var(--color-accent)]" />
    </Field>
  );
}

// ---------------------------------------------------------------- Formato

function FormatPicker({ config, onChange }: OptionsProps) {
  return (
    <Group title="Formato">
      <div role="radiogroup" aria-label="Formato de salida" className="grid grid-cols-4 gap-1 rounded-lg bg-surface-2 p-1">
        {FORMATS.map((format) => {
          const active = config.format === format;
          return (
            <button
              key={format}
              type="button"
              role="radio"
              aria-checked={active}
              title={FORMAT_INFO[format].hint}
              onClick={() => onChange({ ...config, format })}
              className={`rounded-md px-2 py-1 text-xs font-medium ${
                active ? "bg-accent text-accent-ink" : "text-ink-muted hover:bg-surface-3 hover:text-ink"
              }`}
            >
              {format === "docx" ? "DOCX" : format === "markdown" ? "MD" : FORMAT_INFO[format].label}
            </button>
          );
        })}
      </div>
      <p className="text-xs text-ink-muted">{FORMAT_INFO[config.format].hint}.</p>
    </Group>
  );
}

// ---------------------------------------------------------------- Alcance

function ScopePicker({ config, onChange, binder }: OptionsProps) {
  const targets = scopeTargets(binder);
  const collections = binder?.collections.collections ?? [];
  const scope = config.scope;
  const value = scope.type === "manuscript" ? "manuscript" : scope.type === "folder" ? `folder:${scope.nodeId}` : `collection:${scope.collectionId}`;

  return (
    <Group title="Alcance">
      <select
        aria-label="Qué compilar"
        className={INPUT}
        value={value}
        onChange={(e) => {
          const [type, id] = e.target.value.split(/:(.*)/s) as [string, string | undefined];
          const next =
            type === "folder" && id
              ? ({ type: "folder", nodeId: id } as const)
              : type === "collection" && id
                ? ({ type: "collection", collectionId: id } as const)
                : ({ type: "manuscript" } as const);
          onChange({ ...config, scope: next });
        }}
      >
        <option value="manuscript">Todo el manuscrito</option>
        {targets.length > 0 && (
          <optgroup label="Carpeta o capítulo">
            {targets.map((t) => (
              <option key={t.id} value={`folder:${t.id}`}>
                {" ".repeat(t.depth)}
                {t.title}
              </option>
            ))}
          </optgroup>
        )}
        {collections.length > 0 && (
          <optgroup label="Colección">
            {collections.map((c) => (
              <option key={c.id} value={`collection:${c.id}`}>
                {c.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
    </Group>
  );
}

// ---------------------------------------------------------------- Filtros

function FilterPicker({ config, onChange, binder }: OptionsProps) {
  const filter = config.filter;
  const statuses = binder?.taxonomy.statuses ?? [];
  const setFilter = (patch: Partial<CompileConfig["filter"]>) => onChange({ ...config, filter: { ...filter, ...patch } });
  const toggle = (id: string) =>
    setFilter({ statusIds: filter.statusIds.includes(id) ? filter.statusIds.filter((s) => s !== id) : [...filter.statusIds, id] });

  return (
    <Group title="Filtros">
      <Check
        label="Respetar «Incluir en la compilación»"
        checked={filter.respectIncludeInCompile}
        onChange={(v) => setFilter({ respectIncludeInCompile: v })}
      />
      {statuses.length > 0 && (
        <>
          <span className="text-xs text-ink-muted">
            Estados {filter.statusIds.length === 0 ? "(sin filtro: entran todos)" : "admitidos"}
          </span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Estados admitidos">
            {statuses.map((s) => {
              const on = filter.statusIds.includes(s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(s.id)}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs ${
                    on ? "border-accent/60 bg-accent/10 text-ink" : "border-line text-ink-muted hover:text-ink"
                  }`}
                >
                  <span className="size-2 rounded-full" style={{ background: s.color ?? "var(--color-ink-muted)" }} />
                  {s.name}
                </button>
              );
            })}
          </div>
          {filter.statusIds.length > 0 && (
            <Check label="Incluir también lo que no tiene estado" checked={filter.includeWithoutStatus} onChange={(v) => setFilter({ includeWithoutStatus: v })} />
          )}
        </>
      )}
    </Group>
  );
}

// ----------------------------------------------------------- Section Layouts

function LayoutEditor({ config, onChange, selectedLayout, onSelectLayout }: OptionsProps) {
  const layout = config.layouts.find((l) => l.id === selectedLayout) ?? config.layouts[0]!;
  const usage = layoutUsage(config, layout.id);
  const set = (patch: Partial<SectionLayout>) => onChange(updateLayout(config, layout.id, patch));

  return (
    <Group title="Section Layouts" hint="Cómo se formatea cada tipo de sección.">
      <div className="grid grid-cols-2 gap-2">
        {SECTION_TYPES.map(({ type, label }) => (
          <Field key={type} label={label}>
            <select
              className={INPUT}
              value={config.assignments[type]}
              onChange={(e) => {
                onChange({ ...config, assignments: { ...config.assignments, [type]: e.target.value } });
                onSelectLayout(e.target.value);
              }}
            >
              {config.layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
        ))}
      </div>

      <div className="mt-1 flex flex-col gap-3 rounded-lg border border-line bg-surface-0/40 p-3">
        <div className="flex items-end gap-1.5">
          <Field label="Editar layout">
            <select aria-label="Layout a editar" className={INPUT} value={layout.id} onChange={(e) => onSelectLayout(e.target.value)}>
              {config.layouts.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <button
            type="button"
            title="Duplicar layout"
            aria-label="Duplicar layout"
            onClick={() => {
              const [next, id] = duplicateLayout(config, layout.id);
              onChange(next);
              onSelectLayout(id);
            }}
            className="grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <Copy className="size-3.5" />
          </button>
          <button
            type="button"
            title={usage.length > 0 ? "En uso: asígnale otro layout a sus secciones antes de borrarlo" : "Borrar layout"}
            aria-label="Borrar layout"
            disabled={usage.length > 0 || config.layouts.length <= 1}
            onClick={() => {
              onChange(removeLayout(config, layout.id));
              onSelectLayout(config.layouts.find((l) => l.id !== layout.id)!.id);
            }}
            className="grid size-7 shrink-0 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-rose-300 disabled:pointer-events-none disabled:opacity-40"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>

        <Field label="Nombre">
          <input className={INPUT} value={layout.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </Field>

        <Check label="Mostrar título" checked={layout.showTitle} onChange={(v) => set({ showTitle: v })} />
        <div className="grid grid-cols-2 gap-2">
          <div className="col-span-2">
            <Field label="Plantilla del título ({n} = número, {title} = título)">
              <input
                className={INPUT}
                value={layout.titleTemplate}
                maxLength={200}
                disabled={!layout.showTitle}
                onChange={(e) => set({ titleTemplate: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Numeración">
            <select className={INPUT} value={layout.numbering} disabled={!layout.showTitle} onChange={(e) => set({ numbering: e.target.value as SectionLayout["numbering"] })}>
              {NUMBER_STYLES.map((n) => (
                <option key={n.value} value={n.value}>
                  {n.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nivel de título">
            <select className={INPUT} value={layout.headingLevel} disabled={!layout.showTitle} onChange={(e) => set({ headingLevel: Number(e.target.value) })}>
              {[1, 2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  H{n}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Alineación">
            <select className={INPUT} value={layout.titleAlign} disabled={!layout.showTitle} onChange={(e) => set({ titleAlign: e.target.value as SectionLayout["titleAlign"] })}>
              <option value="center">Centrado</option>
              <option value="left">Izquierda</option>
            </select>
          </Field>
          <Field label="Mayúsculas">
            <select className={INPUT} value={layout.titleCase} disabled={!layout.showTitle} onChange={(e) => set({ titleCase: e.target.value as SectionLayout["titleCase"] })}>
              <option value="asIs">Como está</option>
              <option value="upper">TODO MAYÚSCULAS</option>
            </select>
          </Field>
        </div>
        <Check
          label="Reiniciar la numeración en cada carpeta"
          checked={layout.restartNumbering}
          disabled={!layout.showTitle || layout.numbering === "none"}
          onChange={(v) => set({ restartNumbering: v })}
        />
        <Check label="Incluir el texto" checked={layout.includeText} onChange={(v) => set({ includeText: v })} />
        <Check label="Incluir la sinopsis" checked={layout.includeSynopsis} onChange={(v) => set({ includeSynopsis: v })} />
        <Check label="Empezar en página nueva" checked={layout.pageBreakBefore} onChange={(v) => set({ pageBreakBefore: v })} />
        <SeparatorField separator={layout.separator} onChange={(separator) => set({ separator })} />
      </div>
    </Group>
  );
}

function SeparatorField({ separator, onChange }: { separator: Separator; onChange(s: Separator): void }) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Field label="Separador entre secciones seguidas">
        <select
          className={INPUT}
          value={separator.type}
          onChange={(e) => {
            const type = e.target.value as Separator["type"];
            onChange(type === "text" ? { type, text: "* * *" } : { type });
          }}
        >
          <option value="none">Ninguno</option>
          <option value="blankLine">Línea en blanco</option>
          <option value="text">Texto (p. ej. * * *)</option>
          <option value="pageBreak">Salto de página</option>
        </select>
      </Field>
      {separator.type === "text" && (
        <Field label="Texto del separador">
          <input className={INPUT} value={separator.text} maxLength={100} onChange={(e) => onChange({ type: "text", text: e.target.value })} />
        </Field>
      )}
    </div>
  );
}

// -------------------------------------------------------------- Documento

const PAGE_SIZES: { value: PageSize; label: string }[] = [
  { value: "a4", label: "A4" },
  { value: "a5", label: "A5 (bolsillo)" },
  { value: "letter", label: "Carta (EE. UU.)" },
];

/**
 * Número con borrador local: mientras se escribe («1» camino de «14») no se
 * fuerza el rango; solo se aplican valores válidos y al salir del campo se
 * vuelve al último valor aplicado.
 */
function NumberField({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange(v: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label}>
      <input
        type="number"
        className={INPUT}
        value={draft ?? String(value)}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = Number(e.target.value.replace(",", "."));
          if (e.target.value.trim() !== "" && Number.isFinite(v) && v >= min && v <= max) onChange(v);
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
}

function DocumentForm({ config, onChange }: OptionsProps) {
  const doc = config.document;
  const set = (patch: Partial<CompileConfig["document"]>) => onChange({ ...config, document: { ...doc, ...patch } });
  const markdown = config.format === "markdown";
  return (
    <Group title="Documento" hint={markdown ? "En Markdown solo se usan el título y el autor (frontmatter)." : undefined}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Título">
          <input className={INPUT} value={doc.title} maxLength={300} onChange={(e) => set({ title: e.target.value })} />
        </Field>
        <Field label="Autor">
          <input className={INPUT} value={doc.author} maxLength={300} onChange={(e) => set({ author: e.target.value })} />
        </Field>
      </div>
      <Check label="Portada con título y autor" checked={doc.titlePage} disabled={markdown} onChange={(v) => set({ titlePage: v })} />
      <div className="grid grid-cols-2 gap-2">
        <Field label="Tamaño de página">
          <select className={INPUT} value={doc.pageSize} disabled={markdown} onChange={(e) => set({ pageSize: e.target.value as PageSize })}>
            {PAGE_SIZES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        <NumberField label="Cuerpo (pt)" value={doc.fontSizePt} min={8} max={24} step={0.5} onChange={(v) => set({ fontSizePt: v })} />
        <NumberField label="Interlineado" value={doc.lineSpacing} min={1} max={3} step={0.1} onChange={(v) => set({ lineSpacing: v })} />
        <NumberField label="Márgenes (mm)" value={doc.marginMm} min={10} max={50} step={1} onChange={(v) => set({ marginMm: v })} />
      </div>
      <Check label="Sangría de primera línea (estilo novela)" checked={doc.indentParagraphs} disabled={markdown} onChange={(v) => set({ indentParagraphs: v })} />
    </Group>
  );
}
