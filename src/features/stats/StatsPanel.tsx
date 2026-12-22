import {
  BookText,
  Check,
  Circle,
  ClipboardCopy,
  Clock,
  Flame,
  History,
  SlidersHorizontal,
  Target,
  X,
  type LucideIcon,
} from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import type { ProjectTargets, WritingDay } from "../../types/backend";
import { useBinder } from "../binder/binderStore";
import { isInTrash } from "../binder/binderModel";
import { splitTitle } from "../binder/sceneLabel";
import { useShell } from "../shell/shellStore";
import { ViewHeader } from "../story/components/storyFields";
import { ProgressBar, TargetInput } from "../views/components/fields";
import { IDLE_MS } from "./activityClock";
import {
  activeMinutes,
  estimatedFinish,
  formatDuration,
  formatNumber,
  GOAL_PRESETS,
  localIsoDate,
  milestones,
  netWords,
  niceMax,
  pace,
  percent,
  progress,
  recentDays,
  streaks,
  summarizeManuscript,
  upsertDay,
  writtenBreakdown,
  type DailyGoal,
} from "./statsModel";
import { NO_TARGETS, useStats, useStatsStoreApi } from "./statsStore";

const CHART_DAYS = 14;
const MAX_REST_DAYS = 3;

/** Tablero de objetivos y estadísticas: ocupa el área principal. */
export function StatsPanel() {
  const store = useStatsStoreApi();
  const stats = useStats((s) => s.stats);
  const error = useStats((s) => s.error);
  const sessionWords = useStats((s) => s.sessionWords);
  const sessionSeconds = useStats((s) => s.sessionSeconds);
  const pendingSeconds = useStats((s) => s.pendingSeconds);
  const index = useBinder((s) => s.index);
  const snapshot = useBinder((s) => s.snapshot);

  const targets: ProjectTargets = stats?.targets ?? NO_TARGETS;
  const goal: DailyGoal = { dailyWords: targets.dailyWords, dailyMinutes: targets.dailyMinutes };
  const summary = summarizeManuscript(index, snapshot?.wordCounts ?? {}, snapshot?.taxonomy.statuses ?? []);
  const today = stats?.today ?? localIsoDate();
  // Hoy incluye el tiempo activo que aún no se ha anotado en el registro.
  const days = withPendingTime(stats?.days ?? [], today, pendingSeconds);
  const todayDay = days.find((d) => d.date === today);
  const todayWords = todayDay ? netWords(todayDay) : 0;
  const todaySeconds = todayDay?.activeSeconds ?? 0;
  const breakdown = writtenBreakdown(todayDay);
  const streak = streaks(days, today, goal, targets.restDaysPerWeek);
  const recent = recentDays(days, today, CHART_DAYS);
  const setTarget = (patch: Partial<ProjectTargets>) => void store.getState().setTargets(patch);
  const activePreset = GOAL_PRESETS.find(
    (p) => p.goal.dailyWords === targets.dailyWords && p.goal.dailyMinutes === targets.dailyMinutes,
  );

  const [adjusting, setAdjusting] = useState(
    () => !targets.dailyWords && !targets.dailyMinutes && !targets.manuscriptWords,
  );
  const history = useRef<HTMLElement>(null);

  const daily = targets.dailyWords
    ? { value: todayWords, target: targets.dailyWords, unit: "palabras" }
    : targets.dailyMinutes
      ? { value: Math.floor(todaySeconds / 60), target: targets.dailyMinutes, unit: "minutos" }
      : null;
  const dailyRatio = daily && progress(daily.value, daily.target);
  const bookRatio = progress(summary.words, targets.manuscriptWords);
  const sessions = days.reduce((n, d) => n + d.sessions, 0);
  const seconds = days.reduce((n, d) => n + d.activeSeconds, 0);
  const todayMinutes = todaySeconds / 60;
  const rhythm = Math.round(pace(days, today, CHART_DAYS));
  const finish = targets.manuscriptWords ? estimatedFinish(summary.words, targets.manuscriptWords, rhythm, today) : null;
  const touched = Object.values(index.nodes).filter(
    (n) => n.kind !== "folder" && !isInTrash(index, n.id) && localIsoDate(new Date(n.updatedAt)) === today,
  );
  // Reparto de todo lo registrado: tecleado en el manuscrito, en notas y fichas, y pegado.
  const typed = days.reduce((n, d) => n + d.manuscriptAdded, 0);
  const notes = days.reduce((n, d) => n + Math.max(0, d.wordsAdded - d.manuscriptAdded), 0);
  const pasted = days.reduce((n, d) => n + d.wordsImported, 0);
  const composed = typed + notes + pasted;

  const copyReport = async () => {
    const rows = [
      ["Día", "Escritas", "Borradas", "Pegadas", "Sesiones", "Minutos activos"],
      ...days.map((d) => [d.date, d.wordsAdded, d.wordsDeleted, d.wordsImported, d.sessions, activeMinutes(d)]),
    ];
    const { notify } = useShell.getState();
    try {
      await navigator.clipboard.writeText(rows.map((row) => row.join("\t")).join("\n"));
      notify({ tone: "success", title: "Reporte copiado", body: "Pégalo en una hoja de cálculo o en un documento." });
    } catch {
      notify({ tone: "alert", title: "No se pudo copiar el reporte" });
    }
  };

  return (
    <div role="region" aria-label="Objetivos y estadísticas" className="@container/stats flex h-full min-h-0 flex-col bg-canvas">
      <ViewHeader title="Objetivos y estadísticas">
        <button type="button" className="act" aria-expanded={adjusting} onClick={() => setAdjusting(!adjusting)}>
          <SlidersHorizontal className="size-4" aria-hidden /> Ajustar objetivos
        </button>
        <button type="button" className="act" disabled={days.length === 0} onClick={() => void copyReport()}>
          <ClipboardCopy className="size-4" aria-hidden /> Copiar reporte
        </button>
        <button
          type="button"
          className="act"
          onClick={() => history.current?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          <History className="size-4" aria-hidden /> Historial de sesiones
        </button>
        <button type="button" className="act" onClick={() => store.getState().setPanelOpen(false)}>
          <X className="size-4" aria-hidden /> Cerrar
        </button>
      </ViewHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="mx-auto flex max-w-[76rem] flex-col gap-3.5 text-[13px]">
          {error && (
            <p role="alert" className="text-xs text-danger-ink">
              {error.message}
            </p>
          )}

          {adjusting && (
            <Card title="Objetivos">
              <div className="grid gap-x-8 @min-[44rem]/stats:grid-cols-2">
                <Goal
                  label="Manuscrito"
                  value={summary.words}
                  target={targets.manuscriptWords}
                  onTarget={(manuscriptWords) => setTarget({ manuscriptWords })}
                />
                <Goal
                  label="Hoy"
                  value={todayWords}
                  target={targets.dailyWords}
                  onTarget={(dailyWords) => setTarget({ dailyWords })}
                />
                <Goal
                  label="Minutos hoy"
                  value={Math.floor(todaySeconds / 60)}
                  target={targets.dailyMinutes}
                  onTarget={(dailyMinutes) => setTarget({ dailyMinutes })}
                />
                <Goal
                  label="Esta sesión"
                  value={sessionWords}
                  target={targets.sessionWords}
                  onTarget={(sessionWords) => setTarget({ sessionWords })}
                />
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
                <div role="group" aria-label="Meta por fase" className="flex flex-wrap items-center gap-1.5">
                  <span className="text-ink-muted">Fase:</span>
                  {GOAL_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={activePreset?.id === preset.id}
                      title={describeGoal(preset.goal)}
                      onClick={() => setTarget(preset.goal)}
                      className={`chip h-6 cursor-pointer border ${
                        activePreset?.id === preset.id
                          ? "border-accent-line bg-accent-soft text-accent-strong"
                          : "border-line text-ink-soft hover:bg-surface-1"
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2">
                  Descansos por semana
                  <select
                    value={targets.restDaysPerWeek}
                    onChange={(e) => setTarget({ restDaysPerWeek: Number(e.target.value) })}
                    className="field h-7 min-h-0 w-24 px-2 text-xs"
                  >
                    {Array.from({ length: MAX_REST_DAYS + 1 }, (_, n) => (
                      <option key={n} value={n}>
                        {n === 0 ? "ninguno" : n}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <p className="mt-2 text-[11.5px] text-ink-muted">
                {targets.dailyWords && targets.dailyMinutes
                  ? "El día cuenta al cumplir uno de los dos: palabras o minutos. "
                  : ""}
                Los descansos no rompen la racha ni la alargan. El día cambia a las 00:00 de este equipo.
              </p>
            </Card>
          )}

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3.5">
            <Kpi
              title="Objetivo diario"
              icon={Target}
              value={daily ? `${formatNumber(daily.value)} / ${formatNumber(daily.target)} ${daily.unit}` : "Sin objetivo"}
              detail={dailyRatio !== null ? `${percent(dailyRatio)} alcanzado` : "Defínelo en «Ajustar objetivos»"}
              foot={
                daily &&
                (daily.value >= daily.target
                  ? "Meta del día cumplida"
                  : `Faltan ${formatNumber(daily.target - daily.value)} ${daily.unit} para la meta`)
              }
            >
              {dailyRatio !== null && (
                <span
                  role="progressbar"
                  aria-label="Progreso del objetivo diario"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, Math.round(dailyRatio * 100))}
                  className="my-2.5 block h-1.5 overflow-hidden rounded-full bg-surface-1"
                >
                  <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, dailyRatio * 100)}%` }} />
                </span>
              )}
            </Kpi>
            <Kpi
              name="Manuscrito"
              title="Total manuscrito"
              icon={BookText}
              value={`${formatNumber(summary.words)}${targets.manuscriptWords ? ` / ${formatNumber(targets.manuscriptWords)}` : ""} palabras`}
              detail={bookRatio !== null ? `${percent(bookRatio)} del libro` : `${formatNumber(summary.documents)} documentos`}
              foot={
                <>
                  {formatNumber(summary.scenes)} {summary.scenes === 1 ? "escena" : "escenas"}
                  {summary.averagePerScene !== null && (
                    <>
                      {" "}
                      • media de <span>{formatNumber(summary.averagePerScene)}</span> palabras
                    </>
                  )}
                </>
              }
            />
            <Kpi
              name="Racha"
              title="Racha actual"
              icon={Flame}
              tone={streak.current > 0 ? "text-warn" : "text-ink-faint"}
              value={
                <>
                  <span>{streak.current}</span> {streak.current === 1 ? "día seguido" : "días seguidos"}
                </>
              }
              detail={`Racha histórica: ${streak.best} ${streak.best === 1 ? "día" : "días"}`}
              foot={
                targets.restDaysPerWeek > 0
                  ? `Descansos esta semana: ${streak.restUsedThisWeek} de ${targets.restDaysPerWeek}`
                  : `${streak.activeDays} ${streak.activeDays === 1 ? "día" : "días"} ${daily ? "con el objetivo cumplido" : "con trabajo"}`
              }
            />
            <Kpi
              name="Tiempo activo"
              title="Tiempo activo hoy"
              icon={Clock}
              value={formatDuration(todaySeconds)}
              detail={sessions > 0 ? `Media por sesión: ${formatDuration(seconds / sessions)}` : "Aún sin sesiones"}
              foot={
                todayMinutes >= 1 && todayWords > 0
                  ? `Velocidad media: ${Math.round(todayWords / todayMinutes)} palabras/min`
                  : `Se pausa tras ${IDLE_MS / 60_000} min sin actividad`
              }
            />
          </div>

          <div className="grid items-start gap-3.5 @min-[52rem]/stats:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-3.5">
              <Card title={`Palabras por día (últimos ${CHART_DAYS} días)`}>
                <DayChart recent={recent} target={targets.dailyWords} today={today} />
              </Card>
              <Card title="Composición de la escritura">
                {composed === 0 ? (
                  <p className="text-ink-muted">Aquí verás cuánto tecleas y cuánto pegas.</p>
                ) : (
                  <ul className="space-y-2">
                    <Share label="Tecleadas en el manuscrito" words={typed} total={composed} tone="bg-accent" />
                    <Share label="Notas y Biblia" words={notes} total={composed} tone="bg-warn" />
                    <Share label="Texto pegado o importado" words={pasted} total={composed} tone="bg-ink-muted" />
                  </ul>
                )}
              </Card>
              <Card title="Por estado">
                {summary.byStatus.length === 0 ? (
                  <p className="text-ink-muted">El manuscrito aún no tiene documentos.</p>
                ) : (
                  <ul className="space-y-2">
                    {summary.byStatus.map((bucket) => (
                      <Share
                        key={bucket.statusId ?? "none"}
                        label={bucket.name}
                        note={`${bucket.documents} doc.`}
                        words={bucket.words}
                        total={summary.words}
                        color={bucket.color ?? "var(--color-ink-muted)"}
                      />
                    ))}
                  </ul>
                )}
              </Card>
            </div>
            <div className="flex min-w-0 flex-col gap-3.5">
              <Card title="Sesión actual">
                <dl>
                  <Row label="Palabras de la sesión" value={signed(sessionWords)} unit="palabras" />
                  <Row label="Tiempo escribiendo" value={formatDuration(sessionSeconds)} />
                  <Row
                    label="Documentos modificados hoy"
                    value={
                      touched.length === 0
                        ? "Ninguno"
                        : touched
                            .slice(0, 2)
                            .map((n) => splitTitle(n.title).prefix ?? n.title)
                            .join(", ") + (touched.length > 2 ? ` y ${touched.length - 2} más` : "")
                    }
                  />
                </dl>
              </Card>
              <Card title="Escrito hoy">
                <dl>
                  <Row label="Manuscrito" value={formatNumber(breakdown.manuscript)} unit="palabras" />
                  <Row label="Notas y Biblia" value={formatNumber(breakdown.other)} unit="palabras" />
                  <Row label="Borradas" value={formatNumber(-(todayDay?.wordsDeleted ?? 0))} unit="palabras" />
                  <Row label="Pegado" value={formatNumber(todayDay?.wordsImported ?? 0)} unit="(no cuenta como escrito)" />
                </dl>
              </Card>
              <Card title="Hitos y estimaciones">
                {targets.manuscriptWords ? (
                  <>
                    <ul className="space-y-2.5">
                      {milestones(summary.words, targets.manuscriptWords).map((m) => (
                        <li key={m.label} className="flex items-center gap-2">
                          {m.missing === 0 ? (
                            <Check className="size-4 shrink-0 text-accent" aria-label="Conseguido" />
                          ) : (
                            <Circle className="size-3.5 shrink-0 text-ink-faint" aria-label="Pendiente" />
                          )}
                          <span>
                            {m.label} ({formatNumber(m.at)} pal.)
                            {m.missing > 0 && ` — Faltan ${formatNumber(m.missing)} palabras`}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {finish && (
                      <p className="mt-3 border-t border-line pt-3">
                        Fecha estimada de finalización: {longDate.format(new Date(`${finish}T00:00:00Z`))} (a ritmo de{" "}
                        {formatNumber(rhythm)} pal/día)
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-ink-muted">Define el objetivo del manuscrito para ver sus hitos y una fecha estimada.</p>
                )}
              </Card>
            </div>
          </div>

          <Card title="Registro de sesiones" ref={history}>
            {days.length === 0 ? (
              <p className="text-ink-muted">Las sesiones aparecen aquí cuando escribes.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[30rem]">
                  <thead className="text-xs text-ink-muted">
                    <tr>
                      {["Día", "Escritas", "Borradas", "Pegadas", "Sesiones", "Min. activos"].map((h, i) => (
                        <th key={h} scope="col" className={`pb-1.5 font-normal ${i ? "text-right" : "text-left"}`}>
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[...days]
                      .reverse()
                      .slice(0, 30)
                      .map((d) => (
                        <tr key={d.date} className="border-t border-line-soft tabular-nums">
                          <td className="py-1.5">{formatDay(d.date, today)}</td>
                          <td className="py-1.5 text-right">{formatNumber(d.wordsAdded)}</td>
                          <td className="py-1.5 text-right">{formatNumber(d.wordsDeleted)}</td>
                          <td className="py-1.5 text-right text-ink-muted">{formatNumber(d.wordsImported)}</td>
                          <td className="py-1.5 text-right">{d.sessions}</td>
                          <td className="py-1.5 text-right">{activeMinutes(d)}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

const signed = (n: number) => `${n > 0 ? "+" : ""}${formatNumber(n)}`;

/** El registro con el tiempo activo de hoy aún sin anotar ya sumado. */
function withPendingTime(days: readonly WritingDay[], today: string, pendingSeconds: number): WritingDay[] {
  if (pendingSeconds <= 0) return [...days];
  const current = days.find((d) => d.date === today);
  const base: WritingDay = current ?? {
    date: today,
    wordsAdded: 0,
    wordsDeleted: 0,
    wordsImported: 0,
    manuscriptAdded: 0,
    manuscriptDeleted: 0,
    sessions: 1,
    activeSeconds: 0,
    firstAt: "",
    lastAt: "",
  };
  return upsertDay(days, { ...base, activeSeconds: base.activeSeconds + pendingSeconds });
}

function describeGoal({ dailyWords, dailyMinutes }: DailyGoal): string {
  const parts = [
    dailyWords ? `${formatNumber(dailyWords)} palabras` : null,
    dailyMinutes ? `${dailyMinutes} minutos` : null,
  ].filter(Boolean);
  return `${parts.join(" o ")} al día`;
}

function Card({ title, ref, children }: { title: string; ref?: React.Ref<HTMLElement>; children: ReactNode }) {
  return (
    <section ref={ref} aria-label={title} className="card p-4">
      <h3 className="section-label mb-3 !text-ink">{title}</h3>
      {children}
    </section>
  );
}

/** Cifra destacada con su detalle; `name` es el nombre accesible si difiere del título. */
function Kpi({
  title,
  name = title,
  icon: Icon,
  tone = "text-accent",
  value,
  detail,
  foot,
  children,
}: {
  title: string;
  name?: string;
  icon: LucideIcon;
  tone?: string;
  value: ReactNode;
  detail: string;
  foot: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section aria-label={name} className="card p-4">
      <h3 className="section-label flex items-center gap-1.5 !text-ink">
        <Icon className={`size-4 ${tone}`} aria-hidden /> {title}
      </h3>
      <p className="mt-2 text-lg leading-tight tracking-[-0.01em] font-semibold">{value}</p>
      <p className="mt-1 text-ink-soft">{detail}</p>
      {children ?? <span aria-hidden className="my-2.5 block h-px bg-line" />}
      <p className="text-ink-soft">{foot}</p>
    </section>
  );
}

function Row({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <dt>{label}</dt>
      <dd className="ml-auto text-right">
        <b className="font-semibold">{value}</b>
        {unit && ` ${unit}`}
      </dd>
    </div>
  );
}

/** Una parte del total: nombre, porcentaje, palabras y barra. */
function Share({
  label,
  note,
  words,
  total,
  tone = "",
  color,
}: {
  label: string;
  note?: string;
  words: number;
  total: number;
  tone?: string;
  color?: string;
}) {
  const ratio = total > 0 ? words / total : 0;
  return (
    <li>
      <div className="flex items-center gap-2">
        <span aria-hidden className={`size-3 shrink-0 rounded-[3px] ${tone}`} style={{ background: color }} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {note && <span className="text-xs text-ink-muted">{note}</span>}
        <b className="font-semibold tabular-nums">{percent(ratio)}</b>
        <span className="w-20 text-right tabular-nums">{formatNumber(words)} pal.</span>
      </div>
      <span aria-hidden className="mt-1 ml-5 block h-1 overflow-hidden rounded-full bg-surface-1">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${ratio * 100}%`, background: color }} />
      </span>
    </li>
  );
}

function Goal({
  label,
  value,
  target,
  onTarget,
}: {
  label: string;
  value: number;
  target: number | null;
  onTarget(value: number | null): void;
}) {
  return (
    <div className="mb-3">
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 font-medium text-ink">{label}</span>
        <span className="tabular-nums text-ink">{formatNumber(value)}</span>
        <span className="text-ink-muted">/</span>
        <TargetInput
          label={`Objetivo: ${label.toLowerCase()}`}
          value={target}
          onCommit={onTarget}
          placeholder="sin objetivo"
          className="w-24 text-xs"
        />
      </div>
      <ProgressBar ratio={progress(value, target)} label={`Progreso: ${label.toLowerCase()}`} className="mt-1" />
    </div>
  );
}

/** Barras de palabras por día con la meta como referencia; los datos exactos están en el registro. */
function DayChart({
  recent,
  target,
  today,
}: {
  recent: ReturnType<typeof recentDays>;
  target: number | null;
  today: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const values = recent.map((r) => (r.day ? Math.max(0, netWords(r.day)) : 0));
  const max = niceMax(Math.max(target ?? 0, ...values));
  const hovered = active === null ? null : recent[active]!;
  return (
    <div className="flex gap-2 text-[11px] text-ink-muted">
      <div aria-hidden className="flex h-40 flex-col justify-between text-right tabular-nums">
        {[max, max / 2, 0].map((tick) => (
          <span key={tick} className="-my-2 leading-4">
            {formatNumber(tick)}
          </span>
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative h-40" onMouseLeave={() => setActive(null)}>
          {[0, 50, 100].map((at) => (
            <span key={at} aria-hidden className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${at}%` }} />
          ))}
          <ul aria-label="Palabras escritas por día" className="absolute inset-0 flex">
            {recent.map((r, i) => (
              <li
                key={r.date}
                tabIndex={0}
                aria-label={`${formatDay(r.date, today)}: ${formatNumber(values[i]!)} palabras`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                className="flex h-full flex-1 items-end justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-focus"
              >
                <span
                  className={`w-3/5 max-w-6 rounded-t-[4px] transition-colors ${active === i ? "bg-accent-strong" : "bg-accent"}`}
                  style={{ height: `${(values[i]! / max) * 100}%` }}
                />
              </li>
            ))}
          </ul>
          {target && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 border-t-[1.5px] border-dashed border-ink-muted"
              style={{ bottom: `${(target / max) * 100}%` }}
            >
              <span className="absolute bottom-0.5 left-0 rounded bg-card/85 px-1 text-ink-soft">
                Meta diaria: {formatNumber(target)} pal.
              </span>
            </span>
          )}
          {hovered && active !== null && (
            <div
              role="status"
              className="popover pointer-events-none absolute top-1 z-10 px-2.5 py-1.5 text-xs whitespace-nowrap text-ink"
              style={active < recent.length / 2 ? { left: `${((active + 1) / recent.length) * 100}%` } : { right: `${(1 - active / recent.length) * 100}%` }}
            >
              <b className="font-semibold">{formatNumber(values[active]!)} palabras</b>
              <span className="block text-ink-muted">
                {formatDay(hovered.date, today)} • {hovered.day ? activeMinutes(hovered.day) : 0} min activos
              </span>
            </div>
          )}
        </div>
        <div aria-hidden className="mt-1.5 flex">
          {recent.map((r, i) => (
            <span
              key={r.date}
              className={`flex-1 text-center leading-tight ${(recent.length - 1 - i) % 2 ? "max-sm:invisible" : ""}`}
            >
              <span className="block capitalize">{r.date === today ? "Hoy" : weekday.format(new Date(`${r.date}T00:00:00Z`))}</span>
              {Number(r.date.slice(8))}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

const weekday = new Intl.DateTimeFormat("es", { weekday: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("es", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function formatDay(date: string, today: string): string {
  if (date === today) return "Hoy";
  return dayFormat.format(new Date(`${date}T00:00:00Z`));
}
