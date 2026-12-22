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
  wordsImported: 0,
  manuscriptAdded: wordsAdded,
  manuscriptDeleted: wordsDeleted,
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
    recordTime: vi.fn(async (activeSeconds: number, newSession: boolean) => ({
      ...day(stats.today, 0),
      sessions: newSession ? 1 : 0,
      activeSeconds,
    })),
  };
}

const saved = (wordDelta: number, today: WritingDay | null, typedDelta = wordDelta): DocumentSaved => ({
  nodeId: "e1",
  wordCount: 100,
  savedAt: "2026-12-14T10:00:00Z",
  wordDelta,
  typedDelta,
  today,
  indexWarning: null,
});

const STATS: WritingStats = {
  targets: { manuscriptWords: 1000, dailyWords: null, dailyMinutes: null, sessionWords: 200, restDaysPerWeek: 0 },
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
    expect(backend.updateTargets).toHaveBeenCalledWith({ ...STATS.targets, dailyWords: 500 });
  });

  it("lo pegado no suma a la sesión", async () => {
    const store = createStatsStore(api(STATS));
    await store.getState().load();
    store.getState().recordSave(saved(800, day("2026-12-14", 20), 20));
    expect(store.getState().sessionWords).toBe(20);
  });

  it("mide el tiempo activo, se pausa sin actividad y abre sesión tras una pausa larga", async () => {
    let now = 0;
    const backend = api(STATS);
    const store = createStatsStore(backend, () => now);
    await store.getState().load();
    const at = (minutes: number) => {
      now = minutes * 60_000;
      store.getState().recordActivity();
    };
    at(0);
    at(2);
    at(4); // 4 min activos
    at(12); // 8 min sin actividad: no cuentan
    at(13); // +1
    store.getState().tick();
    expect(store.getState().sessionSeconds).toBe(300);
    expect(store.getState().pendingSeconds).toBe(300);

    await store.getState().flushTime();
    expect(backend.recordTime).toHaveBeenLastCalledWith(300, true);
    expect(store.getState().pendingSeconds).toBe(0);
    store.getState().recordSave(saved(50, null));

    at(14);
    await store.getState().flushTime();
    expect(backend.recordTime).toHaveBeenLastCalledWith(60, false);

    // Más de 30 min sin actividad: sesión nueva (palabras y reloj a cero).
    at(60);
    expect(store.getState().sessionWords).toBe(0);
    at(61);
    await store.getState().flushTime();
    expect(backend.recordTime).toHaveBeenLastCalledWith(60, true);
  });

  it("si no se puede anotar el tiempo, se conserva para la próxima vez", async () => {
    let now = 0;
    const backend = api(STATS);
    backend.recordTime.mockRejectedValueOnce(new Error("sin disco"));
    const store = createStatsStore(backend, () => now);
    store.getState().recordActivity();
    now = 120_000;
    store.getState().recordActivity();
    await store.getState().flushTime();
    await store.getState().flushTime();
    expect(backend.recordTime).toHaveBeenLastCalledWith(120, true);
    expect(backend.recordTime).toHaveBeenCalledTimes(2);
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
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Ajustar objetivos" }));
    return { backend, user };
  }

  it("muestra objetivos, racha, resumen y reparto por estado", async () => {
    await renderPanel();
    const goals = screen.getByRole("region", { name: "Objetivos" });
    // Manuscrito: 400 de 1.000 (la papelera no cuenta).
    expect(within(goals).getByRole("progressbar", { name: "Progreso: manuscrito" })).toHaveAttribute("aria-valuenow", "40");
    expect(within(goals).getByRole("progressbar", { name: "Progreso: esta sesión" })).toHaveAttribute("aria-valuenow", "75");
    expect(within(screen.getByRole("region", { name: "Racha" })).getByText("3", { selector: "span" })).toBeInTheDocument();
    const summary = screen.getByRole("region", { name: "Manuscrito" });
    expect(within(summary).getByText("200")).toBeInTheDocument(); // media por escena
    const byStatus = screen.getByRole("region", { name: "Por estado" });
    expect(within(byStatus).getByText("Borrador")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Registro de sesiones" })).getByText("Hoy")).toBeInTheDocument();
  });

  it("editar un objetivo lo guarda", async () => {
    const { backend, user } = await renderPanel();
    await user.type(screen.getByRole("textbox", { name: "Objetivo: hoy" }), "500{Enter}");
    expect(backend.updateTargets).toHaveBeenCalledWith({ ...STATS.targets, dailyWords: 500 });
  });

  it("las fases aplican metas flexibles y los descansos se configuran", async () => {
    const { backend, user } = await renderPanel();
    await user.click(screen.getByRole("button", { name: "Revisión" }));
    expect(backend.updateTargets).toHaveBeenLastCalledWith({ ...STATS.targets, dailyWords: 300, dailyMinutes: 20 });
    expect(await screen.findByRole("button", { name: "Revisión", pressed: true })).toBeInTheDocument();
    await user.selectOptions(screen.getByRole("combobox", { name: "Descansos por semana" }), "2");
    expect(backend.updateTargets).toHaveBeenLastCalledWith(
      expect.objectContaining({ dailyWords: 300, dailyMinutes: 20, restDaysPerWeek: 2 }),
    );
  });

  it("desglosa lo escrito hoy y muestra el tiempo activo", async () => {
    await renderPanel();
    const written = screen.getByRole("region", { name: "Escrito hoy" });
    expect(within(written).getByText("Manuscrito").nextSibling).toHaveTextContent("150");
    expect(within(written).getByText("Notas y Biblia").nextSibling).toHaveTextContent("0");
    const time = screen.getByRole("region", { name: "Tiempo activo" });
    expect(within(time).getByText("10 min")).toBeInTheDocument();
  });
});
