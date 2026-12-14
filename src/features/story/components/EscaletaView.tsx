import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Eraser,
  FilePlus2,
  FileText,
  LayoutGrid,
  ListOrdered,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

import type {
  ActItem,
  BeatItem,
  EscaletaKind,
  EscaletaState,
  EscaletaTemplate,
  SequenceItem,
} from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { ProgressRing } from "../../shell/ProgressRing";
import { formatNumber, percent } from "../../stats/statsModel";
import { useStats } from "../../stats/statsStore";
import {
  actMetrics,
  actUpdate,
  allBeats,
  beatUpdate,
  ESCALETA_TEMPLATES,
  estimateFit,
  LINK_STATUS_LABEL,
  linkStatus,
  minutesOf,
  moveTarget,
  orphanCount,
  roman,
  sequenceUpdate,
  templateLabel,
  type ActMetrics,
} from "../escaletaModel";
import { characterIds, manuscriptScenes, titleOf, worldIds } from "../storyModel";
import { escaletaOf, useStory, useStoryStoreApi } from "../storyStore";
import { BeatTag } from "./BeatTag";
import { EmptyState, PrimaryButton, ViewHeader } from "./storyFields";

const HIGHLIGHT_MS = 2400;

/** Escaleta: actos › secuencias › beats, enlazados a escenas del manuscrito. */
export function EscaletaView() {
  const story = useStoryStoreApi();
  const escaleta = useStory(escaletaOf);
  const focus = useStory((s) => s.focus);
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const target = useStats((s) => s.stats?.targets.manuscriptWords ?? null);
  const [highlighted, setHighlighted] = useState<string | null>(null);

  // Salto desde el Plot Grid o el inspector: se lleva el beat a la vista y se resalta.
  useEffect(() => {
    if (focus?.kind !== "beat") return;
    setHighlighted(focus.id);
    const card = document.getElementById(`beat-${focus.id}`);
    card?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    const timer = setTimeout(() => setHighlighted(null), HIGHLIGHT_MS);
    return () => clearTimeout(timer);
  }, [focus]);

  if (!escaleta) return null;
  const beats = allBeats(escaleta);
  const metrics = actMetrics(escaleta, target, totals, index);
  const written = metrics.reduce((n, m) => n + m.writtenWords, 0);
  const estimated = metrics.reduce((n, m) => n + m.estimatedWords, 0);
  const developed = metrics.reduce((n, m) => n + m.developed, 0);
  const orphans = orphanCount(escaleta, index);

  const addAct = () => void story.getState().createEscaletaItem("act", null, `Acto ${escaleta.acts.length + 1}`);
  const goToBeat = (id: string) => {
    const card = document.getElementById(`beat-${id}`);
    card?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    card?.querySelector<HTMLInputElement>("input[data-beat-title]")?.focus({ preventScroll: true });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title="Escaleta"
        icon={ListOrdered}
        subtitle={`${templateLabel(escaleta.template)} · ${escaleta.acts.length} ${escaleta.acts.length === 1 ? "acto" : "actos"} · ${beats.length} beats`}
      >
        <PrimaryButton icon={Plus} onClick={addAct}>
          Nuevo acto
        </PrimaryButton>
      </ViewHeader>
      <div className="flex min-h-0 flex-1">
        <aside
          aria-label="Resumen de la escaleta"
          className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface-1"
        >
          <TemplatePicker escaleta={escaleta} />

          <section aria-label="Progreso de la escaleta" className="space-y-3 border-b border-line p-4">
            <h3 className="section-label">Resumen</h3>
            <Meter label="Beats desarrollados" value={developed} max={beats.length} />
            <dl className="grid grid-cols-3 gap-2 text-xs">
              <Stat label="Escritas" value={formatNumber(written)} />
              <Stat label="Estimadas" value={estimated ? formatNumber(estimated) : "—"} />
              <Stat label="Objetivo" value={target ? formatNumber(target) : "—"} />
            </dl>
            {estimated > 0 && (
              <p className="text-[11px] text-ink-muted">≈ {minutesOf(estimated)} min de lectura estimados</p>
            )}
          </section>

          {orphans > 0 && (
            <section
              role="status"
              aria-label="Referencias huérfanas"
              className="m-3 space-y-2 rounded-card border border-highlight/40 bg-highlight/10 p-3 text-xs"
            >
              <p className="flex items-start gap-2 text-ink">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-highlight" aria-hidden />
                <span>
                  {orphans} {orphans === 1 ? "referencia apunta" : "referencias apuntan"} a escenas o fichas borradas o
                  en la papelera.
                </span>
              </p>
              <button
                type="button"
                onClick={() => void story.getState().cleanEscaletaOrphans()}
                className="flex items-center gap-1 rounded-md border border-highlight/40 px-2 py-1 font-medium text-highlight hover:bg-highlight/15"
              >
                <Eraser className="size-3.5" aria-hidden /> Limpiar huérfanas
              </button>
            </section>
          )}

          <nav aria-label="Beats" className="min-h-0 flex-1 p-2">
            <h3 className="section-label px-2 pb-1.5 pt-2">Beats</h3>
            {beats.length === 0 ? (
              <p className="px-2 text-xs text-ink-muted">Aplica una plantilla o añade secuencias y beats.</p>
            ) : (
              <ol className="space-y-0.5">
                {beats.map((beat, i) => {
                  const done = beat.linkedNodeIds.some((id) => linkStatus(index, id) === "ok");
                  return (
                    <li key={beat.id}>
                      <button
                        type="button"
                        onClick={() => goToBeat(beat.id)}
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
                      >
                        <span
                          aria-hidden
                          className={`size-1.5 shrink-0 rounded-full ${done ? "bg-accent" : "bg-surface-3"}`}
                        />
                        <span className="w-4 shrink-0 text-right tabular-nums">{i + 1}</span>
                        <span className="min-w-0 flex-1 truncate">{beat.title || "Sin título"}</span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </nav>
        </aside>

        <div className="dot-grid min-w-0 flex-1 overflow-y-auto">
          {escaleta.acts.length === 0 ? (
            <EmptyState>La escaleta está vacía. Elige una plantilla a la izquierda o crea un acto.</EmptyState>
          ) : (
            <div className="mx-auto max-w-5xl space-y-6 p-6">
              {escaleta.acts.map((act, i) => (
                <ActCard
                  key={act.id}
                  escaleta={escaleta}
                  act={act}
                  number={i + 1}
                  metrics={metrics[i]!}
                  highlighted={highlighted}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TemplatePicker({ escaleta }: { escaleta: EscaletaState }) {
  const story = useStoryStoreApi();
  const [template, setTemplate] = useState<EscaletaTemplate>(escaleta.template);
  const id = useId();
  const hint = ESCALETA_TEMPLATES.find((t) => t.value === template)?.hint;

  const apply = () => {
    const hasContent = allBeats(escaleta).length > 0 || escaleta.acts.some((a) => a.sequences.length > 0);
    if (
      hasContent &&
      !window.confirm(
        `¿Sustituir la escaleta actual por la plantilla «${templateLabel(template)}»? Los beats actuales y sus vínculos se perderán (las escenas del binder no se tocan).`,
      )
    ) {
      return;
    }
    void story.getState().applyEscaletaTemplate(template);
  };

  return (
    <section className="space-y-2 border-b border-line p-4">
      <label htmlFor={id} className="section-label block">
        Plantilla
      </label>
      <div className="flex gap-1.5">
        <select
          id={id}
          value={template}
          onChange={(e) => setTemplate(e.target.value as EscaletaTemplate)}
          className="min-w-0 flex-1 rounded-md border border-line bg-surface-0 px-2 py-1.5 text-sm outline-none focus:border-accent/70"
        >
          {ESCALETA_TEMPLATES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={apply}
          className="rounded-md border border-line px-2 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Aplicar
        </button>
      </div>
      {hint && <p className="text-[11px] text-ink-muted">{hint}</p>}
    </section>
  );
}

/** Subir/bajar/eliminar de un elemento (cruza al contenedor vecino en los bordes). */
function ItemActions({
  escaleta,
  kind,
  id,
  name,
  confirmDelete,
}: {
  escaleta: EscaletaState;
  kind: EscaletaKind;
  id: string;
  name: string;
  confirmDelete?: string;
}) {
  const story = useStoryStoreApi();
  const up = moveTarget(escaleta, kind, id, -1);
  const down = moveTarget(escaleta, kind, id, 1);
  const move = (target: typeof up) =>
    target && void story.getState().moveEscaletaItem(kind, id, target.parentId, target.position);
  return (
    <div className="flex shrink-0">
      <IconAction label={`Subir ${name}`} disabled={!up} onClick={() => move(up)}>
        <ArrowUp className="size-3.5" />
      </IconAction>
      <IconAction label={`Bajar ${name}`} disabled={!down} onClick={() => move(down)}>
        <ArrowDown className="size-3.5" />
      </IconAction>
      <IconAction
        label={`Eliminar ${name}`}
        danger
        onClick={() => {
          if (!confirmDelete || window.confirm(confirmDelete)) void story.getState().deleteEscaletaItem(kind, id);
        }}
      >
        <Trash2 className="size-3.5" />
      </IconAction>
    </div>
  );
}

function ActCard({
  escaleta,
  act,
  number,
  metrics,
  highlighted,
}: {
  escaleta: EscaletaState;
  act: ActItem;
  number: number;
  metrics: ActMetrics;
  highlighted: string | null;
}) {
  const story = useStoryStoreApi();
  const shareId = useId();
  const name = `Acto ${roman(number)}`;
  const set = (patch: Partial<ActItem>) => story.getState().updateEscaletaItem(actUpdate({ ...act, ...patch }));
  const fit = estimateFit(metrics.estimatedWords, metrics.targetWords);
  const ratio = metrics.beats > 0 ? metrics.developed / metrics.beats : 0;

  return (
    <section aria-label={name} className="rounded-card border border-line bg-surface-1 shadow-lg shadow-black/20">
      <header className="flex items-center gap-4 border-b border-line p-4">
        <ProgressRing ratio={ratio} label={`Progreso del ${name.toLowerCase()}`} size={52} />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-baseline gap-1.5">
            <span className="shrink-0 text-xs font-bold uppercase tracking-wider text-accent">{name}:</span>
            <InlineInput
              label={`Título del ${name.toLowerCase()}`}
              value={act.title}
              onChange={(title) => set({ title })}
              className="text-base font-semibold"
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
            <span className="flex items-center gap-1">
              <label htmlFor={shareId}>Peso</label>
              <input
                id={shareId}
                type="number"
                min={0}
                max={100}
                value={act.targetSharePercent ?? ""}
                placeholder={String(Math.round(metrics.share))}
                onChange={(e) => set({ targetSharePercent: parseCount(e.target.value, 100) })}
                className="w-12 rounded border border-line bg-surface-0 px-1 py-px text-right tabular-nums text-ink outline-none focus:border-accent/70"
              />
              %
            </span>
            <span>
              {percent(metrics.range[0] / 100)} – {percent(metrics.range[1] / 100)} de la novela
            </span>
          </div>
        </div>
        <ItemActions
          escaleta={escaleta}
          kind="act"
          id={act.id}
          name={name.toLowerCase()}
          confirmDelete={
            metrics.beats > 0 ? `¿Eliminar el ${name.toLowerCase()} y sus ${metrics.beats} beats?` : undefined
          }
        />
      </header>
      <ActWordsBar metrics={metrics} fit={fit} name={name} />
      <div className="space-y-5 p-4">
        <InlineArea
          label={`Descripción del ${name.toLowerCase()}`}
          value={act.description}
          placeholder="De qué trata este acto…"
          onChange={(description) => set({ description })}
        />
        {act.sequences.length === 0 && <p className="text-xs italic text-ink-muted">Sin secuencias todavía.</p>}
        {act.sequences.map((sequence) => (
          <SequenceBlock key={sequence.id} escaleta={escaleta} sequence={sequence} highlighted={highlighted} />
        ))}
        <button
          type="button"
          onClick={() =>
            void story.getState().createEscaletaItem("sequence", act.id, `Secuencia ${act.sequences.length + 1}`)
          }
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <Plus className="size-3.5" aria-hidden /> Añadir secuencia
        </button>
      </div>
    </section>
  );
}

const FIT_TEXT = {
  none: "",
  under: "por debajo del objetivo",
  ok: "en línea con el objetivo",
  over: "por encima del objetivo",
} as const;

const FIT_CLASS = {
  none: "bg-accent/60",
  under: "bg-highlight",
  ok: "bg-emerald-400",
  over: "bg-rose-400",
} as const;

/** Palabras estimadas y escritas del acto frente a lo que le toca del objetivo. */
function ActWordsBar({ metrics, fit, name }: { metrics: ActMetrics; fit: keyof typeof FIT_TEXT; name: string }) {
  const { targetWords, estimatedWords, writtenWords } = metrics;
  const scale = Math.max(targetWords ?? 0, estimatedWords, writtenWords, 1);
  return (
    <div className="space-y-1.5 border-b border-line px-4 py-3 text-xs">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-ink-muted">
          Estimadas <strong className="font-semibold tabular-nums text-ink">{formatNumber(estimatedWords)}</strong>
          {targetWords !== null && (
            <>
              {" "}
              / objetivo <strong className="font-semibold tabular-nums text-ink">{formatNumber(targetWords)}</strong>
            </>
          )}
          {estimatedWords > 0 && ` · ≈${minutesOf(estimatedWords)} min`}
        </span>
        <span className="text-ink-muted">
          Escritas <strong className="font-semibold tabular-nums text-ink">{formatNumber(writtenWords)}</strong>
        </span>
      </div>
      <div
        role="meter"
        aria-label={`Palabras estimadas del ${name.toLowerCase()}`}
        aria-valuemin={0}
        aria-valuemax={targetWords ?? scale}
        aria-valuenow={estimatedWords}
        aria-valuetext={FIT_TEXT[fit] || `${formatNumber(estimatedWords)} palabras`}
        className="relative h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div className={`h-full rounded-full ${FIT_CLASS[fit]}`} style={{ width: percent(estimatedWords / scale) }} />
        {targetWords !== null && (
          <span
            aria-hidden
            className="absolute inset-y-0 w-0.5 bg-ink"
            style={{ left: `calc(${percent(targetWords / scale)} - 1px)` }}
          />
        )}
      </div>
      {fit !== "none" && fit !== "ok" && (
        <p className="text-[11px] text-ink-muted">Lo estimado está {FIT_TEXT[fit]}.</p>
      )}
    </div>
  );
}

function SequenceBlock({
  escaleta,
  sequence,
  highlighted,
}: {
  escaleta: EscaletaState;
  sequence: SequenceItem;
  highlighted: string | null;
}) {
  const story = useStoryStoreApi();
  const set = (patch: Partial<SequenceItem>) =>
    story.getState().updateEscaletaItem(sequenceUpdate({ ...sequence, ...patch }));
  const addBeat = async () => {
    const created = await story.getState().createEscaletaItem("beat", sequence.id, "Nuevo beat");
    if (created) {
      requestAnimationFrame(() =>
        document.querySelector<HTMLInputElement>(`#beat-${CSS.escape(created)} input[data-beat-title]`)?.select(),
      );
    }
  };
  return (
    <section aria-label={`Secuencia ${sequence.title}`} className="space-y-3 border-l-2 border-accent/30 pl-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <InlineInput
            label="Título de la secuencia"
            value={sequence.title}
            onChange={(title) => set({ title })}
            className="text-sm font-semibold"
          />
          <InlineArea
            label="Descripción de la secuencia"
            value={sequence.description}
            placeholder="Qué ocurre en esta secuencia…"
            onChange={(description) => set({ description })}
          />
        </div>
        <ItemActions
          escaleta={escaleta}
          kind="sequence"
          id={sequence.id}
          name={`secuencia ${sequence.title}`}
          confirmDelete={
            sequence.beats.length > 0
              ? `¿Eliminar la secuencia «${sequence.title}» y sus ${sequence.beats.length} beats?`
              : undefined
          }
        />
      </div>
      <ol className="space-y-2">
        {sequence.beats.map((beat) => (
          <li key={beat.id}>
            <BeatCard escaleta={escaleta} beat={beat} highlighted={highlighted === beat.id} />
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => void addBeat()}
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-line py-2 text-xs text-ink-muted hover:border-accent/50 hover:bg-surface-2 hover:text-ink"
      >
        <Plus className="size-3.5" aria-hidden /> Añadir beat
      </button>
    </section>
  );
}

function BeatCard({ escaleta, beat, highlighted }: { escaleta: EscaletaState; beat: BeatItem; highlighted: boolean }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const busy = useStory((s) => s.busy);
  const ids = { pov: useId(), location: useId(), time: useId(), words: useId(), link: useId() };
  const set = (patch: Partial<BeatItem>) => story.getState().updateEscaletaItem(beatUpdate({ ...beat, ...patch }));
  const name = beat.title || "Beat sin título";
  const live = beat.linkedNodeIds.filter((id) => linkStatus(index, id) === "ok");
  const written = live.reduce((n, id) => n + (totals[id] ?? 0), 0);
  const scenes = manuscriptScenes(index).filter((id) => !beat.linkedNodeIds.includes(id));

  return (
    <article
      id={`beat-${beat.id}`}
      aria-label={name}
      data-highlighted={highlighted || undefined}
      className={`group/beat grid gap-4 rounded-lg border bg-surface-0 p-3 transition-[border-color,box-shadow] focus-within:border-accent/50 md:grid-cols-[minmax(0,1fr)_16rem] ${
        highlighted ? "border-accent shadow-[0_0_0_3px] shadow-accent/30" : "border-line"
      }`}
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-2">
          <BeatTag tag={beat.tag} />
          <input
            aria-label="Etiqueta del beat"
            value={beat.tag}
            placeholder="Etiqueta"
            onChange={(e) => set({ tag: e.target.value })}
            className="w-28 rounded bg-transparent px-1 text-[11px] text-ink-muted outline-none placeholder:text-ink-muted/50 hover:bg-surface-2 focus:bg-surface-2"
          />
          <span className="flex-1" />
          <div className="opacity-60 transition-opacity group-focus-within/beat:opacity-100 group-hover/beat:opacity-100">
            <ItemActions escaleta={escaleta} kind="beat" id={beat.id} name={name} />
          </div>
        </div>
        <InlineInput
          label="Título del beat"
          value={beat.title}
          onChange={(title) => set({ title })}
          className="text-sm font-semibold"
          data-beat-title
        />
        <InlineArea
          label="Sinopsis del beat"
          value={beat.description}
          placeholder="Qué pasa…"
          onChange={(description) => set({ description })}
        />
        <div className="grid gap-2 sm:grid-cols-3">
          <MiniField
            label="Objetivo"
            hint="Qué quiere el personaje"
            tone="border-accent/60"
            value={beat.goal}
            onChange={(goal) => set({ goal })}
          />
          <MiniField
            label="Conflicto"
            hint="Qué se lo impide"
            tone="border-highlight/70"
            value={beat.conflict}
            onChange={(conflict) => set({ conflict })}
          />
          <MiniField
            label="Desenlace"
            hint="Cómo termina (sí, no, sí pero…)"
            tone="border-emerald-400/60"
            value={beat.outcome}
            onChange={(outcome) => set({ outcome })}
          />
        </div>
      </div>

      <div className="space-y-3 border-line md:border-l md:pl-4">
        <div className="grid grid-cols-2 gap-2">
          <RefSelect
            id={ids.pov}
            label="Punto de vista"
            value={beat.povCharacterId}
            options={characterIds(index)}
            onChange={(povCharacterId) => set({ povCharacterId })}
          />
          <RefSelect
            id={ids.location}
            label="Ubicación"
            value={beat.locationId}
            options={worldIds(index)}
            onChange={(locationId) => set({ locationId })}
          />
          <div className="space-y-1">
            <label htmlFor={ids.time} className="section-label block">
              Tiempo
            </label>
            <input
              id={ids.time}
              value={beat.storyTime}
              placeholder="Día 1, noche"
              onChange={(e) => set({ storyTime: e.target.value })}
              className="w-full rounded-md border border-line bg-surface-1 px-2 py-1 text-xs outline-none focus:border-accent/70"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={ids.words} className="section-label block">
              Palabras est.
            </label>
            <input
              id={ids.words}
              type="number"
              min={0}
              step={100}
              value={beat.estimatedWords ?? ""}
              placeholder="—"
              onChange={(e) => set({ estimatedWords: parseCount(e.target.value, 1_000_000) })}
              className="w-full rounded-md border border-line bg-surface-1 px-2 py-1 text-xs tabular-nums outline-none focus:border-accent/70"
            />
          </div>
        </div>
        {beat.estimatedWords ? (
          <p className="text-[11px] text-ink-muted">
            ≈ {minutesOf(beat.estimatedWords)} min · {formatNumber(written)} / {formatNumber(beat.estimatedWords)}{" "}
            escritas
          </p>
        ) : null}

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <span className="section-label">Escenas</span>
            <span className="text-[11px] tabular-nums text-ink-muted">{formatNumber(written)} pal.</span>
          </div>
          {beat.linkedNodeIds.length > 0 && (
            <ul aria-label={`Escenas de ${name}`} className="space-y-1">
              {beat.linkedNodeIds.map((id) => (
                <SceneChip key={id} beatId={beat.id} nodeId={id} />
              ))}
            </ul>
          )}
          <label htmlFor={ids.link} className="sr-only">
            Vincular escena a {name}
          </label>
          <select
            id={ids.link}
            value=""
            disabled={scenes.length === 0}
            onChange={(e) => e.target.value && void story.getState().linkBeatScene(beat.id, e.target.value, true)}
            className="w-full rounded-md border border-dashed border-line bg-transparent px-2 py-1 text-xs text-ink-muted outline-none focus:border-accent/70"
          >
            <option value="">+ Vincular escena existente…</option>
            {scenes.map((id) => (
              <option key={id} value={id}>
                {titleOf(index, id)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={busy}
            onClick={() => void story.getState().createSceneFromBeat(beat.id)}
            title="Crea una escena en el binder con el título, la sinopsis y el punto de vista del beat"
            className="flex w-full items-center justify-center gap-1 rounded-md border border-accent/40 bg-accent/10 py-1 text-xs font-medium text-accent hover:bg-accent/20 disabled:opacity-50"
          >
            <FilePlus2 className="size-3.5" aria-hidden /> Crear escena desde el beat
          </button>
        </div>
      </div>
    </article>
  );
}

/** Escena vinculada: abrir en el editor, ver en el Plot Grid o desvincular. Si
 * ya no existe (o está en la papelera) se marca y solo se puede quitar. */
function SceneChip({ beatId, nodeId }: { beatId: string; nodeId: string }) {
  const story = useStoryStoreApi();
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const status = linkStatus(index, nodeId);
  const unlink = () => void story.getState().linkBeatScene(beatId, nodeId, false);

  if (status !== "ok") {
    // Borrada del todo: ya no hay título que mostrar, solo el aviso.
    const title = status === "trashed" ? titleOf(index, nodeId) : LINK_STATUS_LABEL.missing;
    return (
      <li
        data-orphan={status}
        className="flex items-center gap-1.5 rounded-md border border-dashed border-highlight/50 bg-highlight/5 px-1.5 py-0.5 text-xs"
      >
        <AlertTriangle className="size-3 shrink-0 text-highlight" aria-hidden />
        <span className={`min-w-0 flex-1 truncate ${status === "missing" ? "italic text-ink-muted" : "line-through"}`}>
          {title}
        </span>
        {status === "trashed" && (
          <span className="shrink-0 text-[10px] uppercase tracking-wide text-highlight">
            {LINK_STATUS_LABEL.trashed}
          </span>
        )}
        <button
          type="button"
          onClick={unlink}
          aria-label={`Quitar referencia huérfana: ${title}`}
          className="shrink-0 rounded px-1 text-[11px] text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Quitar
        </button>
      </li>
    );
  }

  const title = titleOf(index, nodeId);
  return (
    <li className="flex items-center rounded-md border border-line bg-surface-2 text-xs">
      <button
        type="button"
        title="Abrir en el editor"
        onClick={() => {
          story.getState().setSection("writing");
          binder.getState().reveal(nodeId);
        }}
        className="flex min-w-0 flex-1 items-center gap-1 py-0.5 pl-1.5 text-left hover:text-accent"
      >
        <FileText className="size-3 shrink-0" aria-hidden />
        <span className="truncate">{title}</span>
      </button>
      <button
        type="button"
        aria-label={`Ver ${title} en el Plot Grid`}
        title="Ver en el Plot Grid"
        onClick={() => story.getState().revealPlotRow(nodeId)}
        className="rounded p-1 text-ink-muted hover:text-accent"
      >
        <LayoutGrid className="size-3" aria-hidden />
      </button>
      <button
        type="button"
        aria-label={`Desvincular ${title}`}
        title="Desvincular"
        onClick={unlink}
        className="rounded p-1 text-ink-muted hover:text-ink"
      >
        <X className="size-3" aria-hidden />
      </button>
    </li>
  );
}

/** Selector de una referencia al binder; una referencia rota se sigue mostrando, marcada. */
function RefSelect({
  id,
  label,
  value,
  options,
  onChange,
}: {
  id: string;
  label: string;
  value: string | null;
  options: string[];
  onChange(value: string | null): void;
}) {
  const index = useBinder((s) => s.index);
  const broken = value !== null && !options.includes(value);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="section-label block">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ""}
        aria-invalid={broken || undefined}
        onChange={(e) => onChange(e.target.value || null)}
        className={`w-full rounded-md border bg-surface-1 px-2 py-1 text-xs outline-none focus:border-accent/70 ${
          broken ? "border-highlight/60 text-highlight" : "border-line"
        }`}
      >
        <option value="">Sin fijar</option>
        {broken && <option value={value}>⚠ {index.nodes[value] ? titleOf(index, value) : "Eliminado"}</option>}
        {options.map((option) => (
          <option key={option} value={option}>
            {titleOf(index, option)}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Entero positivo de un campo numérico (vacío → sin fijar). */
function parseCount(text: string, max: number): number | null {
  const n = Math.round(Number(text));
  return text.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : Math.min(n, max);
}

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const ratio = max > 0 ? value / max : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-xs">
        <span className="text-ink-muted">{label}</span>
        <span className="font-semibold tabular-nums">
          {value} / {max}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(ratio * 100)}
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
      >
        <div className="progress-gradient h-full rounded-full" style={{ width: percent(ratio) }} />
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-surface-2 p-2">
      <dt className="text-ink-muted">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function InlineInput({
  label,
  value,
  onChange,
  className = "",
  ...rest
}: {
  label: string;
  value: string;
  onChange(value: string): void;
  className?: string;
  "data-beat-title"?: boolean;
}) {
  return (
    <input
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={`w-full min-w-0 rounded bg-transparent px-1 text-ink outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/50 ${className}`}
      {...rest}
    />
  );
}

function InlineArea({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange(value: string): void;
}) {
  return (
    <textarea
      aria-label={label}
      value={value}
      placeholder={placeholder}
      rows={Math.min(6, Math.max(1, Math.ceil(value.length / 90) + value.split("\n").length - 1))}
      onChange={(e) => onChange(e.target.value)}
      className="block w-full resize-none rounded bg-transparent px-1 text-xs leading-relaxed text-ink-muted outline-none placeholder:text-ink-muted/50 hover:bg-surface-2 focus:bg-surface-2 focus:text-ink focus:ring-1 focus:ring-accent/50"
    />
  );
}

/** Campo Objetivo / Conflicto / Desenlace, con su color a la izquierda. */
function MiniField({
  label,
  hint,
  tone,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  tone: string;
  value: string;
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className={`rounded-md border-l-2 bg-surface-1 px-2 py-1.5 ${tone}`}>
      <label htmlFor={id} className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={2}
        placeholder={hint}
        onChange={(e) => onChange(e.target.value)}
        className="block w-full resize-none bg-transparent text-xs leading-relaxed text-ink outline-none placeholder:text-ink-muted/40"
      />
    </div>
  );
}

function IconAction({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick(): void;
  disabled?: boolean;
  danger?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`rounded p-1 text-ink-muted hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-30 ${
        danger ? "hover:text-rose-300" : "hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
