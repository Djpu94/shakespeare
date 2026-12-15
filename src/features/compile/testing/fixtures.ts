import type { CompileConfig } from "../../../types/backend";

/** Configuración como la que devuelve `get_compile_defaults` (reducida). */
export function sampleConfig(): CompileConfig {
  const layout = (id: string, name: string) => ({
    id,
    name,
    showTitle: true,
    titleTemplate: "{title}",
    numbering: "none" as const,
    restartNumbering: false,
    titleCase: "asIs" as const,
    titleAlign: "center" as const,
    headingLevel: 1,
    includeSynopsis: false,
    includeText: true,
    pageBreakBefore: false,
    separator: { type: "none" as const },
  });
  return {
    format: "docx",
    scope: { type: "manuscript" },
    filter: { respectIncludeInCompile: true, statusIds: [], includeWithoutStatus: false },
    layouts: [
      { ...layout("chapter", "Capítulo numerado"), titleTemplate: "Capítulo {n}: {title}", numbering: "arabic", pageBreakBefore: true },
      { ...layout("scene", "Escena con separador"), showTitle: false, separator: { type: "text", text: "* * *" } },
      layout("titled", "Sección con título"),
    ],
    assignments: { folder: "chapter", chapter: "chapter", scene: "scene", text: "titled" },
    document: {
      title: "La novela",
      author: "",
      titlePage: true,
      pageSize: "a4",
      fontSizePt: 12,
      lineSpacing: 1.5,
      marginMm: 25,
      indentParagraphs: true,
    },
  };
}
