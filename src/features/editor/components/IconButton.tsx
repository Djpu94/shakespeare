import type { ReactNode } from "react";

export interface IconButtonProps {
  label: string;
  onClick(): void;
  disabled?: boolean;
  /** Estado de un conmutador (negrita activa, modo foco...). */
  pressed?: boolean;
  /** No quitar el foco al editor al pulsar (botones de formato). */
  keepFocus?: boolean;
  children: ReactNode;
}

export function IconButton({ label, onClick, disabled = false, pressed, keepFocus = false, children }: IconButtonProps) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={keepFocus ? (event) => event.preventDefault() : undefined}
      onClick={onClick}
      className={`grid size-7 shrink-0 place-items-center rounded-md transition-colors hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-40 ${
        pressed ? "bg-accent/15 text-accent" : "text-ink-muted hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
