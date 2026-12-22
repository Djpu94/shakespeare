import type {
  BinderSnapshot,
  CompileConfig,
  CompileExclusion,
  ExportFormat,
  NumberStyle,
  SectionLayout,
  SectionType,
} from "../../types/backend";
import { indexTree, isInTrash } from "../binder/binderModel";

export const FORMAT_INFO: Record<ExportFormat, { label: string; extensions: string[]; hint: string }> = {
  markdown: { label: "Markdown (.md)", extensions: ["md"], hint: "Texto plano con marcas; ideal para Pandoc o control de versiones" },
  html: { label: "Página web (.html)", extensions: ["html"], hint: "Página autónoma con tipografía cuidada; se imprime bien desde el navegador" },
  docx: { label: "Documento de Word (.docx)", extensions: ["docx"], hint: "Para editoriales y correctores; estilos editables en Word o LibreOffice" },
  pdf: { label: "PDF (.pdf)", extensions: ["pdf"], hint: "Maquetado con fuente incrustada, numeración de páginas y portada" },
};

export const FORMATS: ExportFormat[] = ["docx", "pdf", "html", "markdown"];

export const SECTION_TYPES: { type: SectionType; label: string }[] = [
  { type: "folder", label: "Carpetas" },
  { type: "chapter", label: "Capítulos" },
  { type: "scene", label: "Escenas" },
  { type: "text", label: "Notas y fichas" },
];

export const NUMBER_STYLES: { value: NumberStyle; label: string }[] = [
  { value: "none", label: "Sin número" },
  { value: "arabic", label: "1, 2, 3" },
  { value: "romanUpper", label: "I, II, III" },
  { value: "romanLower", label: "i, ii, iii" },
  { value: "wordsCapitalized", label: "Uno, Dos, Tres" },
  { value: "wordsLower", label: "uno, dos, tres" },
];

export const EXCLUSION_LABELS: Record<CompileExclusion, string> = {
  excludedFromCompile: "Desmarcado «Incluir en la compilación»",
  excludedByAncestor: "Excluido por su carpeta",
  status: "Su estado no está en el filtro",
  notCompilable: "En la papelera o carpeta del sistema",
};

/** Nombre de archivo sugerido a partir del título (sin caracteres prohibidos en Windows). */
export function suggestFileName(title: string, format: ExportFormat): string {
  const base =
    title
      // eslint-disable-next-line no-control-regex -- se quitan a propósito los caracteres de control
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/[. ]+$/, "") || "Manuscrito";
  return `${base}.${FORMAT_INFO[format].extensions[0]}`;
}

// ---------------------------------------------------------- Persistencia

/**
 * Versión en la clave: al cambiar los valores por defecto o el formato, las
 * configuraciones guardadas con una versión anterior se descartan.
 */
const STORAGE_PREFIX = "skakespeare.compile.v2.";

/**
 * La configuración se guarda en el almacenamiento local de la app, por
 * proyecto: compilar no escribe nada dentro de la carpeta del proyecto.
 */
export function loadStoredConfig(projectId: string, storage: Storage | undefined = globalThis.localStorage): CompileConfig | null {
  try {
    const raw = storage?.getItem(STORAGE_PREFIX + projectId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CompileConfig>;
    const valid =
      typeof parsed === "object" &&
      parsed !== null &&
      typeof parsed.format === "string" &&
      typeof parsed.scope?.type === "string" &&
      Array.isArray(parsed.layouts) &&
      parsed.layouts.length > 0 &&
      typeof parsed.assignments === "object" &&
      typeof parsed.document === "object" &&
      typeof parsed.filter === "object";
    return valid ? (parsed as CompileConfig) : null;
  } catch {
    return null;
  }
}

export function storeConfig(projectId: string, config: CompileConfig, storage: Storage | undefined = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_PREFIX + projectId, JSON.stringify(config));
  } catch {
    // Almacenamiento lleno o no disponible: la configuración dura solo la sesión.
  }
}

export function forgetConfig(projectId: string, storage: Storage | undefined = globalThis.localStorage) {
  storage?.removeItem(STORAGE_PREFIX + projectId);
}

// ------------------------------------------------------------ Alcance

export interface ScopeTarget {
  id: string;
  title: string;
  depth: number;
}

/** Carpetas y documentos que se pueden compilar por separado (sin la papelera). */
export function scopeTargets(binder: BinderSnapshot | null): ScopeTarget[] {
  if (!binder) return [];
  const index = indexTree(binder.tree);
  const depth = (id: string) => {
    let d = 0;
    for (let p = index.nodes[id]?.parentId; p; p = index.nodes[p]?.parentId) d++;
    return d;
  };
  return index.displayOrder
    .map((id) => index.nodes[id]!)
    .filter((n) => n.role !== "trash" && !isInTrash(index, n.id))
    .filter((n) => n.kind === "folder" || n.kind === "chapter" || index.childrenOf[n.id]?.length)
    .map((n) => ({ id: n.id, title: n.title, depth: depth(n.id) }));
}

/**
 * Ajusta una configuración guardada al binder actual: alcance que ya no
 * existe → manuscrito; estados borrados fuera del filtro.
 */
export function reconcileConfig(config: CompileConfig, binder: BinderSnapshot | null): CompileConfig {
  if (!binder) return config;
  const index = indexTree(binder.tree);
  let scope = config.scope;
  if (scope.type === "folder" && (!index.nodes[scope.nodeId] || isInTrash(index, scope.nodeId))) {
    scope = { type: "manuscript" };
  }
  if (scope.type === "collection") {
    const { collectionId } = scope;
    if (!binder.collections.collections.some((c) => c.id === collectionId)) scope = { type: "manuscript" };
  }
  const statuses = new Set(binder.taxonomy.statuses.map((s) => s.id));
  const statusIds = config.filter.statusIds.filter((id) => statuses.has(id));
  if (scope === config.scope && statusIds.length === config.filter.statusIds.length) return config;
  return { ...config, scope, filter: { ...config.filter, statusIds } };
}

// ------------------------------------------------------------- Layouts

export function updateLayout(config: CompileConfig, id: string, patch: Partial<SectionLayout>): CompileConfig {
  return { ...config, layouts: config.layouts.map((l) => (l.id === id ? { ...l, ...patch } : l)) };
}

/** Copia un layout con un id nuevo y devuelve la configuración y ese id. */
export function duplicateLayout(config: CompileConfig, id: string): [CompileConfig, string] {
  const source = config.layouts.find((l) => l.id === id) ?? config.layouts[0]!;
  let n = 2;
  while (config.layouts.some((l) => l.id === `${source.id}-${n}`)) n++;
  const copy: SectionLayout = { ...source, id: `${source.id}-${n}`, name: `${source.name} (copia)`.slice(0, 60) };
  return [{ ...config, layouts: [...config.layouts, copy] }, copy.id];
}

/** Tipos de sección que usan el layout. */
export function layoutUsage(config: CompileConfig, id: string): SectionType[] {
  return SECTION_TYPES.map((s) => s.type).filter((type) => config.assignments[type] === id);
}

/** Solo se pueden borrar layouts sin asignar (y nunca el último). */
export function removeLayout(config: CompileConfig, id: string): CompileConfig {
  if (config.layouts.length <= 1 || layoutUsage(config, id).length > 0) return config;
  return { ...config, layouts: config.layouts.filter((l) => l.id !== id) };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString("es", { maximumFractionDigits: 0 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString("es", { maximumFractionDigits: 1 })} MB`;
}
