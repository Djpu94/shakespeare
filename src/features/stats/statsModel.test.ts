import { describe, expect, it } from "vitest";

import type { WritingDay } from "../../types/backend";
import { indexTree } from "../binder/binderModel";
import { node, sampleNodes } from "../binder/testing/fixtures";
import {
  dayCounts,
  estimatedFinish,
  formatDuration,
  localIsoDate,
  milestones,
  niceMax,
  pace,
  progress,
  recentDays,
  streaks,
  summarizeManuscript,
  upsertDay,
  writtenBreakdown,
} from "./statsModel";

const NO_GOAL = { dailyWords: null, dailyMinutes: null };

const day = (date: string, wordsAdded: number, wordsDeleted = 0, minutes = 0): WritingDay => ({
  date,
  wordsAdded,
  wordsDeleted,
  wordsImported: 0,
  manuscriptAdded: 0,
  manuscriptDeleted: 0,
  sessions: 1,
  activeSeconds: minutes * 60,
  firstAt: `${date}T10:00:00Z`,
  lastAt: `${date}T11:00:00Z`,
});

describe("estadísticas de escritura", () => {
  it("progreso frente al objetivo; sin objetivo no hay progreso", () => {
    expect(progress(250, 1000)).toBe(0.25);
    expect(progress(250, null)).toBeNull();
    expect(progress(250, 0)).toBeNull();
  });

  it("la racha llega hasta hoy, o hasta ayer si hoy aún no se ha escrito", () => {
    const days = [day("2026-12-10", 100), day("2026-12-12", 50), day("2026-12-13", 80)];
    expect(streaks(days, "2026-12-14", NO_GOAL)).toEqual({ current: 2, best: 2, activeDays: 3, restUsedThisWeek: 0 });
    expect(streaks([...days, day("2026-12-14", 10)], "2026-12-14", NO_GOAL).current).toBe(3);
    expect(streaks(days, "2026-12-15", NO_GOAL).current).toBe(0);
    expect(streaks([], "2026-12-15", NO_GOAL).current).toBe(0);
  });

  it("con objetivo diario solo cuentan los días que lo cumplen", () => {
    const days = [day("2026-12-12", 600), day("2026-12-13", 700, 300), day("2026-12-14", 520)];
    expect(streaks(days, "2026-12-14", { dailyWords: 500, dailyMinutes: null })).toEqual({
      current: 1,
      best: 1,
      activeDays: 2,
      restUsedThisWeek: 0,
    });
  });

  it("meta flexible: basta con las palabras o con los minutos", () => {
    const revision = { dailyWords: 300, dailyMinutes: 20 };
    expect(dayCounts(day("2026-12-14", 320), revision)).toBe(true);
    expect(dayCounts(day("2026-12-14", 40, 0, 25), revision)).toBe(true);
    expect(dayCounts(day("2026-12-14", 40, 0, 15), revision)).toBe(false);
    // Sin objetivo: escribir algo o trabajar al menos 10 minutos (planificar también cuenta).
    expect(dayCounts(day("2026-12-14", 0, 0, 12), NO_GOAL)).toBe(true);
    expect(dayCounts(day("2026-12-14", 0, 0, 5), NO_GOAL)).toBe(false);
  });

  it("los descansos semanales no rompen la racha ni la alargan", () => {
    // Semana del lunes 7 al domingo 13 de diciembre; faltan el 9 y el 12.
    const days = ["07", "08", "10", "11", "13"].map((d) => day(`2026-12-${d}`, 100));
    expect(streaks(days, "2026-12-14", NO_GOAL, 2)).toMatchObject({ current: 5, best: 5 });
    // Con un solo descanso, el segundo hueco rompe la racha.
    expect(streaks(days, "2026-12-14", NO_GOAL, 1)).toMatchObject({ current: 1, best: 4 });
    expect(streaks(days, "2026-12-14", NO_GOAL, 0)).toMatchObject({ current: 1, best: 2 });
    // Hoy (domingo 13) aún en curso: no gasta descanso; el 9 y el 12, sí.
    expect(streaks(days.slice(0, 4), "2026-12-13", NO_GOAL, 2)).toEqual({
      current: 4,
      best: 4,
      activeDays: 4,
      restUsedThisWeek: 2,
    });
  });

  it("desglose de lo escrito entre manuscrito y el resto", () => {
    const d = { ...day("2026-12-14", 500, 100), manuscriptAdded: 350, manuscriptDeleted: 50 };
    expect(writtenBreakdown(d)).toEqual({ manuscript: 300, other: 100 });
    expect(writtenBreakdown(undefined)).toEqual({ manuscript: 0, other: 0 });
  });

  it("la fecha es la local del equipo y las duraciones se leen bien", () => {
    expect(localIsoDate(new Date(2026, 0, 2, 23, 59))).toBe("2026-01-02");
    expect(localIsoDate(new Date(2026, 0, 3, 0, 1))).toBe("2026-01-03");
    expect(formatDuration(59)).toBe("0 min");
    expect(formatDuration(65 * 60)).toBe("1 h 05 min");
  });

  it("los últimos días incluyen los que no tienen actividad", () => {
    const recent = recentDays([day("2026-12-13", 5)], "2026-12-14", 3);
    expect(recent.map((r) => [r.date, r.day?.wordsAdded ?? 0])).toEqual([
      ["2026-12-12", 0],
      ["2026-12-13", 5],
      ["2026-12-14", 0],
    ]);
  });

  it("un guardado de hoy sustituye el día y mantiene el orden", () => {
    const days = upsertDay([day("2026-12-14", 5), day("2026-12-12", 1)], day("2026-12-14", 9));
    expect(days.map((d) => [d.date, d.wordsAdded])).toEqual([
      ["2026-12-12", 1],
      ["2026-12-14", 9],
    ]);
  });

  it("resume el manuscrito sin la papelera y reparte por estado", () => {
    const nodes = sampleNodes().map((n) => (n.id === "e1" ? { ...n, statusId: "s1" } : n));
    nodes.push(node("nota", "manuscript", 5, "note"));
    const index = indexTree({ formatVersion: 1, nodes });
    const summary = summarizeManuscript(index, { e1: 100, e2: 50, cap1: 10, old: 999, aria: 7 }, [
      { id: "s1", name: "Borrador", color: "#eab308" },
      { id: "s2", name: "Final", color: null },
    ]);
    expect(summary).toMatchObject({ words: 160, documents: 5, scenes: 2, averagePerScene: 75 });
    expect(summary.byStatus).toEqual([
      { statusId: "s1", name: "Borrador", color: "#eab308", documents: 1, words: 100 },
      { statusId: null, name: "Sin estado", color: null, documents: 4, words: 60 },
    ]);
  });
});

describe("ritmo, hitos y ejes", () => {
  it("el ritmo cuenta los días en blanco, pero no los anteriores al primero", () => {
    expect(pace([day("2026-12-11", 300), day("2026-12-14", 100)], "2026-12-14", 14)).toBe(100);
    expect(pace([], "2026-12-14", 14)).toBe(0);
  });

  it("estima la fecha solo si se avanza y falta algo", () => {
    expect(estimatedFinish(900, 1000, 40, "2026-12-30")).toBe("2027-01-02");
    expect(estimatedFinish(1000, 1000, 40, "2026-12-30")).toBeNull();
    expect(estimatedFinish(0, 1000, 0, "2026-12-30")).toBeNull();
  });

  it("calcula hitos y topes redondos", () => {
    expect(milestones(600, 1000).map((m) => m.missing)).toEqual([0, 0, 150, 400]);
    expect([0, 7, 130, 1500, 2100].map(niceMax)).toEqual([1, 10, 200, 2000, 2500]);
  });
});
