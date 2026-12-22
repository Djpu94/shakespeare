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
  CornerDownLeft,
  Focus,
  History,
  IndentDecrease,
  IndentIncrease,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  NotebookText,
  PanelLeft,
  PanelRight,
  Quote,
  Redo2,
  RemoveFormatting,
  Replace,
  Ruler,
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
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { useInspectorTab } from "../../inspector/inspectorTab";
import { READING_THEMES, useReadingTheme, type ReadingTheme } from "../../shell/readingTheme";
import { useShell } from "../../shell/shellStore";
import { useStatsStoreApi } from "../../stats/statsStore";
import { FONTS, LEADINGS, SIZES, stepSize, useDocView, ZOOM } from "../docView";
import { useEditorStoreApi, useEditorUi } from "../editorStore";
import { toggleLink } from "./link";
import { formatNumber } from "../../stats/statsModel";

type Tab = "home" | "insert" | "view" | "review";
const TABS: { id: Tab; label: string }[] = [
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
  const [tab, setTab] = useState<Tab>("home");
  const open = useDocView((s) => s.ribbonOpen);
  const set = useDocView((s) => s.set);
  const id = useId();
  const { canUndo, canRedo } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({ canUndo: e.can().undo(), canRedo: e.can().redo() }),
  });

  const select = (next: Tab) => {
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
    <div className="@container/ribbon shrink-0 border-b border-line bg-canvas">
      <div className="flex h-8 items-center gap-1 border-b border-line-soft px-2">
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
            {tab === "view" && <ViewTab />}
            {tab === "review" && <ReviewTab editor={editor} />}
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
      <div ref={bar} role="toolbar" aria-label="Formato" className="no-scrollbar flex h-[88px] items-stretch overflow-x-auto px-1.5">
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
        <Big label="Pegar" title="Pegar como texto (Ctrl+V conserva el formato)" icon={ClipboardPaste} onClick={() => void paste(editor)} />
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
      className={`${COMBO} w-24 @min-[72rem]/ribbon:hidden`}
    >
      {STYLES.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label}
        </option>
      ))}
    </select>
    <div className="hidden h-[58px] items-stretch @min-[72rem]/ribbon:flex gap-1 rounded-md border border-line bg-surface-0 p-1">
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

function InsertTab({ editor }: { editor: Editor }) {
  const { link, blockquote, codeBlock } = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      link: e.isActive("link"),
      blockquote: e.isActive("blockquote"),
      codeBlock: e.isActive("codeBlock"),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <>
      <Group title="Páginas">
        <Big label="Separador" title="Separador de escena (---)" icon={Minus} onClick={() => chain().setHorizontalRule().run()} />
        <Big label="Salto de línea" title="Nueva línea en el mismo párrafo (Mayús+Intro)" icon={CornerDownLeft} onClick={() => chain().setHardBreak().run()} />
      </Group>
      <Group title="Vínculos">
        <Big label={link ? "Quitar enlace" : "Enlace"} title="Enlace en el texto seleccionado" icon={Link2} pressed={link} onClick={() => toggleLink(editor)} />
      </Group>
      <Group title="Bloques">
        <Big label="Cita" icon={Quote} pressed={blockquote} onClick={() => chain().toggleBlockquote().run()} />
        <Big label="Bloque de código" icon={SquareCode} pressed={codeBlock} onClick={() => chain().toggleCodeBlock().run()} />
      </Group>
      <Group title="Símbolos">
        <div className="grid grid-cols-6 gap-0.5">
          {SYMBOLS.map((symbol) => (
            <button
              key={symbol}
              type="button"
              aria-label={`Insertar ${symbol}`}
              title={`Insertar ${symbol}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => chain().insertContent({ type: "text", text: symbol }).run()}
              className="grid size-7 cursor-pointer place-items-center rounded-md border border-line-soft bg-surface-0 font-serif text-base leading-none hover:border-line-strong hover:bg-surface-1"
            >
              {symbol}
            </button>
          ))}
        </div>
      </Group>
    </>
  );
}

function ViewTab() {
  const ui = useEditorStoreApi();
  const view = useDocView();
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const binderOpen = useShell((s) => s.binderOpen);
  const theme = useReadingTheme((s) => s.theme);
  const setTheme = useReadingTheme((s) => s.setTheme);
  return (
    <>
      <Group title="Vistas">
        <Big label="Concentración" title="Modo foco (Ctrl+Mayús+F)" icon={Focus} onClick={() => ui.getState().setFocusMode(true)} />
      </Group>
      <Group title="Mostrar">
        <Rows>
          <Check label="Regla" icon={Ruler} on={view.ruler} onChange={(ruler) => view.set({ ruler })} />
          <Check label="Sinopsis en la página" icon={NotebookText} on={view.synopsis} onChange={(synopsis) => view.set({ synopsis })} />
        </Rows>
        <Rows>
          <Check label="Binder" icon={PanelLeft} on={binderOpen} onChange={() => useShell.getState().toggleBinder()} />
          <Check label="Inspector" icon={PanelRight} on={inspectorOpen} onChange={(on) => ui.getState().setInspectorOpen(on)} />
        </Rows>
      </Group>
      <Group title="Zoom">
        <Big label="Alejar" icon={ZoomOut} disabled={view.zoom <= ZOOM.min} onClick={() => view.set({ zoom: view.zoom - ZOOM.step })} />
        <Big label={`${view.zoom}%`} title="Volver al 100%" icon={WrapText} onClick={() => view.set({ zoom: 100 })} />
        <Big label="Acercar" icon={ZoomIn} disabled={view.zoom >= ZOOM.max} onClick={() => view.set({ zoom: view.zoom + ZOOM.step })} />
      </Group>
      <Group title="Tema de lectura">
        {READING_THEMES.map((t) => (
          <ThemeButton key={t.value} {...t} on={theme === t.value} onSelect={setTheme} />
        ))}
      </Group>
      <Group title="Ventana">
        <Big
          label={isSplit ? "Quitar división" : "Dividir"}
          title="Dos documentos a la vez"
          icon={Columns2}
          pressed={isSplit}
          onClick={() => (isSplit ? ui.getState().closeSplit() : ui.getState().openSplit("vertical"))}
        />
      </Group>
    </>
  );
}

function ThemeButton({
  value,
  label,
  paper,
  ink,
  on,
  onSelect,
}: {
  value: ReadingTheme;
  label: string;
  paper: string;
  ink: string;
  on: boolean;
  onSelect(theme: ReadingTheme): void;
}) {
  return (
    <button type="button" aria-pressed={on} onClick={() => onSelect(value)} className={BIG}>
      <span
        aria-hidden
        className={`grid h-8 w-9 place-items-center rounded border font-serif text-[15px] ${on ? "border-accent ring-1 ring-accent" : "border-line-strong"}`}
        style={{ background: paper, color: ink }}
      >
        Aa
      </span>
      {label}
    </button>
  );
}

function ReviewTab({ editor }: { editor: Editor }) {
  const ui = useEditorStoreApi();
  const stats = useStatsStoreApi();
  const spellcheck = useDocView((s) => s.spellcheck);
  const set = useDocView((s) => s.set);
  const counts = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const { from, to, empty } = e.state.selection;
      const text = empty ? e.getText() : e.state.doc.textBetween(from, to, "\n");
      return { selection: !empty, chars: text.replace(/\n/g, "").length, noSpaces: text.replace(/\s/g, "").length };
    },
  });
  return (
    <>
      <Group title="Corrección">
        <Big
          label="Ortografía"
          title="Subrayar las faltas mientras escribes"
          icon={SpellCheck}
          pressed={spellcheck}
          onClick={() => set({ spellcheck: !spellcheck })}
        />
      </Group>
      <Group title="Versiones">
        <Big label="Crear snapshot" title="Guardar una versión del documento (Ctrl+Alt+S)" icon={Camera} onClick={() => useShell.getState().open("snapshot")} />
        <Big
          label="Ver versiones"
          title="Comparar y restaurar instantáneas"
          icon={History}
          onClick={() => {
            useInspectorTab.getState().setTab("snapshots");
            ui.getState().setInspectorOpen(true);
          }}
        />
      </Group>
      <Group title={counts.selection ? "Recuento de la selección" : "Recuento"}>
        <dl className="grid grid-cols-[auto_auto] items-center gap-x-3 px-2 text-xs text-ink-soft tabular-nums">
          <dt>Caracteres</dt>
          <dd className="text-right font-semibold text-ink">{formatNumber(counts.chars)}</dd>
          <dt>Sin espacios</dt>
          <dd className="text-right font-semibold text-ink">{formatNumber(counts.noSpaces)}</dd>
        </dl>
      </Group>
      <Group title="Progreso">
        <Big label="Estadísticas" title="Objetivos y estadísticas" icon={ChartColumn} onClick={() => stats.getState().setPanelOpen(true)} />
      </Group>
    </>
  );
}

/* ------------------------------------------------------------- piezas */

const COMBO =
  "h-7 cursor-pointer rounded-md border border-line bg-surface-0 px-1.5 text-xs text-ink outline-none hover:border-line-strong focus-visible:border-focus";
const BIG =
  "flex h-[62px] min-w-[52px] max-w-[76px] cursor-pointer flex-col items-center justify-center gap-1 rounded-md px-1.5 text-center text-[11px] leading-[1.1] text-ink-soft hover:bg-surface-1 aria-pressed:bg-accent-soft aria-pressed:text-accent-strong disabled:pointer-events-none disabled:opacity-35";

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={title} className="flex shrink-0 flex-col border-r border-line px-2 pt-1 last:border-r-0">
      <div className="flex flex-1 items-center gap-1">{children}</div>
      <span aria-hidden className="pb-1 text-center text-[10px] leading-none text-ink-faint">
        {title}
      </span>
    </div>
  );
}

const Rows = ({ children }: { children: ReactNode }) => <div className="flex flex-col justify-center gap-0.5">{children}</div>;
const Row = ({ children }: { children: ReactNode }) => <div className="flex items-center gap-0.5">{children}</div>;
const Divider = () => <span aria-hidden className="mx-1 h-4 w-px bg-line" />;

interface ButtonProps {
  label: string;
  title?: string;
  icon: LucideIcon;
  onClick(): void;
  pressed?: boolean;
  disabled?: boolean;
}

/** Botón pequeño solo con icono. No quita el foco al texto. */
function Small({ label, title = label, icon: Icon, onClick, pressed, disabled }: ButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-ink-soft hover:bg-surface-2 hover:text-ink aria-pressed:bg-accent-soft aria-pressed:text-accent-strong disabled:pointer-events-none disabled:opacity-35"
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}

/** Botón grande: icono sobre la etiqueta. */
function Big({ label, title = label, icon: Icon, onClick, pressed, disabled }: ButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={BIG}
    >
      <Icon className="size-[22px] text-accent" strokeWidth={1.6} aria-hidden />
      {label}
    </button>
  );
}

/** Orden en una línea: icono y texto. */
function Line({ label, title = label, icon: Icon, onClick }: ButtonProps) {
  return (
    <button
      type="button"
      title={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="flex h-[20px] cursor-pointer items-center gap-1.5 rounded px-1.5 text-left text-[11.5px] text-ink-soft hover:bg-surface-2 hover:text-ink"
    >
      <Icon className="size-3.5 text-accent" aria-hidden />
      {label}
    </button>
  );
}

function Check({ label, icon: Icon, on, onChange }: { label: string; icon: LucideIcon; on: boolean; onChange(on: boolean): void }) {
  return (
    <label className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-xs text-ink-soft hover:bg-surface-1">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="size-3.5 accent-accent" />
      <Icon className="size-3.5 text-accent" aria-hidden />
      {label}
    </label>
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
