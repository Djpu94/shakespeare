import {
  Camera,
  ChartColumn,
  ChevronDown,
  Download,
  Focus,
  Keyboard,
  LogOut,
  PanelLeft,
  PanelRight,
  Search,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useProjectStore } from "../project/projectStore";
import { useStats, useStatsStoreApi } from "../stats/statsStore";
import { useStory } from "../story/storyStore";
import { Brand } from "./Brand";
import { useShell } from "./shellStore";
import { MOD_KEY } from "./shortcuts";
import { ViewSwitcher } from "./ViewSwitcher";
import { READING_THEMES, useReadingTheme } from "./readingTheme";

/**
 * Cabecera (láminas 1 y 3): marca, proyecto, vistas y herramientas, cada una
 * con su icono sobre la etiqueta. Al estrecharse la ventana desaparecen primero
 * las etiquetas y luego el nombre; los iconos se quedan siempre.
 */
export function TopBar({ title, path }: { title: string; path: string }) {
  const ui = useEditorStoreApi();
  const stats = useStatsStoreApi();
  const statsOpen = useStats((s) => s.panelOpen);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const hasDocument = useEditorUi((s) => Boolean(s.panes[s.activePane]));
  const writing = useStory((s) => s.section === "writing") && !statsOpen;
  const binderOpen = useShell((s) => s.binderOpen);
  const { open, toggleBinder } = useShell.getState();

  return (
    <header className="@container/top flex h-[60px] shrink-0 items-center gap-2 border-b border-line bg-canvas px-3 @min-[80rem]/top:gap-3">
      <button
        type="button"
        className="btn btn-ghost btn-icon shrink-0"
        aria-label={binderOpen ? "Ocultar binder" : "Mostrar binder"}
        aria-pressed={binderOpen}
        title={`${binderOpen ? "Ocultar" : "Mostrar"} binder (${MOD_KEY}+Alt+B)`}
        onClick={toggleBinder}
      >
        <PanelLeft className="size-[18px]" aria-hidden />
      </button>
      <span className="hidden @min-[34rem]/top:flex">
        <Brand wordmarkClass="hidden @min-[79rem]/top:inline" />
      </span>
      <span aria-hidden className="hidden h-7 w-px shrink-0 bg-line @min-[34rem]/top:block" />
      <ProjectMenu title={title} path={path} />

      <div className="no-scrollbar flex min-w-24 flex-1 overflow-x-auto">
        <ViewSwitcher />
      </div>

      <div role="group" aria-label="Herramientas" className="flex shrink-0 items-center gap-0.5 border-l border-line pl-2">
        <Tool
          label="Modo Foco"
          title="Escribir sin distracciones (Ctrl+Mayús+F)"
          icon={Focus}
          disabled={!writing || !hasDocument}
          onClick={() => ui.getState().setFocusMode(true)}
          className="hidden @min-[52rem]/top:flex"
        />
        <Tool
          label="Snapshot"
          title={`Guardar una versión del documento (${MOD_KEY}+Alt+S)`}
          icon={Camera}
          disabled={!writing || !hasDocument}
          onClick={() => open("snapshot")}
          className="hidden @min-[52rem]/top:flex"
        />
        <Tool
          label="Inspector"
          title="Metadatos, sinopsis, tramas, personajes e instantáneas"
          icon={PanelRight}
          pressed={writing && inspectorOpen}
          disabled={!writing}
          onClick={() => ui.getState().setInspectorOpen(!inspectorOpen)}
        />
        <Tool
          label="Compilar"
          title="Compilar y exportar el manuscrito (Markdown, HTML, DOCX, PDF)"
          icon={Download}
          onClick={() => open("compile")}
        />
        <Tool
          label="Estadísticas"
          title="Objetivos y estadísticas"
          icon={ChartColumn}
          pressed={statsOpen}
          onClick={() => stats.getState().setPanelOpen(!statsOpen)}
        />
        <Tool label="Buscar" title={`Buscar o ir a… (${MOD_KEY}+K)`} icon={Search} onClick={() => open("palette")} />
      </div>
    </header>
  );
}

function Tool({
  label,
  title,
  icon: Icon,
  pressed,
  disabled,
  onClick,
  className = "",
}: {
  label: string;
  title: string;
  icon: LucideIcon;
  pressed?: boolean;
  disabled?: boolean;
  onClick(): void;
  className?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      className={`tool ${className}`}
    >
      <Icon className="size-[18px]" strokeWidth={1.7} aria-hidden />
      <span aria-hidden className="hidden @min-[70rem]/top:inline">
        {label}
      </span>
    </button>
  );
}

/** Título del proyecto con un menú: atajos y cerrar el proyecto. */
function ProjectMenu({ title, path }: { title: string; path: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={root} className="relative min-w-24 shrink">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={path}
        onClick={() => setOpen(!open)}
        className="flex h-9 max-w-[13rem] min-w-0 items-center gap-1.5 rounded-lg px-2 hover:bg-surface-1"
      >
        <span className="serif-title truncate text-[16px]">{title}</span>
        <ChevronDown className="size-4 shrink-0 text-ink-muted" aria-hidden />
      </button>
      {open && (
        <div role="menu" className="popover absolute top-11 left-0 z-40 w-72 p-1.5">
          <p className="truncate px-3 pt-1.5 pb-2 text-xs text-ink-muted" title={path}>
            {path}
          </p>
          <MenuItem
            icon={<Keyboard className="size-4" />}
            label="Atajos de teclado"
            hint={`${MOD_KEY} /`}
            onClick={() => {
              setOpen(false);
              useShell.getState().open("shortcuts");
            }}
          />
          <ReadingThemePicker />
          <MenuItem
            icon={<LogOut className="size-4" />}
            label="Cerrar proyecto"
            onClick={() => {
              setOpen(false);
              void useProjectStore.getState().closeProject();
            }}
          />
        </div>
      )}
    </div>
  );
}

function ReadingThemePicker() {
  const theme = useReadingTheme((s) => s.theme);
  const setTheme = useReadingTheme((s) => s.setTheme);
  return (
    <div className="my-1 border-y border-line-soft px-3 py-2.5">
      <p className="section-label pb-2">Tema de lectura</p>
      <div role="radiogroup" aria-label="Tema de lectura" className="grid grid-cols-3 gap-1.5">
        {READING_THEMES.map((t) => (
          <button
            key={t.value}
            type="button"
            role="radio"
            aria-checked={theme === t.value}
            onClick={() => setTheme(t.value)}
            className={`flex flex-col items-start gap-1 rounded-lg border px-2 py-1.5 text-left ${
              theme === t.value ? "border-accent shadow-[0_0_0_2px_var(--color-accent-soft)]" : "border-line hover:border-line-strong"
            }`}
            style={{ background: t.paper, color: t.ink }}
          >
            <span className="font-serif text-[15px] leading-none">Aa</span>
            <span className="text-[11px] font-medium">{t.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function MenuItem({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick(): void }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-[13px] text-ink-soft hover:bg-surface-1 hover:text-ink"
    >
      <span className="text-ink-muted">{icon}</span>
      <span className="flex-1">{label}</span>
      {hint && <span className="text-xs text-ink-muted">{hint}</span>}
    </button>
  );
}
