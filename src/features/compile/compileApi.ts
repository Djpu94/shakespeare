import { save } from "@tauri-apps/plugin-dialog";

import { call } from "../../lib/tauri/call";
import type { CompileConfig, CompilePreview, CompileResult, ExportFormat } from "../../types/backend";
import { autosaveRegistry } from "../editor/autosave";
import { FORMAT_INFO } from "./compileModel";

/** Lo que el diálogo de compilación necesita del backend. Inyectable para tests. */
export interface CompileApi {
  defaults(): Promise<CompileConfig>;
  preview(config: CompileConfig): Promise<CompilePreview>;
  run(config: CompileConfig, outputPath: string): Promise<CompileResult>;
  /** Diálogo nativo «Guardar como»; `null` si se cancela. */
  pickOutput(format: ExportFormat, suggestedName: string): Promise<string | null>;
  /** Guarda lo pendiente del editor: se compila lo que hay en disco. */
  flushPending(): Promise<void>;
}

export const tauriCompileApi: CompileApi = {
  defaults: () => call("get_compile_defaults", {}),
  preview: (config) => call("preview_compile", { config }),
  run: (config, outputPath) => call("run_compile", { config, outputPath }),
  pickOutput: async (format, suggestedName) => {
    const info = FORMAT_INFO[format];
    const path = await save({
      title: "Guardar manuscrito compilado",
      defaultPath: suggestedName,
      filters: [{ name: info.label, extensions: info.extensions }],
    });
    return path ?? null;
  },
  flushPending: () => autosaveRegistry.flushAll(),
};
