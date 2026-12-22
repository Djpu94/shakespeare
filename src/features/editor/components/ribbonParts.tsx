/**
 * Piezas de la cinta. Dos variantes de Tailwind (index.css) deciden el reparto:
 * `wide:` ventana ancha, y `row:` ancha o pestaña con sitio de sobra. Sin ellas,
 * los grupos se apilan para que quepan todos en 1280 px.
 */
import { ChevronDown, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { ZOOM } from "../docView";

export const COMBO =
  "h-7 cursor-pointer rounded-md border border-line bg-surface-0 px-1.5 text-xs text-ink outline-none hover:border-line-strong focus-visible:border-focus";

const TILE =
  "cursor-pointer rounded-md text-[11px] leading-[1.15] text-ink hover:bg-surface-1 aria-pressed:bg-accent-soft disabled:pointer-events-none disabled:opacity-35";
const COLUMN = "flex flex-col items-center justify-center text-center";
export const BIG = `${TILE} ${COLUMN} h-[74px] w-min min-w-12 gap-1.5 px-1 wide:h-[62px] wide:gap-1`;

/** Grupo con su título al pie. Todos crecen por igual: juntos llenan el ancho. */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex shrink-0 grow flex-col border-r border-line px-1 pt-1.5 last:border-r-0">
      <div className="flex flex-1 items-center justify-center gap-0.5 in-data-roomy:gap-3">{children}</div>
      <span
        aria-hidden
        className="pt-0.5 pb-1.5 text-center text-[10.5px] leading-none whitespace-nowrap text-ink-faint wide:text-[9.5px] wide:text-ink-muted wide:uppercase"
      >
        {title}
      </span>
    </div>
  );
}

/** Dos o tres órdenes: apiladas o, con sitio, en fila. */
export const Stack = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-stretch justify-center gap-0.5 row:flex-row row:items-center row:gap-0.5 in-data-roomy:gap-3">{children}</div>
);
export const Rows = ({ children }: { children: ReactNode }) => <div className="flex flex-col justify-center gap-1">{children}</div>;
export const Row = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-0.5">{children}</div>;
export const Divider = () => <span aria-hidden className="mx-1 h-4 w-px bg-line" />;

export interface ButtonProps {
  label: string;
  title?: string;
  icon: LucideIcon;
  onClick(): void;
  pressed?: boolean;
  disabled?: boolean;
}

/** Botón pequeño solo con icono. No quita el foco al texto. */
export function Small({ label, title = label, icon: Icon, onClick, pressed, disabled }: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-surface-2 hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-accent-strong disabled:pointer-events-none disabled:opacity-35"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

const SHAPES = {
  /** Icono sobre la etiqueta, a toda la altura. */
  big: { box: BIG, icon: "size-[22px]" },
  /** Como `big`, a media altura cuando va apilado. */
  half: {
    box: `${TILE} ${COLUMN} min-h-[38px] w-min min-w-full gap-0.5 self-center px-1 row:h-[62px] row:min-w-11 wide:px-0.5 row:gap-1`,
    icon: "size-[17px] row:size-[22px]",
  },
  /** Icono a la izquierda si va apilado; encima si va en fila. */
  side: {
    box: `${TILE} flex min-h-[25px] w-min min-w-full items-center gap-1.5 px-1 py-0.5 text-left row:h-[62px] row:min-w-11 wide:px-0.5 row:flex-col row:justify-center row:gap-1 row:text-center`,
    icon: "size-[18px] row:size-[22px]",
  },
} as const;

interface TileProps extends ButtonProps {
  shape?: keyof typeof SHAPES;
  /** Apilado, la etiqueta va en un solo renglón. */
  oneLine?: boolean;
}

/** Botón con icono y etiqueta. Mide lo que su palabra más larga: un espacio duro (`\u00a0`) une las que van juntas. */
export function Tile({ label, title = label, icon: Icon, onClick, pressed, disabled, shape = "big", oneLine }: TileProps) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`${SHAPES[shape].box} ${oneLine ? "whitespace-nowrap row:whitespace-normal" : ""}`}
    >
      <Icon className={`shrink-0 text-accent ${SHAPES[shape].icon}`} strokeWidth={1.6} aria-hidden />
      {label}
    </button>
  );
}

/** Orden en una línea: icono y texto. */
export function Line({ label, title = label, icon: Icon, onClick }: ButtonProps) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex h-[21px] cursor-pointer items-center gap-1.5 rounded px-1.5 text-left text-[11.5px] text-ink-soft hover:bg-surface-2 hover:text-ink"
    >
      <Icon className="size-3.5 text-accent" aria-hidden />
      {label}
    </button>
  );
}

export function Check({ label, on, onChange }: { label: string; on: boolean; onChange(on: boolean): void }) {
  return (
    <label className="flex min-h-7 cursor-pointer items-center gap-1.5 rounded-md px-0.5 text-[11px] leading-[1.2] text-ink hover:bg-surface-1 wide:min-h-6">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="ribbon-check" />
      <span className="w-min row:w-auto row:whitespace-nowrap">{label}</span>
    </label>
  );
}

const ZOOM_LEVELS = [50, 75, 90, 100, 110, 125, 150, 175, 200].filter((z) => z >= ZOOM.min && z <= ZOOM.max);

/** El porcentaje actual; al pulsarlo se elige otro de la lista. */
export function ZoomSelect({ value, icon: Icon, onChange }: { value: number; icon: LucideIcon; onChange(zoom: number): void }) {
  const levels = ZOOM_LEVELS.includes(value) ? ZOOM_LEVELS : [...ZOOM_LEVELS, value].sort((a, b) => a - b);
  return (
    <div className={`relative has-focus-visible:outline-2 has-focus-visible:outline-focus ${SHAPES.side.box}`}>
      <Icon className={`shrink-0 text-accent ${SHAPES.side.icon}`} strokeWidth={1.6} aria-hidden />
      <span aria-hidden className="flex items-center gap-1 tabular-nums">
        {value}%
        <ChevronDown className="size-3 row:hidden" />
      </span>
      <select
        aria-label="Nivel de zoom"
        title="Elegir el zoom de la página"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 cursor-pointer text-xs opacity-0"
      >
        {levels.map((z) => (
          <option key={z} value={z}>
            {z}%
          </option>
        ))}
      </select>
    </div>
  );
}
