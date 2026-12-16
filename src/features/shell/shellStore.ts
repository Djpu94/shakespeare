import { create } from "zustand";

/** Ventanas emergentes globales de la ventana principal. */
export type ShellDialog = "palette" | "shortcuts" | "snapshot" | "compile" | "newdoc" | null;

export interface Toast {
  id: number;
  tone: "success" | "info" | "alert";
  title: string;
  body?: string;
  /** Botón de acción (p. ej. «Deshacer»); al pulsarlo se cierra el aviso. */
  action?: { label: string; run(): void };
}

interface ShellState {
  dialog: ShellDialog;
  binderOpen: boolean;
  toasts: Toast[];
  open(dialog: Exclude<ShellDialog, null>): void;
  close(): void;
  toggleBinder(): void;
  /** Aviso breve en la esquina; desaparece solo. */
  notify(toast: Omit<Toast, "id">, ms?: number): void;
  dismissToast(id: number): void;
}

let nextToast = 1;

export const useShell = create<ShellState>()((set, get) => ({
  dialog: null,
  binderOpen: true,
  toasts: [],
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
  toggleBinder: () => set({ binderOpen: !get().binderOpen }),
  notify: (toast, ms = 4000) => {
    const id = nextToast++;
    set({ toasts: [...get().toasts, { ...toast, id }].slice(-3) });
    setTimeout(() => get().dismissToast(id), ms);
  },
  dismissToast: (id) => set({ toasts: get().toasts.filter((t) => t.id !== id) }),
}));
