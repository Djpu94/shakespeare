import { ChevronLeft, ChevronRight, Plus, Snowflake, Trash2, UserPlus, Wand2 } from "lucide-react";
import { useId, useState } from "react";

import type { SnowflakeScene, SnowflakeState } from "../../../types/backend";
import { childrenOf } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import {
  characterIds,
  emptySnowflakeScene,
  localId,
  SENTENCE_TITLES,
  sceneContainers,
  SNOWFLAKE_STEPS,
  titleOf,
} from "../storyModel";
import { characterOf, plotLinesOf, snowflakeOf, useStory, useStoryStoreApi } from "../storyStore";
import { fieldDef, withField } from "../sheetTemplates";
import { EmptyState, OneLineField, TextField } from "./storyFields";

/** Asistente del método Snowflake: de la premisa a las escenas del binder. */
export function SnowflakeWizard() {
  const story = useStoryStoreApi();
  const snowflake = useStory(snowflakeOf);
  if (!snowflake) return <EmptyState>Cargando…</EmptyState>;
  const step = Math.min(Math.max(snowflake.step, 1), SNOWFLAKE_STEPS.length);
  const info = SNOWFLAKE_STEPS[step - 1]!;
  const go = (to: number) => story.getState().updateSnowflake({ step: to });

  return (
    <div className="flex h-full min-h-0 flex-col @min-[46rem]/view:flex-row">
      <nav aria-label="Pasos del Snowflake" className="flex shrink-0 flex-col gap-1 border-b border-line bg-surface-1 px-3 py-3 @min-[46rem]/view:w-[250px] @min-[46rem]/view:border-r @min-[46rem]/view:border-b-0 @min-[46rem]/view:py-5">
        <p className="serif-title mx-2.5 flex items-center gap-2 text-lg">
          <Snowflake className="size-4 text-accent" aria-hidden /> Método Snowflake
        </p>
        <p className="mx-2.5 text-[12.5px] text-ink-muted">
          Paso {step} de {SNOWFLAKE_STEPS.length}
        </p>
        <div className="mx-2.5 mt-1.5 mb-3 h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-accent" style={{ width: `${((step - 1) / (SNOWFLAKE_STEPS.length - 1)) * 100}%` }} />
        </div>
        <ol className="no-scrollbar flex gap-1 overflow-x-auto @min-[46rem]/view:flex-col">
          {SNOWFLAKE_STEPS.map((s) => {
            const current = s.step === step;
            const done = s.step < step;
            return (
              <li key={s.step} className="shrink-0">
                <button
                  type="button"
                  aria-label={`${s.step}. ${s.title}`}
                  aria-current={current ? "step" : undefined}
                  onClick={() => go(s.step)}
                  className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] transition-colors ${
                    current ? "bg-surface-0 font-semibold text-ink" : done ? "text-ink hover:bg-surface-2/70" : "text-ink-muted hover:bg-surface-2/70"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid size-6 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums ${
                      current
                        ? "bg-accent-soft text-accent-strong shadow-[inset_0_0_0_1.5px_var(--color-accent)]"
                        : done
                          ? "bg-accent text-white"
                          : "border-[1.5px] border-line-strong text-ink-muted"
                    }`}
                  >
                    {done ? "✓" : s.step}
                  </span>
                  <span aria-hidden>{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <section aria-label={`Paso ${step}: ${info.title}`} className="mx-auto max-w-3xl space-y-4 px-5 py-5 @min-[46rem]/view:px-8 @min-[46rem]/view:py-7">
          <header>
            <h2 className="serif-title text-[1.625rem] leading-tight">{info.title}</h2>
            <p className="mt-1.5 text-[13.5px] leading-normal text-ink-muted">{info.hint}</p>
          </header>
          {step === 1 && <PremiseStep snowflake={snowflake} />}
          {step === 2 && <ParagraphStep snowflake={snowflake} />}
          {step === 3 && <CharactersStep />}
          {step === 4 && <ExpandStep snowflake={snowflake} />}
          {step === 5 && <ScenesStep snowflake={snowflake} />}
          <footer className="flex justify-between border-t border-line pt-4">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => go(step - 1)}
              className="btn"
            >
              <ChevronLeft className="size-4" aria-hidden /> Anterior
            </button>
            <button
              type="button"
              disabled={step === SNOWFLAKE_STEPS.length}
              onClick={() => go(step + 1)}
              className="btn btn-primary"
            >
              Siguiente <ChevronRight className="size-4" aria-hidden />
            </button>
          </footer>
        </section>
      </div>
    </div>
  );
}

function PremiseStep({ snowflake }: { snowflake: SnowflakeState }) {
  const story = useStoryStoreApi();
  const words = snowflake.premise.trim() ? snowflake.premise.trim().split(/\s+/).length : 0;
  return (
    <TextField
      label="Premisa"
      rows={3}
      value={snowflake.premise}
      placeholder="Una bióloga marina debe…, pero…"
      hint={`${words} palabras · conviene no pasar de 25.`}
      onChange={(premise) => story.getState().updateSnowflake({ premise })}
    />
  );
}

function ParagraphStep({ snowflake }: { snowflake: SnowflakeState }) {
  const story = useStoryStoreApi();
  const set = (i: number, text: string) =>
    story.getState().updateSnowflake({ paragraph: snowflake.paragraph.map((t, k) => (k === i ? text : t)) });
  return (
    <div className="space-y-3">
      {snowflake.premise && (
        <blockquote className="rounded-xl border border-dashed border-line-strong bg-panel px-3.5 py-3 font-serif text-base leading-normal text-ink-soft italic">
          «{snowflake.premise}»
        </blockquote>
      )}
      {SENTENCE_TITLES.map((title, i) => (
        <TextField key={title} label={title} rows={2} value={snowflake.paragraph[i] ?? ""} onChange={(t) => set(i, t)} />
      ))}
    </div>
  );
}

function CharactersStep() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const ids = characterIds(index);

  const create = async () => {
    const root = index.roots.characters;
    if (!root) return;
    await binder.getState().insertNode(root, "character", "Nuevo personaje", childrenOf(index, root).length);
  };

  return (
    <div className="space-y-3">
      {ids.length === 0 && <p className="text-sm text-ink-muted">Aún no hay personajes.</p>}
      {ids.map((id) => (
        <CharacterSummary key={id} nodeId={id} />
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void create()}
          className="btn btn-sm"
        >
          <UserPlus className="size-3.5" aria-hidden /> Añadir personaje
        </button>
        <button
          type="button"
          onClick={() => story.getState().setSection("characters")}
          className="btn btn-ghost btn-sm"
        >
          Abrir fichas completas
        </button>
      </div>
    </div>
  );
}

/** Los campos que pide el paso 3 del método. */
const SNOWFLAKE_FIELDS = ["motivation", "goal", "conflict", "arc"] as const;

function CharacterSummary({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const sheet = useStory((s) => characterOf(s, nodeId));
  const custom = useStory((s) => s.story?.templates?.fields);
  const title = useBinder((s) => titleOf(s.index, nodeId));
  return (
    <fieldset aria-label={title} className="space-y-2.5 rounded-xl border border-line bg-surface-0 px-4 pt-1 pb-3.5">
      <legend className="serif-title px-1 text-base">{title}</legend>
      <OneLineField nodeId={nodeId} />
      <div className="grid gap-2 sm:grid-cols-2">
        {SNOWFLAKE_FIELDS.map((id) => {
          const value = sheet.fields[id];
          return (
            <TextField
              key={id}
              label={fieldDef(id, undefined, custom).label}
              rows={2}
              value={typeof value === "string" ? value : ""}
              onChange={(text) =>
                story.getState().updateCharacter(nodeId, { fields: withField(sheet.fields, id, text) })
              }
            />
          );
        })}
      </div>
    </fieldset>
  );
}

function ExpandStep({ snowflake }: { snowflake: SnowflakeState }) {
  const story = useStoryStoreApi();
  const set = (i: number, text: string) =>
    story.getState().updateSnowflake({ expanded: snowflake.expanded.map((t, k) => (k === i ? text : t)) });
  return (
    <div className="space-y-4">
      {SENTENCE_TITLES.map((title, i) => (
        <div key={title} className="space-y-1">
          <p className="text-sm text-ink-muted">
            <span className="font-medium text-ink">{title}:</span> {snowflake.paragraph[i] || <em>sin escribir</em>}
          </p>
          <TextField label={`${title} ampliado`} rows={4} value={snowflake.expanded[i] ?? ""} onChange={(t) => set(i, t)} />
        </div>
      ))}
    </div>
  );
}

function ScenesStep({ snowflake }: { snowflake: SnowflakeState }) {
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const lines = useStory(plotLinesOf);
  const busy = useStory((s) => s.busy);
  const notice = useStory((s) => s.notice);
  const containers = sceneContainers(index);
  const [parentId, setParentId] = useState<string>("");
  const parentSelect = useId();
  const characters = characterIds(index);

  const setScenes = (scenes: SnowflakeScene[]) => story.getState().updateSnowflake({ scenes });
  const update = (id: string, patch: Partial<SnowflakeScene>) =>
    setScenes(snowflake.scenes.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  /** Una escena por cada frase que aún no tenga ninguna. */
  const seed = () =>
    setScenes([
      ...snowflake.scenes,
      ...SENTENCE_TITLES.flatMap((title, i) =>
        snowflake.scenes.some((s) => s.sentence === i)
          ? []
          : [{ ...emptySnowflakeScene(localId(), i), title, summary: snowflake.paragraph[i] ?? "" }],
      ),
    ]);
  const pending = snowflake.scenes.filter((s) => !s.nodeId || !index.nodes[s.nodeId]).length;

  return (
    <div className="space-y-4">
      {snowflake.scenes.length === 0 && <p className="text-sm text-ink-muted">Aún no hay escenas en la lista.</p>}
      <ol className="space-y-3">
        {snowflake.scenes.map((scene, n) => {
          const generated = scene.nodeId && index.nodes[scene.nodeId];
          return (
            <li key={scene.id} aria-label={`Escena ${n + 1}`} className="space-y-2.5 rounded-xl border border-line bg-surface-0 p-3.5">
              <div className="flex items-center gap-2">
                <span className="text-xs tabular-nums text-ink-muted">{n + 1}.</span>
                <input
                  aria-label="Título de la escena"
                  value={scene.title}
                  placeholder={`Escena ${n + 1}`}
                  onChange={(e) => update(scene.id, { title: e.target.value })}
                  className="min-w-0 flex-1 rounded-md bg-transparent px-1.5 font-serif text-base font-semibold outline-none hover:bg-surface-1 focus:bg-surface-0 focus:ring-2 focus:ring-accent-soft focus:outline-1 focus:outline-accent"
                />
                {generated ? (
                  <span className="shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] text-accent-strong" title="Creada en el binder">
                    En el binder: {titleOf(index, scene.nodeId)}
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Quitar escena ${n + 1} de la lista`}
                  onClick={() => setScenes(snowflake.scenes.filter((s) => s.id !== scene.id))}
                  className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-danger-ink"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </div>
              <TextField label="Resumen" rows={2} value={scene.summary} onChange={(summary) => update(scene.id, { summary })} />
              <div className="grid gap-2 sm:grid-cols-3">
                <MiniSelect
                  label="Frase del párrafo"
                  value={scene.sentence === null ? "" : String(scene.sentence)}
                  options={SENTENCE_TITLES.map((t, i) => ({ value: String(i), label: t }))}
                  onChange={(v) => update(scene.id, { sentence: v === "" ? null : Number(v) })}
                />
                <MiniSelect
                  label="Punto de vista"
                  value={scene.characterId ?? ""}
                  options={characters.map((id) => ({ value: id, label: titleOf(index, id) }))}
                  onChange={(v) => update(scene.id, { characterId: v || null })}
                />
                <MiniSelect
                  label="Trama"
                  value={scene.plotLineId ?? ""}
                  options={lines.map((l) => ({ value: l.id, label: l.title }))}
                  onChange={(v) => update(scene.id, { plotLineId: v || null })}
                />
              </div>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setScenes([...snowflake.scenes, emptySnowflakeScene(localId())])}
          className="btn btn-dashed btn-sm"
        >
          <Plus className="size-3.5" aria-hidden /> Añadir escena
        </button>
        <button
          type="button"
          onClick={seed}
          className="btn btn-sm"
        >
          Una escena por frase del párrafo
        </button>
      </div>

      <section aria-label="Volcar al proyecto" className="space-y-3 rounded-lg border border-accent-line bg-accent-soft px-4 py-3.5">
        <h3 className="serif-title text-base">Volcar al proyecto</h3>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor={parentSelect} className="section-label block">
              Crear las escenas en
            </label>
            <select
              id={parentSelect}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="field h-9 bg-surface-0 text-[13px]"
            >
              {containers.map((id, i) => (
                <option key={id} value={i === 0 ? "" : id}>
                  {titleOf(index, id)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            disabled={busy || snowflake.scenes.length === 0}
            onClick={() => void story.getState().generateScenes(parentId || null)}
            className="btn btn-primary"
          >
            <Wand2 className="size-3.5" aria-hidden />
            {pending > 0 ? `Generar ${pending} ${pending === 1 ? "escena" : "escenas"} en el binder` : "Actualizar escenas del binder"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void story.getState().generateOutline()}
            className="btn"
          >
            Crear escaleta y trama principal
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">
          Las escenas ya creadas no se duplican: si no cambiaste su sinopsis en el binder, se actualiza con el resumen.
          La escaleta recibe un beat por frase del párrafo; de la trama principal solo se completa lo que esté vacío.
        </p>
        {notice && (
          <p role="status" className="text-xs text-accent-strong">
            {notice}
          </p>
        )}
      </section>
    </div>
  );
}

function MiniSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange(value: string): void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[11px] text-ink-muted">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-md border border-line bg-surface-0 px-2 py-1 text-xs outline-none focus:border-accent/70"
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}
