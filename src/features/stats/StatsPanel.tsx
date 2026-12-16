import { Clock, Flame, PanelRightClose, Target } from "lucide-react";
import type { ReactNode } from "react";

import type { ProjectTargets, WritingDay } from "../../types/backend";
import { useBinder } from "../binder/binderStore";
import { IconButton } from "../editor/components/IconButton";
import { ProgressBar, TargetInput } from "../views/components/fields";
import { IDLE_MS } from "./activityClock";
import {
  activeMinutes,
  dayCounts,
  formatDuration,
  formatNumber,
  GOAL_PRESETS,
  localIsoDate,
  netWords,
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

/** Objetivos del proyecto y estadísticas de escritura (panel lateral). */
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

  return (
    <aside
      aria-label="Objetivos y estadísticas"
      className="flex h-full w-[340px] shrink-0 flex-col border-l border-line bg-panel"
    >
      <header className="flex h-[52px] shrink-0 items-center gap-2.5 border-b border-line px-4">
        <span aria-hidden className="grid size-8 place-items-center rounded-[9px] bg-accent-soft text-accent-strong">
          <Target className="size-4" />
        </span>
        <span className="flex-1 font-serif text-[17px] font-semibold">Objetivos y estadísticas</span>
        <IconButton label="Cerrar objetivos" onClick={() => store.getState().setPanelOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-sm">
        {error && (
          <p role="alert" className="text-xs text-danger-ink">
            {error.message}
          </p>
        )}

        <Section title="Objetivos">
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
          {targets.dailyWords && targets.dailyMinutes ? (
            <p className="-mt-1 mb-2 text-[11px] text-ink-muted">El día cuenta al cumplir uno de los dos: palabras o minutos.</p>
          ) : null}
          <div role="group" aria-label="Meta por fase" className="flex flex-wrap items-center gap-1 text-[11px]">
            <span className="text-ink-muted">Fase:</span>
            {GOAL_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                aria-pressed={activePreset?.id === preset.id}
                title={describeGoal(preset.goal)}
                onClick={() => setTarget(preset.goal)}
                className={`chip h-6 border ${
                  activePreset?.id === preset.id
                    ? "border-accent-line bg-accent-soft text-accent-strong"
                    : "border-line text-ink-muted hover:text-ink"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </Section>

        <Section title="Tiempo activo">
          <div className="flex items-center gap-3">
            <Clock className="size-5 text-ink-muted" aria-hidden />
            <dl className="grid flex-1 grid-cols-2 gap-2">
              <Stat label="Sesión actual" value={formatDuration(sessionSeconds)} />
              <Stat label="Hoy" value={formatDuration(todaySeconds)} />
            </dl>
          </div>
          <p className="mt-1 text-[11px] text-ink-muted">
            Se pausa tras {IDLE_MS / 60_000} min sin teclear ni interactuar.
          </p>
        </Section>

        <Section title="Escrito hoy">
          <dl className="grid grid-cols-3 gap-2">
            <Stat label="Manuscrito" value={formatNumber(breakdown.manuscript)} />
            <Stat label="Notas y Biblia" value={formatNumber(breakdown.other)} />
            <Stat label="Pegado" value={formatNumber(todayDay?.wordsImported ?? 0)} />
          </dl>
          <p className="mt-1 text-[11px] text-ink-muted">
            Lo pegado o movido entre documentos no cuenta como escrito; restaurar una instantánea, tampoco.
          </p>
        </Section>

        <Section title="Racha">
          <div className="flex items-center gap-3">
            <Flame className={`size-6 ${streak.current > 0 ? "text-warn-ink" : "text-ink-muted/40"}`} aria-hidden />
            <p>
              <span className="text-lg font-semibold tabular-nums">{streak.current}</span>{" "}
              {streak.current === 1 ? "día seguido" : "días seguidos"}
              <span className="block text-xs text-ink-muted">
                Mejor racha: {streak.best} · {streak.activeDays} {streak.activeDays === 1 ? "día" : "días"}{" "}
                {targets.dailyWords || targets.dailyMinutes ? "con el objetivo cumplido" : "con trabajo"}
              </span>
            </p>
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs">
            <span className="flex-1">Descansos por semana</span>
            <select
              value={targets.restDaysPerWeek}
              onChange={(e) => setTarget({ restDaysPerWeek: Number(e.target.value) })}
              className="field h-7 w-16 min-h-0 bg-white px-2"
            >
              {Array.from({ length: MAX_REST_DAYS + 1 }, (_, n) => (
                <option key={n} value={n}>
                  {n === 0 ? "ninguno" : n}
                </option>
              ))}
            </select>
          </label>
          {targets.restDaysPerWeek > 0 && (
            <p className="mt-1 text-[11px] text-ink-muted">
              Esta semana: {streak.restUsedThisWeek} de {targets.restDaysPerWeek} usados. No rompen la racha ni la alargan.
            </p>
          )}
          <p className="mt-1 text-[11px] text-ink-muted">
            El día cambia a las 00:00 (hora de este equipo); hoy no rompe la racha mientras está en curso.
          </p>
        </Section>

        <Section title={`Últimos ${CHART_DAYS} días`}>
          <DayChart recent={recent} goal={goal} />
        </Section>

        <Section title="Manuscrito">
          <dl className="grid grid-cols-2 gap-2">
            <Stat label="Palabras" value={formatNumber(summary.words)} />
            <Stat label="Documentos" value={formatNumber(summary.documents)} />
            <Stat label="Escenas" value={formatNumber(summary.scenes)} />
            <Stat
              label="Media por escena"
              value={summary.averagePerScene === null ? "—" : formatNumber(summary.averagePerScene)}
            />
          </dl>
        </Section>

        <Section title="Por estado">
          {summary.byStatus.length === 0 ? (
            <p className="text-xs text-ink-muted">El manuscrito aún no tiene documentos.</p>
          ) : (
            <ul className="space-y-1.5">
              {summary.byStatus.map((bucket) => (
                <li key={bucket.statusId ?? "none"} className="text-xs">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden
                      className="size-2 shrink-0 rounded-full"
                      style={{ background: bucket.color ?? "var(--color-ink-muted)" }}
                    />
                    <span className="flex-1 truncate">{bucket.name}</span>
                    <span className="tabular-nums text-ink-muted">
                      {bucket.documents} · {formatNumber(bucket.words)} pal.
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-2">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${summary.words ? (bucket.words / summary.words) * 100 : 0}%`,
                        background: bucket.color ?? "var(--color-ink-muted)",
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Registro de sesiones">
          {days.length === 0 ? (
            <p className="text-xs text-ink-muted">Las sesiones aparecen aquí cuando escribes.</p>
          ) : (
            <table className="w-full text-xs">
              <thead className="text-left text-ink-muted">
                <tr>
                  <th className="py-1 font-normal">Día</th>
                  <th className="py-1 text-right font-normal" title="Palabras escritas">
                    +
                  </th>
                  <th className="py-1 text-right font-normal" title="Palabras borradas">
                    −
                  </th>
                  <th className="py-1 text-right font-normal" title="Palabras pegadas (no cuentan)">
                    Peg.
                  </th>
                  <th className="py-1 text-right font-normal">Ses.</th>
                  <th className="py-1 text-right font-normal" title="Minutos activos">
                    Min.
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...days]
                  .reverse()
                  .slice(0, 30)
                  .map((d) => (
                    <tr key={d.date} className="border-t border-line/50 tabular-nums">
                      <td className="py-1">{formatDay(d.date, today)}</td>
                      <td className="py-1 text-right text-accent-strong">{formatNumber(d.wordsAdded)}</td>
                      <td className="py-1 text-right text-danger-ink">{formatNumber(d.wordsDeleted)}</td>
                      <td className="py-1 text-right text-ink-muted">{formatNumber(d.wordsImported)}</td>
                      <td className="py-1 text-right">{d.sessions}</td>
                      <td className="py-1 text-right">{activeMinutes(d)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </Section>
      </div>
    </aside>
  );
}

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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="card p-3.5">
      <h3 className="section-label mb-2.5">{title}</h3>
      {children}
    </section>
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

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[10px] bg-panel px-2.5 py-2">
      <dt className="text-[11px] text-ink-muted">{label}</dt>
      <dd className="font-serif text-xl font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function DayChart({ recent, goal }: { recent: ReturnType<typeof recentDays>; goal: DailyGoal }) {
  const dailyTarget = goal.dailyWords;
  const values = recent.map((r) => (r.day ? Math.max(0, netWords(r.day)) : 0));
  const max = Math.max(dailyTarget ?? 0, ...values, 1);
  return (
    <div className="relative flex h-20 items-end gap-1" role="img" aria-label="Palabras escritas por día">
      {dailyTarget && (
        <span
          aria-hidden
          className="absolute inset-x-0 border-t border-dashed border-accent/50"
          style={{ bottom: `${(dailyTarget / max) * 100}%` }}
        />
      )}
      {recent.map((r, i) => {
        const v = values[i]!;
        const met = dayCounts(r.day, goal);
        const minutes = r.day ? activeMinutes(r.day) : 0;
        return (
          <span
            key={r.date}
            title={`${r.date}: ${formatNumber(v)} palabras · ${minutes} min`}
            className={`flex-1 rounded-t-[4px] ${met ? "bg-accent" : "bg-surface-3"}`}
            style={{ height: `${Math.max(2, (v / max) * 100)}%` }}
          />
        );
      })}
    </div>
  );
}

const dayFormat = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

function formatDay(date: string, today: string): string {
  if (date === today) return "Hoy";
  return dayFormat.format(new Date(`${date}T00:00:00Z`));
}
