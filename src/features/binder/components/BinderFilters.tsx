import { BookmarkPlus, ChevronDown, Funnel, X } from "lucide-react";
import { useState } from "react";

import type { TaxonomyItem } from "../../../types/backend";
import { SHEET_TYPES, sheetTypeOf, typeIcon, type SheetTypeKey } from "../../story/sheetTypes";
import { useStory } from "../../story/storyStore";
import { isInTrash } from "../binderModel";
import { facetCount, NO_FACETS, useBinder, useBinderStoreApi } from "../binderStore";
import { IconGlyph } from "../iconSet";
import { NameInput } from "./NameInput";

/** Filtros por rol, categoría, etiqueta y estado. Plegados para no robar altura al árbol. */
export function BinderFilters() {
  const store = useBinderStoreApi();
  const facets = useBinder((s) => s.facets);
  const [open, setOpen] = useState(false);
  const active = facetCount(facets);
  return (
    <div className="px-2.5 pb-1">
      <div className="flex items-center">
        <button
          type="button"
          aria-expanded={open}
          aria-label="Filtros"
          onClick={() => setOpen(!open)}
          className="flex h-7 flex-1 items-center gap-1.5 rounded-md px-1.5 text-xs text-ink-soft hover:bg-surface-2"
        >
          <Funnel aria-hidden className={`size-3.5 ${active ? "text-accent" : "text-ink-muted"}`} />
          Filtros
          {active > 0 && <span className="rounded-full bg-accent-soft px-1.5 font-semibold text-accent-strong">{active}</span>}
          <ChevronDown aria-hidden className={`ml-auto size-3.5 text-ink-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        {active > 0 && (
          <button
            type="button"
            title="Quitar filtros"
            aria-label="Quitar filtros"
            onClick={() => store.getState().setFacets(NO_FACETS)}
            className="grid size-7 place-items-center rounded-lg text-ink-muted hover:bg-surface-2 hover:text-ink"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>
      {open && <FilterPanel />}
    </div>
  );
}

function FilterPanel() {
  const store = useBinderStoreApi();
  const facets = useBinder((s) => s.facets);
  const index = useBinder((s) => s.index);
  const taxonomy = useBinder((s) => s.snapshot?.taxonomy);
  const story = useStory((s) => s);
  const [naming, setNaming] = useState(false);

  const counts = new Map<SheetTypeKey, number>();
  for (const id of index.displayOrder) {
    if (isInTrash(index, id)) continue;
    const type = sheetTypeOf(index, story, id);
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1);
  }

  return (
    <div className="mt-1 space-y-2 rounded-lg border border-line bg-panel p-2">
      {(["Personajes", "Mundo"] as const).map((group) => (
        <fieldset key={group}>
          <legend className="mb-1 text-[11px] text-ink-muted">{group}</legend>
          <div className="flex flex-wrap gap-1">
            {SHEET_TYPES.filter((t) => t.group === group).map((t) => {
              const count = counts.get(t.key) ?? 0;
              const on = facets.types.includes(t.key);
              // Un tipo sin fichas no aporta nada como filtro.
              if (count === 0 && !on) return null;
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${t.label}: ${count}`}
                  title={t.label}
                  onClick={() => store.getState().toggleFacetType(t.key)}
                  className={`flex h-7 items-center gap-1 rounded-full border px-2 text-xs tabular-nums ${
                    on ? "border-accent bg-accent-soft font-medium text-accent-strong" : "border-line bg-surface-0 hover:bg-surface-2"
                  }`}
                >
                  <IconGlyph icon={typeIcon(t.key, story.story?.typeIcons)} className="size-3.5" />
                  {on && t.label} {count}
                </button>
              );
            })}
          </div>
        </fieldset>
      ))}
      {counts.size === 0 && <p className="text-xs text-ink-muted">Aún no hay fichas de personajes ni de mundo.</p>}
      <div className="grid grid-cols-2 gap-1.5">
        <TaxonomySelect
          label="Etiqueta"
          items={taxonomy?.labels}
          value={facets.labelId}
          onChange={(labelId) => store.getState().setFacets({ labelId })}
        />
        <TaxonomySelect
          label="Estado"
          items={taxonomy?.statuses}
          value={facets.statusId}
          onChange={(statusId) => store.getState().setFacets({ statusId })}
        />
      </div>
      {facetCount(facets) > 0 && !naming && (
        <button
          type="button"
          onClick={() => setNaming(true)}
          className="flex items-center gap-1.5 rounded-lg px-1.5 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <BookmarkPlus aria-hidden className="size-3.5" /> Guardar como colección
        </button>
      )}
      {naming && (
        <NameInput
          initialValue=""
          ariaLabel="Nombre de la colección inteligente"
          placeholder="Nombre de la colección"
          onCommit={(name) => {
            setNaming(false);
            void store.getState().saveSearchAsCollection(name);
          }}
          onCancel={() => setNaming(false)}
        />
      )}
    </div>
  );
}

function TaxonomySelect({
  label,
  items = [],
  value,
  onChange,
}: {
  label: string;
  items?: TaxonomyItem[];
  value: string | null;
  onChange(id: string | null): void;
}) {
  if (items.length === 0) return null;
  return (
    <select
      aria-label={`Filtrar por ${label.toLowerCase()}`}
      value={value ?? ""}
      onChange={(e) => onChange(e.target.value || null)}
      className="field h-7 min-h-0 min-w-0 bg-surface-0 px-1.5 text-xs"
    >
      <option value="">{label}</option>
      {items.map((item) => (
        <option key={item.id} value={item.id}>
          {item.name}
        </option>
      ))}
    </select>
  );
}
