import { ListOrdered, PanelRightClose, UserRound } from "lucide-react";
import { useId, type ReactNode } from "react";
import { create } from "zustand";

import type { PlotCell, PlotLine, TaxonomyItem } from "../../types/backend";
import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { NodeIcon } from "../binder/components/NodeIcon";
import { IconButton } from "../editor/components/IconButton";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { ProgressRing } from "../shell/ProgressRing";
import { SnapshotPanel } from "../snapshots/components/SnapshotPanel";
import { formatNumber } from "../stats/statsModel";
import { BeatTag } from "../story/components/BeatTag";
import { beatPath, beatsForNode, roman } from "../story/escaletaModel";
import { isActive, roleInfo } from "../story/plotGridModel";
import { escaletaOf, plotCellsOf, plotLinesOf, useStory, useStoryStoreApi } from "../story/storyStore";
import { InlineSynopsis, TargetInput, TaxonomyChip } from "../views/components/fields";

const NO_ITEMS: readonly TaxonomyItem[] = [];

export type InspectorTab = "metadata" | "story" | "snapshots";

/** Pestaña del inspector: se conserva al cambiar de documento. */
export const useInspectorTab = create<{ tab: InspectorTab; setTab(tab: InspectorTab): void }>()((set) => ({
  tab: "metadata",
  setTab: (tab) => set({ tab }),
}));

const TABS: { id: InspectorTab; label: string }[] = [
  { id: "metadata", label: "Metadatos" },
  { id: "story", label: "Historia" },
  { id: "snapshots", label: "Snapshots" },
];

/** Inspector del documento del panel activo (tablero p00): metadatos, historia e instantáneas. */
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
  const tab = useInspectorTab((s) => s.tab);
  const setTab = useInspectorTab((s) => s.setTab);
  const tabsId = useId();

  const update = (patch: Parameters<ReturnType<typeof binder.getState>["updateNodeMetadata"]>[1]) => {
    if (nodeId) void binder.getState().updateNodeMetadata([nodeId], patch);
  };

  return (
    <aside aria-label="Inspector" className="flex h-full w-80 shrink-0 flex-col border-l border-line bg-panel">
      <header className="flex shrink-0 items-center gap-2 px-4 pt-4 pb-1">
        <div role="tablist" aria-label="Secciones del inspector" className="seg flex-1">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${tabsId}-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`${tabsId}-${t.id}-panel`}
              onClick={() => setTab(t.id)}
              className="seg-tab flex-1 px-2"
            >
              {t.label}
            </button>
          ))}
        </div>
        <IconButton label="Cerrar inspector" onClick={() => ui.getState().setInspectorOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      {node && nodeId ? (
        <div
          role="tabpanel"
          id={`${tabsId}-${tab}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 pt-3 pb-4"
        >
          <div>
            <p className="flex items-center gap-2 font-serif text-[17px] font-semibold">
              <NodeIcon node={node} />
              <span className="truncate">{node.title}</span>
            </p>
            {words !== undefined && (
              <p className="mt-0.5 text-xs text-ink-muted">{formatNumber(words)} palabras en el borrador</p>
            )}
          </div>

          {tab === "metadata" && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <TaxonomySelect label="Etiqueta" items={labels} value={node.labelId} onChange={(labelId) => update({ labelId })} />
                <TaxonomySelect label="Estado" items={statuses} value={node.statusId} onChange={(statusId) => update({ statusId })} />
              </div>
              <Keywords
                all={keywords}
                selected={node.keywordIds}
                onAdd={(id) => update({ addKeywordIds: [id] })}
                onRemove={(id) => update({ removeKeywordIds: [id] })}
              />

              <section aria-label="Objetivo de palabras" className="flex items-center gap-3.5 rounded-xl border border-line bg-surface-0 p-3">
                <ProgressRing
                  ratio={node.targetWords ? total / node.targetWords : 0}
                  label="Progreso del documento"
                  size={64}
                  stroke={7}
                >
                  {node.targetWords ? undefined : "—"}
                </ProgressRing>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-lg leading-tight font-bold tabular-nums">
                    {formatNumber(total)}
                    {node.targetWords ? <span className="font-semibold text-ink-muted"> / {formatNumber(node.targetWords)}</span> : null}
                  </p>
                  {node.targetWords ? (
                    <p className="text-[13px] text-ink-muted tabular-nums">
                      {total >= node.targetWords ? "Objetivo cumplido" : `Faltan ${formatNumber(node.targetWords - total)} palabras`}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted">
                    Objetivo
                    <TargetInput
                      label="Objetivo de palabras"
                      value={node.targetWords}
                      placeholder="fijar…"
                      className="h-6 flex-1 border border-line bg-panel text-left"
                      onCommit={(targetWords) => update({ targetWords })}
                    />
                  </div>
                </div>
              </section>

              <ScenePlots nodeId={nodeId} />
            </>
          )}

          {tab === "story" && (
            <>
              <Card title="Sinopsis">
                <InlineSynopsis
                  nodeId={nodeId}
                  placeholder="¿Qué pasa en esta escena?"
                  className="min-h-20 rounded-[10px] border border-dashed border-line-strong bg-surface-0 px-3 py-2 font-serif text-[15px] leading-normal text-ink-soft italic"
                />
              </Card>
              <SceneBeats nodeId={nodeId} />
              <SceneCast nodeId={nodeId} />
              <ScenePlots nodeId={nodeId} hideEmpty />
            </>
          )}

          {tab === "snapshots" && <SnapshotPanel nodeId={nodeId} currentWords={words} />}
        </div>
      ) : (
        <div className="m-4 flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong p-6 text-center">
          <span className="grid size-12 place-items-center rounded-2xl bg-surface-1 text-ink-muted">
            <PanelRightClose className="size-5" aria-hidden />
          </span>
          <p className="text-[13px] text-ink-muted">Abre un documento para ver sus metadatos e instantáneas.</p>
        </div>
      )}
    </aside>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5">
      {title && <h3 className="section-label">{title}</h3>}
      {children}
    </section>
  );
}

/** Tramas que pasan por esta escena, con su papel (celdas del Plot Grid). */
function ScenePlots({ nodeId, hideEmpty = false }: { nodeId: string; hideEmpty?: boolean }) {
  const story = useStoryStoreApi();
  const lines = useStory(plotLinesOf);
  const cells = useStory(plotCellsOf);
  const here = lines
    .map((line) => ({ line, cell: cells.find((c) => c.lineId === line.id && c.nodeId === nodeId) }))
    .filter((x): x is { line: PlotLine; cell: PlotCell } => isActive(x.cell));
  if (here.length === 0 && (hideEmpty || lines.length === 0)) return null;
  return (
    <Card title="Tramas en esta escena">
      {here.length === 0 ? (
        <button
          type="button"
          onClick={() => story.getState().setSection("plotgrid")}
          className="w-full rounded-[10px] border border-dashed border-line-strong px-3 py-2 text-left text-xs text-ink-muted hover:border-accent hover:text-accent-strong"
        >
          Ninguna trama pasa por aquí. Asígnalas en el Plot Grid.
        </button>
      ) : (
        <ul className="space-y-1.5">
          {here.map(({ line, cell }) => {
            const role = roleInfo(cell.role);
            return (
              <li key={line.id}>
                <button
                  type="button"
                  title={cell.summary || "Ver en el Plot Grid"}
                  onClick={() => story.getState().setSection("plotgrid")}
                  className="flex h-9 w-full items-center gap-2 rounded-lg border border-line bg-surface-0 px-2.5 text-left text-[13px] hover:border-line-strong"
                >
                  <span aria-hidden className="h-[18px] w-1 shrink-0 rounded-sm" style={{ background: line.color ?? "var(--color-accent)" }} />
                  <span className="min-w-0 flex-1 truncate">{line.title}</span>
                  <span className={`chip h-[22px] shrink-0 border ${role.pill}`}>{role.label}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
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
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-[9px] -translate-y-1/2 rounded-full"
          style={{ background: current?.color ?? "var(--color-line-strong)" }}
        />
        <select
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          className="field h-9 truncate pr-1 pl-7"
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
        <div className="flex flex-wrap gap-1.5">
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
        className="h-8 w-full rounded-full border border-dashed border-line-strong bg-transparent px-3 text-xs text-ink-muted outline-none focus:border-accent disabled:opacity-50"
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
                className="flex w-full items-start gap-2 rounded-lg border border-line bg-surface-0 px-2.5 py-2 text-left text-xs hover:border-line-strong"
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
              className="flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface-0 pr-2.5 pl-1 text-xs hover:border-line-strong hover:text-accent-strong"
            >
              <span
                aria-hidden
                className="grid size-5 place-items-center rounded-full bg-plum-soft text-plum-ink"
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
