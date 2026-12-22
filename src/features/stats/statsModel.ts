// Cálculos puros de objetivos y estadísticas: progreso, rachas, distribución
// por estado. Sin React ni Tauri.

import type { BinderNodeMeta, IsoDate, ProjectTargets, TaxonomyItem, WritingDay } from "../../types/backend";
import { isInTrash, type BinderIndex } from "../binder/binderModel";

/** Fracción 0–1 (o más, si se supera) de `value` sobre `target`; `null` sin objetivo. */
export function progress(value: number, target: number | null | undefined): number | null {
  if (!target || target <= 0) return null;
  return Math.max(0, value) / target;
}

export const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** Palabras escritas (netas) de un día: lo tecleado; lo pegado va aparte. */
export const netWords = (day: WritingDay) => day.wordsAdded - day.wordsDeleted;

/** Minutos activos de un día. */
export const activeMinutes = (day: WritingDay) => Math.floor(day.activeSeconds / 60);

/** Sin objetivo diario, un día de trabajo sin palabras (planificar, revisar) cuenta desde aquí. */
export const MIN_ACTIVE_MINUTES = 10;

/** Fecha local del dispositivo (AAAA-MM-DD): el día empieza a las 00:00 de aquí. */
export function localIsoDate(date: Date = new Date()): IsoDate {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function shiftDate(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Lunes de la semana (lunes a domingo) de `date`. */
export function weekStart(date: IsoDate): IsoDate {
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return shiftDate(date, -weekday);
}

export type DailyGoal = Pick<ProjectTargets, "dailyWords" | "dailyMinutes">;

/**
 * ¿Cuenta el día para la racha? Con objetivo diario, cumplir uno de los dos
 * (palabras o minutos); sin él, escribir algo o trabajar un rato.
 */
export function dayCounts(day: WritingDay | undefined, goal: DailyGoal): boolean {
  if (!day) return false;
  const { dailyWords, dailyMinutes } = goal;
  if (dailyWords || dailyMinutes) {
    return (!!dailyWords && netWords(day) >= dailyWords) || (!!dailyMinutes && activeMinutes(day) >= dailyMinutes);
  }
  return day.wordsAdded > 0 || activeMinutes(day) >= MIN_ACTIVE_MINUTES;
}

export interface Streaks {
  /** Días seguidos hasta hoy (hoy aún no rompe la racha mientras está en curso). */
  current: number;
  best: number;
  /** Días que cuentan, del total del registro. */
  activeDays: number;
  /** Descansos gastados esta semana por la racha actual. */
  restUsedThisWeek: number;
}

/**
 * Rachas del registro. Cada semana (lunes a domingo) admite `restDays` días
 * sin cumplir que no rompen la racha (ni la alargan). Hoy, si aún no cuenta,
 * no rompe la racha ni gasta descanso: el día sigue en curso.
 */
export function streaks(days: readonly WritingDay[], today: IsoDate, goal: DailyGoal, restDays = 0): Streaks {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const first = days.reduce<IsoDate | null>((min, d) => (min === null || d.date < min ? d.date : min), null);
  const empty = { current: 0, best: 0, activeDays: 0, restUsedThisWeek: 0 };
  if (first === null || first > today) return empty;

  let run = 0;
  let best = 0;
  let activeDays = 0;
  let week = "";
  let restUsed = 0;
  for (let date = first; date <= today; date = shiftDate(date, 1)) {
    const start = weekStart(date);
    if (start !== week) {
      week = start;
      restUsed = 0;
    }
    if (dayCounts(byDate.get(date), goal)) {
      activeDays++;
      run++;
      best = Math.max(best, run);
    } else if (date === today) {
      // En curso.
    } else if (run > 0 && restUsed < restDays) {
      restUsed++;
    } else {
      run = 0;
      restUsed = 0;
    }
  }
  return { current: run, best, activeDays, restUsedThisWeek: run > 0 && week === weekStart(today) ? restUsed : 0 };
}

/** Lo escrito (tecleado, neto) de un día, entre manuscrito y el resto (notas, fichas, mundo). */
export function writtenBreakdown(day: WritingDay | undefined): { manuscript: number; other: number } {
  if (!day) return { manuscript: 0, other: 0 };
  const manuscript = day.manuscriptAdded - day.manuscriptDeleted;
  return { manuscript, other: netWords(day) - manuscript };
}

/** Metas típicas por fase de trabajo. */
export const GOAL_PRESETS: readonly { id: string; label: string; goal: DailyGoal }[] = [
  { id: "draft", label: "Primer borrador", goal: { dailyWords: 1000, dailyMinutes: null } },
  { id: "revision", label: "Revisión", goal: { dailyWords: 300, dailyMinutes: 20 } },
  { id: "planning", label: "Planificación", goal: { dailyWords: null, dailyMinutes: 30 } },
];

/** «1 h 05 min», «12 min», «0 min». */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** Los últimos `n` días hasta hoy, con los días sin actividad a cero. */
export function recentDays(days: readonly WritingDay[], today: IsoDate, n: number): { date: IsoDate; day?: WritingDay }[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return Array.from({ length: n }, (_, i) => {
    const date = shiftDate(today, i - n + 1);
    return { date, day: byDate.get(date) };
  });
}

/** Tope «redondo» del eje de una gráfica: 1, 2, 2,5 o 5 por una potencia de diez. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 2.5, 5, 10].map((step) => step * power).find((max) => max >= value)!;
}

/** Palabras netas por día de los últimos `n` días, contando los días en blanco. */
export function pace(days: readonly WritingDay[], today: IsoDate, n: number): number {
  const first = days[0]?.date;
  if (!first) return 0;
  // Un proyecto recién empezado no se diluye con días en los que aún no existía.
  const window = recentDays(days, today, n).filter((d) => d.date >= first);
  return window.reduce((sum, d) => sum + (d.day ? netWords(d.day) : 0), 0) / Math.max(1, window.length);
}

/** Día en que se llegaría a `target` al ritmo dado; `null` si no avanza o faltan más de diez años. */
export function estimatedFinish(words: number, target: number, perDay: number, today: IsoDate): IsoDate | null {
  if (words >= target || perDay <= 0) return null;
  const days = Math.ceil((target - words) / perDay);
  return days > 3650 ? null : shiftDate(today, days);
}

/** Cuartos del objetivo del manuscrito y cuánto falta para cada uno. */
export function milestones(words: number, target: number): { label: string; at: number; missing: number }[] {
  return [
    ["Primer cuarto", 0.25],
    ["Mitad del manuscrito", 0.5],
    ["Tres cuartos", 0.75],
    ["Manuscrito completo", 1],
  ].map(([label, share]) => {
    const at = Math.round(target * (share as number));
    return { label: label as string, at, missing: Math.max(0, at - words) };
  });
}

export interface StatusBucket {
  statusId: string | null;
  name: string;
  color: string | null;
  documents: number;
  words: number;
}

export interface ManuscriptSummary {
  /** Palabras de todo el manuscrito (texto propio de cada documento). */
  words: number;
  documents: number;
  scenes: number;
  /** Media por escena; `null` sin escenas. */
  averagePerScene: number | null;
  byStatus: StatusBucket[];
}

/** Documentos del manuscrito (fuera de la papelera) y su reparto por estado. */
export function summarizeManuscript(
  index: BinderIndex,
  wordCounts: Record<string, number>,
  statuses: readonly TaxonomyItem[],
): ManuscriptSummary {
  const root = index.roots.manuscript;
  const docs: BinderNodeMeta[] = [];
  const visit = (id: string) => {
    for (const child of index.childrenOf[id] ?? []) {
      const node = index.nodes[child]!;
      if (node.kind !== "folder" && !isInTrash(index, child)) docs.push(node);
      visit(child);
    }
  };
  if (root) visit(root);

  const buckets = new Map<string | null, StatusBucket>();
  for (const status of statuses) {
    buckets.set(status.id, { statusId: status.id, name: status.name, color: status.color, documents: 0, words: 0 });
  }
  let words = 0;
  let sceneWords = 0;
  let scenes = 0;
  for (const doc of docs) {
    const count = wordCounts[doc.id] ?? 0;
    words += count;
    if (doc.kind === "scene") {
      scenes++;
      sceneWords += count;
    }
    const key = doc.statusId && buckets.has(doc.statusId) ? doc.statusId : null;
    if (!buckets.has(key)) buckets.set(key, { statusId: null, name: "Sin estado", color: null, documents: 0, words: 0 });
    const bucket = buckets.get(key)!;
    bucket.documents++;
    bucket.words += count;
  }
  return {
    words,
    documents: docs.length,
    scenes,
    averagePerScene: scenes > 0 ? Math.round(sceneWords / scenes) : null,
    byStatus: [...buckets.values()].filter((b) => b.documents > 0),
  };
}

/** Inserta o sustituye el día en un registro ordenado por fecha. */
export function upsertDay(days: readonly WritingDay[], day: WritingDay): WritingDay[] {
  const next = days.filter((d) => d.date !== day.date);
  next.push(day);
  return next.sort((a, b) => a.date.localeCompare(b.date));
}

/** Con punto de millar también en cuatro cifras («1.240»), como en las láminas. */
export const formatNumber = (n: number) => n.toLocaleString("es", { useGrouping: "always" });
