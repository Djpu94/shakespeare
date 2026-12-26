import { Trash2 } from "lucide-react";

import type { Relation } from "../../../types/backend";
import { isInTrash } from "../../binder/binderModel";
import { useBinder } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { sheetIds } from "../sheetTypes";
import { titleOf } from "../storyModel";
import { relationsOf, useStory, useStoryStoreApi } from "../storyStore";
import { CommitInput, FormCard, useOpenSheet } from "./storyFields";

/** Vínculos con otras fichas. Es el mismo registro visto desde las dos. */
export function RelationsCard({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const openSheet = useOpenSheet();
  const relations = useStory(relationsOf)
    .filter((r) => r.from === nodeId || r.to === nodeId)
    .map((relation) => ({ relation, outgoing: relation.from === nodeId, other: relation.from === nodeId ? relation.to : relation.from }))
    // En la papelera se ocultan; al restaurar la ficha, vuelven.
    .filter(({ other }) => other in index.nodes && !isInTrash(index, other));
  const targets = sheetIds(index).filter((id) => id !== nodeId && !relations.some((r) => r.other === id));
  const save = (relation: Relation) => void story.getState().saveRelation(relation);

  return (
    <FormCard title="Relaciones">
      {relations.length === 0 && <p className="text-xs text-ink-muted">Sin relaciones.</p>}
      <ul className="divide-y divide-line">
        {relations.map(({ relation, outgoing, other }) => {
          const name = titleOf(index, other);
          const theirs = outgoing ? relation.inverse : relation.label;
          return (
            <li key={relation.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <CommitInput
                  label={`Relación con ${name}`}
                  hiddenLabel
                  placeholder="Qué es para esta ficha (p. ej. aprende de)"
                  value={outgoing ? relation.label : relation.inverse}
                  onCommit={(text) => save({ ...relation, [outgoing ? "label" : "inverse"]: text })}
                />
                <button type="button" className="btn btn-ghost btn-sm max-w-full" onClick={() => openSheet(other)}>
                  <NodeIcon node={index.nodes[other]!} /> <span className="truncate">{name}</span>
                </button>
                <button
                  type="button"
                  aria-label={`Quitar relación con ${name}`}
                  onClick={() => void story.getState().deleteRelation(relation.id)}
                  className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-danger-ink"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>
              <CommitInput
                label={`Tensión con ${name}`}
                placeholder="Qué hay sin resolver entre los dos"
                value={relation.tension}
                onCommit={(tension) => save({ ...relation, tension })}
              />
              {theirs && (
                <p className="text-xs text-ink-muted">
                  Desde {name}: «{theirs}»
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <select
        aria-label="Añadir relación"
        value=""
        disabled={targets.length === 0}
        onChange={(e) => e.target.value && save({ id: "", from: nodeId, to: e.target.value, label: "", inverse: "", tension: "" })}
        className="field h-8 min-h-0 bg-surface-0 text-xs"
      >
        <option value="">Añadir relación con…</option>
        {targets.map((id) => (
          <option key={id} value={id}>
            {titleOf(index, id)}
          </option>
        ))}
      </select>
    </FormCard>
  );
}
