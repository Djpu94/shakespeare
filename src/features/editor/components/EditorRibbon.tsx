import { useEditorState, type Editor } from "@tiptap/react";
import {
  AArrowDown,
  AArrowUp,
  AlignJustify,
  AlignLeft,
  Bold,
  Camera,
  ChartColumn,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardPaste,
  Code,
  Columns2,
  Copy,
  CircleHelp,
  CornerDownLeft,
  Focus,
  Heading1,
  Heading2,
  Heading3,
  History,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Redo2,
  RemoveFormatting,
  Replace,
  Scissors,
  Search,
  SpellCheck,
  SquareCode,
  Strikethrough,
  TextCursorInput,
  TextSelect,
  Undo2,
  WrapText,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { useBinder } from "../../binder/binderStore";
import { useInspectorTab } from "../../inspector/inspectorTab";
import { READING_THEMES, useReadingTheme } from "../../shell/readingTheme";
import { useShell } from "../../shell/shellStore";
import { useStatsStoreApi } from "../../stats/statsStore";
import { FONTS, LEADINGS, SIZES, stepSize, useDocView, ZOOM } from "../docView";
import { useEditorStoreApi, useEditorUi } from "../editorStore";
import { PaneContext, useRibbon, type RibbonTab } from "../ribbonStore";
import { toggleLink } from "./link";
import { BIG, Check, COMBO, Divider, Group, Line, Row, Rows, Small, Stack, Tile, ZoomSelect } from "./ribbonParts";
import { formatNumber } from "../../stats/statsModel";

const TABS: { id: RibbonTab; label: string }[] = [
  { id: "home", label: "Inicio" },
  { id: "insert", label: "Insertar" },
  { id: "view", label: "Vista" },
  { id: "review", label: "Revisar" },
];

const SYMBOLS = ["—", "–", "«", "»", "“", "”", "‘", "’", "…", "¿", "¡", "·"] as const;

export interface RibbonProps {
  editor: Editor;
  /** Abre la barra de buscar o de reemplazar. */
  onFind(mode: "find" | "replace"): void;
}

/**
 * Cinta de opciones al estilo de Word. Lo que se guarda en el `.md` (negrita,
 * estilos, listas…) actúa sobre el texto; fuente, cuerpo, interlineado y
 * alineación son la vista del manuscrito (`docView.ts`), y así se avisa.
 */
export function EditorRibbon({ editor, onFind }: RibbonProps) {
  const tab = useRibbon((s) => s.tab);
  const setTab = useRibbon((s) => s.setTab);
  const open = useDocView((s) => s.ribbonOpen);
  const set = useDocView((s) => s.set);
  const id = useId();
  const { canUndo, canRedo } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ canUndo: e.can().undo(), canRedo: e.can().redo() }),
  });

  const select = (next: RibbonTab) => {
    if (next === tab && open) set({ ribbonOpen: false });
    else {
      setTab(next);
      set({ ribbonOpen: true });
    }
  };
  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const at = TABS.findIndex((t) => t.id === tab) + (event.key === "ArrowRight" ? 1 : TABS.length - 1);
    const next = TABS[at % TABS.length]!.id;
    setTab(next);
    document.getElementById(`${id}-${next}`)?.focus();
  };

  return (
    <div className="shrink-0 bg-canvas">
      <div className="relative flex h-8 items-center gap-1 border-b border-line px-2">
        <Small label="Deshacer (Ctrl+Z)" icon={Undo2} disabled={!canUndo} onClick={() => editor.chain().focus().undo().run()} />
        <Small label="Rehacer (Ctrl+Y)" icon={Redo2} disabled={!canRedo} onClick={() => editor.chain().focus().redo().run()} />
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <div role="tablist" aria-label="Cinta de opciones" onKeyDown={onTabKey} className="flex h-full items-stretch gap-4 px-2">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${id}-${t.id}`}
              aria-selected={open && tab === t.id}
              aria-controls={`${id}-panel`}
              tabIndex={tab === t.id ? 0 : -1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(t.id)}
              className="utab"
            >
              {t.label}
            </button>
          ))}
        </div>
        <DocumentLabel />
        <span className="flex-1" />
        <Small
          label={open ? "Contraer la cinta" : "Mostrar la cinta"}
          icon={open ? ChevronUp : ChevronDown}
          onClick={() => set({ ribbonOpen: !open })}
        />
        <Small label="Atajos de teclado" icon={CircleHelp} onClick={() => useShell.getState().open("shortcuts")} />
      </div>
      {open && (
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
          <Scroller key={tab} roomy={tab !== "review"}>
            {tab === "home" && <HomeTab editor={editor} onFind={onFind} />}
            {tab === "insert" && <InsertTab editor={editor} />}
            {tab === "view" && <ViewTab />}
            {tab === "review" && <ReviewTab editor={editor} />}
          </Scroller>
        </div>
      )}
    </div>
  );
}

/** «Título — Estado» del documento, centrado sobre la cinta. */
function DocumentLabel() {
  const pane = useContext(PaneContext);
  const nodeId = useEditorUi((s) => s.panes[pane] ?? null);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const status = useBinder((s) => s.snapshot?.taxonomy.statuses.find((t) => t.id === node?.statusId)?.name);
  if (!node) return null;
  return (
    <span className="pointer-events-none absolute left-1/2 hidden max-w-[36%] -translate-x-1/2 truncate text-xs text-ink-soft @min-[56rem]/ribbon:block">
      {node.title}
      {status && ` — ${status}`}
    </span>
  );
}

/** Los grupos; si no caben, una flecha a cada lado los desplaza (como en Word). */
function Scroller({ roomy, children }: { roomy: boolean; children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const measure = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(el);
    // También si cambia un grupo (el recuento crece, aparece el objetivo…).
    for (const group of el.children) observer?.observe(group);
    return () => {
      el.removeEventListener("scroll", measure);
      observer?.disconnect();
    };
  }, []);

  const arrow = (side: "left" | "right") =>
    more[side] && (
      <button
        type="button"
        tabIndex={-1}
        aria-label={side === "left" ? "Ver grupos anteriores" : "Ver más grupos"}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => bar.current?.scrollBy({ left: side === "left" ? -240 : 240, behavior: "smooth" })}
        className={`absolute inset-y-0 z-10 grid w-5 cursor-pointer place-items-center bg-canvas text-ink-muted hover:bg-surface-2 hover:text-ink ${
          side === "left" ? "left-0 border-r border-line" : "right-0 border-l border-line"
        }`}
      >
        {side === "left" ? <ChevronLeft className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
      </button>
    );

  return (
    <div className="relative">
      {arrow("left")}
      <div
        ref={bar}
        role="toolbar"
        aria-label="Formato"
        data-roomy={roomy || undefined}
        className="no-scrollbar flex h-(--ribbon-panel) items-stretch overflow-x-auto"
      >
        {children}
      </div>
      {arrow("right")}
    </div>
  );
}

const VIEW_ONLY = "solo cambia cómo se ve; no se guarda en el texto";

function HomeTab({ editor, onFind }: RibbonProps) {
  const view = useDocView();
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      blockquote: e.isActive("blockquote"),
      canIndent: e.can().sinkListItem("listItem"),
      canOutdent: e.can().liftListItem("listItem"),
      selection: !e.state.selection.empty,
    }),
  });
  const chain = () => editor.chain().focus();
  const back = () => editor.commands.focus();

  return (
    <>
      <Group title="Portapapeles">
        <Tile label="Pegar" title="Pegar como texto (Ctrl+V conserva el formato)" icon={ClipboardPaste} onClick={() => void paste(editor)} />
        <Rows>
          <Small label="Cortar (Ctrl+X)" icon={Scissors} disabled={!state.selection} onClick={() => clipboard(editor, "cut")} />
          <Small label="Copiar (Ctrl+C)" icon={Copy} disabled={!state.selection} onClick={() => clipboard(editor, "copy")} />
        </Rows>
      </Group>

      <Group title="Fuente">
        <Rows>
          <Row>
            <select
              aria-label="Fuente"
              title={`Fuente del manuscrito: ${VIEW_ONLY}`}
              value={view.font}
              onChange={(e) => {
                view.set({ font: FONTS.find((f) => f.id === e.target.value)!.id });
                back();
              }}
              className={`${COMBO} w-36`}
            >
              {FONTS.map((f) => (
                <option key={f.id} value={f.id} style={{ fontFamily: f.stack }}>
                  {f.label}
                </option>
              ))}
            </select>
            <select
              aria-label="Tamaño de fuente"
              title={`Tamaño de fuente: ${VIEW_ONLY}`}
              value={view.size}
              onChange={(e) => {
                view.set({ size: Number(e.target.value) });
                back();
              }}
              className={`${COMBO} w-14`}
            >
              {SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <Small label="Aumentar tamaño de fuente" icon={AArrowUp} onClick={() => view.set({ size: stepSize(view.size, 1) })} />
            <Small label="Disminuir tamaño de fuente" icon={AArrowDown} onClick={() => view.set({ size: stepSize(view.size, -1) })} />
          </Row>
          <Row>
            <Small label="Negrita (Ctrl+B)" icon={Bold} pressed={state.bold} onClick={() => chain().toggleBold().run()} />
            <Small label="Cursiva (Ctrl+I)" icon={Italic} pressed={state.italic} onClick={() => chain().toggleItalic().run()} />
            <Small label="Tachado (Ctrl+Mayús+S)" icon={Strikethrough} pressed={state.strike} onClick={() => chain().toggleStrike().run()} />
            <Small label="Código en línea (Ctrl+E)" icon={Code} pressed={state.code} onClick={() => chain().toggleCode().run()} />
            <Divider />
            <Small label="Borrar formato" icon={RemoveFormatting} onClick={() => chain().unsetAllMarks().clearNodes().run()} />
          </Row>
        </Rows>
      </Group>

      <Group title="Párrafo">
        <Rows>
          <Row>
            <Small label="Lista con viñetas" icon={List} pressed={state.bulletList} onClick={() => chain().toggleBulletList().run()} />
            <Small label="Lista numerada" icon={ListOrdered} pressed={state.orderedList} onClick={() => chain().toggleOrderedList().run()} />
            <Divider />
            <Small label="Disminuir sangría de la lista" icon={IndentDecrease} disabled={!state.canOutdent} onClick={() => chain().liftListItem("listItem").run()} />
            <Small label="Aumentar sangría de la lista" icon={IndentIncrease} disabled={!state.canIndent} onClick={() => chain().sinkListItem("listItem").run()} />
          </Row>
          <Row>
            <Small label={`Alinear a la izquierda (${VIEW_ONLY})`} icon={AlignLeft} pressed={!view.justify} onClick={() => view.set({ justify: false })} />
            <Small label={`Justificar (${VIEW_ONLY})`} icon={AlignJustify} pressed={view.justify} onClick={() => view.set({ justify: true })} />
            <Small label={`Sangría de primera línea (${VIEW_ONLY})`} icon={TextCursorInput} pressed={view.indent} onClick={() => view.set({ indent: !view.indent })} />
            <Divider />
            <select
              aria-label="Interlineado"
              title={`Interlineado: ${VIEW_ONLY}`}
              value={view.leading}
              onChange={(e) => {
                view.set({ leading: Number(e.target.value) });
                back();
              }}
              className={`${COMBO} w-[3.75rem]`}
            >
              {LEADINGS.map((l) => (
                <option key={l} value={l}>
                  {l.toLocaleString("es", { minimumFractionDigits: 1 })}
                </option>
              ))}
            </select>
          </Row>
        </Rows>
      </Group>

      <Group title="Estilos">
        <Styles editor={editor} />
      </Group>

      <Group title="Edición">
        <Rows>
          <Line label="Buscar" title="Buscar en el documento (Ctrl+F)" icon={Search} onClick={() => onFind("find")} />
          <Line label="Reemplazar" title="Reemplazar (Ctrl+H)" icon={Replace} onClick={() => onFind("replace")} />
          <Line label="Seleccionar todo" title="Seleccionar todo (Ctrl+A)" icon={TextSelect} onClick={() => chain().selectAll().run()} />
        </Rows>
      </Group>
    </>
  );
}

const STYLES = [
  { id: "normal", label: "Normal", preview: "font-serif text-[15px]" },
  { id: "h1", label: "Título 1", preview: "font-serif text-[21px] font-semibold" },
  { id: "h2", label: "Título 2", preview: "font-serif text-[18px] font-semibold" },
  { id: "h3", label: "Título 3", preview: "font-serif text-[16px] font-semibold" },
  { id: "quote", label: "Cita", preview: "border-l-2 border-line-strong pl-1.5 font-serif text-[15px] text-ink-muted italic" },
  { id: "code", label: "Código", preview: "font-mono text-[12px]" },
] as const;
type StyleId = (typeof STYLES)[number]["id"];

/** Galería de estilos con vista previa, como la de Word. */
function Styles({ editor }: { editor: Editor }) {
  const current = useEditorState({
    editor,
    selector: ({ editor: e }): StyleId =>
      e.isActive("heading", { level: 1 })
        ? "h1"
        : e.isActive("heading", { level: 2 })
          ? "h2"
          : e.isActive("heading", { level: 3 })
            ? "h3"
            : e.isActive("codeBlock")
              ? "code"
              : e.isActive("blockquote")
                ? "quote"
                : "normal",
  });
  const apply = (id: StyleId) => {
    const chain = editor.chain().focus();
    // Cada estilo parte de un párrafo limpio: así «Cita» sobre un título no deja un título citado.
    if (current === "quote") chain.lift("blockquote");
    if (id === "h1" || id === "h2" || id === "h3") chain.setHeading({ level: id === "h1" ? 1 : id === "h2" ? 2 : 3 });
    else if (id === "code") chain.setCodeBlock();
    else chain.setParagraph();
    if (id === "quote") chain.setBlockquote();
    chain.run();
  };
  return (
    <>
    {/* Sin sitio para la galería, los mismos estilos en una lista. */}
    <select
      aria-label="Estilo del párrafo"
      value={current}
      onChange={(e) => apply(STYLES.find((s) => s.id === e.target.value)!.id)}
      className={`${COMBO} w-24 @min-[78rem]/ribbon:hidden`}
    >
      {STYLES.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label}
        </option>
      ))}
    </select>
    <div className="hidden h-[58px] items-stretch @min-[78rem]/ribbon:flex gap-1 rounded-md border border-line bg-surface-0 p-1">
      {STYLES.map((s) => (
        <button
          key={s.id}
          type="button"
          aria-label={s.label}
          aria-pressed={current === s.id}
          title={`Aplicar el estilo ${s.label}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => apply(s.id)}
          className="flex w-[68px] shrink-0 cursor-pointer flex-col items-center justify-between rounded px-1 pt-1 pb-0.5 hover:bg-surface-1 aria-pressed:bg-accent-soft aria-pressed:ring-1 aria-pressed:ring-accent"
        >
          <span aria-hidden className={`flex flex-1 items-center leading-none ${s.preview}`}>
            AaBb
          </span>
          <span className="text-[10.5px] text-ink-soft">{s.label}</span>
        </button>
      ))}
    </div>
    </>
  );
}

type EditorProps = Pick<RibbonProps, "editor">;

/** Títulos y listas (también en Inicio) completan la pestaña con lo que se inserta. */
function InsertTab({ editor }: EditorProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      h1: e.isActive("heading", { level: 1 }),
      h2: e.isActive("heading", { level: 2 }),
      h3: e.isActive("heading", { level: 3 }),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <PagesGroup editor={editor} />
      <Group title="Títulos">
        <Tile label={"Título\u00a01"} icon={Heading1} pressed={active.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()} />
        <Tile label={"Título\u00a02"} icon={Heading2} pressed={active.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()} />
        <Tile label={"Título\u00a03"} icon={Heading3} pressed={active.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()} />
      </Group>
      <Group title="Listas">
        <Tile label="Viñetas" icon={List} pressed={active.bulletList} onClick={() => chain().toggleBulletList().run()} />
        <Tile label="Numerada" icon={ListOrdered} pressed={active.orderedList} onClick={() => chain().toggleOrderedList().run()} />
      </Group>
      <LinkGroup editor={editor} />
      <BlocksGroup editor={editor} />
      <SymbolsGroup editor={editor} />
    </>
  );
}

function ViewTab() {
  return (
    <>
      <FocusGroup />
      <ShowGroup />
      <ZoomGroup />
      <ThemeGroup />
      <WindowGroup />
    </>
  );
}

/** La cinta completa: revisar y, a continuación, lo de Insertar y Vista. */
function ReviewTab({ editor }: EditorProps) {
  return (
    <>
      <SpellGroup />
      <VersionsGroup />
      <CountGroup editor={editor} />
      <ProgressGroup />
      <PagesGroup editor={editor} />
      <LinkGroup editor={editor} />
      <BlocksGroup editor={editor} />
      <SymbolsGroup editor={editor} />
      <FocusGroup />
      <ShowGroup />
      <ZoomGroup />
      <ThemeGroup />
      <WindowGroup />
    </>
  );
}

/* ------------------------------------------------------------- grupos */

function SpellGroup() {
  const spellcheck = useDocView((s) => s.spellcheck);
  const set = useDocView((s) => s.set);
  return (
    <Group title="Corrección">
      <Tile
        label="Ortografía"
        title="Subrayar las faltas mientras escribes"
        icon={SpellCheck}
        pressed={spellcheck}
        onClick={() => set({ spellcheck: !spellcheck })}
      />
    </Group>
  );
}

function VersionsGroup() {
  const ui = useEditorStoreApi();
  return (
    <Group title="Versiones">
      <Stack>
        <Tile
          shape="side"
          label="Crear snapshot"
          title="Guardar una versión del documento (Ctrl+Alt+S)"
          icon={Camera}
          onClick={() => useShell.getState().open("snapshot")}
        />
        <Tile
          shape="side"
          label="Ver versiones"
          title="Comparar y restaurar instantáneas"
          icon={History}
          onClick={() => {
            useInspectorTab.getState().setTab("snapshots");
            ui.getState().setInspectorOpen(true);
          }}
        />
      </Stack>
    </Group>
  );
}

function CountGroup({ editor }: EditorProps) {
  const counts = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      const text = empty ? e.getText() : e.state.doc.textBetween(from, to, "\n");
      return { selection: !empty, chars: text.replace(/\n/g, "").length, noSpaces: text.replace(/\s/g, "").length };
    },
  });
  return (
    <Group title={counts.selection ? "Selección" : "Recuento"}>
      <dl className="grid grid-cols-[auto_auto] items-center gap-x-1.5 gap-y-1 px-0.5 text-[11px] leading-none text-ink tabular-nums">
        <dt>Caracteres:</dt>
        <dd className="min-w-9 text-right font-semibold">{formatNumber(counts.chars)}</dd>
        <dt>Sin espacios:</dt>
        <dd className="min-w-9 text-right font-semibold">{formatNumber(counts.noSpaces)}</dd>
      </dl>
    </Group>
  );
}

function ProgressGroup() {
  const stats = useStatsStoreApi();
  const pane = useContext(PaneContext);
  const nodeId = useEditorUi((s) => s.panes[pane] ?? null);
  const target = useBinder((s) => (nodeId ? s.index.nodes[nodeId]?.targetWords : null)) ?? null;
  const words = useBinder((s) => (nodeId ? (s.totals[nodeId] ?? 0) : 0));
  const percent = target ? Math.round((words / target) * 100) : null;
  return (
    <Group title="Progreso">
      <div className="flex flex-col items-center gap-1">
        <Tile
          shape={percent === null ? "big" : "half"}
          label="Estadísticas"
          title={percent === null ? "Objetivos y estadísticas" : `Objetivos y estadísticas (objetivo del documento: ${percent}%)`}
          icon={ChartColumn}
          onClick={() => stats.getState().setPanelOpen(true)}
        />
        {/* En la cinta de una fila no hay altura: el objetivo ya está en la barra de estado. */}
        {percent !== null && (
          <span className="flex w-[68px] flex-col gap-1 text-[10.5px] leading-none whitespace-nowrap text-ink-muted tabular-nums wide:hidden">
            Objetivo: {percent}%
            <span aria-hidden className="h-1 overflow-hidden rounded-full bg-surface-2">
              <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.min(100, percent)}%` }} />
            </span>
          </span>
        )}
      </div>
    </Group>
  );
}

function PagesGroup({ editor }: EditorProps) {
  const chain = () => editor.chain().focus();
  return (
    <Group title="Páginas">
      <Stack>
        <Tile shape="half" label="Separador" title="Separador de escena (---)" icon={Minus} onClick={() => chain().setHorizontalRule().run()} />
        <Tile
          shape="half"
          oneLine
          label={"Salto\u00a0de línea"}
          title="Nueva línea en el mismo párrafo (Mayús+Intro)"
          icon={CornerDownLeft}
          onClick={() => chain().setHardBreak().run()}
        />
      </Stack>
    </Group>
  );
}

function LinkGroup({ editor }: EditorProps) {
  const link = useEditorState({ editor, selector: ({ editor: e }) => e.isActive("link") });
  return (
    <Group title="Vínculos">
      <Tile
        label="Enlace"
        title={link ? "Quitar el enlace" : "Enlace en el texto seleccionado"}
        icon={Link2}
        pressed={link}
        onClick={() => toggleLink(editor)}
      />
    </Group>
  );
}

function BlocksGroup({ editor }: EditorProps) {
  const { quote, code } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ quote: e.isActive("blockquote"), code: e.isActive("codeBlock") }),
  });
  const chain = () => editor.chain().focus();
  return (
    <Group title="Bloques">
      <Stack>
        <Tile shape="half" label="Cita" icon={Quote} pressed={quote} onClick={() => chain().toggleBlockquote().run()} />
        <Tile shape="half" label={"Bloque\u00a0de código"} icon={SquareCode} pressed={code} onClick={() => chain().toggleCodeBlock().run()} />
      </Stack>
    </Group>
  );
}

function SymbolsGroup({ editor }: EditorProps) {
  return (
    <Group title="Símbolos">
      <div className="grid grid-cols-4 gap-[3px] row:grid-cols-6 in-data-roomy:gap-1.5">
        {SYMBOLS.map((symbol) => (
          <button
            key={symbol}
            type="button"
            aria-label={`Insertar ${symbol}`}
            title={`Insertar ${symbol}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => editor.chain().focus().insertContent({ type: "text", text: symbol }).run()}
            className="grid h-[23px] w-[23px] in-data-roomy:h-7 in-data-roomy:w-8 cursor-pointer place-items-center rounded border border-line bg-surface-0 font-serif text-sm leading-none hover:border-line-strong hover:bg-surface-1"
          >
            {symbol}
          </button>
        ))}
      </div>
    </Group>
  );
}

function FocusGroup() {
  const ui = useEditorStoreApi();
  return (
    <Group title="Vistas">
      <Tile label="Concentración" title="Modo foco (Ctrl+Mayús+F)" icon={Focus} onClick={() => ui.getState().setFocusMode(true)} />
    </Group>
  );
}

function ShowGroup() {
  const ui = useEditorStoreApi();
  const ruler = useDocView((s) => s.ruler);
  const synopsis = useDocView((s) => s.synopsis);
  const set = useDocView((s) => s.set);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const binderOpen = useShell((s) => s.binderOpen);
  return (
    <Group title="Mostrar">
      <div className="grid grid-cols-[auto_auto] items-center gap-x-0.5 gap-y-1.5 in-data-roomy:gap-x-4 wide:gap-y-0">
        <Check label="Regla" on={ruler} onChange={(on) => set({ ruler: on })} />
        <Check label="Binder" on={binderOpen} onChange={() => useShell.getState().toggleBinder()} />
        <Check label={"Sinopsis\u00a0en la\u00a0página"} on={synopsis} onChange={(on) => set({ synopsis: on })} />
        <Check label="Inspector" on={inspectorOpen} onChange={(on) => ui.getState().setInspectorOpen(on)} />
      </div>
    </Group>
  );
}

function ZoomGroup() {
  const zoom = useDocView((s) => s.zoom);
  const set = useDocView((s) => s.set);
  return (
    <Group title="Zoom">
      <Stack>
        <Tile shape="side" label="Alejar" icon={ZoomOut} disabled={zoom <= ZOOM.min} onClick={() => set({ zoom: zoom - ZOOM.step })} />
        <ZoomSelect value={zoom} icon={WrapText} onChange={(next) => set({ zoom: next })} />
        <Tile shape="side" label="Acercar" icon={ZoomIn} disabled={zoom >= ZOOM.max} onClick={() => set({ zoom: zoom + ZOOM.step })} />
      </Stack>
    </Group>
  );
}

function ThemeGroup() {
  const theme = useReadingTheme((s) => s.theme);
  const setTheme = useReadingTheme((s) => s.setTheme);
  return (
    <Group title="Tema de lectura">
      {READING_THEMES.map(({ value, label, paper, ink }) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setTheme(value)}
          className={BIG}
        >
          <span
            aria-hidden
            className={`grid h-9 w-[35px] place-items-center rounded-md border font-serif text-[15px] wide:h-8 ${
              theme === value ? "border-accent" : "border-line-strong"
            }`}
            style={{ background: paper, color: ink }}
          >
            Aa
          </span>
          {label}
        </button>
      ))}
    </Group>
  );
}

function WindowGroup() {
  const ui = useEditorStoreApi();
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  return (
    <Group title="Ventana">
      <Tile
        label="Dividir"
        title={isSplit ? "Quitar la división" : "Dos documentos a la vez"}
        icon={Columns2}
        pressed={isSplit}
        onClick={() => (isSplit ? ui.getState().closeSplit() : ui.getState().openSplit("vertical"))}
      />
    </Group>
  );
}

/* -------------------------------------------------------- portapapeles */

function clipboard(editor: Editor, action: "cut" | "copy") {
  editor.commands.focus();
  // ProseMirror atiende estos eventos y copia también el formato.
  document.execCommand(action);
}

async function paste(editor: Editor) {
  editor.commands.focus();
  try {
    const text = await navigator.clipboard.readText();
    if (text && !editor.isDestroyed) editor.view.pasteText(text);
  } catch {
    // El sistema puede negar la lectura del portapapeles a un botón, no al atajo.
    useShell.getState().notify({ tone: "info", title: "Usa Ctrl+V para pegar", body: "El sistema no permite leer el portapapeles desde el botón." });
  }
}
