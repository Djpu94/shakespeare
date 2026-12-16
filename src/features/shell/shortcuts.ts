import { useEffect, useMemo } from "react";

import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useProjectStore } from "../project/projectStore";
import { useStatsStoreApi } from "../stats/statsStore";
import { useStory } from "../story/storyStore";
import { comboFromEvent, comboLabels, DEFAULT_KEYMAP, useKeymap } from "./keymap";
import { useShell } from "./shellStore";
import { ALL_VIEWS, useShowView } from "./ViewSwitcher";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
export const MOD_KEY = isMac ? "⌘" : "Ctrl";

export interface ShellAction {
  id: string;
  label: string;
  group: "Vistas" | "Escritura" | "Proyecto";
  /** Teclas para mostrar («Ctrl», «Mayús», «F»). */
  keys?: string[];
  /** Combinación vigente (`Mod+Shift+F`); solo las acciones con atajo configurable. */
  combo?: string;
  available?: boolean;
  run(): void;
}

/** Acciones de la ventana: las usan la paleta, la hoja de atajos y el teclado. */
export function useShortcutActions(): ShellAction[] {
  const show = useShowView();
  const editor = useEditorStoreApi();
  const stats = useStatsStoreApi();
  const shell = useShell.getState();
  const focusMode = useEditorUi((s) => s.focusMode);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const hasDocument = useEditorUi((s) => Boolean(s.panes[s.activePane] ?? s.groups[s.activePane]));
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const writing = useStory((s) => s.section === "writing");
  const overrides = useKeymap((s) => s.overrides);

  return useMemo<ShellAction[]>(
    () =>
      withCombos(overrides, [
      ...ALL_VIEWS.map((v) => ({
        id: `view-${v.id}`,
        label: `Ir a ${v.label}`,
        group: "Vistas" as const,
        run: () => show(v.id),
      })),
      {
        id: "focus",
        label: focusMode ? "Salir del modo foco" : "Activar modo foco",
        group: "Escritura",
        available: focusMode || hasDocument,
        run: () => editor.getState().setFocusMode(!editor.getState().focusMode),
      },
      {
        id: "snapshot",
        label: "Crear snapshot del documento",
        group: "Escritura",
        available: hasDocument,
        run: () => shell.open("snapshot"),
      },
      {
        id: "split",
        label: isSplit ? "Cerrar el editor dividido" : "Dividir el editor",
        group: "Escritura",
        available: writing,
        run: () => (isSplit ? editor.getState().closeSplit() : editor.getState().openSplit()),
      },
      {
        id: "save",
        label: "Guardar ahora",
        group: "Escritura",
        keys: [MOD_KEY, "S"],
        available: false,
        run: () => {},
      },
      {
        id: "inspector",
        label: inspectorOpen ? "Ocultar el inspector" : "Mostrar el inspector",
        group: "Escritura",
        available: writing,
        run: () => editor.getState().setInspectorOpen(!editor.getState().inspectorOpen),
      },
      {
        id: "palette",
        label: "Búsqueda rápida",
        group: "Proyecto",
        available: false,
        run: () => shell.open("palette"),
      },
      {
        id: "newdoc",
        label: "Nuevo documento…",
        group: "Proyecto",
        run: () => shell.open("newdoc"),
      },
      {
        id: "compile",
        label: "Compilar y exportar el manuscrito",
        group: "Proyecto",
        run: () => shell.open("compile"),
      },
      {
        id: "goals",
        label: "Objetivos y estadísticas",
        group: "Proyecto",
        run: () => stats.getState().setPanelOpen(!stats.getState().panelOpen),
      },
      {
        id: "binder",
        label: "Mostrar u ocultar el binder",
        group: "Proyecto",
        run: () => shell.toggleBinder(),
      },
      {
        id: "shortcuts",
        label: "Atajos de teclado",
        group: "Proyecto",
        run: () => shell.open("shortcuts"),
      },
      {
        id: "close",
        label: "Cerrar el proyecto y volver al inicio",
        group: "Proyecto",
        run: () => void useProjectStore.getState().closeProject(),
      },
    ]),
    [show, editor, stats, shell, focusMode, inspectorOpen, hasDocument, isSplit, writing, overrides],
  );
}

/** Añade la combinación vigente (fábrica + cambios del usuario) a cada acción. */
function withCombos(overrides: Record<string, string>, actions: ShellAction[]): ShellAction[] {
  return actions.map((a) => {
    const combo = overrides[a.id] ?? DEFAULT_KEYMAP[a.id];
    return combo ? { ...a, combo, keys: comboLabels(combo) } : a;
  });
}

/** Teclado global de la ventana del proyecto (los atajos del editor van aparte). */
export function useGlobalShortcuts() {
  const actions = useShortcutActions();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // El editor (p. ej. Ctrl+K en Scrivenings) o un diálogo ya lo atendió.
      if (event.defaultPrevented) return;
      const combo = comboFromEvent(event);
      if (!combo) return;
      const shell = useShell.getState();
      // El modo foco lo atiende el área de edición (useEditorWorkspace).
      const action = actions.find((a) => a.combo === combo && a.id !== "focus");
      if (!action) return;
      // Ctrl+I es cursiva dentro del texto.
      if (action.id === "inspector" && combo === "Mod+I" && isInEditor(event)) return;
      // Con un diálogo abierto solo vale cerrarlo/abrir la paleta.
      if (shell.dialog && action.id !== "palette") return;
      event.preventDefault();
      if (action.id === "palette") {
        if (shell.dialog === "palette") shell.close();
        else shell.open("palette");
        return;
      }
      if (action.available !== false) action.run();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions]);
}

/** Ctrl+I es cursiva dentro del texto. */
function isInEditor(event: KeyboardEvent) {
  const target = event.target as HTMLElement | null;
  return Boolean(target?.closest?.("[contenteditable=true], input, textarea"));
}
