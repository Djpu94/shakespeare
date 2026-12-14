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
import { EmptyState, TextField } from "./storyFields";

/** Asistente del método Snowflake: de la premisa a las escenas del binder. */
export function SnowflakeWizard() {
  const story = useStoryStoreApi();
  const snowflake = useStory(snowflakeOf);
  if (!snowflake) return <EmptyState>Cargando…</EmptyState>;
  const step = Math.min(Math.max(snowflake.step, 1), SNOWFLAKE_STEPS.length);
  const info = SNOWFLAKE_STEPS[step - 1]!;
  const go = (to: number) => story.getState().updateSnowflake({ step: to });

  return (
    <div className="flex h-full min-h-0 flex-col">
      <nav
        aria-label="Pasos del Snowflake"
        className="flex shrink-0 items-center gap-3 border-b border-line bg-surface-1 px-4 py-2"
      >
        <span aria-hidden className="grid size-7 place-items-center rounded-md bg-accent/10 text-accent">
          <Snowflake className="size-4" />
        </span>
        <ol className="flex flex-wrap items-center gap-1">
          {SNOWFLAKE_STEPS.map((s, i) => {
            const current = s.step === step;
            const done = s.step < step;
            return (
              <li key={s.step} className="flex items-center gap-1">
                {i > 0 && <span aria-hidden className={`h-px w-4 ${done || current ? "bg-accent/60" : "bg-line"}`} />}
                <button
                  type="button"
                  aria-label={`${s.step}. ${s.title}`}
                  aria-current={current ? "step" : undefined}
                  onClick={() => go(s.step)}
                  className={`flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-xs transition-colors ${
                    current ? "bg-surface-3 text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <span
                    aria-hidden
                    className={`grid size-5 place-items-center rounded-full text-[10px] font-semibold tabular-nums ${
                      current ? "bg-accent text-accent-ink" : done ? "bg-accent/20 text-accent" : "bg-surface-3"
                    }`}
                  >
                    {s.step}
                  </span>
                  <span aria-hidden>{s.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <section aria-label={`Paso ${step}: ${info.title}`} className="mx-auto max-w-3xl space-y-4 p-6">
          <header>
            <h2 className="text-lg font-semibold">
              Paso {step}: {info.title}
            </h2>
            <p className="text-sm text-ink-muted">{info.hint}</p>
          </header>
          {step === 1 && <PremiseStep snowflake={snowflake} />}
          {step === 2 && <ParagraphStep snowflake={snowflake} />}
          {step === 3 && <CharactersStep />}
          {step === 4 && <ExpandStep snowflake={snowflake} />}
          {step === 5 && <ScenesStep snowflake={snowflake} />}
          <footer className="flex justify-between border-t border-line pt-3">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => go(step - 1)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
            >
              <ChevronLeft className="size-4" aria-hidden /> Anterior
            </button>
            <button
              type="button"
              disabled={step === SNOWFLAKE_STEPS.length}
              onClick={() => go(step + 1)}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-sm text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-30"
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
        <blockquote className="border-l-2 border-accent/60 pl-3 text-sm italic text-ink-muted">{snowflake.premise}</blockquote>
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
          className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <UserPlus className="size-3.5" aria-hidden /> Añadir personaje
        </button>
        <button
          type="button"
          onClick={() => story.getState().setSection("characters")}
          className="rounded-md px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Abrir fichas completas
        </button>
      </div>
    </div>
  );
}

function CharacterSummary({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const sheet = useStory((s) => characterOf(s, nodeId));
  const title = useBinder((s) => titleOf(s.index, nodeId));
  const update = (patch: Partial<typeof sheet>) => story.getState().updateCharacter(nodeId, patch);
  return (
    <fieldset aria-label={title} className="space-y-2 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-medium">{title}</legend>
      <TextField label="En una frase" rows={1} value={sheet.summary} onChange={(summary) => update({ summary })} />
      <div className="grid gap-2 sm:grid-cols-2">
        <TextField label="Motivación" rows={2} value={sheet.motivation} onChange={(motivation) => update({ motivation })} />
        <TextField label="Meta" rows={2} value={sheet.goal} onChange={(goal) => update({ goal })} />
        <TextField label="Conflicto" rows={2} value={sheet.conflict} onChange={(conflict) => update({ conflict })} />
        <TextField label="Arco" rows={2} value={sheet.arc} onChange={(arc) => update({ arc })} />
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
            <li key={scene.id} aria-label={`Escena ${n + 1}`} className="space-y-2 rounded-lg border border-line p-3">
              <div className="flex items-center gap-2">
                <span className="text-xs tabular-nums text-ink-muted">{n + 1}.</span>
                <input
                  aria-label="Título de la escena"
                  value={scene.title}
                  placeholder={`Escena ${n + 1}`}
                  onChange={(e) => update(scene.id, { title: e.target.value })}
                  className="min-w-0 flex-1 rounded bg-transparent px-1 text-sm font-medium outline-none hover:bg-surface-2 focus:bg-surface-2 focus:ring-1 focus:ring-accent/60"
                />
                {generated ? (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300" title="Creada en el binder">
                    En el binder: {titleOf(index, scene.nodeId)}
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Quitar escena ${n + 1} de la lista`}
                  onClick={() => setScenes(snowflake.scenes.filter((s) => s.id !== scene.id))}
                  className="rounded p-1 text-ink-muted hover:bg-surface-2 hover:text-ink"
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
          className="flex items-center gap-1 rounded-md border border-line px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          <Plus className="size-3.5" aria-hidden /> Añadir escena
        </button>
        <button
          type="button"
          onClick={seed}
          className="rounded-md border border-line px-2 py-1 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink"
        >
          Una escena por frase del párrafo
        </button>
      </div>

      <section aria-label="Volcar al proyecto" className="space-y-3 rounded-lg border border-accent/40 bg-accent/5 p-3">
        <h3 className="text-sm font-medium">Volcar al proyecto</h3>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <label htmlFor={parentSelect} className="block text-xs text-ink-muted">
              Crear las escenas en
            </label>
            <select
              id={parentSelect}
              value={parentId}
              onChange={(e) => setParentId(e.target.value)}
              className="rounded-md border border-line bg-surface-0 px-2 py-1.5 text-xs outline-none focus:border-accent/70"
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
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-ink hover:bg-accent/90 disabled:opacity-40"
          >
            <Wand2 className="size-3.5" aria-hidden />
            {pending > 0 ? `Generar ${pending} ${pending === 1 ? "escena" : "escenas"} en el binder` : "Actualizar escenas del binder"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void story.getState().generateOutline()}
            className="rounded-md border border-line px-3 py-1.5 text-xs hover:bg-surface-2"
          >
            Crear escaleta y trama principal
          </button>
        </div>
        <p className="text-[11px] text-ink-muted">
          Las escenas ya creadas no se duplican: si no cambiaste su sinopsis en el binder, se actualiza con el resumen.
          La escaleta recibe un beat por frase del párrafo; de la trama principal solo se completa lo que esté vacío.
        </p>
        {notice && (
          <p role="status" className="text-xs text-emerald-300">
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
