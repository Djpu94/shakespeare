import { Flame, PanelRightClose, Target } from "lucide-react";
import type { ReactNode } from "react";

import type { ProjectTargets } from "../../types/backend";
import { useBinder } from "../binder/binderStore";
import { IconButton } from "../editor/components/IconButton";
import { ProgressBar, TargetInput } from "../views/components/fields";
import { formatNumber, netWords, progress, recentDays, streaks, summarizeManuscript } from "./statsModel";
import { useStats, useStatsStoreApi } from "./statsStore";

const CHART_DAYS = 14;

/** Objetivos del proyecto y estadísticas de escritura (panel lateral). */
export function StatsPanel() {
  const store = useStatsStoreApi();
  const stats = useStats((s) => s.stats);
  const error = useStats((s) => s.error);
  const sessionWords = useStats((s) => s.sessionWords);
  const index = useBinder((s) => s.index);
  const snapshot = useBinder((s) => s.snapshot);

  const targets: ProjectTargets = stats?.targets ?? { manuscriptWords: null, dailyWords: null, sessionWords: null };
  const summary = summarizeManuscript(index, snapshot?.wordCounts ?? {}, snapshot?.taxonomy.statuses ?? []);
  const today = stats?.today ?? new Date().toISOString().slice(0, 10);
  const days = stats?.days ?? [];
  const todayDay = days.find((d) => d.date === today);
  const todayWords = todayDay ? netWords(todayDay) : 0;
  const streak = streaks(days, today, targets.dailyWords);
  const recent = recentDays(days, today, CHART_DAYS);
  const setTarget = (patch: Partial<ProjectTargets>) => void store.getState().setTargets(patch);

  return (
    <aside
      aria-label="Objetivos y estadísticas"
      className="flex h-full w-80 shrink-0 flex-col border-l border-line bg-surface-1"
    >
      <header className="flex h-9 shrink-0 items-center gap-2 border-b border-line px-3 text-sm">
        <Target className="size-4 text-accent" aria-hidden />
        <span className="flex-1 font-medium">Objetivos y estadísticas</span>
        <IconButton label="Cerrar objetivos" onClick={() => store.getState().setPanelOpen(false)}>
          <PanelRightClose className="size-4" />
        </IconButton>
      </header>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 text-sm">
        {error && (
          <p role="alert" className="text-xs text-rose-300">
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
          <Goal label="Hoy" value={todayWords} target={targets.dailyWords} onTarget={(dailyWords) => setTarget({ dailyWords })} />
          <Goal
            label="Esta sesión"
            value={sessionWords}
            target={targets.sessionWords}
            onTarget={(sessionWords) => setTarget({ sessionWords })}
          />
        </Section>

        <Section title="Racha">
          <div className="flex items-center gap-3">
            <Flame className={`size-6 ${streak.current > 0 ? "text-amber-400" : "text-ink-muted/40"}`} aria-hidden />
            <p>
              <span className="text-lg font-semibold tabular-nums">{streak.current}</span>{" "}
              {streak.current === 1 ? "día seguido" : "días seguidos"}
              <span className="block text-xs text-ink-muted">
                Mejor racha: {streak.best} · {streak.activeDays} {streak.activeDays === 1 ? "día" : "días"}{" "}
                {targets.dailyWords ? "con el objetivo cumplido" : "con escritura"}
              </span>
            </p>
          </div>
        </Section>

        <Section title={`Últimos ${CHART_DAYS} días`}>
          <DayChart recent={recent} dailyTarget={targets.dailyWords} />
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
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-surface-3">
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
                  <th className="py-1 text-right font-normal">+</th>
                  <th className="py-1 text-right font-normal">−</th>
                  <th className="py-1 text-right font-normal">Ses.</th>
                  <th className="py-1 text-right font-normal">Min.</th>
                </tr>
              </thead>
              <tbody>
                {[...days]
                  .reverse()
                  .slice(0, 30)
                  .map((d) => (
                    <tr key={d.date} className="border-t border-line/50 tabular-nums">
                      <td className="py-1">{formatDay(d.date, today)}</td>
                      <td className="py-1 text-right text-emerald-300">{formatNumber(d.wordsAdded)}</td>
                      <td className="py-1 text-right text-rose-300">{formatNumber(d.wordsDeleted)}</td>
                      <td className="py-1 text-right">{d.sessions}</td>
                      <td className="py-1 text-right">{Math.round(d.activeSeconds / 60)}</td>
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">{title}</h3>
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
    <div className="rounded-md border border-line bg-surface-0 px-2 py-1.5">
      <dt className="text-[11px] text-ink-muted">{label}</dt>
      <dd className="text-base font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function DayChart({
  recent,
  dailyTarget,
}: {
  recent: ReturnType<typeof recentDays>;
  dailyTarget: number | null;
}) {
  const values = recent.map((r) => (r.day ? Math.max(0, netWords(r.day)) : 0));
  const max = Math.max(dailyTarget ?? 0, ...values, 1);
  return (
    <div className="relative flex h-20 items-end gap-1" role="img" aria-label="Palabras netas por día">
      {dailyTarget && (
        <span
          aria-hidden
          className="absolute inset-x-0 border-t border-dashed border-accent/50"
          style={{ bottom: `${(dailyTarget / max) * 100}%` }}
        />
      )}
      {recent.map((r, i) => {
        const v = values[i]!;
        const met = dailyTarget ? v >= dailyTarget : v > 0;
        return (
          <span
            key={r.date}
            title={`${r.date}: ${formatNumber(v)} palabras`}
            className={`flex-1 rounded-t ${met ? "bg-accent" : "bg-surface-3"}`}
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
