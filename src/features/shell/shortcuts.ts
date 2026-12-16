import { useEffect, useMemo } from "react";

import { useEditorStoreApi, useEditorUi } from "../editor/editorStore";
import { useProjectStore } from "../project/projectStore";
import { useStatsStoreApi } from "../stats/statsStore";
import { useStory } from "../story/storyStore";
import { useShell } from "./shellStore";
import { ALL_VIEWS, useShowView } from "./ViewSwitcher";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
export const MOD_KEY = isMac ? "⌘" : "Ctrl";
const SHIFT = isMac ? "⇧" : "Mayús";
const ALT = isMac ? "⌥" : "Alt";

export interface ShellAction {
  id: string;
  label: string;
  group: "Vistas" | "Escritura" | "Proyecto";
  /** Teclas para mostrar («Ctrl», «Mayús», «F»). */
  keys?: string[];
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

  return useMemo<ShellAction[]>(
    () => [
      ...ALL_VIEWS.map((v, i) => ({
        id: `view-${v.id}`,
        label: `Ir a ${v.label}`,
        group: "Vistas" as const,
        keys: [MOD_KEY, String(i + 1)],
        run: () => show(v.id),
      })),
      {
        id: "focus",
        label: focusMode ? "Salir del modo foco" : "Activar modo foco",
        group: "Escritura",
        keys: [MOD_KEY, SHIFT, "F"],
        available: focusMode || hasDocument,
        run: () => editor.getState().setFocusMode(!editor.getState().focusMode),
      },
      {
        id: "snapshot",
        label: "Crear snapshot del documento",
        group: "Escritura",
        keys: [MOD_KEY, ALT, "S"],
        available: hasDocument,
        run: () => shell.open("snapshot"),
      },
      {
        id: "split",
        label: isSplit ? "Cerrar el editor dividido" : "Dividir el editor",
        group: "Escritura",
        keys: [MOD_KEY, "\\"],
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
        keys: [MOD_KEY, "I"],
        available: writing,
        run: () => editor.getState().setInspectorOpen(!editor.getState().inspectorOpen),
      },
      {
        id: "palette",
        label: "Búsqueda rápida",
        group: "Proyecto",
        keys: [MOD_KEY, "K"],
        available: false,
        run: () => shell.open("palette"),
      },
      {
        id: "compile",
        label: "Compilar y exportar el manuscrito",
        group: "Proyecto",
        keys: [MOD_KEY, SHIFT, "E"],
        run: () => shell.open("compile"),
      },
      {
        id: "goals",
        label: "Objetivos y estadísticas",
        group: "Proyecto",
        keys: [MOD_KEY, SHIFT, "G"],
        run: () => stats.getState().setPanelOpen(!stats.getState().panelOpen),
      },
      {
        id: "binder",
        label: "Mostrar u ocultar el binder",
        group: "Proyecto",
        keys: [MOD_KEY, ALT, "B"],
        run: () => shell.toggleBinder(),
      },
      {
        id: "shortcuts",
        label: "Atajos de teclado",
        group: "Proyecto",
        keys: [MOD_KEY, "/"],
        run: () => shell.open("shortcuts"),
      },
      {
        id: "close",
        label: "Cerrar el proyecto y volver al inicio",
        group: "Proyecto",
        run: () => void useProjectStore.getState().closeProject(),
      },
    ],
    [show, editor, stats, shell, focusMode, inspectorOpen, hasDocument, isSplit, writing],
  );
}

/** Teclado global de la ventana del proyecto (los atajos del editor van aparte). */
export function useGlobalShortcuts() {
  const actions = useShortcutActions();

  useEffect(() => {
    const byId = (id: string) => actions.find((a) => a.id === id);
    const onKey = (event: KeyboardEvent) => {
      // El editor (p. ej. Ctrl+K en Scrivenings) o un diálogo ya lo atendió.
      if (event.defaultPrevented) return;
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const shell = useShell.getState();
      const key = event.key.toLowerCase();
      const code = event.code;
      let action: ShellAction | undefined;
      // Ctrl+Alt (Opción en macOS): snapshot y binder. Ctrl+Mayús+S/B son
      // tachado y cita dentro del texto (TipTap), por eso no se usan aquí.
      if (event.altKey) {
        if (!event.shiftKey && code === "KeyS") action = byId("snapshot");
        else if (!event.shiftKey && code === "KeyB") action = byId("binder");
      } else if (!event.shiftKey && /^Digit[1-8]$/.test(code)) action = byId(`view-${ALL_VIEWS[Number(code.slice(5)) - 1]!.id}`);
      else if (!event.shiftKey && key === "k") action = byId("palette");
      else if (!event.shiftKey && (key === "/" || code === "Slash")) action = byId("shortcuts");
      else if (!event.shiftKey && (key === "\\" || code === "Backslash" || code === "IntlBackslash")) action = byId("split");
      else if (!event.shiftKey && key === "i" && !isInEditor(event)) action = byId("inspector");
      else if (event.shiftKey && key === "e") action = byId("compile");
      else if (event.shiftKey && key === "g") action = byId("goals");
      if (!action) return;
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
