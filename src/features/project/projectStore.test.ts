import { beforeEach, expect, it, vi } from "vitest";

const call = vi.hoisted(() => vi.fn());
vi.mock("../../lib/tauri/call", () => ({ call, toAppError: (e: unknown) => e }));

import { useShell } from "../shell/shellStore";
import { useProjectStore } from "./projectStore";

const summary = (migrationBackup: string | null) => ({
  path: "C:/n.skakespeare",
  meta: { title: "Novela" },
  indexRebuilt: false,
  indexStats: null,
  migrationBackup,
});

beforeEach(() => useShell.setState({ toasts: [] }));

it("avisa de la conversión y de dónde está la copia", async () => {
  call.mockResolvedValue(summary("C:/n.skakespeare/backups/formato-1"));
  await useProjectStore.getState().openPath("C:/n.skakespeare");
  expect(useShell.getState().toasts).toHaveLength(1);
  expect(useShell.getState().toasts[0]!.body).toContain("backups/formato-1");
});

it("no avisa si el proyecto ya estaba al día", async () => {
  call.mockResolvedValue(summary(null));
  await useProjectStore.getState().openPath("C:/n.skakespeare");
  expect(useShell.getState().toasts).toEqual([]);
});
