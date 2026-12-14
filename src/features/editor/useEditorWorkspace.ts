import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

import type { BinderIndex } from "../binder/binderModel";
import type { BinderStore } from "../binder/binderStore";
import type { AutosaveRegistry } from "./autosave";
import type { EditorStore } from "./editorStore";

/** Tiempo máximo que el cierre espera a los guardados pendientes. */
const CLOSE_FLUSH_TIMEOUT_MS = 5000;

const isDocument = (index: BinderIndex, id: string) => {
  const node = index.nodes[id];
  return node !== undefined && node.kind !== "folder";
};

/**
 * Conecta el área de edición con el binder y con la ventana. Son suscripciones
 * directas a los stores (sin estado de React): ningún cambio aquí re-renderiza
 * el árbol por sí mismo.
 */
export function useEditorWorkspace(binder: BinderStore, editor: EditorStore, registry: AutosaveRegistry) {
  // Seleccionar un único documento en el binder lo abre en el panel activo.
  // Las carpetas no tienen texto: no cambian lo que hay abierto.
  useEffect(
    () =>
      binder.subscribe((s, prev) => {
        if (s.index !== prev.index) editor.getState().pruneMissing((id) => isDocument(s.index, id));
        if (s.focusedId === prev.focusedId && s.selectedIds === prev.selectedIds) return;
        const [only] = s.selectedIds;
        if (s.selectedIds.length === 1 && only === s.focusedId && isDocument(s.index, only)) {
          editor.getState().open(only);
        }
      }),
    [binder, editor],
  );

  // Cerrar la ventana: primero se guarda todo lo pendiente.
  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let disposed = false;
    void getCurrentWindow()
      .onCloseRequested(async () => {
        await flushWithTimeout(registry);
      })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [registry]);

  // Ocultar o recargar la ventana (o un cierre que no pase por Tauri): mejor esfuerzo.
  useEffect(() => {
    const flush = () => void registry.flushAll();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [registry]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;
      const state = editor.getState();
      if (mod && event.shiftKey && event.key.toLowerCase() === "f") {
        const active = state.panes[state.activePane];
        if (state.focusMode || active) {
          event.preventDefault();
          state.setFocusMode(!state.focusMode);
        }
      } else if (event.key === "Escape" && state.focusMode) {
        event.preventDefault();
        state.setFocusMode(false);
      } else if (mod && !event.shiftKey && event.key.toLowerCase() === "s") {
        // El guardado es automático; Ctrl+S solo lo adelanta.
        event.preventDefault();
        void registry.flushAll();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editor, registry]);
}

export async function flushWithTimeout(registry: AutosaveRegistry, timeoutMs = CLOSE_FLUSH_TIMEOUT_MS) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    await Promise.race([registry.flushAll(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
