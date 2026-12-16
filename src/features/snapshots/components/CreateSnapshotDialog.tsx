import { useState, type FormEvent } from "react";

import { useBinder } from "../../binder/binderStore";
import { useEditorUi } from "../../editor/editorStore";
import { Modal } from "../../shell/Modal";
import { useShell } from "../../shell/shellStore";
import { useSnapshots, useSnapshotStoreApi } from "../snapshotStore";

/** «Guardar una versión» del documento activo (tablero p13). */
export function CreateSnapshotDialog() {
  const close = useShell((s) => s.close);
  const notify = useShell((s) => s.notify);
  const store = useSnapshotStoreApi();
  const busy = useSnapshots((s) => s.busy);
  const error = useSnapshots((s) => s.error);
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const title = useBinder((s) => (nodeId ? s.index.nodes[nodeId]?.title : undefined));
  const [label, setLabel] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!nodeId) return;
    const state = store.getState();
    if (state.nodeId !== nodeId) await state.load(nodeId);
    const created = await store.getState().create(label);
    if (created) {
      close();
      notify({ tone: "success", title: `Snapshot «${label.trim() || "sin nombre"}» guardado` });
    }
  };

  return (
    <Modal
      title="Guardar una versión"
      onClose={close}
      width="max-w-[28rem]"
      bodyClassName="p-0"
    >
      <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3.5 px-5 py-4">
        {nodeId ? (
          <p className="text-[13.5px] leading-normal text-ink-soft">
            Congela «{title}» tal como está ahora. Podrás compararla o volver a ella cuando quieras.
          </p>
        ) : (
          <p className="text-[13.5px] text-ink-soft">Abre un documento en el editor para guardar una versión.</p>
        )}
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-[#3b342c]">
          Nombre
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={120}
            placeholder="Antes de cambiar el punto de vista"
            className="field h-10 bg-white text-sm font-normal"
          />
        </label>
        {error && (
          <p role="alert" className="rounded-[10px] border border-danger-line bg-danger-tint px-3 py-2 text-[13px] text-danger-ink">
            {error.message}
          </p>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="submit" className="btn btn-primary" disabled={!nodeId || busy}>
            Guardar snapshot
          </button>
        </div>
      </form>
    </Modal>
  );
}
