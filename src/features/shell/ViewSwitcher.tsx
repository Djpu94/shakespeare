import {
  Globe2,
  LayoutGrid,
  ListOrdered,
  ListTree,
  PenLine,
  Snowflake,
  Table2,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { childrenOf } from "../binder/binderModel";
import { useBinderStoreApi } from "../binder/binderStore";
import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useStats, useStatsStoreApi } from "../stats/statsStore";
import { useStory, useStoryStoreApi, type StorySection } from "../story/storyStore";
import { comboLabels, comboOf } from "./keymap";

/** Vista principal de la ventana. Las tres primeras son modos del panel activo. */
export type MainView = "editor" | "corkboard" | "outliner" | Exclude<StorySection, "writing">;

export interface ViewItem {
  id: MainView;
  label: string;
  icon: LucideIcon;
  hint: string;
}

const STRUCTURE: ViewItem[] = [
  { id: "editor", label: "Editor", icon: PenLine, hint: "Escribir el documento o el grupo seleccionado" },
  { id: "corkboard", label: "Corkboard", icon: LayoutGrid, hint: "Tarjetas con la sinopsis de cada escena" },
  { id: "outliner", label: "Outliner", icon: ListTree, hint: "Esquema con metadatos y objetivos" },
  { id: "plotgrid", label: "Plot Grid", icon: Table2, hint: "Escenas × tramas" },
  { id: "escaleta", label: "Escaleta", icon: ListOrdered, hint: "Actos, secuencias y beats" },
];

const BIBLE: ViewItem[] = [
  { id: "characters", label: "Personajes", icon: UserRound, hint: "Fichas de personajes" },
  { id: "world", label: "Mundo", icon: Globe2, hint: "Lugares, culturas y reglas" },
  { id: "snowflake", label: "Snowflake", icon: Snowflake, hint: "De la premisa a las escenas" },
];

/** Vista activa: la sección de la historia o, en Escritura, el modo del panel activo. */
export function useMainView(): MainView {
  const section = useStory((s) => s.section);
  const mode = useEditorUi((s) => s.groups[s.activePane]?.mode);
  if (section !== "writing") return section;
  return mode === "corkboard" || mode === "outliner" ? mode : "editor";
}

/** Todas las vistas, en el orden de los atajos Ctrl/⌘ + 1…8. */
export const ALL_VIEWS: readonly ViewItem[] = [...STRUCTURE, ...BIBLE];

/**
 * Cambia la vista principal. Corkboard y Outliner se aplican al panel activo;
 * si no tiene un grupo abierto, se abre la carpeta del documento actual (o el
 * manuscrito).
 */
export function useShowView(): (view: MainView) => void {
  const story = useStoryStoreApi();
  const editor = useEditorStoreApi();
  const binder = useBinderStoreApi();
  const stats = useStatsStoreApi();

  return (view: MainView) => {
    // El tablero de estadísticas ocupa la zona principal: elegir una vista lo cierra.
    if (stats.getState().panelOpen) stats.getState().setPanelOpen(false);
    if (view !== "editor" && view !== "corkboard" && view !== "outliner") {
      story.getState().setSection(view);
      return;
    }
    story.getState().setSection("writing");
    const ui = editor.getState();
    const pane = ui.activePane;
    const group = ui.groups[pane];
    if (view === "editor") {
      if (group && (group.mode === "corkboard" || group.mode === "outliner")) {
        ui.setViewMode(pane, "single", { remember: false });
      }
      return;
    }
    if (!group) {
      const { index } = binder.getState();
      const current = ui.panes[pane];
      const parent = current ? index.nodes[current]?.parentId : null;
      const container =
        current && childrenOf(index, current).length > 0 ? current : (parent ?? index.roots.manuscript ?? null);
      if (!container) return;
      // La selección del binder abre el grupo en el panel activo (suscripción síncrona).
      binder.getState().select(container, "replace", [container]);
    }
    editor.getState().setViewMode(editor.getState().activePane, view);
  };
}

/** Selector de vistas de la cabecera: icono sobre etiqueta, con las dos familias separadas. */
export function ViewSwitcher() {
  const view = useMainView();
  const statsOpen = useStats((s) => s.panelOpen);
  const show = useShowView();
  // Con el tablero de estadísticas a la vista no hay ninguna vista actual.
  const active = statsOpen ? null : view;

  return (
    <nav aria-label="Vistas" className="mx-auto flex min-w-0 items-center gap-0.5 @max-[50rem]/top:w-full">
      {/* Donde no caben los ocho iconos, una lista. */}
      <select
        aria-label="Vista"
        value={active ?? ""}
        onChange={(e) => show(e.target.value as MainView)}
        className="field h-9 min-h-0 w-full max-w-44 min-w-0 px-2 text-[13px] @min-[50rem]/top:hidden"
      >
        {active === null && <option value="">Vistas</option>}
        {ALL_VIEWS.map((v) => (
          <option key={v.id} value={v.id}>
            {v.label}
          </option>
        ))}
      </select>
      <div className="hidden items-center gap-0.5 @min-[50rem]/top:flex">
        <Tabs items={STRUCTURE} active={active} onSelect={show} />
        <span aria-hidden className="mx-1 h-7 w-px shrink-0 bg-line" />
        <Tabs items={BIBLE} active={active} onSelect={show} />
      </div>
    </nav>
  );
}

function Tabs({
  items,
  active,
  onSelect,
}: {
  items: readonly ViewItem[];
  active: MainView | null;
  onSelect(view: MainView): void;
}) {
  return (
    <>
      {items.map(({ id, label, icon: Icon, hint }) => {
        const n = ALL_VIEWS.findIndex((v) => v.id === id) + 1;
        return (
          <button
            key={id}
            type="button"
            title={`${label}: ${hint} (${comboLabels(comboOf(`view-${id}`) ?? `Mod+${n}`).join("+")})`}
            aria-label={label}
            aria-current={active === id ? "page" : undefined}
            onClick={() => onSelect(id)}
            className="tool"
          >
            <Icon className="size-[18px]" strokeWidth={1.7} aria-hidden />
            <span aria-hidden className="hidden @min-[70rem]/top:inline">
              {label}
            </span>
          </button>
        );
      })}
    </>
  );
}
