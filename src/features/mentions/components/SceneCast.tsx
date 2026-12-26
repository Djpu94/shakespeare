import { useState } from "react";

import type { Mention } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { useEditorServices } from "../../editor/editorContext";
import { useEditorStoreApi, useEditorUi } from "../../editor/editorStore";
import { titleOf } from "../../story/storyModel";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { castOf, quoted } from "../mentionModel";
import { usePresences } from "../usePresences";

/** Quién y qué sale en el documento abierto. */
export function SceneCast({ nodeId, detailed = false }: { nodeId: string; detailed?: boolean }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const cast = castOf(usePresences(), index, nodeId);
  if (cast.length === 0 && !detailed) return null;
  return (
    <section aria-label="En esta escena" className="space-y-1.5">
      <h3 className="section-label">En esta escena</h3>
      {cast.length === 0 && (
        <p className="text-xs text-ink-muted">Nadie todavía. Escribe @ para un personaje o # para algo del mundo.</p>
      )}
      <ul className="space-y-1">
        {cast.map((p) => (
          <li key={p.sheetId}>
            <button
              type="button"
              title="Vista rápida"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                story.getState().openPeek({ nodeId: p.sheetId, x: box.left - 344, y: box.top });
              }}
              className="flex w-full items-start gap-2 rounded-md px-1 py-0.5 text-left text-[13px] hover:bg-surface-2/70"
            >
              <NodeIcon node={index.nodes[p.sheetId]!} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{titleOf(index, p.sheetId)}</span>
                <span className="block text-ink-muted">{p.reasons.join(" · ")}</span>
                {detailed && index.nodes[p.sheetId]!.synopsis && (
                  <span className="block text-xs text-ink-muted">{index.nodes[p.sheetId]!.synopsis}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const NONE: readonly string[] = [];

/** Nombres escritos a mano que coinciden con una ficha: se enlazan o se ignoran. */
export function DetectedNames({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const ui = useEditorStoreApi();
  const { registry } = useEditorServices();
  const index = useBinder((s) => s.index);
  const doc = useStory((s) => s.mentions.find((d) => d.nodeId === nodeId));
  // En el tablero o el esquema no hay texto abierto que enlazar.
  const editable = useEditorUi((s) => !["corkboard", "outliner"].includes(s.groups[s.activePane]?.mode ?? ""));
  // Recién enlazados: hasta que se guarde el texto, el recuento es el anterior.
  const [linked, setLinked] = useState<readonly Mention[]>([]);

  const ignored = doc?.ignored ?? NONE;
  const detected = (doc?.mentions ?? []).filter((m) => m.detected > 0 && m.targetId in index.nodes);
  const pending = detected.filter((m) => !ignored.includes(m.targetId) && !linked.includes(m));
  const hidden = detected.filter((m) => ignored.includes(m.targetId));
  if (pending.length === 0 && hidden.length === 0) return null;

  const link = (m: Mention) => {
    ui.getState().requestLinks({ nodeId, targetId: m.targetId, texts: m.detectedAs });
    setLinked([...linked, m]);
    void registry.flushNode(nodeId);
  };
  return (
    <section aria-label="Detectado en el texto" className="space-y-1.5">
      <h3 className="section-label">Detectado en el texto</h3>
      <ul className="space-y-2">
        {pending.map((m) => {
          const title = titleOf(index, m.targetId);
          return (
            <li key={m.targetId} className="space-y-1 text-[13px]">
              <span className="flex items-start gap-2">
                <NodeIcon node={index.nodes[m.targetId]!} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {m.detectedAs.every((t) => t === title) ? `¿Es ${title}?` : `¿${quoted(m.detectedAs)} es ${title}?`}
                </span>
              </span>
              <span className="flex gap-1.5 pl-6">
                <button type="button" className="btn btn-sm" aria-label={`Enlazar ${title}`} disabled={!editable} onClick={() => link(m)}>
                  Enlazar{m.detected > 1 && ` (${m.detected})`}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Ignorar ${title}`}
                  onClick={() => void story.getState().ignoreMention(nodeId, m.targetId, true)}
                >
                  Ignorar
                </button>
              </span>
            </li>
          );
        })}
      </ul>
      {hidden.length > 0 && (
        <button
          type="button"
          title={hidden.map((m) => titleOf(index, m.targetId)).join(", ")}
          className="text-xs text-ink-muted underline-offset-2 hover:underline"
          onClick={() => {
            for (const m of hidden) void story.getState().ignoreMention(nodeId, m.targetId, false);
          }}
        >
          {`Volver a proponer (${hidden.length})`}
        </button>
      )}
    </section>
  );
}
