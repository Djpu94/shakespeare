import { Camera, ChevronDown, Keyboard, LogOut, PanelLeft, PanelRight, Search, Target } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useProjectStore } from "../project/projectStore";
import { useStats, useStatsStoreApi } from "../stats/statsStore";
import { useStory } from "../story/storyStore";
import { useShell } from "./shellStore";
import { MOD_KEY } from "./shortcuts";
import { ViewSwitcher } from "./ViewSwitcher";
import { READING_THEMES, useReadingTheme } from "./readingTheme";

/**
 * Cabecera (56 px, tablero p00): binder, proyecto, selector de vistas,
 * búsqueda rápida y acciones (snapshot, objetivos, inspector, compilar).
 */
export function TopBar({ title, path }: { title: string; path: string }) {
  const ui = useEditorStoreApi();
  const stats = useStatsStoreApi();
  const statsOpen = useStats((s) => s.panelOpen);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const hasDocument = useEditorUi((s) => Boolean(s.panes[s.activePane]));
  const writing = useStory((s) => s.section === "writing");
  const binderOpen = useShell((s) => s.binderOpen);
  const { open, toggleBinder } = useShell.getState();

  return (
    <header className="@container/top flex h-14 shrink-0 items-center gap-3 border-b border-line bg-canvas px-4">
      <button
        type="button"
        className="btn btn-icon"
        aria-label={binderOpen ? "Ocultar binder" : "Mostrar binder"}
        aria-pressed={binderOpen}
        title={`${binderOpen ? "Ocultar" : "Mostrar"} binder (${MOD_KEY}+Alt+B)`}
        onClick={toggleBinder}
      >
        <PanelLeft className="size-[18px] text-ink-muted" aria-hidden />
      </button>
      <ProjectMenu title={title} path={path} />

      <div className="flex min-w-0 flex-1 justify-center">
        <ViewSwitcher />
      </div>

      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => open("palette")}
          className="btn w-auto justify-start text-ink-muted @min-[100rem]/top:w-[13.5rem]"
          title={`Buscar o ir a… (${MOD_KEY}+K)`}
        >
          <Search className="size-4" aria-hidden />
          <span className="hidden @min-[100rem]/top:inline">Buscar o ir a…</span>
          <span className="ml-auto hidden text-xs @min-[100rem]/top:inline">{MOD_KEY} K</span>
        </button>
        {writing && (
          <button
            type="button"
            className="btn"
            disabled={!hasDocument}
            onClick={() => open("snapshot")}
            title={`Guardar una versión del documento (${MOD_KEY}+Alt+S)`}
          >
            <Camera className="size-4 text-ink-muted" aria-hidden />
            <span className="hidden @min-[76rem]/top:inline">Snapshot</span>
          </button>
        )}
        <button
          type="button"
          aria-pressed={statsOpen}
          aria-label="Objetivos"
          title="Objetivos y estadísticas"
          onClick={() => stats.getState().setPanelOpen(!statsOpen)}
          className={`btn btn-icon ${statsOpen ? "border-accent-line bg-accent-soft text-accent-strong" : "text-ink-muted"}`}
        >
          <Target className="size-[18px]" aria-hidden />
        </button>
        {writing && (
          <button
            type="button"
            aria-pressed={inspectorOpen}
            aria-label="Inspector y instantáneas"
            title="Inspector y instantáneas"
            onClick={() => ui.getState().setInspectorOpen(!inspectorOpen)}
            className={`btn btn-icon ${inspectorOpen ? "border-accent-line bg-accent-soft text-accent-strong" : "text-ink-muted"}`}
          >
            <PanelRight className="size-[18px]" aria-hidden />
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          title="Compilar y exportar el manuscrito (Markdown, HTML, DOCX, PDF)"
          onClick={() => open("compile")}
        >
          Compilar
        </button>
      </div>
    </header>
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
    <div ref={root} className="relative min-w-0 shrink">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={path}
        onClick={() => setOpen(!open)}
        className="flex h-9 max-w-[16rem] min-w-0 items-center gap-1.5 rounded-[10px] px-2 hover:bg-surface-1"
      >
        <span className="serif-title truncate text-[17px]">{title}</span>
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
            className={`flex flex-col items-start gap-1 rounded-[10px] border px-2 py-1.5 text-left ${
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
