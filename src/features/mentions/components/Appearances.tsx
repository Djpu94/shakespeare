import { useBinder } from "../../binder/binderStore";
import { useOpenDocument } from "../../story/components/storyFields";
import { titleOf } from "../../story/storyModel";
import { useStory } from "../../story/storyStore";
import { appearancesOf, quoted, unlinkedScenesOf } from "../mentionModel";
import { usePresences } from "../usePresences";

const LINK = "text-left font-medium underline-offset-2 hover:underline";

/** Escenas en las que aparece la ficha, por qué y cómo se la nombra en cada una. */
export function Appearances({ sheetId }: { sheetId: string }) {
  const index = useBinder((s) => s.index);
  const mentions = useStory((s) => s.mentions);
  const openDocument = useOpenDocument();
  const list = appearancesOf(usePresences(), index, sheetId);
  const unlinked = unlinkedScenesOf(mentions, index, sheetId);
  return (
    <div className="space-y-2 text-[13px]">
      <h4 className="section-label">Aparece en</h4>
      {list.length === 0 && (
        <p className="text-xs text-ink-muted">Ninguna escena todavía. Escribe @ (o # para el mundo) en el texto y elige la ficha.</p>
      )}
      <ul className="max-h-72 space-y-1.5 overflow-y-auto">
        {list.map((p) => (
          <li key={p.nodeId}>
            <button type="button" className={LINK} onClick={() => openDocument(p.nodeId)}>
              {titleOf(index, p.nodeId)}
            </button>
            <span className="block text-xs text-ink-muted">{p.reasons.join(" · ")}</span>
            {p.texts.length > 0 && <span className="block text-xs text-ink-muted">Como {quoted(p.texts)}</span>}
          </li>
        ))}
      </ul>
      {unlinked.length > 0 && (
        <p className="text-xs text-ink-muted">
          Sin enlazar en:{" "}
          {unlinked.map((id, i) => (
            <span key={id}>
              {i > 0 && ", "}
              <button type="button" className={LINK} onClick={() => openDocument(id)}>
                {titleOf(index, id)}
              </button>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

export function AppearanceChip({ sheetId }: { sheetId: string }) {
  const index = useBinder((s) => s.index);
  const count = appearancesOf(usePresences(), index, sheetId).length;
  return count > 0 ? <span className="chip">{`Aparece en ${count} ${count === 1 ? "escena" : "escenas"}`}</span> : null;
}
