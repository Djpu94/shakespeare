import { createContext, useContext } from "react";

import { autosaveRegistry, type AutosaveRegistry } from "./autosave";
import { tauriDocumentApi, type DocumentApi } from "./documentApi";
import { editLedger, type EditLedger } from "./editLedger";

/** Dependencias del editor; los tests las sustituyen por dobles. */
export interface EditorServices {
  api: DocumentApi;
  registry: AutosaveRegistry;
  /** Lo pegado, cortado o movido pendiente de guardar. Por defecto, el global. */
  ledger?: EditLedger;
}

export const EditorServicesContext = createContext<EditorServices>({
  api: tauriDocumentApi,
  registry: autosaveRegistry,
});

export function useEditorServices(): Required<EditorServices> {
  const services = useContext(EditorServicesContext);
  return { ...services, ledger: services.ledger ?? editLedger };
}
