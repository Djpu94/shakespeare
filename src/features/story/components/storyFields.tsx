import { ExternalLink, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { PlotLine } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { useStoryStoreApi } from "../storyStore";
import { manuscriptScenes, titleOf } from "../storyModel";

const inputClass =
  "w-full rounded-md border border-line bg-surface-0 px-2 py-1.5 text-sm text-ink outline-none placeholder:text-ink-muted/50 focus:border-accent/70 focus:ring-1 focus:ring-accent/40";

/** Campo de texto de varias líneas con su etiqueta. */
export function TextField({
  label,
  value,
  onChange,
  placeholder,
  rows = 3,
  hint,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  placeholder?: string;
  rows?: number;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-ink-muted">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={rows}
        spellCheck
        lang="es"
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={`${inputClass} resize-y leading-relaxed`}
      />
      {hint && <p className="text-[11px] text-ink-muted">{hint}</p>}
    </div>
  );
}

export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-ink-muted">
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)} className={inputClass}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Nombre de un personaje, lugar o escena: es el título de su nodo del binder.
 * Renombrar aquí renombra el nodo, y con él todas las vistas.
 */
export function NodeNameInput({ nodeId, label }: { nodeId: string; label: string }) {
  const binder = useBinderStoreApi();
  const stored = useBinder((s) => s.index.nodes[nodeId]?.title ?? "");
  const [draft, setDraft] = useState(stored);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(stored);
  }, [stored]);

  const commit = () => {
    editing.current = false;
    const title = draft.trim();
    if (title && title !== stored) void binder.getState().commitRename(nodeId, title);
    else setDraft(stored);
  };

  return (
    <input
      aria-label={label}
      value={draft}
      onFocus={() => (editing.current = true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") {
          editing.current = false;
          setDraft(stored);
          requestAnimationFrame(() => e.currentTarget.blur());
        }
      }}
      className="w-full rounded-md bg-transparent px-1 text-xl font-semibold text-ink outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/60"
    />
  );
}

/** Abre el documento del nodo en el editor (sección Escritura). */
export function OpenDocumentButton({ nodeId }: { nodeId: string }) {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  return (
    <button
      type="button"
      onClick={() => {
        story.getState().setSection("writing");
        binder.getState().reveal(nodeId);
      }}
      className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
    >
      <ExternalLink className="size-3.5" aria-hidden /> Abrir documento
    </button>
  );
}

export function Chip({ children, color, onRemove, removeLabel }: {
  children: ReactNode;
  color?: string | null;
  onRemove?: () => void;
  removeLabel?: string;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 py-0.5 pl-2 pr-1 text-xs">
      {color !== undefined && (
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color ?? "var(--color-ink-muted)" }} />
      )}
      <span className="truncate">{children}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="rounded-full p-0.5 text-ink-muted hover:bg-surface-3 hover:text-ink"
        >
          <X className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

/** Escenas vinculadas (por id; el título sale del binder) y selector para añadir más. */
export function ScenePicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: readonly string[];
  onChange(ids: string[]): void;
}) {
  const index = useBinder((s) => s.index);
  const scenes = manuscriptScenes(index);
  const available = scenes.filter((id) => !value.includes(id));
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-ink-muted">
        {label}
      </label>
      <div className="flex flex-wrap gap-1">
        {value.length === 0 && <span className="text-xs italic text-ink-muted/70">Ninguna</span>}
        {value.map((sceneId) => (
          <Chip
            key={sceneId}
            onRemove={() => onChange(value.filter((x) => x !== sceneId))}
            removeLabel={`Quitar ${titleOf(index, sceneId)}`}
          >
            {titleOf(index, sceneId)}
          </Chip>
        ))}
      </div>
      <select
        id={id}
        value=""
        disabled={available.length === 0}
        onChange={(e) => e.target.value && onChange([...value, e.target.value])}
        className={`${inputClass} text-xs`}
      >
        <option value="">{available.length ? "Añadir escena…" : "No hay más escenas"}</option>
        {available.map((sceneId) => (
          <option key={sceneId} value={sceneId}>
            {titleOf(index, sceneId)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Tramas como interruptores (por id; el nombre sale de la trama). */
export function PlotToggles({
  lines,
  value,
  onChange,
}: {
  lines: readonly PlotLine[];
  value: readonly string[];
  onChange(ids: string[]): void;
}) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-xs font-medium text-ink-muted">Tramas</legend>
      {lines.length === 0 ? (
        <p className="text-xs italic text-ink-muted/70">Aún no hay tramas: créalas en la sección Tramas.</p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {lines.map((line) => {
            const on = value.includes(line.id);
            return (
              <button
                key={line.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? value.filter((x) => x !== line.id) : [...value, line.id])}
                className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs ${
                  on ? "border-accent bg-accent/15 text-ink" : "border-line text-ink-muted hover:text-ink"
                }`}
              >
                <span aria-hidden className="size-2 rounded-full" style={{ background: line.color ?? "var(--color-ink-muted)" }} />
                {line.title}
              </button>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

/** Cabecera de una vista de la historia: título, resumen y acciones. */
export function ViewHeader({
  title,
  subtitle,
  icon: Icon,
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  icon?: LucideIcon;
  children?: ReactNode;
}) {
  return (
    <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line bg-surface-1 px-4 py-2">
      {Icon && (
        <span aria-hidden className="grid size-7 place-items-center rounded-md bg-accent/10 text-accent">
          <Icon className="size-4" />
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-semibold">{title}</h2>
        {subtitle && <p className="truncate text-xs text-ink-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex items-center gap-1.5">{children}</div>}
    </header>
  );
}

/** Botón principal de una vista (acento). */
export function PrimaryButton({
  children,
  onClick,
  disabled,
  icon: Icon,
}: {
  children: ReactNode;
  onClick(): void;
  disabled?: boolean;
  icon?: LucideIcon;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex items-center gap-1.5 rounded-md bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent/90 disabled:opacity-50"
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </button>
  );
}

/** Lista lateral de una vista (personajes, mundo). */
export function SideList({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <nav aria-label={title} className="flex w-64 shrink-0 flex-col border-r border-line bg-surface-1">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="section-label flex-1">{title}</span>
        {action}
      </header>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-1.5">{children}</div>
    </nav>
  );
}

export function SideItem({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect(): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? "true" : undefined}
      onClick={onSelect}
      className={`relative flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors ${
        selected
          ? "bg-surface-3 text-ink before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-accent"
          : "text-ink-muted hover:bg-surface-2 hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}

/** Bloque de una ficha (personaje, mundo): tarjeta con título. */
export function FormCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-card border border-line bg-surface-1 p-4">
      <h3 className="section-label">{title}</h3>
      {children}
    </section>
  );
}

/** Iniciales (dos como mucho) de un nombre. */
export const initialsOf = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Avatar con las iniciales del nombre. */
export function Avatar({ name, className = "" }: { name: string; className?: string }) {
  const initials = initialsOf(name);
  return (
    <span
      aria-hidden
      className={`grid size-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent/30 to-highlight/30 text-base font-semibold text-ink ring-1 ring-line ${className}`}
    >
      {initials}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="m-6 rounded-card border border-dashed border-line p-8 text-center text-sm text-ink-muted">{children}</p>
  );
}
