import { call } from "../../lib/tauri/call";
import type {
  BinderMutation,
  BinderNodeKind,
  BinderSnapshot,
  CollectionInput,
  MetadataPatch,
  SearchHit,
  TaxonomyItemInput,
  TaxonomyKind,
} from "../../types/backend";
import { confirmInApp } from "../shell/confirm";
import { useShell } from "../shell/shellStore";

/** Lo que el store necesita del backend. Se inyecta para poder testear sin Tauri. */
export interface BinderApi {
  getBinder(): Promise<BinderSnapshot>;
  createNode(parentId: string | null, kind: BinderNodeKind, title: string, position: number | null): Promise<BinderMutation>;
  renameNode(nodeId: string, title: string): Promise<BinderMutation>;
  moveNodes(nodeIds: string[], targetParentId: string | null, position: number): Promise<BinderMutation>;
  duplicateNodes(nodeIds: string[]): Promise<BinderMutation>;
  trashNodes(nodeIds: string[]): Promise<BinderMutation>;
  restoreNodes(nodeIds: string[]): Promise<BinderMutation>;
  deleteNodes(nodeIds: string[]): Promise<BinderMutation>;
  updateMetadata(nodeIds: string[], patch: MetadataPatch): Promise<BinderMutation>;
  upsertTaxonomyItem(kind: TaxonomyKind, item: TaxonomyItemInput): Promise<BinderMutation>;
  deleteTaxonomyItem(kind: TaxonomyKind, itemId: string): Promise<BinderMutation>;
  upsertCollection(collection: CollectionInput): Promise<BinderMutation>;
  deleteCollection(collectionId: string): Promise<BinderMutation>;
  resolveCollection(collectionId: string): Promise<string[]>;
  search(query: string, limit?: number): Promise<SearchHit[]>;
  /** Confirmación nativa para acciones destructivas. */
  confirm(message: string): Promise<boolean>;
  /** Aviso breve tras una acción, con «Deshacer» opcional. */
  announce?(title: string, undo?: () => void): void;
}

export const tauriBinderApi: BinderApi = {
  getBinder: () => call("get_binder", {}),
  createNode: (parentId, kind, title, position) =>
    call("create_binder_node", { parentId, kind, title, position }),
  renameNode: (nodeId, title) => call("rename_binder_node", { nodeId, title }),
  moveNodes: (nodeIds, targetParentId, position) =>
    call("move_binder_node", { nodeIds, targetParentId, position }),
  duplicateNodes: (nodeIds) => call("duplicate_binder_nodes", { nodeIds }),
  trashNodes: (nodeIds) => call("trash_binder_nodes", { nodeIds }),
  restoreNodes: (nodeIds) => call("restore_binder_nodes", { nodeIds }),
  deleteNodes: (nodeIds) => call("delete_binder_nodes", { nodeIds }),
  updateMetadata: (nodeIds, patch) => call("update_binder_metadata", { nodeIds, patch }),
  upsertTaxonomyItem: (kind, item) => call("upsert_taxonomy_item", { kind, item }),
  deleteTaxonomyItem: (kind, itemId) => call("delete_taxonomy_item", { kind, itemId }),
  upsertCollection: (collection) => call("upsert_collection", { collection }),
  deleteCollection: (collectionId) => call("delete_collection", { collectionId }),
  resolveCollection: (collectionId) => call("resolve_collection", { collectionId }),
  search: (query, limit) => call("search_binder", { query, limit: limit ?? null }),
  confirm: (message) => confirmInApp(message),
  announce: (title, undo) =>
    useShell.getState().notify({ tone: "success", title, action: undo ? { label: "Deshacer", run: undo } : undefined }, 6000),
};
