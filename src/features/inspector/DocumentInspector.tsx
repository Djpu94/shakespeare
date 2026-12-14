import { ListOrdered, PanelRightClose, UserRound } from "lucide-react";
import { useId, type ReactNode } from "react";

import type { TaxonomyItem } from "../../types/backend";
import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { NodeIcon } from "../binder/components/NodeIcon";
import { IconButton } from "../editor/components/IconButton";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { ProgressRing } from "../shell/ProgressRing";
import { SnapshotPanel } from "../snapshots/components/SnapshotPanel";
import { formatNumber } from "../stats/statsModel";
import { BeatTag } from "../story/components/BeatTag";
import { beatPath, beatsForNode, roman } from "../story/escaletaModel";
import { escaletaOf, useStory, useStoryStoreApi } from "../story/storyStore";
import { InlineSynopsis, TargetInput, TaxonomyChip } from "../views/components/fields";

const NO_ITEMS: readonly TaxonomyItem[] = [];

/** Inspector del documento del panel activo: metadatos, objetivo, reparto e instantáneas. */
export function DocumentInspector() {
  const ui = useEditorStoreApi();
  const nodeId = useEditorUi((s) => s.panes[s.activePane] ?? null);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const words = useBinder((s) => (nodeId ? s.snapshot?.wordCounts[nodeId] : undefined));
  const total = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const labels = useBinder((s) => s.snapshot?.taxonomy.labels ?? NO_ITEMS);
  const statuses = useBinder((s) => s.snapshot?.taxonomy.statuses ?? NO_ITEMS);
  const keywords = useBinder((s) => s.snapshot?.taxonomy.keywords ?? NO_ITEMS);
  const binder = useBinderStoreApi();

  const update = (patch: Parameters<ReturnType<typeof binder.getState>["updateNodeMetadata"]>[1]) => {
    if (nodeId) void binder.getState().updateNodeMetadata([nodeId], patch);
  };

  return (
    <aside aria-label="Inspector" className="flex h-full w-80 shrink-0 flex-col border-l border-line bg-surface-1">
      <header className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-3">
        <span className="section-label flex-1">Inspector</span>
        <IconButton label="Cerrar inspector" onClick={() => ui.getState().setInspectorOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      {node && nodeId ? (
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          <div className="px-1">
            <p className="flex items-center gap-2 text-sm font-semibold">
              <NodeIcon node={node} />
              <span className="truncate">{node.title}</span>
            </p>
            {words !== undefined && (
              <p className="mt-0.5 text-xs text-ink-muted">{formatNumber(words)} palabras en el borrador</p>
            )}
          </div>

          <Card>
            <div className="grid grid-cols-2 gap-2">
              <TaxonomySelect
                label="Etiqueta"
                items={labels}
                value={node.labelId}
                onChange={(labelId) => update({ labelId })}
              />
              <TaxonomySelect
                label="Estado"
                items={statuses}
                value={node.statusId}
                onChange={(statusId) => update({ statusId })}
              />
            </div>
            <Keywords
              all={keywords}
              selected={node.keywordIds}
              onAdd={(id) => update({ addKeywordIds: [id] })}
              onRemove={(id) => update({ removeKeywordIds: [id] })}
            />
          </Card>

          <Card title="Sinopsis">
            <InlineSynopsis nodeId={nodeId} className="min-h-16 text-xs leading-relaxed text-ink-muted" />
          </Card>

          <Card title="Objetivo de palabras">
            <div className="flex items-center gap-4">
              <ProgressRing
                ratio={node.targetWords ? total / node.targetWords : 0}
                label="Progreso del documento"
                size={64}
                stroke={5}
              >
                {node.targetWords ? undefined : "—"}
              </ProgressRing>
              <div className="min-w-0 flex-1 space-y-1 text-xs">
                <p className="tabular-nums">
                  <span className="font-semibold text-ink">{formatNumber(total)}</span>
                  {node.targetWords ? (
                    <span className="text-ink-muted"> / {formatNumber(node.targetWords)}</span>
                  ) : null}
                </p>
                {node.targetWords ? (
                  <p className="text-ink-muted tabular-nums">
                    {total >= node.targetWords
                      ? "Objetivo cumplido"
                      : `Restan: ${formatNumber(node.targetWords - total)}`}
                  </p>
                ) : null}
                <div className="flex items-center gap-1 rounded-md border border-line bg-surface-0 px-1">
                  <TargetInput
                    label="Objetivo de palabras"
                    value={node.targetWords}
                    placeholder="Fijar objetivo"
                    className="w-full text-left"
                    onCommit={(targetWords) => update({ targetWords })}
                  />
                </div>
              </div>
            </div>
          </Card>

          <SceneBeats nodeId={nodeId} />
          <SceneCast nodeId={nodeId} />

          <Card>
            <SnapshotPanel nodeId={nodeId} currentWords={words} />
          </Card>
        </div>
      ) : (
        <p className="m-4 rounded-card border border-dashed border-line p-6 text-center text-sm text-ink-muted">
          Abre un documento para ver sus metadatos e instantáneas.
        </p>
      )}
    </aside>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-2.5 rounded-card border border-line bg-surface-2/40 p-3">
      {title && <h3 className="section-label">{title}</h3>}
      {children}
    </section>
  );
}

function TaxonomySelect({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly TaxonomyItem[];
  value: string | null;
  onChange(id: string | null): void;
}) {
  const id = useId();
  const current = items.find((i) => i.id === value);
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute left-2 top-1/2 size-2 -translate-y-1/2 rounded-full"
          style={{ background: current?.color ?? "var(--color-surface-3)" }}
        />
        <select
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          className="w-full truncate rounded-md border border-line bg-surface-0 py-1 pl-6 pr-1 text-xs outline-none focus:border-accent/70"
        >
          <option value="">Ninguno</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

function Keywords({
  all,
  selected,
  onAdd,
  onRemove,
}: {
  all: readonly TaxonomyItem[];
  selected: readonly string[];
  onAdd(id: string): void;
  onRemove(id: string): void;
}) {
  const id = useId();
  const chosen = all.filter((k) => selected.includes(k.id));
  const available = all.filter((k) => !selected.includes(k.id));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="section-label block">
        Palabras clave
      </label>
      {chosen.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {chosen.map((k) => (
            <TaxonomyChip key={k.id} item={k} onRemove={() => onRemove(k.id)} />
          ))}
        </div>
      )}
      <select
        id={id}
        value=""
        disabled={available.length === 0}
        onChange={(e) => e.target.value && onAdd(e.target.value)}
        className="w-full rounded-md border border-dashed border-line bg-transparent px-2 py-1 text-xs text-ink-muted outline-none focus:border-accent/70 disabled:opacity-50"
      >
        <option value="">{all.length === 0 ? "El proyecto no tiene palabras clave" : "+ Añadir palabra clave…"}</option>
        {available.map((k) => (
          <option key={k.id} value={k.id}>
            {k.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Beats de la escaleta que desarrolla esta escena, con salto al beat. */
function SceneBeats({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const escaleta = useStory(escaletaOf);
  if (!escaleta) return null;
  const beats = beatsForNode(escaleta, nodeId);
  if (beats.length === 0) return null;
  return (
    <Card title="Escaleta">
      <ul className="space-y-1">
        {beats.map((beat) => {
          const path = beatPath(escaleta, beat.id);
          return (
            <li key={beat.id}>
              <button
                type="button"
                onClick={() => story.getState().revealBeat(beat.id)}
                title="Ver el beat en la escaleta"
                className="flex w-full items-start gap-2 rounded-md border border-line bg-surface-2 px-2 py-1.5 text-left text-xs hover:border-accent/50"
              >
                <ListOrdered className="mt-0.5 size-3.5 shrink-0 text-accent" aria-hidden />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block truncate font-medium text-ink">{beat.title || "Beat sin título"}</span>
                  {path && (
                    <span className="block truncate text-[11px] text-ink-muted">
                      Acto {roman(path.act)} · {path.sequence.title}
                    </span>
                  )}
                </span>
                <BeatTag tag={beat.tag} />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

/** Personajes cuya ficha enlaza esta escena (Personajes › Escenas). */
function SceneCast({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const characters = useStory((s) => s.story?.characters);
  const index = useBinder((s) => s.index);
  const cast = (characters ?? []).filter((c) => c.sceneIds.includes(nodeId) && index.nodes[c.nodeId]);
  if (cast.length === 0) return null;
  return (
    <Card title="Personajes en escena">
      <ul className="flex flex-wrap gap-1.5">
        {cast.map((c) => (
          <li key={c.nodeId}>
            <button
              type="button"
              onClick={() => {
                story.getState().selectCharacter(c.nodeId);
                story.getState().setSection("characters");
              }}
              className="flex items-center gap-1.5 rounded-full border border-line bg-surface-2 py-0.5 pl-1 pr-2 text-xs hover:border-accent/50 hover:text-accent"
            >
              <span
                aria-hidden
                className="grid size-5 place-items-center rounded-full bg-violet-400/15 text-violet-300"
              >
                <UserRound className="size-3" />
              </span>
              {index.nodes[c.nodeId]!.title}
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
