// Contratos IPC con el backend Rust (src-tauri). Mantener sincronizado con:
// - domain/*.rs            (modelos persistidos en disco)
// - application/error.rs   (AppError -> AppErrorPayload)
// - application/ports.rs   (IndexStats)
// - commands/project.rs    (ProjectSummary y firmas de comandos)
// Las fechas viajan como strings RFC 3339 (UTC).

export type IsoDateTime = string;

export interface ProjectMeta {
  formatVersion: number;
  id: string;
  title: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type BinderNodeKind = "folder" | "document";

export interface BinderNodeMeta {
  id: string;
  parentId: string | null;
  kind: BinderNodeKind;
  title: string;
  order: number;
  synopsis: string;
  status: string | null;
  label: string | null;
  includeInCompile: boolean;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface BinderTreeState {
  formatVersion: number;
  nodes: BinderNodeMeta[];
}

export interface PlotLine {
  id: string;
  title: string;
  color: string | null;
  order: number;
}

export interface PlotCell {
  lineId: string;
  nodeId: string;
  text: string;
}

export interface PlotGridState {
  formatVersion: number;
  lines: PlotLine[];
  cells: PlotCell[];
}

export interface BeatItem {
  id: string;
  title: string;
  description: string;
  order: number;
  linkedNodeIds: string[];
}

export interface SequenceItem {
  id: string;
  title: string;
  order: number;
  beats: BeatItem[];
}

export interface ActItem {
  id: string;
  title: string;
  order: number;
  sequences: SequenceItem[];
}

export interface EscaletaState {
  formatVersion: number;
  acts: ActItem[];
}

export interface SnapshotMeta {
  id: string;
  nodeId: string;
  createdAt: IsoDateTime;
  label: string | null;
  wordCount: number;
}

export interface IndexStats {
  nodes: number;
  documents: number;
  plotLines: number;
  plotCells: number;
  acts: number;
  sequences: number;
  beats: number;
  snapshots: number;
  warnings: string[];
  durationMs: number;
}

export interface ProjectSummary {
  path: string;
  meta: ProjectMeta;
  indexRebuilt: boolean;
  indexStats: IndexStats | null;
}

export type AppErrorKind =
  | "invalidProjectName"
  | "unsupportedFormatVersion"
  | "invalidBinderTree"
  | "io"
  | "json"
  | "index"
  | "projectAlreadyExists"
  | "notAProject"
  | "directoryNotFound"
  | "noProjectOpen"
  | "internal";

/** Forma con la que se rechaza la promesa de `invoke` cuando un comando falla. */
export interface AppErrorPayload {
  kind: AppErrorKind;
  message: string;
}

export function isAppError(value: unknown): value is AppErrorPayload {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as AppErrorPayload).kind === "string" &&
    typeof (value as AppErrorPayload).message === "string"
  );
}

/** Firmas de los comandos: nombre -> [argumentos, resultado]. */
export interface BackendCommands {
  create_project: [{ parentDir: string; title: string }, ProjectSummary];
  open_project: [{ path: string }, ProjectSummary];
  rebuild_project_index: [Record<string, never>, IndexStats];
}
