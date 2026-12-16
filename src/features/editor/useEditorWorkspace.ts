import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect } from "react";

import type { BinderIndex } from "../binder/binderModel";
import type { BinderStore } from "../binder/binderStore";
import type { AutosaveRegistry } from "./autosave";
import type { EditorStore, PaneId } from "./editorStore";
import { documentsOfItems, isDocumentNode, resolveSelection, sameIds } from "./scrivenings/groupModel";
import { matchesAction } from "../shell/keymap";

/** Tiempo máximo que el cierre espera a los guardados pendientes. */
const CLOSE_FLUSH_TIMEOUT_MS = 5000;

const isDocument = (index: BinderIndex, id: string) => isDocumentNode(index, id);

/**
 * Conecta el área de edición con el binder y con la ventana. Son suscripciones
 * directas a los stores (sin estado de React): ningún cambio aquí re-renderiza
 * el árbol por sí mismo.
 */
export function useEditorWorkspace(binder: BinderStore, editor: EditorStore, registry: AutosaveRegistry) {
  // La selección del binder decide qué se abre en el panel activo:
  // - un documento → ese documento;
  // - una carpeta, un capítulo con escenas o varios nodos → un grupo, que se lee
  //   como Documento único o como Scrivenings (texto continuo).
  useEffect(
    () =>
      binder.subscribe((s, prev) => {
        if (s.index !== prev.index) {
          const state = editor.getState();
          state.pruneMissing((id) => isDocument(s.index, id));
          // Reordenar o crear nodos (desde Corkboard, Outliner o al dividir una
          // escena) cambia los documentos de los grupos abiertos.
          for (const [pane, group] of Object.entries(editor.getState().groups)) {
            if (group) state.syncGroup(pane as PaneId, documentsOfItems(s.index, group.items));
          }
        }
        // Recargar el binder crea arrays nuevos con el mismo contenido: no es otra selección.
        if (s.focusedId === prev.focusedId && sameIds(s.selectedIds, prev.selectedIds)) return;
        // Ctrl+clic que deja un único nodo sin foco (se acaba de deseleccionar otro): nada.
        if (s.selectedIds.length === 1 && s.selectedIds[0] !== s.focusedId) return;

        const target = resolveSelection(s.index, s.selectedIds, s.focusedId);
        if (target.type === "document") {
          editor.getState().open(target.nodeId);
        } else if (target.type === "group") {
          editor.getState().openGroup(target.nodeIds, {
            sourceId: target.sourceId,
            items: target.items,
            ...(target.mode ? { mode: target.mode } : {}),
            current: target.current,
          });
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
      if (!event.defaultPrevented && matchesAction(event, "focus")) {
        const active = state.panes[state.activePane] ?? state.groups[state.activePane];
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
