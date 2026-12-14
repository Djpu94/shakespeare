import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi, type Mocked } from "vitest";

import type { DocumentSaved, ProjectTargets, WritingDay, WritingStats } from "../../types/backend";
import type { BinderApi } from "../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../binder/binderStore";
import { sampleNodes, snapshot } from "../binder/testing/fixtures";
import { StatsPanel } from "./StatsPanel";
import { createStatsStore, StatsStoreContext, type StatsApi } from "./statsStore";

const day = (date: string, wordsAdded: number, wordsDeleted = 0): WritingDay => ({
  date,
  wordsAdded,
  wordsDeleted,
  sessions: 1,
  activeSeconds: 600,
  firstAt: `${date}T09:00:00Z`,
  lastAt: `${date}T10:00:00Z`,
});

function api(initial: WritingStats): Mocked<StatsApi> {
  let stats = initial;
  return {
    load: vi.fn(async () => stats),
    updateTargets: vi.fn(async (targets: ProjectTargets) => {
      stats = { ...stats, targets };
      return stats;
    }),
  };
}

const saved = (wordDelta: number, today: WritingDay | null): DocumentSaved => ({
  nodeId: "e1",
  wordCount: 100,
  savedAt: "2026-12-14T10:00:00Z",
  wordDelta,
  today,
  indexWarning: null,
});

const STATS: WritingStats = {
  targets: { manuscriptWords: 1000, dailyWords: null, sessionWords: 200 },
  days: [day("2026-12-12", 400), day("2026-12-13", 250, 50)],
  today: "2026-12-14",
};

describe("statsStore", () => {
  it("cada guardado suma a la sesión y sustituye el día de hoy", async () => {
    const store = createStatsStore(api(STATS));
    await store.getState().load();
    store.getState().recordSave(saved(120, day("2026-12-14", 120)));
    store.getState().recordSave(saved(-20, day("2026-12-14", 120, 20)));
    expect(store.getState().sessionWords).toBe(100);
    expect(store.getState().stats!.days.map((d) => [d.date, d.wordsAdded - d.wordsDeleted])).toEqual([
      ["2026-12-12", 400],
      ["2026-12-13", 200],
      ["2026-12-14", 100],
    ]);
  });

  it("cambiar un objetivo conserva los demás", async () => {
    const backend = api(STATS);
    const store = createStatsStore(backend);
    await store.getState().load();
    await store.getState().setTargets({ dailyWords: 500 });
    expect(backend.updateTargets).toHaveBeenCalledWith({ manuscriptWords: 1000, dailyWords: 500, sessionWords: 200 });
  });
});

describe("<StatsPanel />", () => {
  async function renderPanel() {
    const nodes = sampleNodes().map((n) => (n.id === "e1" ? { ...n, statusId: "s1" } : n));
    const binderApi = { getBinder: vi.fn().mockResolvedValue(snapshot(nodes, { e1: 300, e2: 100, old: 50 })) } as unknown as BinderApi;
    const binder = createBinderStore(binderApi);
    await binder.getState().load();
    const backend = api(STATS);
    const stats = createStatsStore(backend);
    await stats.getState().load();
    stats.getState().recordSave(saved(150, day("2026-12-14", 150)));
    render(
      <BinderStoreContext.Provider value={binder}>
        <StatsStoreContext.Provider value={stats}>
          <StatsPanel />
        </StatsStoreContext.Provider>
      </BinderStoreContext.Provider>,
    );
    return { backend, user: userEvent.setup() };
  }

  it("muestra objetivos, racha, resumen y reparto por estado", async () => {
    await renderPanel();
    const goals = screen.getByRole("region", { name: "Objetivos" });
    // Manuscrito: 400 de 1.000 (la papelera no cuenta).
    expect(within(goals).getByRole("progressbar", { name: "Progreso: manuscrito" })).toHaveAttribute("aria-valuenow", "40");
    expect(within(goals).getByRole("progressbar", { name: "Progreso: esta sesión" })).toHaveAttribute("aria-valuenow", "75");
    expect(within(screen.getByRole("region", { name: "Racha" })).getByText("3")).toBeInTheDocument();
    const summary = screen.getByRole("region", { name: "Manuscrito" });
    expect(within(summary).getByText("200")).toBeInTheDocument(); // media por escena
    const byStatus = screen.getByRole("region", { name: "Por estado" });
    expect(within(byStatus).getByText("Borrador")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Registro de sesiones" })).getByText("Hoy")).toBeInTheDocument();
  });

  it("editar un objetivo lo guarda", async () => {
    const { backend, user } = await renderPanel();
    await user.type(screen.getByRole("textbox", { name: "Objetivo: hoy" }), "500{Enter}");
    expect(backend.updateTargets).toHaveBeenCalledWith({ manuscriptWords: 1000, dailyWords: 500, sessionWords: 200 });
  });
});
