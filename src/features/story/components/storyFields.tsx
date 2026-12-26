import { BookCopy, ExternalLink, X, type LucideIcon } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import type { PlotLine } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { useSynopsisDraft } from "../../binder/useSynopsisDraft";
import { sheetKindOf } from "../sheetTypes";
import { useStoryStoreApi } from "../storyStore";
import { manuscriptScenes, titleOf } from "../storyModel";

export const inputClass = "field bg-surface-0 text-[13.5px] leading-normal";

/** Campo de texto de varias líneas con su etiqueta. */
export function TextField({
  label,
  value,
  onChange,
  onFocus,
  onBlur,
  placeholder,
  rows = 3,
  hint,
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  onFocus?(): void;
  onBlur?(): void;
  placeholder?: string;
  rows?: number;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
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
        onFocus={onFocus}
        onBlur={onBlur}
        className={`${inputClass} resize-y py-2 leading-relaxed`}
      />
      {hint && <p className="text-xs text-ink-muted">{hint}</p>}
    </div>
  );
}

/** «En una frase»: es la sinopsis del nodo, la misma del Corkboard y el Outliner. */
export function OneLineField({ nodeId, placeholder }: { nodeId: string; placeholder?: string }) {
  const { draft, change, onFocus, onBlur } = useSynopsisDraft(nodeId);
  return (
    <TextField
      label="En una frase"
      rows={1}
      value={draft}
      placeholder={placeholder}
      onChange={change}
      onFocus={onFocus}
      onBlur={onBlur}
    />
  );
}

/** Otros nombres, separados por comas. Se guardan al salir del campo. */
export function AliasesField({ value, onChange }: { value: readonly string[]; onChange(aliases: string[]): void }) {
  const id = useId();
  const stored = value.join(", ");
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft !== stored) {
      onChange([...new Set(draft.split(",").map((a) => a.trim()).filter(Boolean))]);
    }
    setDraft(null);
  };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
        Alias
      </label>
      <input
        id={id}
        value={draft ?? stored}
        placeholder="Otros nombres, separados por comas"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={inputClass}
      />
    </div>
  );
}

/** Campo que se guarda al salir o con Intro. */
export function CommitInput({
  label,
  value,
  placeholder,
  hiddenLabel = false,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  hiddenLabel?: boolean;
  onCommit(value: string): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value) onCommit(next);
  };
  return (
    <div className={hiddenLabel ? "min-w-0 flex-1 basis-40" : "space-y-1"}>
      <label htmlFor={id} className={hiddenLabel ? "sr-only" : "section-label block"}>
        {label}
      </label>
      <input
        id={id}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={`${inputClass} ${hiddenLabel ? "h-8 min-h-0 text-xs" : ""}`}
      />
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
      <label htmlFor={id} className="section-label block">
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
      className="w-full rounded-lg bg-transparent px-1.5 font-serif text-[1.875rem] leading-tight font-semibold tracking-[-0.01em] text-ink outline-none hover:bg-surface-1 focus:bg-surface-0 focus:ring-2 focus:ring-accent-soft focus:outline-1 focus:outline-accent"
    />
  );
}

/** Icono de la ficha; al pulsarlo se cambia. */
export function NodeIconButton({ nodeId }: { nodeId: string }) {
  const binder = useBinderStoreApi();
  const node = useBinder((s) => s.index.nodes[nodeId]);
  if (!node) return null;
  return (
    <button
      type="button"
      title="Cambiar icono"
      aria-label="Cambiar el icono de la ficha"
      onClick={() => binder.getState().chooseIcon([nodeId])}
      className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-surface-0 hover:border-line-strong hover:bg-surface-1"
    >
      <NodeIcon node={node} />
    </button>
  );
}

/** Abre un documento en el editor (sección Escritura). */
export function useOpenDocument() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  return (nodeId: string) => {
    story.getState().setSection("writing");
    binder.getState().reveal(nodeId);
  };
}

/** Abre la ficha de un personaje o elemento del mundo en su vista. */
export function useOpenSheet() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  return (nodeId: string) => {
    const s = story.getState();
    if (sheetKindOf(binder.getState().index, nodeId) === "character") {
      s.selectCharacter(nodeId);
      s.setSection("characters");
    } else {
      s.selectWorld(nodeId);
      s.setSection("world");
    }
  };
}

export function OpenDocumentButton({ nodeId }: { nodeId: string }) {
  const openDocument = useOpenDocument();
  return (
    <button
      type="button"
      onClick={() => openDocument(nodeId)}
      className="btn btn-sm shrink-0 text-ink-soft"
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
    <span className="inline-flex h-6 max-w-full items-center gap-1.5 rounded-[5px] border border-line bg-surface-0 pr-1 pl-2 text-xs font-medium text-ink-soft">
      {color !== undefined && (
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color ?? "var(--color-ink-muted)" }} />
      )}
      <span className="truncate">{children}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={removeLabel}
          onClick={onRemove}
          className="rounded-full p-0.5 text-ink-muted hover:bg-surface-3 hover:text-danger-ink"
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
    <div className="space-y-1.5">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <div className="flex flex-wrap gap-1.5">
        {value.length === 0 && <span className="text-xs text-ink-faint italic">Ninguna</span>}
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
        className={`${inputClass} h-8 text-xs`}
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
    <fieldset className="space-y-1.5">
      <legend className="section-label mb-1.5">Tramas</legend>
      {lines.length === 0 ? (
        <p className="text-xs text-ink-faint italic">Aún no hay tramas: créalas en el Plot Grid.</p>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {lines.map((line) => {
            const on = value.includes(line.id);
            return (
              <button
                key={line.id}
                type="button"
                aria-pressed={on}
                onClick={() => onChange(on ? value.filter((x) => x !== line.id) : [...value, line.id])}
                className={`flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium ${
                  on ? "border-accent-line bg-accent-soft text-accent-strong" : "border-line text-ink-muted hover:bg-surface-1 hover:text-ink"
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

/** Cabecera de una vista (láminas 4 y 5): título, resumen y acciones con icono verde. */
export function ViewHeader({ title, subtitle, children }: { title: ReactNode; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-canvas px-5 py-2">
      <div className="min-w-0 flex-1 basis-60">
        <h2 className="text-base leading-tight font-semibold">{title}</h2>
        {subtitle && <p className="mt-0.5 truncate text-xs text-ink-muted">{subtitle}</p>}
      </div>
      {children && <div className="-mr-2 flex flex-wrap items-center">{children}</div>}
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
      className="btn btn-primary"
    >
      {Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

/** Lista lateral de una vista (personajes, mundo). */
export function SideList({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <nav aria-label={title} className="flex max-h-[38%] w-full shrink-0 flex-col border-b border-line bg-surface-1 @min-[46rem]/view:max-h-none @min-[46rem]/view:w-[236px] @min-[46rem]/view:border-r @min-[46rem]/view:border-b-0">
      <header className="flex h-12 shrink-0 items-center gap-2 px-4 pt-2">
        <span className="section-label flex-1">{title}</span>
        {action}
      </header>
      <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto px-2.5 pb-3">{children}</div>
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
      className={`relative flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors ${
        selected
          ? "bg-card font-semibold text-ink before:absolute before:inset-y-0 before:-left-2.5 before:w-[3px] before:bg-accent"
          : "text-ink-soft hover:bg-surface-2/70"
      }`}
    >
      {children}
    </button>
  );
}

/** Trae fichas de otro libro de la saga. */
export function CopyFromBookButton() {
  const story = useStoryStoreApi();
  return (
    <button
      type="button"
      aria-label="Copiar de otro libro"
      title="Copiar de otro libro"
      onClick={() => story.getState().openSheetDialog({ kind: "copy" })}
      className="btn btn-ghost btn-sm btn-icon"
    >
      <BookCopy aria-hidden className="size-4" />
    </button>
  );
}

/** Bloque de una ficha (personaje, mundo): tarjeta con título. */
export function FormCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-4 rounded-xl border border-line bg-surface-0 px-4 py-3.5">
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
const AVATAR_TONES = [
  "bg-danger-soft text-danger-ink",
  "bg-info-soft text-info-ink",
  "bg-accent-soft text-accent-strong",
  "bg-plum-soft text-plum-ink",
  "bg-rose-soft text-rose-ink",
  "bg-warn-soft text-warn-ink",
];

/** Tono estable por nombre (el mismo personaje, el mismo color). */
export function toneOf(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_TONES[hash % AVATAR_TONES.length]!;
}

export function Avatar({ name, className = "" }: { name: string; className?: string }) {
  const initials = initialsOf(name);
  return (
    <span
      aria-hidden
      className={`grid size-12 shrink-0 place-items-center rounded-full font-serif text-base font-semibold ${toneOf(name)} ${className}`}
    >
      {initials}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <p className="m-6 rounded-lg border border-dashed border-line-strong bg-surface-0/60 p-8 text-center text-[13.5px] leading-relaxed text-ink-muted">
      {children}
    </p>
  );
}
