import { childrenOf } from "../../binder/binderModel";
import type { BinderStore } from "../../binder/binderStore";
import type { EditorStore, PaneId } from "../../editor/editorStore";

/**
 * Abrir una tarjeta o fila (doble clic / Intro):
 * - un documento del grupo sin hijos se abre en Documento único dentro del
 *   mismo grupo (el conmutador permite volver al Corkboard/Outliner);
 * - una carpeta o un documento con hijos se selecciona en el binder, que lo
 *   abre como grupo nuevo: así se «entra» en la carpeta.
 */
export function openNode(binder: BinderStore, ui: EditorStore, pane: PaneId, id: string): void {
  const { index } = binder.getState();
  const node = index.nodes[id];
  if (!node) return;
  const group = ui.getState().groups[pane];
  if (node.kind !== "folder" && childrenOf(index, id).length === 0 && group?.nodeIds.includes(id)) {
    ui.getState().setCurrent(pane, id);
    ui.getState().setViewMode(pane, "single", { remember: false });
    return;
  }
  ui.getState().setActivePane(pane);
  binder.getState().reveal(id);
}
