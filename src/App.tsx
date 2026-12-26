import { useEffect, useState } from "react";
import { useStore } from "zustand";

import { useBinderStoreApi } from "./features/binder/binderStore";
import { BinderTree } from "./features/binder/components/BinderTree";
import { RibbonSlot } from "./features/editor/components/RibbonSlot";
import { SplitEditor } from "./features/editor/components/SplitEditor";
import { useEditorServices } from "./features/editor/editorContext";
import { useEditorStoreApi, useEditorUi } from "./features/editor/editorStore";
import { useEditorWorkspace } from "./features/editor/useEditorWorkspace";
import { CompileDialog } from "./features/compile/components/CompileDialog";
import { DocumentInspector } from "./features/inspector/DocumentInspector";
import { QuickView } from "./features/mentions/components/QuickView";
import { useMentionSync } from "./features/mentions/useMentionSync";
import { ProjectGate } from "./features/project/ProjectGate";
import { useProjectStore } from "./features/project/projectStore";
import { SnapshotDiffDialog } from "./features/snapshots/components/SnapshotDiffDialog";
import { StatsPanel } from "./features/stats/StatsPanel";
import { useStats, useStatsStoreApi } from "./features/stats/statsStore";
import { useActivityTracking } from "./features/stats/useActivityTracking";
import { FocusHeader } from "./features/shell/FocusHeader";
import { StatusBar } from "./features/shell/StatusBar";
import { TopBar } from "./features/shell/TopBar";
import { LEFT_DRAWER, matches, RIGHT_DRAWER, useDrawer } from "./features/shell/useDrawer";
import { CommandPalette } from "./features/shell/CommandPalette";
import { ConfirmDialog } from "./features/shell/confirm";
import { useShell } from "./features/shell/shellStore";
import { useGlobalShortcuts } from "./features/shell/shortcuts";
import { ShortcutsDialog } from "./features/shell/ShortcutsDialog";
import { Toasts } from "./features/shell/Toasts";
import { CreateSnapshotDialog } from "./features/snapshots/components/CreateSnapshotDialog";
import { StoryWorkspace } from "./features/story/components/StoryWorkspace";
import { createStoryStore, StoryStoreContext, tauriStoryApi } from "./features/story/storyStore";
import { tauriSnapshotApi } from "./features/snapshots/snapshotApi";
import { createSnapshotStore, SnapshotStoreContext } from "./features/snapshots/snapshotStore";
import { useReadingTheme } from "./features/shell/readingTheme";
import { childrenOf, type BinderIndex } from "./features/binder/binderModel";
import { CopySheetsDialog } from "./features/story/components/CopySheetsDialog";
import { TemplateDialog } from "./features/story/components/TemplateDialog";
import { IconDialog } from "./features/binder/components/IconDialog";
import { NewDocumentDialog } from "./features/binder/components/NewDocumentDialog";

export function App() {
  const project = useProjectStore((s) => s.project);
  const binder = useBinderStoreApi();
  const editor = useEditorStoreApi();
  const { registry, ledger } = useEditorServices();
  const focusMode = useEditorUi((s) => s.focusMode);
  const readingTheme = useReadingTheme((s) => s.theme);
  const inspectorOpen = useEditorUi((s) => s.inspectorOpen);
  const stats = useStatsStoreApi();
  const statsOpen = useStats((s) => s.panelOpen);
  const binderOpen = useShell((s) => s.binderOpen);
  const dialog = useShell((s) => s.dialog);

  // Instantáneas ↔ editor: antes de leer el documento se guarda lo pendiente;
  // tras restaurar se descarta lo pendiente y el editor se recarga desde disco.
  const [snapshots] = useState(() =>
    createSnapshotStore(tauriSnapshotApi, {
      prepare: (nodeId) => registry.flushNode(nodeId),
      afterRestore: ({ document }) => {
        registry.discardNode(document.nodeId);
        // Restaurar no es escribir: lo pegado o movido antes tampoco cuenta ya.
        ledger.discard(document.nodeId);
        editor.getState().reloadDocument(document.nodeId);
        binder.getState().setWordCount(document.nodeId, document.wordCount);
      },
    }),
  );

  // Biblia, tramas y Snowflake. Generar escenas devuelve un binder nuevo.
  const [story] = useState(() =>
    createStoryStore(tauriStoryApi, { onBinder: (snapshot) => binder.getState().adoptSnapshot(snapshot) }),
  );
  const currentSection = useStore(story, (s) => s.section);
  // Cambiar de proyecto o cerrar la ventana guarda antes las fichas pendientes.
  useEffect(() => registry.addFlusher(() => story.getState().flush()), [registry, story]);
  useEffect(() => {
    story.getState().reset();
    if (project) void story.getState().load();
  }, [project, story]);

  useEditorWorkspace(binder, editor, registry);
  useMentionSync(binder, editor, story);

  // Tiempo activo del proyecto abierto (se anota antes de cerrarlo).
  useActivityTracking(stats, project);

  // Objetivos y registro de escritura del proyecto abierto.
  useEffect(() => {
    stats.getState().reset();
    if (project) void stats.getState().load();
  }, [project, stats]);

  // Al cerrar o cambiar de proyecto se vacían binder y paneles (los editores
  // guardan al desmontarse); <BinderTree> (con `key` por proyecto) carga el nuevo.
  useEffect(
    () => () => {
      editor.getState().reset();
      binder.getState().reset();
      void snapshots.getState().load(null);
    },
    [project, binder, editor, snapshots],
  );

  // Proyecto recién creado: abrir su primera escena en cuanto llegue el binder.
  useEffect(() => {
    if (!project || !useProjectStore.getState().openFirstScene) return;
    const tryOpen = () => {
      const { snapshot, index } = binder.getState();
      if (!snapshot || !useProjectStore.getState().consumeOpenFirstScene()) return;
      const first = firstSceneOf(index);
      if (first) binder.getState().reveal(first);
    };
    tryOpen();
    return binder.subscribe(tryOpen);
  }, [project, binder]);

  // Al cambiar de proyecto se cierran las ventanas emergentes.
  useEffect(() => useShell.getState().close(), [project]);

  // Ventana estrecha: binder e inspector son cajones que no tapan el texto al abrir.
  useDrawer(LEFT_DRAWER, () => useShell.getState().binderOpen, (open) => useShell.setState({ binderOpen: open }));
  useDrawer(RIGHT_DRAWER, () => editor.getState().inspectorOpen, (open) => editor.setState({ inspectorOpen: open }));

  // Elegir algo en el binder lo enseña: sale de las estadísticas y cierra el cajón.
  useEffect(
    () =>
      binder.subscribe((state, prev) => {
        if (state.selectedIds === prev.selectedIds || state.selectedIds.length === 0) return;
        if (stats.getState().panelOpen) stats.getState().setPanelOpen(false);
        const [only] = state.selectedIds;
        const leaf = state.selectedIds.length === 1 && childrenOf(state.index, only!).length === 0;
        if (leaf && matches(LEFT_DRAWER)) useShell.setState({ binderOpen: false });
      }),
    [binder, stats],
  );

  if (!project)
    return (
      <>
        <ProjectGate />
        <ConfirmDialog />
      </>
    );

  const showStats = statsOpen && !focusMode;
  // En modo foco la interfaz se oculta pero no se desmonta: el editor conserva
  // cursor e historial, y el binder su estado.
  return (
    <StoryStoreContext.Provider value={story}>
    <SnapshotStoreContext.Provider value={snapshots}>
      <ProjectShortcuts />
      <div className="flex h-full flex-col overflow-hidden" data-focus-mode={focusMode || undefined} data-reading={readingTheme === "light" ? undefined : readingTheme}>
        {focusMode ? <FocusHeader /> : <TopBar title={project.meta.title} path={project.path} />}
        <RibbonSlot hidden={focusMode || showStats || currentSection !== "writing"} />
        <div className="relative flex min-h-0 flex-1">
          <aside hidden={focusMode || !binderOpen} aria-label="Binder" data-side="left" className="side-panel w-[272px] border-r border-line bg-surface-1">
            <BinderTree key={project.path} />
          </aside>
          {/* El editor no se desmonta al cambiar de sección: conserva cursor e historial. */}
          <main hidden={currentSection !== "writing" || showStats} className="min-w-0 flex-1 bg-surface-0">
            <SplitEditor />
          </main>
          {currentSection !== "writing" && !showStats && (
            <main className="min-w-0 flex-1 bg-canvas">
              <StoryWorkspace />
            </main>
          )}
          {showStats && (
            <main className="min-w-0 flex-1 bg-canvas">
              <StatsPanel />
            </main>
          )}
          {inspectorOpen && !focusMode && !showStats && currentSection === "writing" && <DocumentInspector />}
        </div>
        {!focusMode && <StatusBar />}
      </div>
      <SnapshotDiffDialog />
      {dialog === "compile" && (
        <CompileDialog key={project.path} projectId={project.meta.id} onClose={() => useShell.getState().close()} />
      )}
      {dialog === "palette" && <CommandPalette />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {dialog === "snapshot" && <CreateSnapshotDialog />}
      <IconDialog />
      <TemplateDialog />
      <CopySheetsDialog />
      <QuickView />
      {dialog === "newdoc" && <NewDocumentDialog />}
      <ConfirmDialog />
      <Toasts />
    </SnapshotStoreContext.Provider>
    </StoryStoreContext.Provider>
  );
}

/** Primera escena del Manuscrito en el orden del binder. */
function firstSceneOf(index: BinderIndex): string | null {
  const root = index.roots.manuscript;
  if (!root) return null;
  const stack = [...childrenOf(index, root)].reverse();
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (index.nodes[id]?.kind === "scene") return id;
    stack.push(...[...childrenOf(index, id)].reverse());
  }
  return null;
}

/** Atajos globales: necesitan los stores del proyecto (contexto), por eso van dentro. */
function ProjectShortcuts() {
  useGlobalShortcuts();
  return null;
}
