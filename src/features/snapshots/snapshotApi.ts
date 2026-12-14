import { ask } from "@tauri-apps/plugin-dialog";

import { call } from "../../lib/tauri/call";
import type { SnapshotDiffResult, SnapshotMeta, SnapshotRestoreResult } from "../../types/backend";

/** Lo que el panel de instantáneas necesita del backend. Inyectable para tests. */
export interface SnapshotApi {
  list(nodeId: string): Promise<SnapshotMeta[]>;
  create(nodeId: string, label: string | null): Promise<SnapshotMeta>;
  restore(snapshotId: string): Promise<SnapshotRestoreResult>;
  diff(snapshotId: string): Promise<SnapshotDiffResult>;
  confirm(message: string): Promise<boolean>;
}

export const tauriSnapshotApi: SnapshotApi = {
  list: (nodeId) => call("list_snapshots", { nodeId }),
  create: (nodeId, label) => call("create_snapshot", { nodeId, label }),
  restore: (snapshotId) => call("restore_snapshot", { snapshotId }),
  diff: (snapshotId) => call("diff_snapshot", { snapshotId }),
  confirm: (message) => ask(message, { title: "skakespeare", kind: "warning" }),
};
