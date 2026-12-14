import { describe, expect, it, vi, type Mocked } from "vitest";

import type { SnapshotMeta, SnapshotRestoreResult } from "../../types/backend";
import type { SnapshotApi } from "./snapshotApi";
import { createSnapshotStore } from "./snapshotStore";

const meta = (id: string, extra: Partial<SnapshotMeta> = {}): SnapshotMeta => ({
  id,
  nodeId: "e1",
  createdAt: "2026-12-14T10:00:00Z",
  label: null,
  wordCount: 3,
  kind: "manual",
  contentHash: "h",
  ...extra,
});

function setup() {
  const calls: string[] = [];
  const api: Mocked<SnapshotApi> = {
    list: vi.fn(async () => [meta("s1", { label: "v1" })]),
    create: vi.fn(async (_nodeId: string, label: string | null) => {
      calls.push("create");
      return meta("s2", { label });
    }),
    restore: vi.fn(async (): Promise<SnapshotRestoreResult> => {
      calls.push("restore");
      return {
        document: { nodeId: "e1", body: "antes", wordCount: 1 },
        safetySnapshot: meta("s3", { kind: "safety", label: "Antes de restaurar «v1»" }),
        snapshots: [meta("s3"), meta("s1")],
      };
    }),
    diff: vi.fn(),
    confirm: vi.fn(async () => true),
  };
  const hooks = {
    prepare: vi.fn(async () => void calls.push("prepare")),
    afterRestore: vi.fn(() => void calls.push("afterRestore")),
  };
  return { api, hooks, calls, store: createSnapshotStore(api, hooks) };
}

describe("snapshotStore", () => {
  it("guarda lo pendiente del editor antes de tomar la instantánea", async () => {
    const { store, calls, api } = setup();
    await store.getState().load("e1");
    await store.getState().create("  ");
    expect(calls).toEqual(["prepare", "create"]);
    expect(api.create).toHaveBeenCalledWith("e1", null);
    expect(store.getState().snapshots.map((s) => s.id)).toEqual(["s2", "s1"]);
  });

  it("restaurar pide confirmación y no hace nada si se cancela", async () => {
    const { store, api, hooks } = setup();
    await store.getState().load("e1");
    api.confirm.mockResolvedValueOnce(false);
    expect(await store.getState().restore("s1")).toBe(false);
    expect(api.restore).not.toHaveBeenCalled();
    expect(hooks.prepare).not.toHaveBeenCalled();
  });

  it("restaurar: guarda, restaura, recarga el editor e informa de la copia", async () => {
    const { store, calls } = setup();
    await store.getState().load("e1");
    expect(await store.getState().restore("s1")).toBe(true);
    expect(calls).toEqual(["prepare", "restore", "afterRestore"]);
    expect(store.getState().notice).toBe("Restaurada. El borrador anterior está en «Antes de restaurar «v1»».");
    expect(store.getState().snapshots.map((s) => s.id)).toEqual(["s3", "s1"]);
  });

  it("descarta listados que llegan tarde tras cambiar de documento", async () => {
    const { store, api } = setup();
    let release!: (value: SnapshotMeta[]) => void;
    api.list.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const first = store.getState().load("e1");
    await store.getState().load("e2");
    release([meta("tarde")]);
    await first;
    expect(store.getState().nodeId).toBe("e2");
    expect(store.getState().snapshots.map((s) => s.id)).toEqual(["s1"]);
  });

  it("muestra el error del backend sin lanzar", async () => {
    const { store, api } = setup();
    await store.getState().load("e1");
    api.create.mockRejectedValueOnce({ kind: "notADocument", message: "«Manuscrito» es una carpeta" });
    expect(await store.getState().create("x")).toBeUndefined();
    expect(store.getState().error?.kind).toBe("notADocument");
    expect(store.getState().busy).toBe(false);
  });
});
