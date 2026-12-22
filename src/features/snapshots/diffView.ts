import type { DiffLine, SnapshotMeta } from "../../types/backend";

export type DiffRow =
  | { type: "line"; line: DiffLine }
  /** Tramo de líneas sin cambios plegado; `start` es su índice en `lines`. */
  | { type: "fold"; start: number; count: number };

/**
 * Pliega los tramos largos sin cambios dejando `context` líneas alrededor de
 * cada cambio. `expanded` contiene los `start` de los pliegues ya abiertos.
 */
export function foldUnchanged(lines: DiffLine[], context = 2, expanded: ReadonlySet<number> = new Set()): DiffRow[] {
  const rows: DiffRow[] = [];
  let i = 0;
  while (i < lines.length) {
    if (lines[i]!.kind !== "unchanged") {
      rows.push({ type: "line", line: lines[i]! });
      i++;
      continue;
    }
    let end = i;
    while (end < lines.length && lines[end]!.kind === "unchanged") end++;
    const lead = i === 0 ? 0 : context; // tras un cambio
    const tail = end === lines.length ? 0 : context; // antes de un cambio
    const hidden = end - i - lead - tail;
    const foldStart = i + lead;
    // Plegar una sola línea no ahorra nada.
    if (hidden > 1 && !expanded.has(foldStart)) {
      for (let k = i; k < foldStart; k++) rows.push({ type: "line", line: lines[k]! });
      rows.push({ type: "fold", start: foldStart, count: hidden });
      for (let k = foldStart + hidden; k < end; k++) rows.push({ type: "line", line: lines[k]! });
    } else {
      for (let k = i; k < end; k++) rows.push({ type: "line", line: lines[k]! });
    }
    i = end;
  }
  return rows;
}

/** Fila de la vista lado a lado: instantánea a la izquierda, borrador a la derecha. */
export interface DiffPair {
  left: DiffLine | null;
  right: DiffLine | null;
}

/** Empareja lo eliminado con lo añadido en su lugar; lo que no tiene pareja deja hueco. */
export function pairLines(lines: readonly DiffLine[]): DiffPair[] {
  const pairs: DiffPair[] = [];
  let removed: DiffLine[] = [];
  let added: DiffLine[] = [];
  const flush = () => {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      pairs.push({ left: removed[i] ?? null, right: added[i] ?? null });
    }
    removed = [];
    added = [];
  };
  for (const line of lines) {
    if (line.kind === "removed") removed.push(line);
    else if (line.kind === "added") added.push(line);
    else {
      flush();
      pairs.push({ left: line, right: line });
    }
  }
  flush();
  return pairs;
}

/** Palabras añadidas o eliminadas: solo los tramos cambiados de cada línea. */
export function changedWords(lines: readonly DiffLine[], kind: "added" | "removed"): number {
  return lines
    .filter((line) => line.kind === kind)
    .map((line) =>
      line.segments.length > 0
        ? line.segments
            .filter((s) => s.changed)
            .map((s) => s.text)
            .join(" ")
        : line.text,
    )
    .reduce((n, text) => n + (text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0), 0);
}

const dateFormat = new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" });

export function formatSnapshotDate(iso: string): string {
  return dateFormat.format(new Date(iso));
}

export function snapshotTitle(snapshot: SnapshotMeta): string {
  return snapshot.label ?? formatSnapshotDate(snapshot.createdAt);
}
