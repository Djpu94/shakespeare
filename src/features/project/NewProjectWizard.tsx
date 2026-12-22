import { BookOpen, Check, Clapperboard, FileText, ShieldCheck, Square } from "lucide-react";
import { useState, type ReactNode } from "react";

import type { EscaletaTemplate } from "../../types/backend";
import { formatNumber } from "../stats/statsModel";
import { Modal } from "../shell/Modal";
import { useProjectStore } from "./projectStore";
import { kindLabel, type ProjectKind } from "./recentProjects";

const KINDS: { value: ProjectKind; title: string; hint: string; icon: ReactNode; tone: string; template: EscaletaTemplate }[] = [
  { value: "novel", title: "Novela", hint: "Capítulos, escenas, personajes y mundo.", icon: <BookOpen className="size-[18px]" />, tone: "bg-danger-soft text-danger-ink", template: "save_the_cat" },
  { value: "script", title: "Guion", hint: "Actos, secuencias y escenas para pantalla.", icon: <Clapperboard className="size-[18px]" />, tone: "bg-info-soft text-info-ink", template: "three_act" },
  { value: "essay", title: "Ensayo o no ficción", hint: "Partes, secciones e investigación.", icon: <FileText className="size-[18px]" />, tone: "bg-plum-soft text-plum-ink", template: "custom" },
  { value: "blank", title: "En blanco", hint: "Sin plantillas; lo organizas tú.", icon: <Square className="size-[18px]" />, tone: "bg-surface-1 text-ink-soft", template: "custom" },
];

const STRUCTURES: { value: EscaletaTemplate; title: string; hint: string; summary: string; bars: [number, string][] }[] = [
  {
    value: "three_act",
    title: "Tres actos",
    hint: "Planteamiento, confrontación y resolución.",
    summary: "Tres actos",
    bars: [[25, "#E7C3AE"], [50, "#BFD3E2"], [25, "#C6D9CC"]],
  },
  {
    value: "save_the_cat",
    title: "Save the Cat · 15 beats",
    hint: "Ritmo muy marcado: catalizador, punto medio, todo está perdido…",
    summary: "Save the Cat · 3 actos, 15 beats",
    bars: [...Array<[number, string]>(4).fill([1, "#B5603A"]), ...Array<[number, string]>(7).fill([1, "#3F6B8A"]), ...Array<[number, string]>(4).fill([1, "#1F4D3A"])],
  },
  {
    value: "heros_journey",
    title: "Viaje del héroe",
    hint: "12 etapas: llamada, umbral, prueba y regreso.",
    summary: "Viaje del héroe · 12 etapas",
    bars: [[3, "#E7C3AE"], [6, "#BFD3E2"], [3, "#C6D9CC"]],
  },
  {
    value: "custom",
    title: "Escaleta libre",
    hint: "Empieza vacía y añade actos y beats a tu manera.",
    summary: "Escaleta libre",
    bars: [],
  },
];

const GOALS: [string, number][] = [
  ["Relato", 10_000],
  ["Novela corta", 40_000],
  ["Novela", 60_000],
  ["Épica", 120_000],
];

const STEPS = ["Lo básico", "Estructura", "Revisar"];

/** Asistente «Nuevo proyecto» en tres pasos (tablero p18–p20). */
export function NewProjectWizard({ onClose }: { onClose(): void }) {
  const busy = useProjectStore((s) => s.busy);
  const error = useProjectStore((s) => s.error);
  const { createProject, pickFolder } = useProjectStore.getState();
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [parentDir, setParentDir] = useState<string | null>(null);
  const [kind, setKind] = useState<ProjectKind>("novel");
  const [premise, setPremise] = useState("");
  const [template, setTemplate] = useState<EscaletaTemplate>("save_the_cat");
  const [goal, setGoal] = useState<number | null>(60_000);
  const [touchedTemplate, setTouchedTemplate] = useState(false);

  const name = title.trim();
  const canNext = name.length > 0 && parentDir !== null;
  const structure = STRUCTURES.find((s) => s.value === template)!;

  const chooseFolder = async () => {
    const dir = await pickFolder("Carpeta donde crear el proyecto");
    if (dir) setParentDir(dir);
  };

  const [openFirst, setOpenFirst] = useState(true);

  const create = async (opts?: { defaults?: boolean }) => {
    if (!canNext) return;
    const defaults = opts?.defaults ?? false;
    const ok = await createProject({
      title: name,
      parentDir: parentDir!,
      kind,
      premise,
      template: defaults ? KINDS.find((k) => k.value === kind)!.template : template,
      targetWords: defaults ? null : goal,
      openFirstScene: defaults || openFirst,
    });
    if (ok) onClose();
  };

  const pickKind = (value: ProjectKind) => {
    setKind(value);
    if (!touchedTemplate) setTemplate(KINDS.find((k) => k.value === value)!.template);
  };

  const header = (
    <div className="flex flex-col gap-4 border-b border-line-soft px-6.5 pt-5.5 pb-4.5">
      <div className="flex items-center">
        <h2 id="new-project-title" className="serif-title text-2xl">
          Nuevo proyecto
        </h2>
        <button type="button" aria-label="Cerrar" onClick={onClose} className="btn btn-ghost btn-icon ml-auto text-lg text-ink-muted">
          ×
        </button>
      </div>
      <ol className="flex items-center gap-2.5 text-[13px]" aria-label="Pasos">
        {STEPS.map((label, i) => (
          <li key={label} className="contents">
            {i > 0 && <span aria-hidden className={`h-0.5 flex-1 ${i <= step ? "bg-accent/50" : "bg-line"}`} />}
            <span
              aria-current={i === step ? "step" : undefined}
              className={`inline-grid size-[26px] place-items-center rounded-full text-xs font-bold ${
                i < step ? "bg-accent-soft text-accent-strong" : i === step ? "bg-accent text-white" : "border-[1.5px] border-line-strong text-ink-muted"
              }`}
            >
              {i < step ? <Check className="size-3.5" aria-hidden /> : i + 1}
            </span>
            <span className={i === step ? "font-semibold" : "text-ink-muted"}>{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );

  const footer = (
    <>
      {step === 0 ? (
        <button type="button" className="btn h-10" onClick={onClose}>
          Cancelar
        </button>
      ) : (
        <button type="button" className="btn h-10" onClick={() => setStep(step - 1)} disabled={busy}>
          ← Atrás
        </button>
      )}
      {step === 0 && (
        <button
          type="button"
          disabled={!canNext || busy}
          onClick={() => void create({ defaults: true })}
          className="ml-auto text-[13px] font-semibold text-accent hover:text-accent-strong disabled:opacity-40"
        >
          Crear con lo predeterminado
        </button>
      )}
      {step < 2 ? (
        <button type="button" className={`btn btn-primary h-10 px-4 ${step === 0 ? "" : "ml-auto"}`} disabled={!canNext} onClick={() => setStep(step + 1)}>
          Siguiente →
        </button>
      ) : (
        <button type="button" className="btn btn-primary ml-auto h-11 px-5.5" disabled={!canNext || busy} onClick={() => void create()}>
          {busy ? "Creando…" : "Crear proyecto"}
        </button>
      )}
    </>
  );

  return (
    <Modal onClose={onClose} header={header} footer={footer} width="max-w-[44rem]" labelledBy="new-project-title" bodyClassName="px-6.5 py-5" closeOnBackdrop={false}>
      {step === 0 && (
        <div className="flex flex-col gap-4">
          <Field label="Nombre del proyecto">
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="La travesía del Ocre"
              className="field h-[42px] bg-surface-0 text-sm font-normal"
            />
          </Field>
          <Field as="div" label="Dónde guardarlo" hint="Es una carpeta normal: puedes copiarla o respaldarla cuando quieras.">
            <div className="flex gap-2">
              <div
                className={`field flex h-[42px] flex-1 items-center truncate bg-panel text-sm font-normal ${parentDir ? "text-ink-soft" : "text-ink-muted"}`}
                title={parentDir ?? undefined}
              >
                {parentDir ? `${parentDir}${name ? ` › ${name}.skakespeare` : ""}` : "Elige una carpeta…"}
              </div>
              <button type="button" className="btn h-[42px]" onClick={() => void chooseFolder()}>
                {parentDir ? "Cambiar…" : "Elegir…"}
              </button>
            </div>
          </Field>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-[13px] font-semibold text-ink-soft">¿Qué vas a escribir?</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {KINDS.map((k) => {
                const on = kind === k.value;
                return (
                  <button
                    key={k.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => pickKind(k.value)}
                    className={`flex items-start gap-3 rounded-lg p-3.5 text-left transition-colors ${
                      on ? "border-[1.5px] border-accent bg-accent-soft" : "border border-line bg-surface-0 hover:border-line-strong"
                    }`}
                  >
                    <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${k.tone}`}>{k.icon}</span>
                    <span>
                      <b className="block text-sm font-semibold">{k.title}</b>
                      <span className="text-[12.5px] leading-snug text-ink-muted">{k.hint}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>
          <Field label="Una línea sobre la historia" hint="Opcional · servirá como premisa en el método Snowflake" hintFirst>
            <textarea
              value={premise}
              onChange={(e) => setPremise(e.target.value)}
              rows={2}
              placeholder="Intriga marítima sobre las rutas comerciales del Ocre."
              className="field resize-none bg-surface-0 text-sm font-normal"
            />
          </Field>
          {error && <ErrorNote message={error.message} />}
        </div>
      )}

      {step === 1 && (
        <div className="flex flex-col gap-2.5">
          <p className="mb-1 text-[13px] text-ink-muted">
            Crea los actos y beats en la Escaleta. Puedes cambiarla después.
          </p>
          <div role="radiogroup" aria-label="Estructura" className="flex flex-col gap-2.5">
            {STRUCTURES.map((s) => {
              const on = template === s.value;
              return (
                <button
                  key={s.value}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setTemplate(s.value);
                    setTouchedTemplate(true);
                  }}
                  className={`flex items-center gap-4 rounded-lg px-4 py-3.5 text-left transition-colors ${
                    on ? "border-[1.5px] border-accent bg-accent-soft" : "border border-line bg-surface-0 hover:border-line-strong"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <b className="block text-sm font-semibold">
                      {s.title}
                      {on && <span className="ml-1.5 rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-accent-strong">Elegida</span>}
                    </b>
                    <span className="text-[12.5px] text-ink-muted">{s.hint}</span>
                  </span>
                  <span aria-hidden className="flex h-2 w-[180px] shrink-0 gap-[3px] max-sm:hidden">
                    {s.bars.length === 0 ? (
                      <i className="h-2 flex-1 rounded-[3px] border-[1.5px] border-dashed border-line-strong" />
                    ) : (
                      s.bars.map(([flex, color], i) => <i key={i} className="h-2 rounded-[3px]" style={{ flex, background: color }} />)
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="section-label mt-3">Carpetas iniciales del Binder</p>
          <div className="flex flex-wrap gap-2">
            {["Manuscrito", "Personajes", "Mundo", "Investigación", "Papelera"].map((f) => (
              <span key={f} className="inline-flex items-center gap-2 rounded-full border border-line bg-surface-0 px-3 py-1.5 text-[12.5px] text-ink-soft">
                <span className="grid size-4 place-items-center rounded-[4px] bg-accent text-[10px] text-white">✓</span>
                {f}
              </span>
            ))}
          </div>
          <p className="text-xs text-ink-muted">Todos los proyectos empiezan con estas carpetas; puedes añadir otras desde el binder.</p>
        </div>
      )}

      {step === 2 && (
        <div className="flex flex-col gap-4">
          <dl className="overflow-hidden rounded-lg border border-line bg-white">
            <ReviewRow term="Nombre" value={name} onEdit={() => setStep(0)} />
            <ReviewRow term="Tipo" value={kindLabel(kind)} onEdit={() => setStep(0)} />
            <ReviewRow term="Estructura" value={structure.summary} onEdit={() => setStep(1)} />
            {premise.trim() && <ReviewRow term="Premisa" value={premise.trim()} onEdit={() => setStep(0)} />}
            <ReviewRow term="Ubicación" value={`${parentDir ?? ""} › ${name}.skakespeare`} onEdit={() => void chooseFolder()} action="Cambiar" last />
          </dl>
          <div className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            <span>
              Meta de palabras del manuscrito <span className="text-xs font-normal text-ink-muted">Opcional</span>
            </span>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={0}
                step={1000}
                value={goal ?? ""}
                onChange={(e) => setGoal(e.target.value === "" ? null : Math.max(0, Number(e.target.value)))}
                aria-label="Meta de palabras"
                className="field h-[42px] w-40 bg-surface-0 text-sm font-medium tabular-nums"
              />
              <span className="font-normal text-ink-muted">
                {goal ? `palabras · unas ${formatNumber(Math.round(goal / 250))} páginas` : "sin meta"}
              </span>
            </div>
            <div className="mt-0.5 flex flex-wrap gap-1.5">
              {GOALS.map(([label, words]) => {
                const on = goal === words;
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setGoal(words)}
                    className={`rounded-full border px-2.5 py-1 text-xs ${
                      on ? "border-accent bg-accent-soft font-semibold text-accent-strong" : "border-line font-medium text-ink-soft hover:bg-surface-1"
                    }`}
                  >
                    {label} {formatNumber(words)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="flex items-start gap-3 rounded-lg border border-accent-line bg-accent-soft px-4 py-3.5 text-[13px] leading-normal text-[#2E4A3E]">
            <ShieldCheck className="mt-0.5 size-[18px] shrink-0 text-accent" aria-hidden />
            <span>Crearemos una carpeta en tu equipo con tus textos en archivos que cualquier editor puede abrir. Nada sale de tu equipo.</span>
          </div>
          <label className="flex items-center gap-2.5 text-[13px] font-medium text-ink-soft">
            <input type="checkbox" checked={openFirst} onChange={(e) => setOpenFirst(e.target.checked)} className="size-4 accent-[var(--color-accent)]" />
            Abrir el proyecto al crearlo, en la primera escena
          </label>
          {error && <ErrorNote message={error.message} />}
        </div>
      )}
    </Modal>
  );
}

function Field({
  label,
  hint,
  hintFirst,
  as: Tag = "label",
  children,
}: {
  label: string;
  hint?: string;
  hintFirst?: boolean;
  /** `div` cuando dentro hay un botón (un <label> lo etiquetaría). */
  as?: "label" | "div";
  children: ReactNode;
}) {
  return (
    <Tag className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
      {label}
      {hint && hintFirst && <span className="-mt-1 text-xs font-normal text-ink-muted">{hint}</span>}
      {children}
      {hint && !hintFirst && <span className="text-xs font-normal text-ink-muted">{hint}</span>}
    </Tag>
  );
}

function ReviewRow({ term, value, onEdit, action = "Editar", last }: { term: string; value: string; onEdit(): void; action?: string; last?: boolean }) {
  return (
    <div className={`grid grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 text-[13.5px] ${last ? "" : "border-b border-line-soft"}`}>
      <dt className="text-ink-muted">{term}</dt>
      <dd className="truncate font-medium" title={value}>
        {value}
      </dd>
      <button type="button" onClick={onEdit} className="text-[13px] font-semibold text-accent hover:text-accent-strong">
        {action}
      </button>
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p role="alert" className="rounded-xl border border-danger-line bg-danger-tint px-3.5 py-2.5 text-[13px] text-danger-ink">
      {message}
    </p>
  );
}
