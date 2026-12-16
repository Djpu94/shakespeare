import { ArchiveRestore, Trash2, TriangleAlert } from "lucide-react";
import { create } from "zustand";

import { Modal } from "./Modal";

export interface ConfirmRequest {
  title: string;
  body?: string;
  confirmLabel: string;
  tone: "danger" | "default";
}

interface ConfirmState {
  request: (ConfirmRequest & { resolve(ok: boolean): void }) | null;
  ask(request: ConfirmRequest): Promise<boolean>;
  answer(ok: boolean): void;
}

export const useConfirm = create<ConfirmState>()((set, get) => ({
  request: null,
  ask: (request) =>
    new Promise<boolean>((resolve) => {
      // Una petición pendiente se da por cancelada.
      get().request?.resolve(false);
      set({ request: { ...request, resolve } });
    }),
  answer: (ok) => {
    const request = get().request;
    set({ request: null });
    request?.resolve(ok);
  },
}));

/**
 * Convierte un mensaje de confirmación («¿Eliminar…? Detalle») en título,
 * cuerpo y botón, para que los stores sigan pidiendo confirmación con texto.
 */
export function parseConfirmMessage(message: string): ConfirmRequest {
  const text = message.trim();
  const breakAt = text.indexOf("\n\n");
  const questionEnd = text.indexOf("?");
  let title = text;
  let body: string | undefined;
  if (breakAt >= 0) {
    title = text.slice(0, breakAt).trim();
    body = text.slice(breakAt).trim();
  } else if (questionEnd >= 0 && questionEnd < text.length - 1) {
    title = text.slice(0, questionEnd + 1).trim();
    body = text.slice(questionEnd + 1).trim();
  }
  const verb = /^¿\s*(\p{L}+)/u.exec(title)?.[1]?.toLowerCase() ?? "";
  const danger = ["eliminar", "borrar", "vaciar", "quitar", "descartar"].includes(verb);
  const confirmLabel =
    verb === "eliminar" ? "Eliminar" : verb === "restaurar" ? "Restaurar" : verb === "mover" ? "Mover" : verb ? capitalize(verb) : "Aceptar";
  return { title, body: body || undefined, confirmLabel, tone: danger ? "danger" : "default" };
}

function capitalize(word: string) {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** Pide confirmación en la propia ventana (sustituye al diálogo nativo). */
export function confirmInApp(message: string): Promise<boolean> {
  return useConfirm.getState().ask(parseConfirmMessage(message));
}

/** Diálogo de confirmación (tablero p14, «Enviar a la papelera»). */
export function ConfirmDialog() {
  const request = useConfirm((s) => s.request);
  const answer = useConfirm((s) => s.answer);
  if (!request) return null;
  const danger = request.tone === "danger";
  const Icon = danger ? Trash2 : request.confirmLabel === "Restaurar" ? ArchiveRestore : TriangleAlert;
  return (
    <Modal onClose={() => answer(false)} width="max-w-[26rem]" bodyClassName="p-5" labelledBy="confirm-title">
      <div className="flex flex-col gap-3.5">
        <span className={`grid size-11 place-items-center rounded-xl ${danger ? "bg-danger-soft text-danger" : "bg-warn-soft text-warn-ink"}`}>
          <Icon className="size-5" aria-hidden />
        </span>
        <h2 id="confirm-title" className="dlg-title">
          {request.title}
        </h2>
        {request.body && <p className="text-[13.5px] leading-relaxed whitespace-pre-line text-ink-soft">{request.body}</p>}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className="btn" onClick={() => answer(false)}>
            Cancelar
          </button>
          <button type="button" autoFocus className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={() => answer(true)}>
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
