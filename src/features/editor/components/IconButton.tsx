import type { ReactNode } from "react";

export interface IconButtonProps {
  label: string;
  onClick(): void;
  disabled?: boolean;
  /** Estado de un conmutador (negrita activa, modo foco...). */
  pressed?: boolean;
  /** No quitar el foco al editor al pulsar (botones de formato). */
  keepFocus?: boolean;
  /** `dark`: sobre la barra flotante oscura de la selección. */
  tone?: "light" | "dark";
  children: ReactNode;
}

export function IconButton({
  label,
  onClick,
  disabled = false,
  pressed,
  keepFocus = false,
  tone = "light",
  children,
}: IconButtonProps) {
  const colors =
    tone === "dark"
      ? pressed
        ? "bg-white/15 text-white"
        : "text-canvas/85 hover:bg-white/10 hover:text-white"
      : pressed
        ? "bg-accent-soft text-accent-strong"
        : "text-ink-muted hover:bg-surface-2 hover:text-ink";
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={keepFocus ? (event) => event.preventDefault() : undefined}
      onClick={onClick}
      className={`grid size-8 shrink-0 place-items-center rounded-lg transition-colors disabled:pointer-events-none disabled:opacity-35 ${colors}`}
    >
      {children}
    </button>
  );
}
