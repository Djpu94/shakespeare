// Contratos IPC con el backend Rust (src-tauri). Mantener sincronizado con:
// - domain/*.rs                    (modelos persistidos en disco)
// - application/error.rs           (AppError -> AppErrorPayload)
// - application/ports.rs           (IndexStats, SearchHit)
// - application/binder_service.rs  (BinderSnapshot, BinderMutation)
// - commands/*.rs                  (firmas de comandos -> BackendCommands)
// - exporter/{config,mod,resolve}.rs y application/compile_service.rs (compilación)
// Las fechas viajan como strings RFC 3339 (UTC).

export type IsoDateTime = string;

export interface ProjectMeta {
  formatVersion: number;
  id: string;
  title: string;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
  targets: ProjectTargets;
  writingLog: WritingDay[];
}

// ------------------------------------------------- Objetivos y estadísticas

/** Fecha local `YYYY-MM-DD`. */
export type IsoDate = string;

/** `null` = sin objetivo. */
export interface ProjectTargets {
  manuscriptWords: number | null;
  /** Palabras escritas al día. Con `dailyMinutes`, basta cumplir uno de los dos. */
  dailyWords: number | null;
  /** Minutos de trabajo activo al día. */
  dailyMinutes: number | null;
  /** Palabras por sesión (bloque de trabajo sin pausas largas). */
  sessionWords: number | null;
  /** Días por semana (lunes a domingo) que pueden faltar sin romper la racha (0–3). */
  restDaysPerWeek: number;
}

/** Lo que el editor sabe que no se tecleó desde el último guardado (domain/writing.rs). */
export interface NonTypedWords {
  /** Entraron pegadas. */
  pasted: number;
  /** Entraron movidas desde otro documento (dividir una escena, arrastrar). */
  movedIn: number;
  /** Salieron cortadas o movidas. */
  removed: number;
}

/** Actividad de escritura de un día (domain/writing.rs). */
export interface WritingDay {
  date: IsoDate;
  /** Palabras tecleadas (no pegadas ni movidas). */
  wordsAdded: number;
  wordsDeleted: number;
  /** Pegadas: se muestran, pero no cuentan como escritas. */
  wordsImported: number;
  /** Parte de lo tecleado en el manuscrito (el resto: notas, fichas, mundo). */
  manuscriptAdded: number;
  manuscriptDeleted: number;
  /** Bloques de trabajo separados por pausas largas. */
  sessions: number;
  activeSeconds: number;
  firstAt: IsoDateTime;
  lastAt: IsoDateTime;
}

export interface WritingStats {
  targets: ProjectTargets;
  /** De más antiguo a más reciente. */
  days: WritingDay[];
  today: IsoDate;
}

// ---------------------------------------------------------------- Binder

/** Todos salvo `folder` tienen un `.md` propio. */
export type BinderNodeKind = "folder" | "chapter" | "scene" | "character" | "location" | "note";

/** Carpetas raíz del sistema: no se mueven, duplican ni eliminan. */
export type BinderRole = "manuscript" | "characters" | "world" | "research" | "templates" | "trash";

/** Tonos del tema (no colores libres): se leen igual en sepia y noche. */
export type IconTone = "accent" | "danger" | "plum" | "warn" | "info" | "rose" | "neutral";

export interface NodeIcon {
  /** Nombre en `iconSet.tsx`. */
  name: string;
  tone: IconTone;
  /** Imagen propia de `media/`; si falta el archivo se dibuja `name`. */
  image?: string;
}

export interface BinderNodeMeta {
  id: string;
  parentId: string | null;
  kind: BinderNodeKind;
  role: BinderRole | null;
  title: string;
  /** Posición entre hermanos (0 = primero). */
  order: number;
  synopsis: string;
  labelId: string | null;
  statusId: string | null;
  keywordIds: string[];
  includeInCompile: boolean;
  /** Objetivo de palabras; ausente = sin objetivo. En contenedores, frente al total. */
  targetWords?: number | null;
  /** Icono propio; ausente = el de su rol, categoría o tipo. */
  icon?: NodeIcon | null;
  /** Padre original mientras el nodo está en la papelera. */
  trashedFrom: string | null;
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export interface BinderTreeState {
  formatVersion: number;
  nodes: BinderNodeMeta[];
}

export interface TaxonomyItem {
  id: string;
  name: string;
  /** `#rrggbb` */
  color: string | null;
}

export type TaxonomyKind = "label" | "status" | "keyword";

export interface TaxonomyItemInput {
  /** Ausente = crear. */
  id?: string;
  name: string;
  color?: string | null;
}

export interface BinderTaxonomy {
  formatVersion: number;
  labels: TaxonomyItem[];
  statuses: TaxonomyItem[];
  keywords: TaxonomyItem[];
}

export type MatchMode = "all" | "any";

export type SmartRule =
  | { field: "kind"; value: BinderNodeKind }
  | { field: "label"; value: string | null }
  | { field: "status"; value: string | null }
  | { field: "keyword"; value: string }
  | { field: "titleContains"; value: string }
  | { field: "textMatches"; value: string }
  | { field: "descendantOf"; value: string }
  | { field: "includeInCompile"; value: boolean }
  /** Cualquiera de los roles o categorías. */
  | { field: "sheetType"; value: SheetType[] };

export interface SmartCondition {
  negate: boolean;
  rule: SmartRule;
}

export type CollectionDefinition =
  { type: "manual"; nodeIds: string[] } | { type: "smart"; matchMode: MatchMode; conditions: SmartCondition[] };

export interface BinderCollection {
  id: string;
  name: string;
  color: string | null;
  definition: CollectionDefinition;
}

export interface CollectionInput {
  /** Ausente = crear. */
  id?: string;
  name: string;
  color?: string | null;
  definition: CollectionDefinition;
}

export interface CollectionsState {
  formatVersion: number;
  collections: BinderCollection[];
}

export interface BinderSnapshot {
  tree: BinderTreeState;
  taxonomy: BinderTaxonomy;
  collections: CollectionsState;
  /** Palabras del texto propio de cada nodo (no incluye descendientes). */
  wordCounts: Record<string, number>;
}

export interface BinderMutation {
  binder: BinderSnapshot;
  /** Nodos creados, movidos, duplicados... (para seleccionarlos). */
  affectedIds: string[];
}

/**
 * Campos ausentes no se tocan; `labelId: null` / `statusId: null` los vacían.
 */
export interface MetadataPatch {
  labelId?: string | null;
  statusId?: string | null;
  addKeywordIds?: string[];
  removeKeywordIds?: string[];
  includeInCompile?: boolean;
  synopsis?: string;
  /** `null` o 0 quita el objetivo. */
  targetWords?: number | null;
  /** `null` vuelve al icono de su tipo. */
  icon?: NodeIcon | null;
}

/** Marcadores de resaltado dentro de `SearchHit.snippet`. */
export const SNIPPET_START = "";
export const SNIPPET_END = "";

export interface SearchHit {
  nodeId: string;
  title: string;
  snippet: string;
  inTrash: boolean;
  /** BM25: más negativo = más relevante. */
  rank: number;
}

// ---------------------------------------------------------- Otros modelos

export interface PlotLine {
  id: string;
  title: string;
  color: string | null;
  order: number;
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
  /** Escenas o capítulos que lo desarrollan. */
  linkedNodeIds: string[];
  /** Etiqueta de la plantilla («Catalyst», «Midpoint»…). */
  tag: string;
  goal: string;
  conflict: string;
  outcome: string;
  /** Personaje (nodo del binder) desde cuyo punto de vista se cuenta. */
  povCharacterId: string | null;
  /** Lugar (ficha de mundo) donde ocurre. */
  locationId: string | null;
  /** Tiempo narrativo libre («Día 3, noche»). */
  storyTime: string;
  estimatedWords: number | null;
}

export interface SequenceItem {
  id: string;
  title: string;
  description: string;
  order: number;
  beats: BeatItem[];
}

export interface ActItem {
  id: string;
  title: string;
  description: string;
  order: number;
  /** Peso del acto en la novela (0–100); sin fijar, reparte lo que queda. */
  targetSharePercent: number | null;
  sequences: SequenceItem[];
}

export type EscaletaTemplate = "three_act" | "save_the_cat" | "heros_journey" | "custom";

export interface EscaletaState {
  formatVersion: number;
  template: EscaletaTemplate;
  acts: ActItem[];
}

export type EscaletaKind = "act" | "sequence" | "beat";

/** Campos editables de un elemento (sin hijos ni escenas enlazadas). */
export type EscaletaUpdate =
  | { kind: "act"; id: string; title: string; description: string; targetSharePercent: number | null }
  | { kind: "sequence"; id: string; title: string; description: string }
  | ({ kind: "beat" } & Omit<BeatItem, "order" | "linkedNodeIds">);

export interface EscaletaItemCreated {
  story: StoryBible;
  id: string;
}

export interface SceneFromBeatCreated {
  story: StoryBible;
  binder: BinderSnapshot;
  nodeId: string;
}

export interface EscaletaOrphansCleaned {
  story: StoryBible;
  removed: number;
}

/** `manual`: la pidió el autor; `safety`: copia automática antes de restaurar. */
export type SnapshotKind = "manual" | "safety";

/** Instantánea inmutable: `snapshots/<id>.json` + `snapshots/blobs/<id>.md`. */
export interface SnapshotMeta {
  id: string;
  nodeId: string;
  createdAt: IsoDateTime;
  label: string | null;
  wordCount: number;
  kind: SnapshotKind;
  /** SHA-256 del blob; el backend lo verifica en cada lectura. */
  contentHash: string;
}

export type DiffLineKind = "unchanged" | "added" | "removed";

export interface DiffSegment {
  text: string;
  /** Parte que difiere de la línea emparejada. */
  changed: boolean;
}

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  /** Línea (desde 1) en la instantánea; `null` si es añadida. */
  oldLine: number | null;
  /** Línea (desde 1) en el borrador actual; `null` si es eliminada. */
  newLine: number | null;
  /** Solo en líneas modificadas que tienen pareja; si no, vacío. */
  segments: DiffSegment[];
}

/** Instantánea (antes) frente al borrador actual (después). */
export interface SnapshotDiffResult {
  snapshot: SnapshotMeta;
  addedLines: number;
  removedLines: number;
  lines: DiffLine[];
  currentWordCount: number;
}

export interface SnapshotRestoreResult {
  document: DocumentContent;
  /** Dónde quedó el borrador anterior; `null` si ya era idéntico a lo restaurado. */
  safetySnapshot: SnapshotMeta | null;
  snapshots: SnapshotMeta[];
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
  /** Carpeta con los originales si al abrir se convirtió desde un formato anterior. */
  migrationBackup: string | null;
}

// ---------------------------------------------------------------- Documentos

/** Texto de un nodo tal como lo abre el editor (`get_binder_document`). */
export interface DocumentContent {
  nodeId: string;
  /** Markdown sin frontmatter. */
  body: string;
  wordCount: number;
}

/** Respuesta de `save_binder_document`. */
export interface DocumentSaved {
  nodeId: string;
  wordCount: number;
  savedAt: IsoDateTime;
  /** Palabras después menos palabras antes. */
  wordDelta: number;
  /** Parte tecleada de `wordDelta` (sin lo pegado ni lo movido): cuenta para objetivos. */
  typedDelta: number;
  /** Actividad de hoy tras este guardado; `null` si no cambió el recuento. */
  today: WritingDay | null;
  /** El texto se guardó pero el índice no se pudo actualizar. */
  indexWarning: string | null;
}

// ------------------------------------------------------------- Compilación

export type ExportFormat = "markdown" | "html" | "docx" | "pdf";

export type CompileScope =
  | { type: "manuscript" }
  /** La carpeta o documento y su contenido (el nodo también se emite). */
  | { type: "folder"; nodeId: string }
  /** Los documentos de la colección, en su orden, sin sus descendientes. */
  | { type: "collection"; collectionId: string };

export interface CompileFilter {
  /** Un nodo desmarcado excluye también todo su subárbol. */
  respectIncludeInCompile: boolean;
  /** Vacío = cualquier estado. */
  statusIds: string[];
  /** Con `statusIds` no vacío: si entran también los nodos sin estado. */
  includeWithoutStatus: boolean;
}

/** Decide qué layout se aplica: carpetas, capítulos, escenas y el resto (notas, fichas). */
export type SectionType = "folder" | "chapter" | "scene" | "text";

export type NumberStyle = "none" | "arabic" | "romanUpper" | "romanLower" | "wordsLower" | "wordsCapitalized";

export type TextCase = "asIs" | "upper";

export type Alignment = "left" | "center";

/** Entre dos secciones consecutivas con el mismo layout. */
export type Separator =
  | { type: "none" }
  | { type: "blankLine" }
  | { type: "text"; text: string }
  | { type: "pageBreak" };

export interface SectionLayout {
  id: string;
  name: string;
  showTitle: boolean;
  /** `{n}` = número, `{title}` = título del nodo. */
  titleTemplate: string;
  numbering: NumberStyle;
  /** Reinicia la numeración en cada carpeta contenedora. */
  restartNumbering: boolean;
  titleCase: TextCase;
  titleAlign: Alignment;
  /** 1–6. */
  headingLevel: number;
  includeSynopsis: boolean;
  includeText: boolean;
  pageBreakBefore: boolean;
  separator: Separator;
}

/** Id de layout por tipo de sección. */
export type LayoutAssignments = Record<SectionType, string>;

export type PageSize = "a4" | "a5" | "letter";

export interface DocumentSettings {
  title: string;
  author: string;
  titlePage: boolean;
  pageSize: PageSize;
  /** 8–24 pt. */
  fontSizePt: number;
  /** 1–3. */
  lineSpacing: number;
  /** 10–50 mm. */
  marginMm: number;
  indentParagraphs: boolean;
}

export interface CompileConfig {
  format: ExportFormat;
  scope: CompileScope;
  filter: CompileFilter;
  layouts: SectionLayout[];
  assignments: LayoutAssignments;
  document: DocumentSettings;
}

export type CompileExclusion = "excludedFromCompile" | "excludedByAncestor" | "status" | "notCompilable";

export interface CompilePreviewEntry {
  nodeId: string;
  title: string;
  kind: BinderNodeKind;
  depth: number;
  included: boolean;
  /** `false`: entra solo como estructura (título, sin texto). */
  textIncluded: boolean;
  exclusion: CompileExclusion | null;
  layoutName: string | null;
  /** Encabezado tal como saldrá. */
  heading: string | null;
  wordCount: number;
}

export interface CompilePreview {
  entries: CompilePreviewEntry[];
  sections: number;
  wordCount: number;
  /** Documento HTML completo (el del exportador HTML). */
  html: string;
}

export interface CompileResult {
  path: string;
  format: ExportFormat;
  bytes: number;
  sections: number;
  wordCount: number;
  /** Avisos sobre el archivo generado (p. ej. caracteres que el PDF no puede mostrar). */
  warnings: string[];
}

// ---------------------------------------------------------------- Errores

export type AppErrorKind =
  | "invalidProjectName"
  | "unsupportedFormatVersion"
  | "invalidBinderTree"
  | "nodeNotFound"
  | "invalidMove"
  | "protectedNode"
  | "notInTrash"
  | "itemNotFound"
  | "invalidName"
  | "notADocument"
  | "invalidReference"
  | "invalidImage"
  | "invalidSource"
  | "snapshotCorrupted"
  | "io"
  | "json"
  | "index"
  | "projectAlreadyExists"
  | "notAProject"
  | "directoryNotFound"
  | "noProjectOpen"
  | "invalidCompileConfig"
  | "compileFailed"
  | "invalidOutputPath"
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

// ---------------------------------------------------------------- Explorador

export type FolderEntryKind = "project" | "folder" | "file";

/** Respuesta de `list_folder`. */
export interface FolderListing {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; kind: FolderEntryKind; modified: string | null }[];
  truncated: boolean;
}

/** Respuesta de `peek_project`: vista previa sin abrir el proyecto. */
export interface ProjectPeek {
  path: string;
  title: string;
  premise: string;
  updatedAt: string;
  words: number;
  targetWords: number | null;
  scenes: number;
  characters: number;
  plots: number;
  outline: { title: string; scenes: number }[];
  otherRoots: string[];
}

// ---------------------------------------------------------------- Comandos

type NoArgs = Record<string, never>;

/** Firmas de los comandos: nombre -> [argumentos, resultado]. */
export interface BackendCommands {
  create_project: [{ parentDir: string; title: string }, ProjectSummary];
  open_project: [{ path: string }, ProjectSummary];
  rebuild_project_index: [NoArgs, IndexStats];
  list_folder: [{ path: string }, FolderListing];
  list_volumes: [NoArgs, string[]];
  peek_project: [{ path: string }, ProjectPeek];

  get_binder: [NoArgs, BinderSnapshot];
  create_binder_node: [
    { parentId: string | null; kind: BinderNodeKind; title: string; position: number | null },
    BinderMutation,
  ];
  rename_binder_node: [{ nodeId: string; title: string }, BinderMutation];
  /** `position`: índice entre los hijos actuales del destino, antes de mover. */
  move_binder_node: [{ nodeIds: string[]; targetParentId: string | null; position: number }, BinderMutation];
  duplicate_binder_nodes: [{ nodeIds: string[] }, BinderMutation];
  trash_binder_nodes: [{ nodeIds: string[] }, BinderMutation];
  restore_binder_nodes: [{ nodeIds: string[] }, BinderMutation];
  delete_binder_nodes: [{ nodeIds: string[] }, BinderMutation];
  update_binder_metadata: [{ nodeIds: string[]; patch: MetadataPatch }, BinderMutation];
  get_binder_document: [{ nodeId: string }, DocumentContent];
  save_binder_document: [{ nodeId: string; body: string; nonTyped: NonTypedWords | null }, DocumentSaved];
  create_snapshot: [{ nodeId: string; label: string | null }, SnapshotMeta];
  list_snapshots: [{ nodeId: string }, SnapshotMeta[]];
  restore_snapshot: [{ snapshotId: string }, SnapshotRestoreResult];
  diff_snapshot: [{ snapshotId: string }, SnapshotDiffResult];
  get_writing_stats: [Record<string, never>, WritingStats];
  update_project_targets: [{ targets: ProjectTargets }, WritingStats];
  record_writing_time: [{ activeSeconds: number; newSession: boolean }, WritingDay];
  upsert_taxonomy_item: [{ kind: TaxonomyKind; item: TaxonomyItemInput }, BinderMutation];
  delete_taxonomy_item: [{ kind: TaxonomyKind; itemId: string }, BinderMutation];
  upsert_collection: [{ collection: CollectionInput }, BinderMutation];
  delete_collection: [{ collectionId: string }, BinderMutation];
  resolve_collection: [{ collectionId: string }, string[]];
  get_compile_defaults: [NoArgs, CompileConfig];
  preview_compile: [{ config: CompileConfig }, CompilePreview];
  run_compile: [{ config: CompileConfig; outputPath: string }, CompileResult];
  search_binder: [{ query: string; limit: number | null }, SearchHit[]];
  get_story_bible: [Record<string, never>, StoryBible];
  save_character_sheet: [{ sheet: CharacterSheet }, StoryBible];
  save_world_entry: [{ entry: WorldEntry }, StoryBible];
  import_images: [{ paths: string[] }, ImagesImported];
  update_image_notes: [{ asset: string; notes: ImageNotes }, StoryBible];
  remove_unused_images: [Record<string, never>, StoryBible];
  save_relation: [{ relation: Relation }, StoryBible];
  delete_relation: [{ relationId: string }, StoryBible];
  get_mentions: [Record<string, never>, DocumentMentions[]];
  ignore_mention: [{ nodeId: string; targetId: string; ignored: boolean }, DocumentMentions[]];
  set_type_icon: [{ sheetType: SheetType; icon: NodeIcon | null }, StoryBible];
  save_sheet_template: [{ sheetType: SheetType; template: SheetTemplate | null; fields: FieldDef[] }, StoryBible];
  list_book_sheets: [{ path: string }, BookSheets];
  copy_book_sheets: [{ path: string; nodeIds: string[]; withTemplates: boolean }, SheetsCopied];
  upsert_plot_line: [{ input: PlotLineInput }, PlotLineSaved];
  delete_plot_line: [{ lineId: string }, StoryBible];
  reorder_plot_lines: [{ lineIds: string[] }, StoryBible];
  save_snowflake: [{ snowflake: SnowflakeState }, StoryBible];
  generate_snowflake_scenes: [{ parentId: string | null }, SnowflakeScenesGenerated];
  generate_snowflake_outline: [Record<string, never>, SnowflakeOutlineGenerated];
  apply_escaleta_template: [{ template: EscaletaTemplate }, StoryBible];
  create_escaleta_item: [
    { kind: EscaletaKind; parentId: string | null; position: number | null; title: string },
    EscaletaItemCreated,
  ];
  update_escaleta_item: [{ update: EscaletaUpdate }, StoryBible];
  delete_escaleta_item: [{ kind: EscaletaKind; id: string }, StoryBible];
  move_escaleta_item: [{ kind: EscaletaKind; id: string; parentId: string | null; position: number }, StoryBible];
  link_beat_scene: [{ beatId: string; nodeId: string; linked: boolean }, StoryBible];
  create_scene_from_beat: [{ beatId: string; parentId: string | null }, SceneFromBeatCreated];
  clean_escaleta_orphans: [Record<string, never>, EscaletaOrphansCleaned];
  upsert_plot_cell: [{ cell: PlotCell }, StoryBible];
  reorder_plot_rows: [{ nodeIds: string[] }, PlotRowsReordered];
}

export type CommandName = keyof BackendCommands;

// ---------------------------------------------------------------------------
// Biblia (personajes, mundo), tramas y Snowflake. Todo se enlaza por id: el
// nombre de un personaje o lugar es el título de su nodo del binder.
// ---------------------------------------------------------------------------

export type CharacterRole = "protagonist" | "antagonist" | "secondary" | "minor" | "other";

/** Un atributo (1–5) al empezar y al terminar la historia. */
export interface ScaleValue {
  from: number;
  to: number;
  /** Qué provoca el cambio. */
  why: string;
}

/** Texto, lista, referencia a un nodo de la biblia o escala: lo distingue la forma. */
export type FieldValue = string | string[] | { nodeId: string } | Record<string, ScaleValue>;

/** Valores por id de campo (ver `sheetTemplates.ts`). */
export type SheetFields = Record<string, FieldValue>;

/** `bible/characters.json`: una ficha por nodo `character` del binder. */
/** Encuadre cuadrado (domain/media.rs): posición en milésimas, aumento en %. */
export interface Framing {
  asset: string;
  x: number;
  y: number;
  zoom: number;
}

export interface ImagePin {
  asset: string;
  x: number;
  y: number;
  label: string;
  /** Ficha a la que lleva. */
  nodeId: string | null;
}

export interface SheetMedia {
  /** Nombres en `media/`; la primera es la principal. */
  images: string[];
  /** Sin encuadre propio, el retrato es la imagen principal. */
  portrait: Framing | null;
  pins: ImagePin[];
}

export interface ImageNotes {
  caption: string;
  credit: string;
  /** Texto alternativo. */
  alt: string;
}

export interface ImageInfo extends ImageNotes {
  width: number;
  height: number;
  bytes: number;
}

export interface ImageFailure {
  fileName: string;
  message: string;
}

export interface ImagesImported {
  story: StoryBible;
  assets: string[];
  failed: ImageFailure[];
}

export interface CharacterSheet {
  nodeId: string;
  role: CharacterRole;
  /** Otros nombres por los que se le conoce. */
  aliases: string[];
  fields: SheetFields;
  sceneIds: string[];
  plotLineIds: string[];
  media: SheetMedia;
}

export type WorldCategory = "place" | "culture" | "organization" | "system" | "history" | "object" | "other";

/** Rol de un personaje o categoría de un elemento del mundo. */
export type SheetType = { type: "character"; value: CharacterRole } | { type: "world"; value: WorldCategory };

/** `bible/templates.json`: iconos cambiados por el usuario. */
export interface TypeIcons {
  characters: Partial<Record<CharacterRole, NodeIcon>>;
  world: Partial<Record<WorldCategory, NodeIcon>>;
}

export type FieldKind = "text" | "list" | "option" | "scale" | "ref" | "date";

/** Un campo de ficha. Los vacíos no se guardan. */
export interface FieldDef {
  id: string;
  label: string;
  kind: FieldKind;
  hint?: string;
  /** Solo `option`: entre qué se elige. */
  options?: string[];
  /** Solo `scale`: qué se mide; sin ellos, los atributos de serie. */
  axes?: string[];
  /** Solo `ref`: a qué se puede enlazar. */
  to?: "characters" | "world" | "any";
}

/** Campos de un tipo de ficha, por id y en orden. */
export interface SheetTemplate {
  /** Visibles aunque estén vacíos. */
  always: readonly string[];
  /** Se ofrecen en «Añadir campo». */
  suggested: readonly string[];
}

/** `bible/templates.json`: lo que el autor ha cambiado; lo que falta es de serie. */
export interface SheetTemplates {
  /** Campos propios y campos de serie renombrados. */
  fields: FieldDef[];
  characters: Partial<Record<CharacterRole, SheetTemplate>>;
  world: Partial<Record<WorldCategory, SheetTemplate>>;
}

/** Fichas de otro libro, para elegir cuáles copiar. */
export interface BookSheets {
  path: string;
  title: string;
  sheets: BookSheet[];
}

export interface BookSheet {
  nodeId: string;
  title: string;
  synopsis: string;
  sheetType: SheetType;
  /** El libro abierto ya tiene una ficha con ese nombre. */
  alreadyHere: boolean;
  /** Ese libro cambió los campos de este tipo de ficha. */
  customFields: boolean;
}

export interface SheetsCopied {
  story: StoryBible;
  binder: BinderSnapshot;
  createdIds: string[];
  missingImages: number;
}

/** `bible/relations.json`: un vínculo entre dos fichas, legible desde ambas. */
export interface Relation {
  /** Vacío al crearla. */
  id: string;
  from: string;
  to: string;
  label: string;
  /** Cómo se lee desde `to`. */
  inverse: string;
  tension: string;
}

/** Una ficha nombrada en un documento (domain/mentions.rs). */
export interface Mention {
  targetId: string;
  /** Veces enlazada: `[Mateo](sk:id)`. */
  linked: number;
  linkedAs: string[];
  /** Veces escrita sin enlace. */
  detected: number;
  detectedAs: string[];
}

export interface DocumentMentions {
  nodeId: string;
  mentions: Mention[];
  /** Fichas cuya detección se ha descartado en este documento. */
  ignored: string[];
}

/** `bible/world.json`: una ficha por nodo del mundo. */
export interface WorldEntry {
  nodeId: string;
  category: WorldCategory;
  aliases: string[];
  fields: SheetFields;
  rules: string;
  sceneIds: string[];
  media: SheetMedia;
}

export type PlotCategory = "main" | "subplot" | "characterArc" | "theme";

/** `plots/plot_lines.json`. */
export interface PlotLine {
  id: string;
  title: string;
  color: string | null;
  order: number;
  category: PlotCategory;
  description: string;
  targetResolution: string;
  /** Escena en la que debería quedar resuelta. */
  resolutionNodeId: string | null;
  /** Escenas seguidas sin aparecer antes de avisar. */
  maxGapScenes: number | null;
}

export type PlotLineInput = Omit<PlotLine, "id" | "order"> & { id: string | null };

/** Cómo participa una trama en una escena. `none`: no participa (solo nota). */
export type PlotCellRole = "setup" | "escalation" | "midpoint" | "twist" | "crisis" | "payoff" | "mention" | "none";

/**
 * Celda del Plot Grid. En disco (`plots/plot_cells.json`) va bajo la clave
 * `${nodeId}::${lineId}`; aquí la trae con los dos ids.
 */
export interface PlotCell {
  lineId: string;
  nodeId: string;
  role: PlotCellRole;
  /** Una o dos líneas: qué avanza la trama aquí. */
  summary: string;
  /** 1 (apenas) – 5 (máxima tensión). */
  intensity: number;
  /** Personajes implicados (nodos del binder). */
  characterIds: string[];
}

export interface PlotRowsReordered {
  story: StoryBible;
  binder: BinderSnapshot;
}

export interface SnowflakeScene {
  id: string;
  title: string;
  summary: string;
  /** Frase del párrafo (0–4) que desarrolla. */
  sentence: number | null;
  characterId: string | null;
  plotLineId: string | null;
  /** Nodo generado en el binder (lo decide el backend). */
  nodeId: string | null;
  syncedSummary: string;
}

/** `snowflake.json`. */
export interface SnowflakeState {
  formatVersion: number;
  step: number;
  premise: string;
  /** Cinco frases: planteamiento, tres desastres, desenlace. */
  paragraph: string[];
  /** Un párrafo por frase. */
  expanded: string[];
  scenes: SnowflakeScene[];
  outline: { sequenceIds: string[]; plotLineId: string | null };
}

export interface StoryBible {
  characters: CharacterSheet[];
  world: WorldEntry[];
  relations: Relation[];
  typeIcons: TypeIcons;
  templates: SheetTemplates;
  /** Imágenes del proyecto por nombre de archivo. */
  media: Record<string, ImageInfo>;
  plotLines: PlotLine[];
  plotCells: PlotCell[];
  snowflake: SnowflakeState;
  escaleta: EscaletaState;
}

export interface SnowflakeScenesGenerated {
  story: StoryBible;
  binder: BinderSnapshot;
  createdIds: string[];
}

export interface SnowflakeOutlineGenerated {
  story: StoryBible;
  beats: number;
  plotLineId: string;
}

export interface PlotLineSaved {
  story: StoryBible;
  lineId: string;
}
export type CommandArgs<C extends CommandName> = BackendCommands[C][0];
export type CommandResult<C extends CommandName> = BackendCommands[C][1];
