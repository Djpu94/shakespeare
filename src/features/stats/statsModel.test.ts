import { describe, expect, it } from "vitest";

import type { WritingDay } from "../../types/backend";
import { indexTree } from "../binder/binderModel";
import { node, sampleNodes } from "../binder/testing/fixtures";
import { progress, recentDays, streaks, summarizeManuscript, upsertDay } from "./statsModel";

const day = (date: string, wordsAdded: number, wordsDeleted = 0): WritingDay => ({
  date,
  wordsAdded,
  wordsDeleted,
  sessions: 1,
  activeSeconds: 0,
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
    expect(streaks(days, "2026-12-14", null)).toEqual({ current: 2, best: 2, activeDays: 3 });
    expect(streaks([...days, day("2026-12-14", 10)], "2026-12-14", null).current).toBe(3);
    expect(streaks(days, "2026-12-15", null).current).toBe(0);
  });

  it("con objetivo diario solo cuentan los días que lo cumplen", () => {
    const days = [day("2026-12-12", 600), day("2026-12-13", 700, 300), day("2026-12-14", 520)];
    expect(streaks(days, "2026-12-14", 500)).toEqual({ current: 1, best: 1, activeDays: 2 });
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
