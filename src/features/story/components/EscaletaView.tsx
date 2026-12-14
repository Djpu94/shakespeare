import { ArrowDown, ArrowUp, FileText, ListOrdered, Plus, Trash2, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import type { ActItem, BeatItem, EscaletaState, SequenceItem } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { ProgressRing } from "../../shell/ProgressRing";
import { formatNumber, percent } from "../../stats/statsModel";
import { useStats } from "../../stats/statsStore";
import {
  actRanges,
  actShares,
  addAct,
  addBeat,
  addSequence,
  allBeats,
  ESCALETA_TEMPLATES,
  escaletaTemplate,
  linkedIds,
  moveBeat,
  removeAct,
  removeBeat,
  removeSequence,
  renumber,
  roman,
  updateAct,
  updateBeat,
  updateSequence,
  type EscaletaTemplate,
} from "../escaletaModel";
import { characterIds, manuscriptScenes, titleOf } from "../storyModel";
import { escaletaOf, useStory, useStoryStoreApi } from "../storyStore";
import { BeatTag } from "./BeatTag";
import { EmptyState, PrimaryButton, ViewHeader } from "./storyFields";

type Edit = (change: (state: EscaletaState) => EscaletaState) => void;

/** Palabras escritas en las escenas enlazadas (sin repetir). */
function useWordsOf() {
  const totals = useBinder((s) => s.totals);
  return (ids: readonly string[]) => ids.reduce((n, id) => n + (totals[id] ?? 0), 0);
}

/** Un beat está desarrollado si alguna de sus escenas ya tiene texto. */
function useDeveloped() {
  const totals = useBinder((s) => s.totals);
  return (beats: readonly BeatItem[]) => beats.filter((b) => b.linkedNodeIds.some((id) => (totals[id] ?? 0) > 0)).length;
}

/** Escaleta: actos › secuencias › beats, enlazados a escenas del manuscrito. */
export function EscaletaView() {
  const story = useStoryStoreApi();
  const escaleta = useStory(escaletaOf);
  const target = useStats((s) => s.stats?.targets.manuscriptWords ?? null);
  const wordsOf = useWordsOf();
  const developedOf = useDeveloped();
  const [template, setTemplate] = useState<EscaletaTemplate>("saveTheCat");
  const templateId = useId();

  if (!escaleta) return null;
  const edit: Edit = (change) => {
    const current = escaletaOf(story.getState());
    if (current) story.getState().updateEscaleta(renumber(change(current)));
  };

  const beats = allBeats(escaleta);
  const words = wordsOf(linkedIds(beats));
  const developed = developedOf(beats);
  const ratio = beats.length > 0 ? developed / beats.length : 0;
  const ranges = actRanges(escaleta.acts.length);
  const shares = actShares(escaleta.acts.length);

  const applyTemplate = () => {
    const hasContent = escaleta.acts.some((a) => a.sequences.length > 0 || a.description.trim());
    const name = ESCALETA_TEMPLATES.find((t) => t.value === template)!.label;
    if (hasContent && !window.confirm(`¿Sustituir la escaleta actual por la plantilla «${name}»?`)) return;
    edit((state) => ({ ...state, acts: escaletaTemplate(template) }));
  };

  const goToBeat = (id: string) => {
    const card = document.getElementById(`beat-${id}`);
    card?.scrollIntoView({ behavior: "smooth", block: "center" });
    card?.querySelector<HTMLInputElement>("input[data-beat-title]")?.focus({ preventScroll: true });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        title="Escaleta"
        icon={ListOrdered}
        subtitle={`${escaleta.acts.length} ${escaleta.acts.length === 1 ? "acto" : "actos"} · ${beats.length} beats · ${formatNumber(words)} palabras`}
      >
        <PrimaryButton icon={Plus} onClick={() => edit(addAct)}>
          Nuevo acto
        </PrimaryButton>
      </ViewHeader>
      <div className="flex min-h-0 flex-1">
        <aside aria-label="Resumen de la escaleta" className="flex w-72 shrink-0 flex-col overflow-y-auto border-r border-line bg-surface-1">
          <section className="space-y-2 border-b border-line p-4">
            <label htmlFor={templateId} className="section-label block">
              Plantilla
            </label>
            <div className="flex gap-1.5">
              <select
                id={templateId}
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
                onClick={applyTemplate}
                className="rounded-md border border-line px-2 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
              >
                Aplicar plantilla
              </button>
            </div>
          </section>

          <section aria-label="Progreso de la escaleta" className="space-y-3 border-b border-line p-4">
            <h3 className="section-label">Resumen</h3>
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-ink-muted">Beats desarrollados</span>
              <span className="font-semibold tabular-nums">
                {developed} / {beats.length}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Beats desarrollados"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(ratio * 100)}
              className="h-1.5 overflow-hidden rounded-full bg-surface-3"
            >
              <div className="progress-gradient h-full rounded-full" style={{ width: percent(ratio) }} />
            </div>
            <dl className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md bg-surface-2 p-2">
                <dt className="text-ink-muted">Palabras</dt>
                <dd className="font-semibold tabular-nums">{formatNumber(words)}</dd>
              </div>
              <div className="rounded-md bg-surface-2 p-2">
                <dt className="text-ink-muted">Objetivo</dt>
                <dd className="font-semibold tabular-nums">{target ? formatNumber(target) : "—"}</dd>
              </div>
            </dl>
          </section>

          <nav aria-label="Beats" className="min-h-0 flex-1 p-2">
            <h3 className="section-label px-2 pb-1.5 pt-2">Beats</h3>
            {beats.length === 0 ? (
              <p className="px-2 text-xs text-ink-muted">Aplica una plantilla o añade secuencias y beats.</p>
            ) : (
              <ol className="space-y-0.5">
                {beats.map((beat, i) => {
                  const done = beat.linkedNodeIds.length > 0;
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
                  act={act}
                  number={i + 1}
                  range={ranges[i]!}
                  target={target ? Math.round(target * shares[i]!) : null}
                  edit={edit}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function ActCard({
  act,
  number,
  range,
  target,
  edit,
}: {
  act: ActItem;
  number: number;
  range: [number, number];
  target: number | null;
  edit: Edit;
}) {
  const wordsOf = useWordsOf();
  const developedOf = useDeveloped();
  const beats = act.sequences.flatMap((s) => s.beats);
  const words = wordsOf(linkedIds(beats));
  const ratio = beats.length > 0 ? developedOf(beats) / beats.length : 0;
  const name = `Acto ${roman(number)}`;

  return (
    <section aria-label={name} className="rounded-card border border-line bg-surface-1 shadow-lg shadow-black/20">
      <header className="flex items-center gap-4 border-b border-line p-4">
        <ProgressRing ratio={ratio} label={`Progreso del ${name.toLowerCase()}`} size={52} />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5">
            <span className="shrink-0 text-xs font-bold uppercase tracking-wider text-accent">{name}:</span>
            <InlineInput
              label={`Título del ${name.toLowerCase()}`}
              value={act.title}
              onChange={(title) => edit((s) => updateAct(s, act.id, { title }))}
              className="text-base font-semibold"
            />
          </div>
          <p className="text-xs text-ink-muted">
            {percent(range[0])} – {percent(range[1])} de la novela · {formatNumber(words)}
            {target ? ` / ≈${formatNumber(target)}` : ""} palabras
          </p>
        </div>
        <button
          type="button"
          onClick={() => edit((s) => addSequence(s, act.id))}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <Plus className="size-3.5" aria-hidden /> Secuencia
        </button>
        <IconAction
          label={`Eliminar ${name.toLowerCase()}`}
          danger
          onClick={() => {
            if (beats.length === 0 || window.confirm(`¿Eliminar el ${name.toLowerCase()} y sus ${beats.length} beats?`)) {
              edit((s) => removeAct(s, act.id));
            }
          }}
        >
          <Trash2 className="size-4" />
        </IconAction>
      </header>
      <div className="space-y-5 p-4">
        <InlineArea
          label={`Descripción del ${name.toLowerCase()}`}
          value={act.description}
          placeholder="De qué trata este acto…"
          onChange={(description) => edit((s) => updateAct(s, act.id, { description }))}
        />
        {act.sequences.length === 0 && (
          <p className="text-xs italic text-ink-muted">Sin secuencias todavía.</p>
        )}
        {act.sequences.map((sequence) => (
          <SequenceBlock key={sequence.id} sequence={sequence} edit={edit} />
        ))}
      </div>
    </section>
  );
}

function SequenceBlock({ sequence, edit }: { sequence: SequenceItem; edit: Edit }) {
  return (
    <section aria-label={`Secuencia ${sequence.title}`} className="space-y-3 border-l-2 border-accent/30 pl-4">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <InlineInput
            label="Título de la secuencia"
            value={sequence.title}
            onChange={(title) => edit((s) => updateSequence(s, sequence.id, { title }))}
            className="text-sm font-semibold"
          />
          <InlineArea
            label="Descripción de la secuencia"
            value={sequence.description}
            placeholder="Qué ocurre en esta secuencia…"
            onChange={(description) => edit((s) => updateSequence(s, sequence.id, { description }))}
          />
        </div>
        <IconAction
          label={`Eliminar secuencia ${sequence.title}`}
          danger
          onClick={() => {
            if (
              sequence.beats.length === 0 ||
              window.confirm(`¿Eliminar la secuencia «${sequence.title}» y sus ${sequence.beats.length} beats?`)
            ) {
              edit((s) => removeSequence(s, sequence.id));
            }
          }}
        >
          <Trash2 className="size-3.5" />
        </IconAction>
      </div>
      <ol className="space-y-2">
        {sequence.beats.map((beat, i) => (
          <li key={beat.id}>
            <BeatCard beat={beat} first={i === 0} last={i === sequence.beats.length - 1} edit={edit} />
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => {
          let created = "";
          edit((s) => {
            const result = addBeat(s, sequence.id);
            created = result.beatId;
            return result.state;
          });
          requestAnimationFrame(() =>
            document.querySelector<HTMLInputElement>(`#beat-${CSS.escape(created)} input[data-beat-title]`)?.select(),
          );
        }}
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-line py-2 text-xs text-ink-muted hover:border-accent/50 hover:bg-surface-2 hover:text-ink"
      >
        <Plus className="size-3.5" aria-hidden /> Añadir beat
      </button>
    </section>
  );
}

function BeatCard({ beat, first, last, edit }: { beat: BeatItem; first: boolean; last: boolean; edit: Edit }) {
  const story = useStoryStoreApi();
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const wordsOf = useWordsOf();
  const povId = useId();
  const linkId = useId();
  const set = (patch: Partial<BeatItem>) => edit((s) => updateBeat(s, beat.id, patch));
  const characters = characterIds(index);
  const scenes = manuscriptScenes(index).filter((id) => !beat.linkedNodeIds.includes(id));
  const name = beat.title || "Beat sin título";

  return (
    <article
      id={`beat-${beat.id}`}
      aria-label={name}
      className="group/beat grid gap-4 rounded-lg border border-line bg-surface-0 p-3 transition-colors hover:border-line/100 focus-within:border-accent/50 md:grid-cols-[minmax(0,1fr)_15rem]"
    >
      <div className="min-w-0 space-y-2">
        <div className="flex items-center gap-2">
          <BeatTag tag={beat.tag} />
          <input
            aria-label="Etiqueta del beat"
            value={beat.tag}
            placeholder="Etiqueta"
            onChange={(e) => set({ tag: e.target.value })}
            className="w-24 rounded bg-transparent px-1 text-[11px] text-ink-muted outline-none placeholder:text-ink-muted/50 hover:bg-surface-2 focus:bg-surface-2"
          />
          <span className="flex-1" />
          <div className="flex opacity-60 transition-opacity group-focus-within/beat:opacity-100 group-hover/beat:opacity-100">
            <IconAction label={`Subir ${name}`} disabled={first} onClick={() => edit((s) => moveBeat(s, beat.id, -1))}>
              <ArrowUp className="size-3.5" />
            </IconAction>
            <IconAction label={`Bajar ${name}`} disabled={last} onClick={() => edit((s) => moveBeat(s, beat.id, 1))}>
              <ArrowDown className="size-3.5" />
            </IconAction>
            <IconAction label={`Eliminar ${name}`} danger onClick={() => edit((s) => removeBeat(s, beat.id))}>
              <Trash2 className="size-3.5" />
            </IconAction>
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
          <MiniField label="Objetivo" value={beat.goal} onChange={(goal) => set({ goal })} />
          <MiniField label="Conflicto" value={beat.conflict} onChange={(conflict) => set({ conflict })} />
          <MiniField label="Desenlace" value={beat.outcome} onChange={(outcome) => set({ outcome })} />
        </div>
      </div>

      <div className="space-y-3 border-line md:border-l md:pl-4">
        <div className="space-y-1">
          <label htmlFor={povId} className="section-label block">
            Punto de vista
          </label>
          <select
            id={povId}
            value={beat.povCharacterId ?? ""}
            onChange={(e) => set({ povCharacterId: e.target.value || null })}
            className="w-full rounded-md border border-line bg-surface-1 px-2 py-1 text-xs outline-none focus:border-accent/70"
          >
            <option value="">Sin fijar</option>
            {characters.map((id) => (
              <option key={id} value={id}>
                {titleOf(index, id)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between">
            <span className="section-label">Escenas</span>
            <span className="text-[11px] tabular-nums text-ink-muted">{formatNumber(wordsOf(beat.linkedNodeIds))} pal.</span>
          </div>
          {beat.linkedNodeIds.length > 0 && (
            <ul aria-label={`Escenas de ${name}`} className="flex flex-wrap gap-1">
              {beat.linkedNodeIds.map((id) => (
                <li
                  key={id}
                  className="flex max-w-full items-center rounded-md border border-line bg-surface-2 text-xs"
                >
                  <button
                    type="button"
                    title="Abrir en el editor"
                    onClick={() => {
                      story.getState().setSection("writing");
                      binder.getState().reveal(id);
                    }}
                    className="flex min-w-0 items-center gap-1 py-0.5 pl-1.5 hover:text-accent"
                  >
                    <FileText className="size-3 shrink-0" aria-hidden />
                    <span className="truncate">{titleOf(index, id)}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Desvincular ${titleOf(index, id)}`}
                    onClick={() => set({ linkedNodeIds: beat.linkedNodeIds.filter((x) => x !== id) })}
                    className="rounded p-0.5 text-ink-muted hover:text-ink"
                  >
                    <X className="size-3" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label htmlFor={linkId} className="sr-only">
            Vincular escena
          </label>
          <select
            id={linkId}
            value=""
            disabled={scenes.length === 0}
            onChange={(e) => e.target.value && set({ linkedNodeIds: [...beat.linkedNodeIds, e.target.value] })}
            className="w-full rounded-md border border-dashed border-line bg-transparent px-2 py-1 text-xs text-ink-muted outline-none focus:border-accent/70"
          >
            <option value="">+ Vincular escena…</option>
            {scenes.map((id) => (
              <option key={id} value={id}>
                {titleOf(index, id)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </article>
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

function MiniField({ label, value, onChange }: { label: string; value: string; onChange(value: string): void }) {
  const id = useId();
  return (
    <div className="rounded-md bg-surface-1 px-2 py-1.5">
      <label htmlFor={id} className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={2}
        placeholder="—"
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
