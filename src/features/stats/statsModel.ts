// Cálculos puros de objetivos y estadísticas: progreso, rachas, distribución
// por estado. Sin React ni Tauri.

import type { BinderNodeMeta, IsoDate, TaxonomyItem, WritingDay } from "../../types/backend";
import { isInTrash, type BinderIndex } from "../binder/binderModel";

/** Fracción 0–1 (o más, si se supera) de `value` sobre `target`; `null` sin objetivo. */
export function progress(value: number, target: number | null | undefined): number | null {
  if (!target || target <= 0) return null;
  return Math.max(0, value) / target;
}

export const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/** Palabras netas de un día. */
export const netWords = (day: WritingDay) => day.wordsAdded - day.wordsDeleted;

function shiftDate(date: IsoDate, days: number): IsoDate {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** ¿Cuenta el día para la racha? Con objetivo diario, cumplirlo; sin él, escribir algo. */
const counts = (day: WritingDay | undefined, dailyTarget: number | null) =>
  day !== undefined && (dailyTarget ? netWords(day) >= dailyTarget : day.wordsAdded > 0);

export interface Streaks {
  /** Días seguidos hasta hoy (hoy aún no rompe la racha si no se ha escrito). */
  current: number;
  best: number;
  /** Días que cuentan, del total del registro. */
  activeDays: number;
}

export function streaks(days: readonly WritingDay[], today: IsoDate, dailyTarget: number | null): Streaks {
  const byDate = new Map(days.map((d) => [d.date, d]));
  let current = 0;
  let cursor = counts(byDate.get(today), dailyTarget) ? today : shiftDate(today, -1);
  while (counts(byDate.get(cursor), dailyTarget)) {
    current++;
    cursor = shiftDate(cursor, -1);
  }

  let best = 0;
  let run = 0;
  let previous: IsoDate | null = null;
  let activeDays = 0;
  for (const day of [...days].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!counts(day, dailyTarget)) {
      run = 0;
      previous = day.date;
      continue;
    }
    activeDays++;
    run = previous !== null && shiftDate(previous, 1) === day.date && run > 0 ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day.date;
  }
  return { current, best: Math.max(best, current), activeDays };
}

/** Los últimos `n` días hasta hoy, con los días sin actividad a cero. */
export function recentDays(days: readonly WritingDay[], today: IsoDate, n: number): { date: IsoDate; day?: WritingDay }[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  return Array.from({ length: n }, (_, i) => {
    const date = shiftDate(today, i - n + 1);
    return { date, day: byDate.get(date) };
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

export const formatNumber = (n: number) => n.toLocaleString("es");
