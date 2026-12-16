import { ancestorsOf } from "../../binder/binderModel";
import { useBinder } from "../../binder/binderStore";

/** «Manuscrito › Acto I › Escena 1» sobre el documento. */
export function Breadcrumb({ nodeId }: { nodeId: string }) {
  const index = useBinder((s) => s.index);
  const path = [...ancestorsOf(index, nodeId), nodeId].map((id) => index.nodes[id]?.title).filter(Boolean);
  if (path.length < 2) return null;
  return (
    <nav aria-label="Ubicación" className="doc-breadcrumb mb-4 truncate text-xs text-ink-muted">
      {path.join(" › ")}
    </nav>
  );
}
