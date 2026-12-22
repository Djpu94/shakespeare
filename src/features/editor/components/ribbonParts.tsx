/** Piezas de la cinta: grupos que se reparten todo el ancho, separados por líneas completas. */
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const HOVER = "cursor-pointer rounded-md hover:bg-surface-1 aria-pressed:bg-accent-soft";
/** Los no disponibles se ven atenuados, pero conservan su descripción al pasar el ratón. */
const DISABLED = "disabled:cursor-default disabled:bg-transparent disabled:opacity-40";
export const TILE = `${HOVER} ${DISABLED} flex h-[76px] w-min min-w-14 flex-col items-center justify-center gap-1.5 px-1.5 text-center text-[11.5px] leading-[1.2] text-ink`;
const LINE = `${HOVER} ${DISABLED} flex min-h-6 items-center gap-1.5 px-1.5 text-left text-xs leading-[1.25] whitespace-pre text-ink`;

/** Título de las órdenes de la lámina que la aplicación aún no tiene. */
export const SOON = "aún no disponible";

/** Grupo con su título al pie. Todos crecen por igual: juntos llenan el ancho. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex shrink-0 grow flex-col border-r border-line px-1.5 pt-1.5 last:border-r-0">
      <div className="flex flex-1 items-center justify-evenly gap-1">{children}</div>
      <span aria-hidden className="pt-0.5 pb-2 text-center text-[10.5px] leading-none whitespace-nowrap text-ink-muted">
        {title}
      </span>
    </div>
  );
}

export const Rows = ({ children }: { children: ReactNode }) => <div className="flex flex-col justify-center">{children}</div>;
export const Row = ({ children }: { children: ReactNode }) => <div className="flex items-center">{children}</div>;
export const Rule = () => <span aria-hidden className="h-16 w-px shrink-0 bg-line-soft" />;

export interface ButtonProps {
  label: string;
  title?: string;
  icon: LucideIcon;
  onClick?(): void;
  pressed?: boolean;
  disabled?: boolean;
  /** Orden que la aplicación aún no tiene. */
  soon?: boolean;
}

const button = ({ label, title = label, onClick, pressed, disabled, soon }: ButtonProps) => ({
  type: "button" as const,
  title: soon ? `${label}: ${SOON}` : title,
  "aria-pressed": pressed,
  disabled: disabled || soon,
  // No quita el foco al texto.
  onMouseDown: (e: { preventDefault(): void }) => e.preventDefault(),
  onClick,
});

/** Botón pequeño solo con icono. */
export function Small(props: ButtonProps) {
  const { label, icon: Icon } = props;
  return (
    <button {...button(props)} aria-label={label} className={`${HOVER} ${DISABLED} grid h-6 w-7 shrink-0 place-items-center text-ink aria-pressed:text-accent-strong`}>
      <Icon className="size-4" strokeWidth={1.8} aria-hidden />
    </button>
  );
}

/** Icono grande sobre la etiqueta. Mide lo que su palabra más larga; un espacio duro une las que van juntas. */
export function Tile(props: ButtonProps) {
  const { label, icon: Icon } = props;
  return (
    <button {...button(props)} className={TILE}>
      <Icon className="size-[23px] shrink-0 text-accent" strokeWidth={1.5} aria-hidden />
      {label}
    </button>
  );
}

/** Orden en una línea: icono y texto. */
export function Line(props: ButtonProps) {
  const { label, icon: Icon } = props;
  return (
    <button {...button(props)} className={LINE}>
      <Icon className="size-[15px] shrink-0 text-accent" strokeWidth={1.7} aria-hidden />
      {label}
    </button>
  );
}

/** Como `Line`, pero despliega una lista nativa (accesible y sin que la cinta la recorte). */
export function MenuLine({
  label,
  title = label,
  icon: Icon,
  value = "",
  onChange,
  children,
}: {
  label: string;
  title?: string;
  icon: LucideIcon;
  value?: string;
  onChange(value: string): void;
  children: ReactNode;
}) {
  return (
    <div className={`relative has-focus-visible:outline-2 has-focus-visible:outline-focus ${LINE}`}>
      <Icon className="size-[15px] shrink-0 text-accent" strokeWidth={1.7} aria-hidden />
      <span aria-hidden>{label}</span>
      <select
        aria-label={label}
        title={title}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 w-full cursor-pointer bg-surface-0 text-xs text-ink opacity-0"
      >
        {children}
      </select>
    </div>
  );
}

/** Lista con el nombre del ajuste dentro: «Fuente: Newsreader». */
export function Combo<T extends string | number>({
  label,
  prefix,
  title,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  prefix: string;
  title: string;
  value: T;
  options: readonly { value: T; label: string; font?: string }[];
  onChange(value: T): void;
  className: string;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <div
      className={`relative flex h-7 items-center rounded-md border border-line bg-surface-0 pr-5 pl-2 text-xs text-ink hover:border-line-strong has-focus-visible:border-focus ${className}`}
    >
      <span aria-hidden className="truncate">
        {prefix}: {current?.label ?? value}
      </span>
      <span aria-hidden className="absolute right-2 border-x-4 border-t-[5px] border-x-transparent border-t-ink-soft" />
      <select
        aria-label={label}
        title={title}
        value={value}
        onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
        className="absolute inset-0 w-full cursor-pointer bg-surface-0 text-xs text-ink opacity-0"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value} style={{ fontFamily: o.font }}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Check({ label, icon: Icon, on, onChange }: { label: string; icon: LucideIcon; on: boolean; onChange(on: boolean): void }) {
  return (
    <label className={`${HOVER} flex h-7 items-center gap-2 px-1.5 text-xs whitespace-nowrap text-ink`}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="ribbon-check" />
      <Icon className="size-[15px] shrink-0 text-accent" strokeWidth={1.7} aria-hidden />
      {label}
    </label>
  );
}
