import { Feather, PenLine, Sparkles } from "lucide-react";
import { useState } from "react";

import { childrenOf, rootRoleOf } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { useShowView } from "../../shell/ViewSwitcher";

/** ¿El Manuscrito tiene alguna escena (fuera de la papelera)? */
export function useManuscriptHasScenes() {
  return useBinder((s) =>
    Object.values(s.index.nodes).some((n) => n.kind === "scene" && rootRoleOf(s.index, n.id) === "manuscript"),
  );
}

/** Proyecto sin escenas (tablero p15): escribir la primera o empezar con Snowflake. */
export function FirstSceneState() {
  const binder = useBinderStoreApi();
  const show = useShowView();
  const [busy, setBusy] = useState(false);

  const writeFirst = async () => {
    const { index } = binder.getState();
    const manuscript = index.roots.manuscript;
    if (!manuscript) return;
    setBusy(true);
    try {
      // Dentro del primer capítulo si lo hay; si no, directamente en el Manuscrito.
      const chapter = childrenOf(index, manuscript).find((id) => index.nodes[id]?.kind === "chapter");
      const parent = chapter ?? manuscript;
      const id = await binder.getState().insertNode(parent, "scene", "Escena 1", childrenOf(index, parent).length);
      if (id) binder.getState().reveal(id);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid h-full place-items-center px-6">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <span className="grid size-[72px] place-items-center rounded-[22px] bg-accent-soft text-accent-strong">
          <Feather className="size-7" aria-hidden strokeWidth={1.6} />
        </span>
        <h2 className="serif-title text-2xl">Tu historia empieza aquí</h2>
        <p className="text-[13.5px] leading-relaxed text-ink-muted">
          Escribe la primera escena o deja que el método Snowflake te guíe desde una sola frase.
        </p>
        <div className="mt-2 flex gap-2.5">
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void writeFirst()}>
            <PenLine className="size-4" aria-hidden /> Escribir la primera escena
          </button>
          <button type="button" className="btn" onClick={() => show("snowflake")}>
            <Sparkles className="size-4" aria-hidden /> Empezar con Snowflake
          </button>
        </div>
      </div>
    </div>
  );
}
