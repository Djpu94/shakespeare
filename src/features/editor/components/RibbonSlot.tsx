import { useDocView } from "../docView";
import { useEditorUi } from "../editorStore";
import { ribbonPane, useRibbon } from "../ribbonStore";

/**
 * Franja de la cinta, a todo el ancho de la ventana. Reserva su altura para que
 * la página no salte mientras se abre otro documento.
 */
export function RibbonSlot({ hidden }: { hidden: boolean }) {
  const setSlot = useRibbon((s) => s.setSlot);
  const open = useDocView((s) => s.ribbonOpen);
  const empty = useEditorUi((s) => ribbonPane(s) === null);
  return (
    <div hidden={hidden || empty} className="@container/ribbon shrink-0 border-b border-line bg-canvas">
      <div ref={setSlot} data-open={open || undefined} className="ribbon-slot" />
    </div>
  );
}
