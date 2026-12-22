import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEditorState, type Editor } from "@tiptap/react";
import {
  AArrowDown,
  AArrowUp,
  Activity,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AppWindow,
  ArrowRight,
  Bold,
  Bookmark,
  Book,
  CalendarClock,
  CalendarDays,
  Camera,
  ChartColumn,
  Check as CheckIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clipboard,
  Code,
  Columns2,
  Copy,
  CopyCheck,
  CornerDownLeft,
  Eraser,
  Expand,
  Focus,
  History,
  Image,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Keyboard,
  LayoutGrid,
  Link2,
  List,
  ListOrdered,
  ListTodo,
  ListTree,
  MapPin,
  MessageSquare,
  Minus,
  NotebookText,
  Paintbrush,
  PanelLeft,
  PanelRight,
  PenLine,
  Quote,
  Redo2,
  Replace,
  Ruler,
  Scissors,
  Search,
  SpellCheck,
  SquareCode,
  SquareUser,
  Strikethrough,
  Subscript,
  Superscript,
  Table,
  Tag,
  TextCursorInput,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Underline,
  Undo2,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { countWords } from "../../../lib/words";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { useInspectorTab } from "../../inspector/inspectorTab";
import { READING_THEMES, useReadingTheme } from "../../shell/readingTheme";
import { useShell } from "../../shell/shellStore";
import { useShowView } from "../../shell/ViewSwitcher";
import { formatNumber, localIsoDate, netWords, streaks } from "../../stats/statsModel";
import { NO_TARGETS, useStats, useStatsStoreApi } from "../../stats/statsStore";
import { useStory } from "../../story/storyStore";
import { bookmarkText, findBookmark, useBookmarks } from "../bookmarks";
import { FONTS, isManuscript, LEADINGS, MANUSCRIPT, pageDefaults, SIZES, stepSize, useDocView, ZOOM, type PageFormat } from "../docView";
import { useEditorStoreApi, useEditorUi } from "../editorStore";
import { useFormatPainter } from "../formatPainter";
import { PaneContext, useRibbon, type RibbonTab } from "../ribbonStore";
import { addAnnotation, currentAnnotation, deleteAnnotation, listAnnotations, stepAnnotation } from "../tiptap/annotations";
import { clearFormatting, finalText, listChanges, reviewChange } from "../tiptap/trackChanges";
import { toggleLink } from "./link";
import { Check, Combo, Group, Line, MenuLine, Row, Rows, Rule, Small, Tile, TILE } from "./ribbonParts";
import { TextToolDialog, type TextTool } from "./TextToolDialog";

const TABS: { id: RibbonTab; label: string }[] = [
  { id: "home", label: "Inicio" },
  { id: "insert", label: "Insertar" },
  { id: "view", label: "Vista" },
  { id: "review", label: "Revisar" },
];

const SYMBOLS = ["—", "–", "«", "»", "“", "”", "‘", "’", "…", "¿", "¡", "·"] as const;

export interface RibbonProps {
  editor: Editor;
  /** Abre la barra de buscar o de reemplazar, con el texto que se le dé. */
  onFind(mode: "find" | "replace", query?: string): void;
}

/**
 * Cinta de opciones al estilo de Word. Lo que se guarda en el `.md` (negrita,
 * estilos, listas…) actúa sobre el texto; fuente, cuerpo, interlineado,
 * alineación y sangría son la vista del manuscrito (`docView.ts`), y así se avisa.
 * Las órdenes con `soon` están en el diseño pero aún no existen: van atenuadas.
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
      <div className="flex h-(--ribbon-tabs) items-center gap-1 border-b border-line px-2">
        <Small label="Deshacer (Ctrl+Z)" icon={Undo2} disabled={!canUndo} onClick={() => editor.chain().focus().undo().run()} />
        <Small label="Rehacer (Ctrl+Y)" icon={Redo2} disabled={!canRedo} onClick={() => editor.chain().focus().redo().run()} />
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <div role="tablist" aria-label="Cinta de opciones" onKeyDown={onTabKey} className="flex h-full items-stretch gap-4 px-2 text-[12.5px]">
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
        <span className="flex-1" />
        <Small
          label={open ? "Contraer la cinta" : "Mostrar la cinta"}
          icon={open ? ChevronUp : ChevronDown}
          onClick={() => set({ ribbonOpen: !open })}
        />
      </div>
      {open && (
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`}>
          <Scroller key={tab}>
            {tab === "home" && <HomeTab editor={editor} onFind={onFind} />}
            {tab === "insert" && <InsertTab editor={editor} />}
            {tab === "view" && <ViewTab editor={editor} />}
            {tab === "review" && <ReviewTab editor={editor} onFind={onFind} />}
          </Scroller>
        </div>
      )}
    </div>
  );
}

/** Los grupos; si no caben, una flecha a cada lado los desplaza (como en Word). */
function Scroller({ children }: { children: ReactNode }) {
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
        className="no-scrollbar flex h-(--ribbon-panel) items-stretch overflow-x-auto"
      >
        {children}
      </div>
      {arrow("right")}
    </div>
  );
}

type EditorProps = Pick<RibbonProps, "editor">;

/** Documento del panel al que sirve la cinta. */
function useNodeId(): string | null {
  const pane = useContext(PaneContext);
  return useEditorUi((s) => s.panes[pane] ?? null);
}

/* ------------------------------------------------------------- Inicio */

const VIEW_ONLY = "solo cambia cómo se ve; no se guarda en el texto";

function HomeTab({ editor, onFind }: RibbonProps) {
  return (
    <>
      <ClipboardGroup editor={editor} />
      <TypeGroup editor={editor} />
      <MarksGroup editor={editor} />
      <ParagraphGroup editor={editor} />
      <ListsGroup editor={editor} />
      <StylesGroup editor={editor} />
      <Group title="Buscar">
        <Rows>
          <Line label="Buscar" title="Buscar en el documento (Ctrl+F)" icon={Search} onClick={() => onFind("find")} />
          <Line label="Reemplazar" title="Reemplazar (Ctrl+H)" icon={Replace} onClick={() => onFind("replace")} />
          <GoTo editor={editor} />
        </Rows>
      </Group>
    </>
  );
}

function ClipboardGroup({ editor }: EditorProps) {
  const selection = useEditorState({ editor, selector: ({ editor: e }) => !e.state.selection.empty });
  const painter = useFormatPainter(editor);
  return (
    <Group title="Portapapeles">
      <Tile label="Pegar" title="Pegar como texto (Ctrl+V conserva el formato)" icon={Clipboard} onClick={() => void paste(editor)} />
      <Rows>
        <Line label="Cortar" title="Cortar (Ctrl+X)" icon={Scissors} disabled={!selection} onClick={() => clipboard(editor, "cut")} />
        <Line label="Copiar" title="Copiar (Ctrl+C)" icon={Copy} disabled={!selection} onClick={() => clipboard(editor, "copy")} />
        <Line
          label="Copiar formato"
          title="Copia el formato de aquí y lo aplica a lo próximo que selecciones con el ratón"
          icon={Paintbrush}
          pressed={painter.armed}
          onClick={painter.toggle}
        />
      </Rows>
    </Group>
  );
}

function TypeGroup({ editor }: EditorProps) {
  const { font, size, set } = useDocView();
  const back = () => editor.commands.focus();
  return (
    <Group title="Tipografía">
      <div className="flex w-[172px] flex-col gap-2">
        <Combo
          label="Fuente"
          prefix="Fuente"
          title={`Fuente del manuscrito: ${VIEW_ONLY}`}
          className="w-full"
          value={font}
          options={FONTS.map((f) => ({ value: f.id, label: f.label, font: f.stack }))}
          onChange={(next) => {
            set({ font: next });
            back();
          }}
        />
        <div className="flex items-center justify-between">
          <Combo
            label="Tamaño de fuente"
            prefix="Tamaño"
            title={`Tamaño de fuente: ${VIEW_ONLY}`}
            className="w-28"
            value={size}
            options={SIZES.map((s) => ({ value: s, label: `${s} pt` }))}
            onChange={(next) => {
              set({ size: next });
              back();
            }}
          />
          <Small label="Aumentar tamaño de fuente" icon={AArrowUp} onClick={() => set({ size: stepSize(size, 1) })} />
          <Small label="Disminuir tamaño de fuente" icon={AArrowDown} onClick={() => set({ size: stepSize(size, -1) })} />
        </div>
      </div>
    </Group>
  );
}

function MarksGroup({ editor }: EditorProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      code: e.isActive("code"),
      superscript: e.isActive("superscript"),
      subscript: e.isActive("subscript"),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <Group title="Estilos">
      <Rows>
        <Row>
          <Small label="Negrita (Ctrl+B)" icon={Bold} pressed={active.bold} onClick={() => chain().toggleBold().run()} />
          <Small label="Cursiva (Ctrl+I)" icon={Italic} pressed={active.italic} onClick={() => chain().toggleItalic().run()} />
          <Small label="Subrayado (Ctrl+U)" icon={Underline} pressed={active.underline} onClick={() => chain().toggleUnderline().run()} />
          <Small label="Tachado (Ctrl+Mayús+S)" icon={Strikethrough} pressed={active.strike} onClick={() => chain().toggleStrike().run()} />
        </Row>
        <Row>
          <Small label="Superíndice" icon={Superscript} pressed={active.superscript} onClick={() => chain().toggleMark("superscript").run()} />
          <Small label="Subíndice" icon={Subscript} pressed={active.subscript} onClick={() => chain().toggleMark("subscript").run()} />
          <Small label="Código en línea (Ctrl+E)" icon={Code} pressed={active.code} onClick={() => chain().toggleCode().run()} />
        </Row>
        <Line label="Limpiar formato" icon={Eraser} onClick={() => chain().command(clearFormatting).clearNodes().run()} />
      </Rows>
    </Group>
  );
}

function ParagraphGroup({ editor }: EditorProps) {
  const { align, leading, indent, set } = useDocView();
  const list = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const item = e.isActive("taskItem") ? "taskItem" : e.isActive("listItem") ? "listItem" : null;
      return item && { item, canIndent: e.can().sinkListItem(item), canOutdent: e.can().liftListItem(item) };
    },
  });
  // En una lista cambia su nivel (va en el texto); fuera, la primera línea de los párrafos (vista).
  const indentTitle = list ? "Nivel de la lista" : `Sangría de primera línea: ${VIEW_ONLY}`;
  return (
    <Group title="Párrafo">
      <Rows>
        <Line label="Alinear Izq" title={`Alinear a la izquierda: ${VIEW_ONLY}`} icon={AlignLeft} pressed={align === "left"} onClick={() => set({ align: "left" })} />
        <Line label="Centrar" title={`Centrar: ${VIEW_ONLY}`} icon={AlignCenter} pressed={align === "center"} onClick={() => set({ align: "center" })} />
        <Line label="Justificar" title={`Justificar: ${VIEW_ONLY}`} icon={AlignJustify} pressed={align === "justify"} onClick={() => set({ align: "justify" })} />
      </Rows>
      <Rule />
      <Rows>
        <Combo
          label="Interlineado"
          prefix="Interlineado"
          title={`Interlineado: ${VIEW_ONLY}`}
          className="mb-0.5 h-6! w-[124px]"
          value={leading}
          options={LEADINGS.map((l) => ({ value: l, label: l.toLocaleString("es", { minimumFractionDigits: 1 }) }))}
          onChange={(next) => {
            set({ leading: next });
            editor.commands.focus();
          }}
        />
        <Line
          label="Sangría −"
          title={indentTitle}
          icon={IndentDecrease}
          disabled={list ? !list.canOutdent : indent !== "first"}
          onClick={() => (list ? editor.chain().focus().liftListItem(list.item).run() : set({ indent: "none" }))}
        />
        <Line
          label="Sangría +"
          title={indentTitle}
          icon={IndentIncrease}
          disabled={list ? !list.canIndent : indent === "first"}
          onClick={() => (list ? editor.chain().focus().sinkListItem(list.item).run() : set({ indent: "first" }))}
        />
      </Rows>
    </Group>
  );
}

function ListsGroup({ editor }: EditorProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bullet: e.isActive("bulletList"),
      ordered: e.isActive("orderedList"),
      task: e.isActive("taskList"),
    }),
  });
  const { indent, set } = useDocView();
  const chain = () => editor.chain().focus();
  return (
    <Group title="Listas">
      <Rows>
        <Line label="Lista viñetas" icon={List} pressed={active.bullet} onClick={() => chain().toggleBulletList().run()} />
        <Line label="Lista numerada" icon={ListOrdered} pressed={active.ordered} onClick={() => chain().toggleOrderedList().run()} />
        <Line label="Lista tareas" icon={ListTodo} pressed={active.task} onClick={() => chain().toggleList("taskList", "taskItem").run()} />
      </Rows>
      <div className="self-start pt-0.5">
        <Line
          label={"Sangría\nfrancesa"}
          title={`Sangría francesa: ${VIEW_ONLY}`}
          icon={TextCursorInput}
          pressed={indent === "hanging"}
          onClick={() => set({ indent: indent === "hanging" ? "none" : "hanging" })}
        />
      </div>
    </Group>
  );
}

const STYLES = [
  { id: "normal", label: "Normal", look: "" },
  { id: "h1", label: "Título 1", look: "font-semibold" },
  { id: "h2", label: "Título 2", look: "font-semibold" },
  { id: "quote", label: "Cita", look: "" },
  { id: "note", label: "Nota", look: "" },
  { id: "h3", label: "Título 3", look: "font-semibold" },
] as const;
type StyleId = (typeof STYLES)[number]["id"];

/** Una nota es una cita que empieza por esta palabra en negrita: Markdown corriente. */
const NOTE = "Nota:";

function styleOf(e: Editor): StyleId | null {
  if (e.isActive("heading", { level: 1 })) return "h1";
  if (e.isActive("heading", { level: 2 })) return "h2";
  if (e.isActive("heading", { level: 3 })) return "h3";
  if (e.isActive("blockquote")) return e.state.selection.$from.parent.textContent.startsWith(NOTE) ? "note" : "quote";
  return e.isActive("codeBlock") ? null : "normal";
}

function StylesGroup({ editor }: EditorProps) {
  const current = useEditorState({ editor, selector: ({ editor: e }) => styleOf(e) });
  const apply = (id: StyleId) => {
    if (id === current) return;
    const chain = editor.chain().focus();
    // Cada estilo parte de un párrafo limpio: así «Cita» sobre un título no deja un título citado.
    if (current === "quote" || current === "note") chain.lift("blockquote");
    if (current === "note") {
      const { $from } = editor.state.selection;
      // Al salir de la cita, el párrafo empieza una posición antes.
      const start = $from.start() - 1;
      const length = $from.parent.textContent.startsWith(`${NOTE} `) ? NOTE.length + 1 : NOTE.length;
      const first = $from.index(-1) === 0;
      if (first) chain.deleteRange({ from: start, to: start + length });
    }
    if (id === "h1" || id === "h2" || id === "h3") chain.setHeading({ level: id === "h1" ? 1 : id === "h2" ? 2 : 3 });
    else chain.setParagraph();
    if (id === "quote" || id === "note") chain.setBlockquote();
    chain.run();
    if (id === "note") {
      const at = editor.state.selection.$from.start();
      editor
        .chain()
        .insertContentAt(at, [
          { type: "text", text: NOTE, marks: [{ type: "bold" }] },
          { type: "text", text: " " },
        ])
        .run();
    }
  };
  return (
    <Group title="Estilos rápidos">
      <div className="grid grid-cols-3 gap-x-1 gap-y-1.5">
        {STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={current === s.id}
            title={`Aplicar el estilo ${s.label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => apply(s.id)}
            className={`h-8 cursor-pointer rounded-md border border-transparent px-2 text-xs whitespace-nowrap text-ink hover:bg-surface-1 aria-pressed:border-accent aria-pressed:bg-surface-0 ${s.look}`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </Group>
  );
}

/** «Ir a…»: principio, final, títulos y marcadores del documento. */
function GoTo({ editor }: EditorProps) {
  const nodeId = useNodeId();
  const marks = useBookmarks((s) => (nodeId ? s.all[nodeId] : undefined));
  const headings = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const out: { pos: number; text: string }[] = [];
      e.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading" && node.textContent) {
          out.push({ pos: pos + 1, text: "\u2003".repeat(Number(node.attrs.level) - 1) + node.textContent });
        }
        return !node.isTextblock;
      });
      return out;
    },
  });
  const go = (value: string) => {
    const chain = editor.chain();
    if (value === "start" || value === "end") {
      chain.focus(value).scrollIntoView().run();
      return;
    }
    const [kind, index] = value.split(":");
    const pos = kind === "h" ? headings[Number(index)]?.pos : findBookmark(editor.state.doc, marks?.[Number(index)] ?? "");
    if (pos === undefined || pos === null) {
      useShell.getState().notify({ tone: "info", title: "El párrafo de ese marcador ya no existe" });
      return;
    }
    chain.focus().setTextSelection(pos).scrollIntoView().run();
  };
  return (
    <MenuLine label="Ir a…" title="Ir a un título o a un marcador" icon={ArrowRight} onChange={go}>
      <option value="" hidden />
      <option value="start">Principio</option>
      <option value="end">Final</option>
      {headings.length > 0 && (
        <optgroup label="Títulos">
          {headings.map((h, i) => (
            <option key={h.pos} value={`h:${i}`}>
              {h.text}
            </option>
          ))}
        </optgroup>
      )}
      {marks && (
        <optgroup label="Marcadores">
          {marks.map((text, i) => (
            <option key={text} value={`m:${i}`}>
              {text}
            </option>
          ))}
        </optgroup>
      )}
    </MenuLine>
  );
}

/* ----------------------------------------------------------- Insertar */

const insertText = (editor: Editor, text: string) => editor.chain().focus().insertContent({ type: "text", text }).run();

function InsertTab({ editor }: EditorProps) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ link: e.isActive("link"), quote: e.isActive("blockquote"), code: e.isActive("codeBlock") }),
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <Group title="Páginas">
        <Tile label="Separador" title="Separador de escena (---)" icon={Minus} onClick={() => chain().setHorizontalRule().run()} />
        <Tile
          label={"Salto\u00a0de línea"}
          title="Nueva línea en el mismo párrafo (Mayús+Intro)"
          icon={CornerDownLeft}
          onClick={() => chain().setHardBreak().run()}
        />
      </Group>
      <Group title="Vínculos">
        <Tile
          label="Enlace"
          title={active.link ? "Quitar el enlace" : "Enlace en el texto seleccionado"}
          icon={Link2}
          pressed={active.link}
          onClick={() => toggleLink(editor)}
        />
        <BookmarkTile editor={editor} />
      </Group>
      <Group title="Bloques">
        <Tile label="Cita" icon={Quote} pressed={active.quote} onClick={() => chain().toggleBlockquote().run()} />
        <Tile label={"Bloque\u00a0de código"} icon={SquareCode} pressed={active.code} onClick={() => chain().toggleCodeBlock().run()} />
      </Group>
      <Group title="Símbolos">
        <div className="grid grid-cols-6 gap-1.5">
          {SYMBOLS.map((symbol) => (
            <button
              key={symbol}
              type="button"
              aria-label={`Insertar ${symbol}`}
              title={`Insertar ${symbol}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertText(editor, symbol)}
              className="grid h-[30px] w-[30px] cursor-pointer place-items-center rounded-md border border-line bg-surface-0 font-serif text-base leading-none text-ink hover:border-line-strong hover:bg-surface-1"
            >
              {symbol}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Elementos">
        <Tile label="Imagen" icon={Image} soon />
        <Tile label="Tabla" icon={Table} soon />
        <Tile label={"Nota\u00a0al pie"} title="Nota al pie en el cursor; al compilar va al final del texto" icon={TextCursorInput} onClick={() => addAnnotation(editor, "footnote")} />
      </Group>
      <Group title="Metadatos">
        <Rows>
          <DateLine editor={editor} />
          <LabelLine />
          <Line label="Comentario" title="Comentario en el cursor; no sale en el libro" icon={MessageSquare} onClick={() => addAnnotation(editor, "comment")} />
        </Rows>
      </Group>
      <Group title="Especiales">
        <Rows>
          <BibleLine editor={editor} kind="character" />
          <BibleLine editor={editor} kind="place" />
          <TimelineLine />
        </Rows>
      </Group>
    </>
  );
}

/** Marca o desmarca el párrafo del cursor; se llega a él desde «Ir a…». */
function BookmarkTile({ editor }: EditorProps) {
  const nodeId = useNodeId();
  const text = useEditorState({ editor, selector: ({ editor: e }) => bookmarkText(e.state.selection.$from.parent.textContent) });
  const marked = useBookmarks((s) => Boolean(nodeId && s.all[nodeId]?.includes(text)));
  return (
    <Tile
      label="Marcador"
      title={marked ? "Quitar el marcador de este párrafo" : "Marcar este párrafo para volver a él desde «Ir a…»"}
      icon={Bookmark}
      pressed={marked}
      disabled={!nodeId || !text}
      onClick={() => {
        useBookmarks.getState().toggle(nodeId!, text);
        if (!marked) useShell.getState().notify({ tone: "success", title: "Marcador puesto", body: "Vuelve a él desde Inicio › Ir a…" });
        editor.commands.focus();
      }}
    />
  );
}

const DATE_FORMATS: readonly Intl.DateTimeFormatOptions[] = [
  { dateStyle: "long" },
  { dateStyle: "full" },
  { dateStyle: "short" },
  { timeStyle: "short" },
  { dateStyle: "long", timeStyle: "short" },
];

function DateLine({ editor }: EditorProps) {
  const now = new Date();
  const options = DATE_FORMATS.map((format) => now.toLocaleString("es", format));
  return (
    <MenuLine label="Fecha / Hora" title="Insertar la fecha o la hora" icon={CalendarClock} onChange={(text) => insertText(editor, text)}>
      <option value="" hidden />
      {options.map((text) => (
        <option key={text} value={text}>
          {text}
        </option>
      ))}
    </MenuLine>
  );
}

/** Etiqueta del documento en el binder (la misma del inspector). */
function LabelLine() {
  const binder = useBinderStoreApi();
  const nodeId = useNodeId();
  const labels = useBinder((s) => s.snapshot?.taxonomy.labels) ?? [];
  const labelId = useBinder((s) => (nodeId ? s.index.nodes[nodeId]?.labelId : null)) ?? "";
  return (
    <MenuLine
      label="Etiqueta"
      title="Etiqueta del documento"
      icon={Tag}
      value={labelId}
      onChange={(id) => nodeId && void binder.getState().updateNodeMetadata([nodeId], { labelId: id || null })}
    >
      <option value="">Sin etiqueta</option>
      {labels.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </MenuLine>
  );
}

/** Inserta el nombre de un personaje o de un lugar, o abre sus fichas. */
function BibleLine({ editor, kind }: EditorProps & { kind: "character" | "place" }) {
  const show = useShowView();
  const characters = useStory((s) => s.story?.characters);
  const world = useStory((s) => s.story?.world);
  const nodes = useBinder((s) => s.index.nodes);
  const ids =
    kind === "character"
      ? (characters ?? []).map((c) => c.nodeId)
      : (world ?? []).filter((w) => w.category === "place").map((w) => w.nodeId);
  const names = [...new Set(ids.flatMap((id) => nodes[id]?.title ?? []))].sort((a, b) => a.localeCompare(b, "es"));
  return (
    <MenuLine
      label={kind === "character" ? "Ficha de personaje" : "Ubicación"}
      title={kind === "character" ? "Insertar un nombre o abrir las fichas" : "Insertar un lugar o abrir las fichas del mundo"}
      icon={kind === "character" ? SquareUser : MapPin}
      onChange={(value) => (value === "open" ? show(kind === "character" ? "characters" : "world") : insertText(editor, value.slice(5)))}
    >
      <option value="" hidden />
      {names.length > 0 && (
        <optgroup label="Insertar el nombre">
          {names.map((name) => (
            <option key={name} value={`name:${name}`}>
              {name}
            </option>
          ))}
        </optgroup>
      )}
      <option value="open">{kind === "character" ? "Abrir las fichas de personajes" : "Abrir las fichas del mundo"}</option>
    </MenuLine>
  );
}

function TimelineLine() {
  const show = useShowView();
  return <Line label="Línea de tiempo" title="Ver la escena en la Escaleta, con el tiempo de cada beat" icon={CalendarDays} onClick={() => show("escaleta")} />;
}

/* -------------------------------------------------------------- Vista */

/** Lo que había antes del modo manuscrito, para volver a ello al quitarlo. */
let beforeManuscript: PageFormat = pageDefaults;

function ViewTab({ editor }: EditorProps) {
  const ui = useEditorStoreApi();
  const show = useShowView();
  const view = useDocView();
  const theme = useReadingTheme((s) => s.theme);
  const setTheme = useReadingTheme((s) => s.setTheme);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const binderOpen = useShell((s) => s.binderOpen);
  const { zoom, set } = view;
  const manuscript = isManuscript(view);
  return (
    <>
      <Group title="Vistas">
        <Tile label="Concentración" title="Modo foco (Ctrl+Mayús+F)" icon={Focus} onClick={() => ui.getState().setFocusMode(true)} />
      </Group>
      <Group title="Mostrar">
        <div className="grid grid-cols-[auto_auto] gap-x-2 gap-y-1.5">
          <Check label="Regla" icon={Ruler} on={view.ruler} onChange={(ruler) => set({ ruler })} />
          <Check label="Binder" icon={PanelLeft} on={binderOpen} onChange={() => useShell.getState().toggleBinder()} />
          <Check label="Sinopsis en la página" icon={NotebookText} on={view.synopsis} onChange={(synopsis) => set({ synopsis })} />
          <Check label="Inspector" icon={PanelRight} on={inspectorOpen} onChange={(on) => ui.getState().setInspectorOpen(on)} />
        </div>
      </Group>
      <Group title="Zoom">
        <Tile label="Alejar" icon={ZoomOut} disabled={zoom <= ZOOM.min} onClick={() => set({ zoom: zoom - ZOOM.step })} />
        <Tile label={`${zoom}%`} title="Volver al 100 %" icon={WrapText} onClick={() => set({ zoom: 100 })} />
        <Tile label="Acercar" icon={ZoomIn} disabled={zoom >= ZOOM.max} onClick={() => set({ zoom: zoom + ZOOM.step })} />
      </Group>
      <Group title="Tema de lectura">
        {READING_THEMES.map(({ value, label, paper, ink }) => (
          <button
            key={value}
            type="button"
            aria-pressed={theme === value}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setTheme(value)}
            className={TILE}
          >
            <span
              aria-hidden
              className={`grid h-9 w-[38px] place-items-center rounded-md border font-serif text-[15px] ${theme === value ? "border-accent" : "border-line-strong"}`}
              style={{ background: paper, color: ink }}
            >
              Aa
            </span>
            {label}
          </button>
        ))}
      </Group>
      <Group title="Ventana">
        <Tile
          label="Dividir"
          title={isSplit ? "Quitar la división" : "Dos documentos a la vez"}
          icon={Columns2}
          pressed={isSplit}
          onClick={() => (isSplit ? ui.getState().closeSplit() : ui.getState().openSplit("vertical"))}
        />
        <Tile label="Nueva ventana" icon={AppWindow} soon />
      </Group>
      <Group title="Presentación">
        <Rows>
          <Line
            label="Modo manuscrito"
            title={`Courier de 12 pt a doble espacio: ${VIEW_ONLY}`}
            icon={PenLine}
            pressed={manuscript}
            onClick={() => {
              if (manuscript) set(beforeManuscript);
              else {
                const { font, size, leading, align, indent } = view;
                beforeManuscript = { font, size, leading, align, indent };
                set(MANUSCRIPT);
              }
            }}
          />
          <span aria-hidden className="h-1.5" />
          <Line
            label="Modo máquina de escribir"
            title="La línea que escribes queda siempre a media altura"
            icon={Keyboard}
            pressed={view.typewriter}
            onClick={() => {
              set({ typewriter: !view.typewriter });
              editor.commands.focus();
            }}
          />
        </Rows>
      </Group>
      <Group title="Navegación">
        <Rows>
          <Line label="Esquema" title="Ver el grupo como esquema (Outliner)" icon={ListTree} onClick={() => show("outliner")} />
          <Line label="Miniaturas" title="Ver el grupo como tarjetas (Corkboard)" icon={LayoutGrid} onClick={() => show("corkboard")} />
          <Line label="Pantalla completa" title="Entrar o salir de la pantalla completa" icon={Expand} onClick={() => void toggleFullscreen()} />
        </Rows>
      </Group>
    </>
  );
}

async function toggleFullscreen() {
  try {
    const appWindow = getCurrentWindow();
    await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
  } catch {
    // Fuera de Tauri (navegador de desarrollo).
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
}

/* ------------------------------------------------------------ Revisar */

function ReviewTab({ editor, onFind }: RibbonProps) {
  const ui = useEditorStoreApi();
  const spellcheck = useDocView((s) => s.spellcheck);
  const tracking = useDocView((s) => s.trackChanges);
  const changes = useEditorState({ editor, selector: ({ editor: e }) => listChanges(e.state.doc).length > 0 });
  const set = useDocView((s) => s.set);
  const [tool, setTool] = useState<TextTool | null>(null);
  const comments = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      some: listAnnotations(e.state.doc, "comment").length > 0,
      here: currentAnnotation(e, "comment") !== null,
    }),
  });
  return (
    <>
      <Group title="Corrección">
        <Tile
          label="Ortografía"
          title="Subrayar las faltas mientras escribes"
          icon={SpellCheck}
          pressed={spellcheck}
          onClick={() => set({ spellcheck: !spellcheck })}
        />
      </Group>
      <Group title="Versiones">
        <Tile label="Crear snapshot" title="Guardar una versión del documento (Ctrl+Alt+S)" icon={Camera} onClick={() => useShell.getState().open("snapshot")} />
        <Tile
          label="Ver versiones"
          title="Comparar y restaurar instantáneas"
          icon={History}
          onClick={() => {
            useInspectorTab.getState().setTab("snapshots");
            ui.getState().setInspectorOpen(true);
          }}
        />
      </Group>
      <CountGroup editor={editor} />
      <ProgressGroup />
      <Group title="Comentarios">
        <Rows>
          <Line label="Nuevo comentario" title="Comentario en el cursor; no sale en el libro" icon={MessageSquare} onClick={() => addAnnotation(editor, "comment")} />
          <Line label="Eliminar" title="Eliminar el comentario junto al cursor" icon={Trash2} disabled={!comments.here} onClick={() => deleteAnnotation(editor, "comment")} />
          <Row>
            <Line label="Anterior" title="Comentario anterior" icon={ChevronLeft} disabled={!comments.some} onClick={() => stepAnnotation(editor, "comment", -1)} />
            <Line label="Siguiente" title="Comentario siguiente" icon={ChevronRight} disabled={!comments.some} onClick={() => stepAnnotation(editor, "comment", 1)} />
          </Row>
        </Rows>
      </Group>
      <Group title="Control de cambios">
        <Rows>
          <Line
            label="Control de cambios"
            title="Marcar lo que añades y lo que borras"
            icon={tracking ? ToggleRight : ToggleLeft}
            pressed={tracking}
            onClick={() => set({ trackChanges: !tracking })}
          />
          <Line label="Aceptar" title="Aceptar el cambio del cursor o los seleccionados y pasar al siguiente" icon={CheckIcon} disabled={!changes} onClick={() => reviewChange(editor, true)} />
          <Line label="Rechazar" title="Rechazar el cambio del cursor o los seleccionados y pasar al siguiente" icon={X} disabled={!changes} onClick={() => reviewChange(editor, false)} />
        </Rows>
      </Group>
      <Group title="Herramientas">
        <Rows>
          <Line label="Buscar duplicados" title="Palabras repetidas cerca unas de otras" icon={CopyCheck} onClick={() => setTool("repeats")} />
          <Line label="Analizador de ritmo" title="Largo de las frases" icon={Activity} onClick={() => setTool("rhythm")} />
          <Line label="Diccionario" icon={Book} soon />
        </Rows>
      </Group>
      {tool && (
        <TextToolDialog
          editor={editor}
          tool={tool}
          onClose={() => setTool(null)}
          onFind={(query) => {
            setTool(null);
            onFind("find", query);
          }}
        />
      )}
    </>
  );
}

/** Pares «nombre: cifra» alineados. */
function Facts({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-[auto_auto] items-center gap-x-2 gap-y-2 px-1.5 text-xs leading-none whitespace-nowrap text-ink tabular-nums">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt>{name}:</dt>
          <dd className="min-w-7 text-right font-semibold">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function CountGroup({ editor }: EditorProps) {
  const counts = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      const text = empty ? finalText(e.state.doc) : finalText(e.state.doc, from, to);
      return {
        selection: !empty,
        chars: text.replace(/\n/g, "").length,
        noSpaces: text.replace(/\s/g, "").length,
        words: countWords(text),
      };
    },
  });
  const lines = useLineCount(editor);
  return (
    <Group title={counts.selection ? "Recuento de la selección" : "Recuento"}>
      <Facts
        rows={[
          ["Caracteres", formatNumber(counts.chars)],
          ["Sin espacios", formatNumber(counts.noSpaces)],
        ]}
      />
      <Rule />
      <Facts
        rows={[
          ["Palabras", formatNumber(counts.words)],
          // Las de la selección no se miden.
          ["Líneas", counts.selection ? "–" : formatNumber(lines)],
        ]}
      />
    </Group>
  );
}

/** Líneas tal como se ven. Mide la página, así que espera a que se deje de escribir. */
function useLineCount(editor: Editor): number {
  const [lines, setLines] = useState(0);
  useEffect(() => {
    let timer = 0;
    const measure = () => {
      if (editor.isDestroyed) return;
      let total = 0;
      for (const block of editor.view.dom.querySelectorAll<HTMLElement>("p, h1, h2, h3, pre")) {
        const height = parseFloat(getComputedStyle(block).lineHeight);
        if (height > 0 && block.textContent) total += Math.max(1, Math.round(block.clientHeight / height));
      }
      setLines(total);
    };
    const later = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(measure, 400);
    };
    measure();
    editor.on("update", later);
    // Cambian con el ancho, la fuente y el zoom.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(later) : null;
    observer?.observe(editor.view.dom);
    return () => {
      window.clearTimeout(timer);
      editor.off("update", later);
      observer?.disconnect();
    };
  }, [editor]);
  return lines;
}

function ProgressGroup() {
  const store = useStatsStoreApi();
  const { daily, streak } = useDaily();
  return (
    <Group title="Progreso">
      <Tile label="Estadísticas" title="Objetivos y estadísticas" icon={ChartColumn} onClick={() => store.getState().setPanelOpen(true)} />
      <Rule />
      <Facts
        rows={[
          ["Objetivo diario", daily === null ? "–" : `${daily}%`],
          ["Racha", `${streak} ${streak === 1 ? "día" : "días"}`],
        ]}
      />
    </Group>
  );
}

/** Porcentaje del objetivo de hoy (`null` sin objetivo) y días seguidos. */
function useDaily(): { daily: number | null; streak: number } {
  const stats = useStats((s) => s.stats);
  // En minutos: no hace falta repintar cada segundo.
  const pending = useStats((s) => Math.floor(s.pendingSeconds / 60) * 60);
  const { dailyWords, dailyMinutes, restDaysPerWeek } = stats?.targets ?? NO_TARGETS;
  const today = stats?.today ?? localIsoDate();
  const days = stats?.days ?? [];
  const day = days.find((d) => d.date === today);
  const ratio = dailyWords
    ? (day ? Math.max(0, netWords(day)) : 0) / dailyWords
    : dailyMinutes
      ? ((day?.activeSeconds ?? 0) + pending) / 60 / dailyMinutes
      : null;
  return {
    daily: ratio === null ? null : Math.round(ratio * 100),
    streak: streaks(days, today, { dailyWords, dailyMinutes }, restDaysPerWeek).current,
  };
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
