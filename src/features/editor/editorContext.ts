import { createContext, useContext } from "react";

import { autosaveRegistry, type AutosaveRegistry } from "./autosave";
import { tauriDocumentApi, type DocumentApi } from "./documentApi";

/** Dependencias del editor; los tests las sustituyen por dobles. */
export interface EditorServices {
  api: DocumentApi;
  registry: AutosaveRegistry;
}

export const EditorServicesContext = createContext<EditorServices>({
  api: tauriDocumentApi,
  registry: autosaveRegistry,
});

export function useEditorServices(): EditorServices {
  return useContext(EditorServicesContext);
}
