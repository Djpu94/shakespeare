import { ChevronsDownUp, Copy, FolderPlus, Plus, Shapes, Trash2, Undo2 } from "lucide-react";

import { isInTrash } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { ToolButton } from "./CollectionSelector";

/** Acciones sobre la selección. Toda la lógica está en el store. */
export function BinderToolbar() {
  const store = useBinderStoreApi();
  const pending = useBinder((s) => s.pending);
  const selection = useBinder((s) => s.selectedIds);
  const index = useBinder((s) => s.index);

  const movable = selection.filter((id) => index.nodes[id] && !index.nodes[id]!.role);
  const allInTrash = movable.length > 0 && movable.every((id) => isInTrash(index, id));
  const actions = store.getState();

  return (
    <div role="toolbar" aria-label="Acciones del binder" className="flex flex-1 items-center gap-0.5">
      <span className="flex-1" />
      <ToolButton label="Nuevo elemento (Ctrl+N)" disabled={pending} onClick={() => void actions.createNode()}>
        <Plus className="size-4" />
      </ToolButton>
      <ToolButton label="Nueva carpeta" disabled={pending} onClick={() => void actions.createNode("folder")}>
        <FolderPlus className="size-4" />
      </ToolButton>
      <ToolButton
        label="Duplicar (Ctrl+D)"
        disabled={pending || movable.length === 0}
        onClick={() => void actions.duplicateSelection()}
      >
        <Copy className="size-4" />
      </ToolButton>
      <ToolButton
        label="Cambiar icono"
        disabled={pending || movable.length === 0}
        onClick={() => actions.chooseIcon(movable)}
      >
        <Shapes className="size-4" />
      </ToolButton>
      {allInTrash && (
        <ToolButton label="Restaurar desde la papelera" disabled={pending} onClick={() => void actions.restoreSelection()}>
          <Undo2 className="size-4" />
        </ToolButton>
      )}
      <ToolButton
        label={allInTrash ? "Eliminar definitivamente (Supr)" : "Enviar a la papelera (Supr)"}
        disabled={pending || movable.length === 0}
        onClick={() => void actions.removeSelection()}
      >
        <Trash2 className={`size-4 ${allInTrash ? "text-danger-ink" : ""}`} />
      </ToolButton>
      <ToolButton label="Contraer todo" onClick={actions.collapseAll}>
        <ChevronsDownUp className="size-4" />
      </ToolButton>
    </div>
  );
}
