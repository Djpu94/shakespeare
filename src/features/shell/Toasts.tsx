import { Check, Info, X } from "lucide-react";

import { useShell } from "./shellStore";

/** Avisos breves en la esquina inferior derecha (tablero p14). */
export function Toasts() {
  const toasts = useShell((s) => s.toasts);
  const dismiss = useShell((s) => s.dismissToast);
  if (toasts.length === 0) return null;
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-12 z-[60] flex w-[22rem] flex-col gap-2.5">
      {toasts.map((t) =>
        t.tone === "alert" ? (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex gap-3 rounded-[14px] bg-night px-4 py-3.5 text-[13.5px] leading-snug text-canvas shadow-[0_12px_30px_rgb(60_40_20/0.2)]"
          >
            <span aria-hidden className="mt-1.5 size-2 shrink-0 rounded-full bg-[#d4a15a]" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <b className="font-semibold">{t.title}</b>
              {t.body && <span className="text-line-strong">{t.body}</span>}
            </div>
            <button type="button" aria-label="Descartar" onClick={() => dismiss(t.id)} className="self-start text-line-strong hover:text-canvas">
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <div
            key={t.id}
            role="status"
            className="pointer-events-auto flex items-center gap-3 rounded-[14px] border border-line bg-surface-0 px-4 py-3 text-[13.5px] shadow-[var(--shadow-dlg)]"
          >
            <span
              aria-hidden
              className={`grid size-6 shrink-0 place-items-center rounded-full ${
                t.tone === "success" ? "bg-accent-soft text-accent-strong" : "bg-info-soft text-info-ink"
              }`}
            >
              {t.tone === "success" ? <Check className="size-3.5" strokeWidth={3} /> : <Info className="size-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              {t.title}
              {t.body && <span className="block text-[12.5px] text-ink-muted">{t.body}</span>}
            </span>
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.run();
                  dismiss(t.id);
                }}
                className="shrink-0 rounded-md px-1.5 py-0.5 text-[13px] font-semibold text-accent-strong hover:bg-accent-soft"
              >
                {t.action.label}
              </button>
            )}
            <button type="button" aria-label="Descartar" onClick={() => dismiss(t.id)} className="text-ink-muted hover:text-ink">
              <X className="size-4" />
            </button>
          </div>
        ),
      )}
    </div>
  );
}
