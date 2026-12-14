import { call } from "../../lib/tauri/call";
import type { DocumentContent, DocumentSaved } from "../../types/backend";

/** Lo que el editor necesita del backend. Se inyecta para poder testear sin Tauri. */
export interface DocumentApi {
  getDocument(nodeId: string): Promise<DocumentContent>;
  /** Escribe el Markdown (sin frontmatter) de forma atómica y recalcula el recuento. */
  saveDocument(nodeId: string, body: string): Promise<DocumentSaved>;
}

export const tauriDocumentApi: DocumentApi = {
  getDocument: (nodeId) => call("get_binder_document", { nodeId }),
  saveDocument: (nodeId, body) => call("save_binder_document", { nodeId, body }),
};
