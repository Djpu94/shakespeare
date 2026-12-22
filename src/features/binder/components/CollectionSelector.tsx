import { Layers, ListMinus, ListPlus, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useBinder, useBinderStoreApi } from "../binderStore";
import { NameInput } from "./NameInput";

const ALL = "";

/**
 * Selector de vista: todo el binder o una colección (manual o inteligente),
 * más acciones para crear colecciones y gestionar la selección dentro de ellas.
 */
export function CollectionSelector() {
  const store = useBinderStoreApi();
  const collections = useBinder((s) => s.snapshot?.collections.collections ?? EMPTY);
  const activeId = useBinder((s) => s.activeCollectionId);
  const selectionSize = useBinder((s) => s.selectedIds.length);
  const [naming, setNaming] = useState(false);

  const actions = store.getState();
  const active = collections.find((c) => c.id === activeId);
  const manual = collections.filter((c) => c.definition.type === "manual");

  return (
    <div className="flex flex-col gap-1.5 px-2.5 pb-1">
      <div className="flex items-center gap-1.5">
        <Layers aria-hidden className="ml-1.5 size-3.5 shrink-0 text-ink-muted" />
        <select
          aria-label="Colección"
          value={activeId ?? ALL}
          onChange={(e) => void actions.setActiveCollection(e.target.value === ALL ? null : e.target.value)}
          className="h-7 min-w-0 flex-1 cursor-pointer rounded-md bg-transparent px-1 text-xs text-ink-soft hover:bg-surface-2"
        >
          <option value={ALL}>Todo el binder</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.definition.type === "smart" ? "⚡ " : ""}
              {c.name}
            </option>
          ))}
        </select>
        <ToolButton
          label="Nueva colección con la selección"
          disabled={selectionSize === 0}
          onClick={() => setNaming(true)}
        >
          <ListPlus className="size-4" />
        </ToolButton>
        {active && (
          <ToolButton
            label={`Eliminar la colección «${active.name}»`}
            onClick={async () => {
              if (await actions.confirmAction(`¿Eliminar la colección «${active.name}»? Los documentos no se borran.`)) {
                await actions.deleteCollection(active.id);
              }
            }}
          >
            <Trash2 className="size-4" />
          </ToolButton>
        )}
      </div>

      {naming && (
        <NameInput
          initialValue=""
          placeholder="Nombre de la colección"
          ariaLabel="Nombre de la nueva colección"
          onCommit={(name) => {
            setNaming(false);
            void actions.createCollectionFromSelection(name);
          }}
          onCancel={() => setNaming(false)}
        />
      )}

      {selectionSize > 0 && active?.definition.type === "manual" && (
        <button
          type="button"
          onClick={() => void actions.removeSelectionFromCollection(active.id)}
          className="flex items-center gap-1.5 self-start rounded-lg px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <ListMinus className="size-3.5" /> Quitar selección de «{active.name}»
        </button>
      )}

      {selectionSize > 0 && !active && manual.length > 0 && (
        <select
          aria-label="Añadir la selección a una colección"
          value=""
          onChange={(e) => e.target.value && void actions.addSelectionToCollection(e.target.value)}
          className="field h-7 rounded-lg bg-panel px-2 text-xs text-ink-muted"
        >
          <option value="">Añadir selección a…</option>
          {manual.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

const EMPTY: never[] = [];

export function ToolButton({
  label,
  onClick,
  disabled = false,
  children,
}: {
  label: string;
  onClick(): void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="grid size-7 shrink-0 place-items-center rounded-lg text-ink-muted hover:bg-surface-2 hover:text-ink disabled:pointer-events-none disabled:opacity-40"
    >
      {children}
    </button>
  );
}
