import { Camera, Check, PanelRightClose, Zap } from "lucide-react";
import { useId, type ReactNode } from "react";

import type { PlotCell, PlotLine, TaxonomyItem } from "../../types/backend";
import { NodeIcon } from "../binder/components/NodeIcon";
import { useBinder, useBinderStoreApi } from "../binder/binderStore";
import { IconButton } from "../editor/components/IconButton";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { SnapshotPanel } from "../snapshots/components/SnapshotPanel";
import { formatNumber, percent } from "../stats/statsModel";
import { beatPath, beatsForNode, beatTone, roman } from "../story/escaletaModel";
import { isActive, roleInfo } from "../story/plotGridModel";
import { CHARACTER_ROLES, labelOf } from "../story/storyModel";
import { escaletaOf, plotCellsOf, plotLinesOf, useStory, useStoryStoreApi } from "../story/storyStore";
import { InlineSynopsis, TargetInput, TaxonomyChip } from "../views/components/fields";
import { useInspectorTab, type InspectorTab } from "./inspectorTab";

const NO_ITEMS: readonly TaxonomyItem[] = [];

const TABS: { id: InspectorTab; label: string }[] = [
  { id: "metadata", label: "Metadatos" },
  { id: "synopsis", label: "Sinopsis" },
  { id: "plots", label: "Tramas" },
  { id: "cast", label: "Personajes" },
  { id: "snapshots", label: "Instantáneas" },
];

/** Inspector del documento del panel activo (lámina 3): secciones separadas por una línea fina. */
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
    <aside
      aria-label="Inspector"
      data-side="right"
      className="side-panel flex h-full w-[292px] flex-col border-l border-line bg-surface-1"
    >
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-line pr-1.5 pl-4">
        <h2 className="text-[13px] font-semibold">Inspector</h2>
        <IconButton label="Cerrar inspector" onClick={() => ui.getState().setInspectorOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      <div
        role="tablist"
        aria-label="Secciones del inspector"
        className="flex h-9 shrink-0 items-stretch justify-between gap-2 border-b border-line px-4"
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`${tabsId}-${t.id}`}
            title={t.label}
            aria-label={t.label}
            aria-selected={tab === t.id}
            aria-controls={`${tabsId}-${t.id}-panel`}
            onClick={() => setTab(t.id)}
            className="utab"
          >
            {t.id === "snapshots" ? <Camera className="size-4" aria-hidden /> : t.label}
          </button>
        ))}
      </div>
      {node && nodeId ? (
        <div
          role="tabpanel"
          id={`${tabsId}-${tab}-panel`}
          aria-labelledby={`${tabsId}-${tab}`}
          className="min-h-0 flex-1 divide-y divide-line overflow-y-auto px-4 *:py-3.5"
        >
          {tab === "metadata" && (
            <>
              <div className="space-y-3">
                <TaxonomySelect label="Estado" items={statuses} value={node.statusId} onChange={(statusId) => update({ statusId })} tinted />
                <TaxonomySelect label="Etiqueta" items={labels} value={node.labelId} onChange={(labelId) => update({ labelId })} />
              </div>
              <Section title="Objetivo">
                <p className="flex items-center gap-1 text-[13px] tabular-nums">
                  <span>{formatNumber(total)} /</span>
                  <TargetInput
                    label="Objetivo de palabras"
                    value={node.targetWords}
                    placeholder="fijar…"
                    className="h-6 max-w-16 border border-line bg-surface-0 text-left"
                    onCommit={(targetWords) => update({ targetWords })}
                  />
                  <span>palabras{node.targetWords ? ` (${percent(total / node.targetWords)})` : ""}</span>
                </p>
                {node.targetWords ? (
                  <span
                    role="progressbar"
                    aria-label="Progreso del documento"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.round((total / node.targetWords) * 100))}
                    className="block h-1.5 overflow-hidden rounded-full bg-surface-3"
                  >
                    <span
                      className="progress-gradient block h-full rounded-full"
                      style={{ width: `${Math.min(100, (total / node.targetWords) * 100)}%` }}
                    />
                  </span>
                ) : null}
              </Section>
              <Synopsis nodeId={nodeId} />
              <ScenePlots nodeId={nodeId} />
              <SceneCast nodeId={nodeId} />
              <SceneBeats nodeId={nodeId} />
              <Keywords
                all={keywords}
                selected={node.keywordIds}
                onAdd={(id) => update({ addKeywordIds: [id] })}
                onRemove={(id) => update({ removeKeywordIds: [id] })}
              />
            </>
          )}

          {tab === "synopsis" && (
            <>
              <Synopsis nodeId={nodeId} tall />
              <SceneBeats nodeId={nodeId} />
            </>
          )}
          {tab === "plots" && <ScenePlots nodeId={nodeId} detailed />}
          {tab === "cast" && <SceneCast nodeId={nodeId} detailed />}
          {tab === "snapshots" && <SnapshotPanel nodeId={nodeId} currentWords={words} />}
        </div>
      ) : (
        <p className="m-4 rounded-lg border border-dashed border-line-strong p-5 text-center text-[13px] text-ink-muted">
          Abre un documento para ver sus metadatos e instantáneas.
        </p>
      )}
    </aside>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="space-y-1.5">
      <h3 className="section-label">{title}</h3>
      {children}
    </section>
  );
}

function Synopsis({ nodeId, tall = false }: { nodeId: string; tall?: boolean }) {
  return (
    <Section title="Sinopsis">
      <InlineSynopsis
        nodeId={nodeId}
        placeholder="¿Qué pasa en esta escena?"
        className={`field-sizing-content -mx-1.5 !w-[calc(100%+0.75rem)] px-1.5 py-0.5 text-[13px] leading-[1.45] hover:bg-surface-2/60 ${tall ? "min-h-48" : "min-h-12"}`}
      />
    </Section>
  );
}

const Dot = ({ color }: { color: string }) => (
  <span aria-hidden className="mt-[5px] size-2 shrink-0 rounded-full" style={{ background: color }} />
);
const ITEM = "flex w-full cursor-pointer items-start gap-2 rounded-md py-0.5 text-left text-[13px] hover:underline decoration-line-strong underline-offset-2";

/** Tramas que pasan por esta escena (celdas del Plot Grid); `detailed` añade su papel y resumen. */
function ScenePlots({ nodeId, detailed = false }: { nodeId: string; detailed?: boolean }) {
  const story = useStoryStoreApi();
  const lines = useStory(plotLinesOf);
  const cells = useStory(plotCellsOf);
  const here = lines
    .map((line) => ({ line, cell: cells.find((c) => c.lineId === line.id && c.nodeId === nodeId) }))
    .filter((x): x is { line: PlotLine; cell: PlotCell } => isActive(x.cell));
  if (here.length === 0 && lines.length === 0 && !detailed) return null;
  return (
    <Section title="Tramas relacionadas">
      {here.length === 0 ? (
        <button
          type="button"
          onClick={() => story.getState().setSection("plotgrid")}
          className="w-full cursor-pointer rounded-lg border border-dashed border-line-strong px-3 py-2 text-left text-xs text-ink-muted hover:border-accent hover:text-accent-strong"
        >
          Ninguna trama pasa por aquí. Asígnalas en el Plot Grid.
        </button>
      ) : (
        <ul className={detailed ? "space-y-2.5" : "space-y-0.5"}>
          {here.map(({ line, cell }) => (
            <li key={line.id}>
              <button
                type="button"
                title={cell.summary || "Ver en el Plot Grid"}
                onClick={() => story.getState().setSection("plotgrid")}
                className={ITEM}
              >
                <Dot color={line.color ?? "var(--color-accent)"} />
                <span className="min-w-0 flex-1">{line.title}</span>
                {detailed && <span className={`chip h-5 shrink-0 border px-1.5 text-[11px] ${roleInfo(cell.role).pill}`}>{roleInfo(cell.role).label}</span>}
              </button>
              {detailed && cell.summary && <p className="pl-4 text-xs leading-relaxed text-ink-muted">{cell.summary}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function TaxonomySelect({
  label,
  items,
  value,
  onChange,
  tinted = false,
}: {
  label: string;
  items: readonly TaxonomyItem[];
  value: string | null;
  onChange(id: string | null): void;
  /** Como la pastilla de estado de la lámina: el color del elemento tiñe el fondo. */
  tinted?: boolean;
}) {
  const id = useId();
  const color = items.find((i) => i.id === value)?.color ?? "var(--color-line-strong)";
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <span
        className="inline-flex max-w-full items-center gap-1.5 rounded-[5px] pl-2"
        style={{ background: tinted && value ? `color-mix(in srgb, ${color} 30%, var(--color-surface-1))` : "var(--color-surface-2)" }}
      >
        {!tinted && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />}
        <select
          id={id}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value || null)}
          className="h-6 max-w-full min-w-0 cursor-pointer rounded-[5px] bg-transparent pr-1 text-xs font-medium outline-offset-2"
        >
          <option value="">{tinted ? "Sin estado" : "Sin etiqueta"}</option>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </span>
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
        className="h-7 w-full cursor-pointer rounded-md border border-dashed border-line-strong bg-transparent px-2 text-xs text-ink-muted outline-none focus:border-accent disabled:opacity-50"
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

/** Beats de la escaleta que desarrolla esta escena; los giros y escaladas van con un rayo. */
function SceneBeats({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const escaleta = useStory(escaletaOf);
  const beats = escaleta ? beatsForNode(escaleta, nodeId) : [];
  if (!escaleta || beats.length === 0) return null;
  return (
    <Section title="Beats / Notas">
      <ul className="space-y-0.5">
        {beats.map((beat) => {
          const path = beatPath(escaleta, beat.id);
          const tone = beatTone(beat.tag);
          const tense = tone === "twist" || tone === "escalation";
          return (
            <li key={beat.id}>
              <button
                type="button"
                onClick={() => story.getState().revealBeat(beat.id)}
                title={path ? `Ver en la escaleta: Acto ${roman(path.act)} · ${path.sequence.title}` : "Ver en la escaleta"}
                className={ITEM}
              >
                {tense ? (
                  <Zap className="mt-[3px] size-3.5 shrink-0 fill-warn text-warn" aria-hidden />
                ) : (
                  <Check className="mt-[3px] size-3.5 shrink-0 text-accent" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  {beat.tag && <span className="text-ink-muted">{beat.tag}: </span>}
                  {beat.title || "Beat sin título"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** Personajes cuya ficha enlaza esta escena (Personajes › Escenas). */
function SceneCast({ nodeId, detailed = false }: { nodeId: string; detailed?: boolean }) {
  const story = useStoryStoreApi();
  const characters = useStory((s) => s.story?.characters);
  const index = useBinder((s) => s.index);
  const cast = (characters ?? []).filter((c) => c.sceneIds.includes(nodeId) && index.nodes[c.nodeId]);
  if (cast.length === 0 && !detailed) return null;
  return (
    <Section title="Personajes en escena">
      {cast.length === 0 && (
        <p className="text-xs text-ink-muted">Nadie todavía. Enlaza la escena desde la ficha de cada personaje.</p>
      )}
      <ul className="space-y-1">
        {cast.map((c) => (
          <li key={c.nodeId}>
            <button
              type="button"
              onClick={() => {
                story.getState().selectCharacter(c.nodeId);
                story.getState().setSection("characters");
              }}
              className={ITEM}
            >
              <NodeIcon node={index.nodes[c.nodeId]!} />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{index.nodes[c.nodeId]!.title}</span>
                <span className="block text-ink-muted">{labelOf(CHARACTER_ROLES, c.role)}</span>
                {detailed && index.nodes[c.nodeId]!.synopsis && (
                  <span className="block text-xs text-ink-muted">{index.nodes[c.nodeId]!.synopsis}</span>
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}
