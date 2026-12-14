import type {
  BinderMutation,
  BinderNodeKind,
  BinderNodeMeta,
  BinderRole,
  BinderSnapshot,
} from "../../../types/backend";

let clock = 0;

export function node(
  id: string,
  parentId: string | null,
  order: number,
  kind: BinderNodeKind = "scene",
  extra: Partial<BinderNodeMeta> = {},
): BinderNodeMeta {
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, clock++)).toISOString();
  return {
    id,
    parentId,
    kind,
    role: null,
    title: id,
    order,
    synopsis: "",
    labelId: null,
    statusId: null,
    keywordIds: [],
    includeInCompile: true,
    trashedFrom: null,
    createdAt,
    updatedAt: createdAt,
    ...extra,
  };
}

export function root(id: string, role: BinderRole, order: number): BinderNodeMeta {
  return node(id, null, order, "folder", { role, title: id.toUpperCase() });
}

/**
 * manuscript
 *   cap1 (chapter): e1, e2
 *   cap2 (chapter)
 * characters: aria (character)
 * trash: old (scene)
 */
export function sampleNodes(): BinderNodeMeta[] {
  return [
    root("manuscript", "manuscript", 0),
    root("characters", "characters", 1),
    root("trash", "trash", 2),
    node("cap1", "manuscript", 0, "chapter", { title: "Capítulo uno" }),
    node("cap2", "manuscript", 1, "chapter", { title: "Capítulo dos" }),
    node("e1", "cap1", 0, "scene", { title: "Canción del faro" }),
    node("e2", "cap1", 1, "scene", { title: "Huida" }),
    node("aria", "characters", 0, "character", { title: "Aria" }),
    node("old", "trash", 0, "scene", { title: "Descartada", trashedFrom: "cap2" }),
  ];
}

export function snapshot(nodes: BinderNodeMeta[] = sampleNodes(), wordCounts: Record<string, number> = {}): BinderSnapshot {
  return {
    tree: { formatVersion: 1, nodes },
    taxonomy: {
      formatVersion: 1,
      labels: [{ id: "l1", name: "Trama principal", color: "#6366f1" }],
      statuses: [{ id: "s1", name: "Borrador", color: "#eab308" }],
      keywords: [],
    },
    collections: { formatVersion: 1, collections: [] },
    wordCounts,
  };
}

export function mutation(binder: BinderSnapshot, affectedIds: string[] = []): BinderMutation {
  return { binder, affectedIds };
}
