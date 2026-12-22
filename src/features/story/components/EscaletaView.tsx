import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Eraser,
  ChevronRight,
  CirclePlus,
  FilePlus2,
  LayoutGrid,
  Pencil,
  Plus,
  Settings,
  Shrink,
  Trash2,
  UnfoldVertical,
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
import { splitTitle } from "../../binder/sceneLabel";
import { confirmInApp } from "../../shell/confirm";
import { formatNumber, percent } from "../../stats/statsModel";
import { useStats } from "../../stats/statsStore";
import { StatusChip } from "../../views/components/fields";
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
  sequenceMetrics,
  templateLabel,
  type ActMetrics,
} from "../escaletaModel";
import { characterIds, manuscriptScenes, titleOf, worldIds } from "../storyModel";
import { escaletaOf, useStory, useStoryStoreApi } from "../storyStore";
import { BeatTag } from "./BeatTag";
import { EmptyState, ViewHeader } from "./storyFields";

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
  /** Actos y secuencias plegados. */
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [configuring, setConfiguring] = useState(() => (escaleta?.acts.length ?? 0) === 0);

  // Salto desde el Plot Grid o el inspector: se lleva el beat a la vista y se resalta.
  useEffect(() => {
    if (focus?.kind !== "beat") return;
    setHighlighted(focus.id);
    setClosed(new Set());
    // Tras desplegar: hasta el siguiente fotograma la ficha puede no existir.
    requestAnimationFrame(() =>
      document.getElementById(`beat-${focus.id}`)?.scrollIntoView?.({ behavior: "smooth", block: "center" }),
    );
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
  const toggle = (id: string) =>
    setClosed((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const groups = escaleta.acts.flatMap((a) => [a.id, ...a.sequences.map((s) => s.id)]);
  const allClosed = groups.length > 0 && groups.every((id) => closed.has(id));
  const sequences = escaleta.acts.reduce((n, a) => n + a.sequences.length, 0);
  let firstSequence = 0;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader title="Escaleta: Estructura de Actos › Secuencias › Beats">
        <button type="button" className="act" onClick={addAct}>
          <CirclePlus className="size-4" aria-hidden /> Añadir acto
        </button>
        <button
          type="button"
          className="act"
          disabled={groups.length === 0}
          onClick={() => setClosed(allClosed ? new Set() : new Set(groups))}
        >
          {allClosed ? <UnfoldVertical className="size-4" aria-hidden /> : <Shrink className="size-4" aria-hidden />}
          {allClosed ? "Desplegar todo" : "Contraer todo"}
        </button>
        <button type="button" className="act" aria-expanded={configuring} onClick={() => setConfiguring(!configuring)}>
          <Settings className="size-4" aria-hidden /> Configurar pesos
        </button>
      </ViewHeader>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-canvas p-3.5">
        {orphans > 0 && (
          <section
            role="status"
            aria-label="Referencias huérfanas"
            className="flex flex-wrap items-center gap-3 rounded-lg border border-warn-line bg-warn-tint px-3.5 py-2.5 text-[13px]"
          >
            <AlertTriangle className="size-4 shrink-0 text-warn-ink" aria-hidden />
            <span className="min-w-0 flex-1 basis-60">
              {orphans} {orphans === 1 ? "referencia apunta" : "referencias apuntan"} a escenas o fichas borradas o en la
              papelera.
            </span>
            <button type="button" onClick={() => void story.getState().cleanEscaletaOrphans()} className="btn btn-sm">
              <Eraser className="size-3.5" aria-hidden /> Limpiar huérfanas
            </button>
          </section>
        )}

        {configuring && <OutlineSettings escaleta={escaleta} metrics={metrics} />}

        {escaleta.acts.length > 0 && (
          <section aria-label="Resumen de la escaleta" className="rounded-lg border border-line bg-surface-0 px-3 py-2.5">
            <p className="text-[12.5px] font-medium">
              Estructura de la obra • {plural(escaleta.acts.length, "acto")} • {plural(sequences, "secuencia")} •{" "}
              {plural(beats.length, "beat")} ({developed} con texto) • Palabras: {formatNumber(written)}
              {target ? ` / ${formatNumber(target)}` : ""}
              {estimated > 0 && (
                <span className="font-normal text-ink-muted">
                  {" "}
                  • {formatNumber(estimated)} estimadas (≈{minutesOf(estimated)} min de lectura)
                </span>
              )}
            </p>
            <ul className="mt-2 grid gap-x-3.5 gap-y-2.5 sm:grid-cols-[repeat(auto-fit,minmax(12rem,1fr))]">
              {metrics.map((m, i) => {
                const share = writtenShare(m, target, written);
                const tone = share >= m.share * 0.85 ? "bg-accent" : "bg-warn";
                return (
                  <li key={escaleta.acts[i]!.id} className="space-y-1">
                    <span className="text-xs text-ink-soft tabular-nums">
                      Acto {roman(i + 1)} ({Math.round(m.share)}% previsto / {Math.round(share)}% escrito)
                    </span>
                    <Bar percentage={m.share} tone={tone} />
                    <Bar percentage={share} tone={tone} />
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {escaleta.acts.length === 0 ? (
          <EmptyState>La escaleta está vacía. Elige una plantilla o añade un acto.</EmptyState>
        ) : (
          escaleta.acts.map((act, i) => {
            const offset = firstSequence;
            firstSequence += act.sequences.length;
            return (
              <ActCard
                key={act.id}
                escaleta={escaleta}
                act={act}
                number={i + 1}
                firstSequence={offset}
                metrics={metrics[i]!}
                writtenPercent={writtenShare(metrics[i]!, target, written)}
                highlighted={highlighted}
                closed={closed}
                onToggle={toggle}
              />
            );
          })
        )}
      </div>
    </div>
  );
}

const plural = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

/** Peso real de un acto: % del objetivo de la novela o, sin objetivo, de lo ya escrito. */
const writtenShare = (m: ActMetrics, target: number | null, written: number) =>
  target || written ? (m.writtenWords / (target ?? written)) * 100 : 0;

function Bar({ percentage, tone }: { percentage: number; tone: string }) {
  return (
    <span aria-hidden className="block h-1.5 overflow-hidden rounded-full bg-surface-2">
      <span className={`block h-full rounded-full ${tone}`} style={{ width: `${Math.min(100, percentage)}%` }} />
    </span>
  );
}

/** Plantilla y peso de cada acto en la novela. */
function OutlineSettings({ escaleta, metrics }: { escaleta: EscaletaState; metrics: ActMetrics[] }) {
  const story = useStoryStoreApi();
  return (
    <section aria-label="Configuración de la escaleta" className="flex flex-wrap gap-x-8 gap-y-4 rounded-lg border border-line bg-surface-1 p-3.5">
      <TemplatePicker escaleta={escaleta} />
      {escaleta.acts.length > 0 && (
        <fieldset className="min-w-0">
          <legend className="section-label mb-2">Peso de cada acto en la novela</legend>
          <div className="flex flex-wrap gap-3">
            {escaleta.acts.map((act, i) => (
              <label key={act.id} className="flex items-center gap-1.5 text-xs">
                Acto {roman(i + 1)}
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={act.targetSharePercent ?? ""}
                  placeholder={String(Math.round(metrics[i]!.share))}
                  onChange={(e) =>
                    story
                      .getState()
                      .updateEscaletaItem(actUpdate({ ...act, targetSharePercent: parseCount(e.target.value, 100) }))
                  }
                  className="field h-8 min-h-0 w-16 px-2 text-right text-xs tabular-nums"
                />
                %
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[11px] text-ink-muted">Vacío: lo que quede, a partes iguales.</p>
        </fieldset>
      )}
    </section>
  );
}

function TemplatePicker({ escaleta }: { escaleta: EscaletaState }) {
  const story = useStoryStoreApi();
  const [template, setTemplate] = useState<EscaletaTemplate>(escaleta.template);
  const id = useId();
  const hint = ESCALETA_TEMPLATES.find((t) => t.value === template)?.hint;

  const apply = async () => {
    const hasContent = allBeats(escaleta).length > 0 || escaleta.acts.some((a) => a.sequences.length > 0);
    if (
      hasContent &&
      !(await confirmInApp(
        `¿Sustituir la escaleta actual por la plantilla «${templateLabel(template)}»? Los beats actuales y sus vínculos se perderán (las escenas del binder no se tocan).`,
      ))
    ) {
      return;
    }
    void story.getState().applyEscaletaTemplate(template);
  };

  return (
    <section aria-label="Plantilla de la escaleta" className="w-80 max-w-full space-y-2">
      <label htmlFor={id} className="section-label block">
        Plantilla
      </label>
      <div className="flex gap-1.5">
        <select
          id={id}
          value={template}
          onChange={(e) => setTemplate(e.target.value as EscaletaTemplate)}
          className="field min-w-0 flex-1 bg-surface-0 text-[13px]"
        >
          {ESCALETA_TEMPLATES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void apply()}
          className="btn btn-sm"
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
        onClick={async () => {
          if (!confirmDelete || (await confirmInApp(confirmDelete))) void story.getState().deleteEscaletaItem(kind, id);
        }}
      >
        <Trash2 className="size-3.5" />
      </IconAction>
    </div>
  );
}

/** Triángulo de plegado de un acto o una secuencia. */
function Fold({ open, name, onToggle }: { open: boolean; name: string; onToggle(): void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${open ? "Plegar" : "Desplegar"} ${name}`}
      onClick={onToggle}
      className="grid size-5 shrink-0 cursor-pointer place-items-center rounded text-ink-muted hover:bg-surface-2 hover:text-ink"
    >
      <ChevronRight className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden />
    </button>
  );
}

const HOVER_ACTIONS =
  "ml-auto flex shrink-0 opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100";
const ADD =
  "flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink";

const DescribeButton = ({ onClick }: { onClick(): void }) => (
  <button type="button" onClick={onClick} className={ADD}>
    <Pencil className="size-3" aria-hidden /> Describir
  </button>
);

function ActCard({
  escaleta,
  act,
  number,
  firstSequence,
  metrics,
  writtenPercent,
  highlighted,
  closed,
  onToggle,
}: {
  escaleta: EscaletaState;
  act: ActItem;
  number: number;
  /** Secuencias de los actos anteriores: la numeración es de toda la obra. */
  firstSequence: number;
  metrics: ActMetrics;
  writtenPercent: number;
  highlighted: string | null;
  closed: ReadonlySet<string>;
  onToggle(id: string): void;
}) {
  const story = useStoryStoreApi();
  const name = `Acto ${roman(number)}`;
  const set = (patch: Partial<ActItem>) => story.getState().updateEscaletaItem(actUpdate({ ...act, ...patch }));
  const fit = estimateFit(metrics.estimatedWords, metrics.targetWords);
  const open = !closed.has(act.id);
  const [describing, setDescribing] = useState(false);
  const { targetWords, estimatedWords, writtenWords } = metrics;

  return (
    <section aria-label={name} className="rounded-lg border border-line bg-surface-0 px-3 py-2">
      <header className="group/head flex flex-wrap items-center gap-x-1.5">
        <Fold open={open} name={name.toLowerCase()} onToggle={() => onToggle(act.id)} />
        <h3 className="flex min-w-0 items-center text-[13.5px] font-semibold uppercase">
          <span className="shrink-0">{name}:</span>
          <InlineInput
            label={`Título del ${name.toLowerCase()}`}
            value={splitTitle(act.title).prefix === name ? splitTitle(act.title).name : act.title}
            onChange={(title) => set({ title })}
            className="field-sizing-content max-w-full min-w-24 font-semibold uppercase"
          />
        </h3>
        <span className="text-[13px] text-ink-soft tabular-nums">
          — {formatNumber(writtenWords)} palabras
          {targetWords !== null && targetWords > 0 && ` (${percent(writtenWords / targetWords)} de ${formatNumber(targetWords)} previstas)`} •{" "}
          {plural(act.sequences.length, "secuencia")}
        </span>
        <div className={HOVER_ACTIONS}>
          <ItemActions
            escaleta={escaleta}
            kind="act"
            id={act.id}
            name={name.toLowerCase()}
            confirmDelete={
              metrics.beats > 0 ? `¿Eliminar el ${name.toLowerCase()} y sus ${metrics.beats} beats?` : undefined
            }
          />
        </div>
      </header>
      <div className="mt-1 flex items-center gap-2 px-1.5 text-xs text-ink-muted tabular-nums">
        <span className="shrink-0">Peso previsto {Math.round(metrics.share)}%</span>
        <span
          role="meter"
          aria-label={`Escrito del ${name.toLowerCase()} en la novela`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.min(100, Math.round(writtenPercent))}
          className="relative h-2.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2"
        >
          <span className="block h-full bg-accent" style={{ width: `${Math.min(100, writtenPercent)}%` }} />
          <span
            aria-hidden
            title="Peso previsto"
            className="absolute inset-y-0 w-0.5 bg-warn"
            style={{ left: `calc(${Math.min(100, metrics.share)}% - 1px)` }}
          />
        </span>
        <span className="shrink-0">Escrito {Math.round(writtenPercent)}%</span>
      </div>
      <p className="mt-1 px-1.5 text-[11.5px] text-ink-muted tabular-nums">
        <span>
          {percent(metrics.range[0] / 100)} – {percent(metrics.range[1] / 100)} de la novela
        </span>
        {estimatedWords > 0 && (
          <span>
            {" "}
            • Estimadas {formatNumber(estimatedWords)}
            {targetWords !== null && ` de ${formatNumber(targetWords)}`} (≈{minutesOf(estimatedWords)} min
            {FIT_TEXT[fit] && `, ${FIT_TEXT[fit]}`})
          </span>
        )}
      </p>
      {open && (
        <div className="mt-1.5 space-y-2 pl-3.5">
          {(act.description || describing) && (
            <InlineArea
              label={`Descripción del ${name.toLowerCase()}`}
              value={act.description}
              placeholder="De qué trata este acto…"
              onChange={(description) => set({ description })}
            />
          )}
          {act.sequences.map((sequence, i) => (
            <SequenceBlock
              key={sequence.id}
              escaleta={escaleta}
              sequence={sequence}
              number={firstSequence + i + 1}
              highlighted={highlighted}
              open={!closed.has(sequence.id)}
              onToggle={() => onToggle(sequence.id)}
            />
          ))}
          <div className="flex">
            <button
              type="button"
              onClick={() =>
                void story.getState().createEscaletaItem("sequence", act.id, `Secuencia ${act.sequences.length + 1}`)
              }
              className={ADD}
            >
              <Plus className="size-3.5" aria-hidden /> Añadir secuencia
            </button>
            {!act.description && !describing && <DescribeButton onClick={() => setDescribing(true)} />}
          </div>
        </div>
      )}
    </section>
  );
}

const FIT_TEXT = {
  none: "",
  under: "por debajo del objetivo",
  ok: "en línea con el objetivo",
  over: "por encima del objetivo",
} as const;

function SequenceBlock({
  escaleta,
  sequence,
  number,
  highlighted,
  open,
  onToggle,
}: {
  escaleta: EscaletaState;
  sequence: SequenceItem;
  number: number;
  highlighted: string | null;
  open: boolean;
  onToggle(): void;
}) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const statuses = useBinder((s) => s.snapshot?.taxonomy.statuses);
  const [fresh, setFresh] = useState<string | null>(null);
  const [describing, setDescribing] = useState(false);
  const { words, estimated, statusId } = sequenceMetrics(sequence, totals, index, statuses ?? []);
  const status = statuses?.find((t) => t.id === statusId);
  const set = (patch: Partial<SequenceItem>) =>
    story.getState().updateEscaletaItem(sequenceUpdate({ ...sequence, ...patch }));
  const addBeat = async () => {
    const created = await story.getState().createEscaletaItem("beat", sequence.id, "Nuevo beat");
    if (!created) return;
    setFresh(created);
    requestAnimationFrame(() =>
      document.querySelector<HTMLInputElement>(`#beat-${CSS.escape(created)} input[data-beat-title]`)?.select(),
    );
  };
  return (
    <section aria-label={`Secuencia ${sequence.title}`}>
      <div className="group/head flex flex-wrap items-center gap-x-1">
        <Fold open={open} name={`secuencia ${sequence.title}`} onToggle={onToggle} />
        <h4 className="flex min-w-0 items-center text-[13.5px]">
          <span className="shrink-0 uppercase">Secuencia {number}:</span>
          <InlineInput
            label="Título de la secuencia"
            value={sequence.title}
            onChange={(title) => set({ title })}
            className="field-sizing-content max-w-full min-w-24"
          />
        </h4>
        <span className="text-[13px] tabular-nums">— {formatNumber(words)} palabras</span>
        {!open && <span className="text-[13px] text-ink-muted">({plural(sequence.beats.length, "beat")})</span>}
        <div className={HOVER_ACTIONS}>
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
      </div>
      {open && (
        <div className="space-y-1.5 pl-6">
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-ink-muted tabular-nums">
            Progreso: {formatNumber(words)}
            {estimated > 0 ? ` / ${formatNumber(estimated)}` : ""} palabras • {plural(sequence.beats.length, "beat")}
            {status && (
              <>
                {" "}
                • Estado: <StatusChip item={status} className="!h-5 text-[11.5px]" />
              </>
            )}
          </p>
          {(sequence.description || describing) && (
            <InlineArea
              label="Descripción de la secuencia"
              value={sequence.description}
              placeholder="Qué ocurre en esta secuencia…"
              onChange={(description) => set({ description })}
            />
          )}
          <ol className="space-y-0.5">
            {sequence.beats.map((beat, i) => (
              <li key={beat.id}>
                <BeatCard
                  escaleta={escaleta}
                  beat={beat}
                  number={`${number}.${i + 1}`}
                  highlighted={highlighted === beat.id}
                  startOpen={fresh === beat.id}
                />
              </li>
            ))}
          </ol>
          <div className="flex">
            <button type="button" onClick={() => void addBeat()} className={ADD}>
              <Plus className="size-3.5" aria-hidden /> Añadir beat
            </button>
            {!sequence.description && !describing && <DescribeButton onClick={() => setDescribing(true)} />}
          </div>
        </div>
      )}
    </section>
  );
}

/** Un beat: título, escenas enlazadas y sinopsis; «Editar» despliega el resto de campos. */
function BeatCard({
  escaleta,
  beat,
  number,
  highlighted,
  startOpen,
}: {
  escaleta: EscaletaState;
  beat: BeatItem;
  /** «1.2»: secuencia y posición. */
  number: string;
  highlighted: boolean;
  startOpen: boolean;
}) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const totals = useBinder((s) => s.totals);
  const busy = useStory((s) => s.busy);
  const [open, setOpen] = useState(startOpen);
  const ids = { pov: useId(), location: useId(), time: useId(), words: useId(), link: useId(), editor: useId() };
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
      className={`rounded-md border px-2 py-1 transition-[border-color,box-shadow,background-color] ${
        highlighted
          ? "border-accent bg-accent-soft shadow-[0_0_0_3px] shadow-accent/30"
          : open
            ? "border-line bg-canvas"
            : "border-transparent hover:bg-canvas"
      }`}
    >
      <div className="group/head flex flex-wrap items-center gap-1">
        <span className="shrink-0 font-serif text-[15px] tabular-nums">• Beat {number}:</span>
        <InlineInput
          label="Título del beat"
          value={beat.title}
          onChange={(title) => set({ title })}
          className="field-sizing-content max-w-full min-w-32 font-serif text-[15px]"
          data-beat-title
        />
        <BeatTag tag={beat.tag} />
        <button
          type="button"
          aria-expanded={open}
          aria-controls={ids.editor}
          aria-label={`Editar ${name}`}
          title="Objetivo, conflicto, desenlace y más"
          onClick={() => setOpen(!open)}
          className={`ml-auto flex h-6 shrink-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11.5px] hover:bg-surface-2 ${
            open ? "bg-surface-2 text-accent-strong" : "text-ink-muted"
          }`}
        >
          <Pencil className="size-3" aria-hidden /> {open ? "Listo" : "Editar"}
        </button>
        <div className="flex shrink-0 opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100">
          <ItemActions escaleta={escaleta} kind="beat" id={beat.id} name={name} />
        </div>
      </div>

      <div className="space-y-0.5 pl-3">
        {beat.linkedNodeIds.length > 0 ? (
          <ul aria-label={`Escenas de ${name}`} className="space-y-0.5">
            {beat.linkedNodeIds.map((id) => (
              <SceneLink key={id} beatId={beat.id} nodeId={id} />
            ))}
          </ul>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void story.getState().createSceneFromBeat(beat.id)}
            title="Crea una escena en el binder con el título, la sinopsis y el punto de vista del beat"
            className="flex cursor-pointer items-center gap-1.5 text-xs text-ink-muted hover:text-accent-strong hover:underline"
          >
            <FilePlus2 className="size-3.5" aria-hidden /> Crear escena desde el beat
          </button>
        )}
        {!open && beat.description && <p className="text-[12.5px] leading-snug text-ink-soft">“{beat.description}”</p>}
      </div>

      {open && (
        <div id={ids.editor} className="mt-2 grid gap-3 border-t border-line p-1 pt-2.5 @min-[52rem]/view:grid-cols-[minmax(0,1fr)_17rem]">
          <div className="min-w-0 space-y-2">
            <InlineArea
              label="Sinopsis del beat"
              value={beat.description}
              placeholder="Qué pasa…"
              onChange={(description) => set({ description })}
            />
            <div className="grid gap-2 @min-[36rem]/view:grid-cols-3">
              <MiniField
                label="Objetivo"
                hint="Qué quiere el personaje"
                tone="border-l-warn"
                value={beat.goal}
                onChange={(goal) => set({ goal })}
              />
              <MiniField
                label="Conflicto"
                hint="Qué se lo impide"
                tone="border-l-danger"
                value={beat.conflict}
                onChange={(conflict) => set({ conflict })}
              />
              <MiniField
                label="Desenlace"
                hint="Cómo termina (sí, no, sí pero…)"
                tone="border-l-accent"
                value={beat.outcome}
                onChange={(outcome) => set({ outcome })}
              />
            </div>
            <label htmlFor={ids.link} className="sr-only">
              Vincular escena a {name}
            </label>
            <select
              id={ids.link}
              value=""
              disabled={scenes.length === 0}
              onChange={(e) => e.target.value && void story.getState().linkBeatScene(beat.id, e.target.value, true)}
              className="h-8 w-full cursor-pointer rounded-lg border border-dashed border-line-strong bg-transparent px-2.5 text-xs text-ink-muted"
            >
              <option value="">+ Vincular escena existente…</option>
              {scenes.map((id) => (
                <option key={id} value={id}>
                  {titleOf(index, id)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 content-start gap-2">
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
                className="field h-8 min-h-0 px-2.5 text-xs"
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
                className="field h-8 min-h-0 px-2.5 text-xs tabular-nums"
              />
            </div>
            <label className="col-span-2 space-y-1">
              <span className="section-label block">Etiqueta</span>
              <input
                aria-label="Etiqueta del beat"
                value={beat.tag}
                placeholder="Catalizador, Punto medio…"
                onChange={(e) => set({ tag: e.target.value })}
                className="field h-8 min-h-0 px-2.5 text-xs"
              />
            </label>
            {beat.estimatedWords ? (
              <p className="col-span-2 text-[11px] text-ink-muted">
                ≈ {minutesOf(beat.estimatedWords)} min • {formatNumber(written)} / {formatNumber(beat.estimatedWords)} escritas
              </p>
            ) : null}
          </div>
        </div>
      )}
    </article>
  );
}

/** Escena vinculada: abrir en el editor, ver en el Plot Grid o desvincular. Si
 * ya no existe (o está en la papelera) se marca y solo se puede quitar. */
function SceneLink({ beatId, nodeId }: { beatId: string; nodeId: string }) {
  const story = useStoryStoreApi();
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const words = useBinder((s) => s.totals[nodeId] ?? 0);
  const taxonomy = useBinder((s) => s.snapshot?.taxonomy.statuses.find((t) => t.id === s.index.nodes[nodeId]?.statusId));
  const status = linkStatus(index, nodeId);
  const unlink = () => void story.getState().linkBeatScene(beatId, nodeId, false);

  if (status !== "ok") {
    // Borrada del todo: ya no hay título que mostrar, solo el aviso.
    const title = status === "trashed" ? titleOf(index, nodeId) : LINK_STATUS_LABEL.missing;
    return (
      <li
        data-orphan={status}
        className="flex items-center gap-1.5 rounded-md border border-dashed border-warn/50 bg-highlight/5 px-1.5 py-0.5 text-xs"
      >
        <AlertTriangle className="size-3 shrink-0 text-warn-ink" aria-hidden />
        <span className={`min-w-0 flex-1 truncate ${status === "missing" ? "italic text-ink-muted" : "line-through"}`}>
          {title}
        </span>
        {status === "trashed" && (
          <span className="shrink-0 text-[10.5px] font-semibold tracking-wide text-warn-ink uppercase">
            {LINK_STATUS_LABEL.trashed}
          </span>
        )}
        <button
          type="button"
          onClick={unlink}
          aria-label={`Quitar referencia huérfana: ${title}`}
          className="shrink-0 rounded-md px-1.5 text-[11px] text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Quitar
        </button>
      </li>
    );
  }

  const title = titleOf(index, nodeId);
  return (
    <li className="group/link flex flex-wrap items-center gap-x-1.5 text-xs text-ink-muted tabular-nums">
      <span>Enlace:</span>
      <button
        type="button"
        title="Abrir en el editor"
        onClick={() => {
          story.getState().setSection("writing");
          binder.getState().reveal(nodeId);
        }}
        className="max-w-72 cursor-pointer truncate hover:text-accent hover:underline"
      >
        {title}
      </button>
      <span aria-hidden>|</span>
      <span>{formatNumber(words)} palabras</span>
      {taxonomy && (
        <>
          <span aria-hidden>|</span>
          <span>Estado:</span>
          <StatusChip item={taxonomy} className="!h-5 text-[11.5px]" />
        </>
      )}
      <span className="flex opacity-0 transition-opacity group-focus-within/link:opacity-100 group-hover/link:opacity-100">
        <button
          type="button"
          aria-label={`Ver ${title} en el Plot Grid`}
          title="Ver en el Plot Grid"
          onClick={() => story.getState().revealPlotRow(nodeId)}
          className="cursor-pointer rounded-md p-1 hover:bg-surface-2 hover:text-accent"
        >
          <LayoutGrid className="size-3" aria-hidden />
        </button>
        <button
          type="button"
          aria-label={`Desvincular ${title}`}
          title="Desvincular"
          onClick={unlink}
          className="cursor-pointer rounded-md p-1 hover:bg-surface-2 hover:text-ink"
        >
          <X className="size-3" aria-hidden />
        </button>
      </span>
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
          broken ? "border-warn/60 text-warn-ink" : "border-line"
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
      className={`rounded-md bg-transparent px-1 text-ink outline-none hover:bg-surface-1 focus:bg-surface-0 focus:ring-2 focus:ring-accent-soft focus:outline-1 focus:outline-accent ${className}`}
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
      className="block w-full resize-none rounded bg-transparent px-1 text-[12.5px] leading-relaxed text-ink-soft outline-none placeholder:text-ink-faint hover:bg-surface-1 focus:bg-surface-0 focus:text-ink focus:ring-1 focus:ring-focus"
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
    <div className={`rounded-lg border border-l-[3px] border-line bg-surface-0 px-2.5 py-2 ${tone}`}>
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
        danger ? "hover:text-danger-ink" : "hover:text-ink"
      }`}
    >
      {children}
    </button>
  );
}
