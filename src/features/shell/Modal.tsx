import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Ventana emergente modal del sistema de diseño: velo cálido, panel de papel
 * con radio 18, título serif, Esc y clic fuera para cerrar, y foco atrapado.
 */
export function Modal({
  title,
  description,
  onClose,
  children,
  footer,
  width = "max-w-lg",
  className = "",
  bodyClassName = "px-5 py-4",
  header,
  closeOnBackdrop = true,
  labelledBy,
}: {
  title?: ReactNode;
  description?: ReactNode;
  onClose(): void;
  children: ReactNode;
  footer?: ReactNode;
  /** Clase Tailwind de ancho máximo. */
  width?: string;
  className?: string;
  bodyClassName?: string;
  /** Sustituye la cabecera estándar (título + cerrar). */
  header?: ReactNode;
  closeOnBackdrop?: boolean;
  labelledBy?: string;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Se lee al renderizar: tras el montaje el foco ya puede estar dentro del diálogo.
  const previousFocus = useRef(typeof document === "undefined" ? null : (document.activeElement as HTMLElement | null));

  useEffect(() => {
    const previous = previousFocus.current;
    const node = panel.current;
    // Enfoca el primer campo, o el panel si no hay ninguno.
    // (Un hijo con `autoFocus` ya tiene el foco: React lo enfoca antes de este efecto.)
    if (!node?.contains(document.activeElement)) {
      const first = node?.querySelector<HTMLElement>("input, textarea, select");
      (first ?? node)?.focus();
    }
    const onKey = (event: KeyboardEvent) => {
      // Un control que graba teclas (p. ej. un atajo nuevo) se queda con todas.
      if ((event.target as HTMLElement | null)?.closest?.("[data-keycapture]")) return;
      if (event.key === "Escape") {
        event.stopPropagation();
        close.current();
        return;
      }
      if (event.key !== "Tab" || !node) return;
      const items = [...node.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const head = items[0]!;
      const tail = items[items.length - 1]!;
      if (event.shiftKey && document.activeElement === head) {
        event.preventDefault();
        tail.focus();
      } else if (!event.shiftKey && document.activeElement === tail) {
        event.preventDefault();
        head.focus();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      previous?.focus?.();
    };
  }, []);

  return (
    <div
      className="overlay"
      onMouseDown={(event) => {
        if (closeOnBackdrop && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy ?? (title ? titleId : undefined)}
        tabIndex={-1}
        className={`dlg flex max-h-[calc(100vh-3rem)] w-full flex-col overflow-hidden outline-none ${width} ${className}`}
      >
        {header ??
          (title ? (
            <header className="flex items-start gap-3 border-b border-line-soft px-5 pt-4 pb-3.5">
              <div className="min-w-0 flex-1">
                <h2 id={titleId} className="dlg-title">
                  {title}
                </h2>
                {description && <p className="mt-1 text-[13px] leading-snug text-ink-muted">{description}</p>}
              </div>
              <button type="button" aria-label="Cerrar" onClick={onClose} className="btn btn-ghost btn-sm btn-icon -mr-1.5">
                <X className="size-4" aria-hidden />
              </button>
            </header>
          ) : null)}
        <div className={`min-h-0 flex-1 overflow-auto ${bodyClassName}`}>{children}</div>
        {footer && <footer className="flex items-center gap-2.5 border-t border-line-soft px-5 py-3.5">{footer}</footer>}
      </div>
    </div>
  );
}
