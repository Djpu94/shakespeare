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
import { useStory, useStoryStoreApi, type StorySection } from "../story/storyStore";

/** Vista principal de la ventana. Las tres primeras son modos del panel activo. */
export type MainView = "editor" | "corkboard" | "outliner" | Exclude<StorySection, "writing">;

interface ViewItem {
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

/**
 * Selector de vistas de la cabecera (control segmentado). Corkboard y Outliner
 * se aplican al panel activo; si no tiene un grupo abierto, se abre la carpeta
 * del documento actual (o el manuscrito).
 */
export function ViewSwitcher() {
  const story = useStoryStoreApi();
  const editor = useEditorStoreApi();
  const binder = useBinderStoreApi();
  const active = useMainView();

  const show = (view: MainView) => {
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

  return (
    <nav aria-label="Vistas" className="flex items-center gap-2">
      <Segment items={STRUCTURE} active={active} onSelect={show} />
      <Segment items={BIBLE} active={active} onSelect={show} />
    </nav>
  );
}

function Segment({
  items,
  active,
  onSelect,
}: {
  items: ViewItem[];
  active: MainView;
  onSelect(view: MainView): void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-lg border border-line bg-surface-0/60 p-0.5">
      {items.map(({ id, label, icon: Icon, hint }) => {
        const current = active === id;
        return (
          <button
            key={id}
            type="button"
            title={hint}
            aria-label={label}
            aria-current={current ? "page" : undefined}
            onClick={() => onSelect(id)}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
              current
                ? "bg-surface-3 text-ink shadow-sm ring-1 ring-inset ring-white/5"
                : "text-ink-muted hover:bg-surface-2 hover:text-ink"
            }`}
          >
            <Icon className={`size-3.5 ${current ? "text-accent" : ""}`} aria-hidden />
            <span aria-hidden className="hidden lg:inline">
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
