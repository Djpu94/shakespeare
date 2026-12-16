import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useState } from "react";

import { toAppError } from "../../../lib/tauri/call";
import type { AppErrorPayload, DocumentContent } from "../../../types/backend";
import { useBinderStoreApi } from "../../binder/binderStore";
import { useStatsStoreApi } from "../../stats/statsStore";
import { DocumentAutosaver } from "../autosave";
import { useEditorServices } from "../editorContext";
import { trackedSave } from "../editLedger";
import { useEditorStoreApi } from "../editorStore";
import { createExtensions } from "../tiptap/extensions";
import { SCROLL_CONTAINER_ATTR } from "../tiptap/typewriterScroll";
import { EditorToolbar } from "./EditorToolbar";
import { SelectionBubble } from "./SelectionBubble";
import { Breadcrumb } from "./Breadcrumb";
import { DocumentTitle } from "./DocumentTitle";
import { SynopsisField } from "./SynopsisField";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; document: DocumentContent }
  | { status: "error"; error: AppErrorPayload };

export interface RichEditorProps {
  nodeId: string;
  /** Muestra la barra de formato (se oculta en modo foco). */
  showToolbar?: boolean;
}

/**
 * Editor de un documento del binder: carga el Markdown, lo edita con TipTap y
 * lo guarda solo (600 ms sin escribir, al perder el foco y al desmontarse).
 */
export function RichEditor({ nodeId, showToolbar = true }: RichEditorProps) {
  const { api, registry } = useEditorServices();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    // Si este documento se acaba de cerrar en otro panel, su último guardado
    // puede seguir en vuelo: se espera para no abrir una versión anterior.
    registry
      .flushNode(nodeId)
      .then(() => api.getDocument(nodeId))
      .then(
        (document) => !cancelled && setLoad({ status: "ready", document }),
        (error: unknown) => !cancelled && setLoad({ status: "error", error: toAppError(error) }),
      );
    return () => {
      cancelled = true;
    };
  }, [api, registry, nodeId]);

  if (load.status === "loading") {
    return <p className="editor-column mx-auto px-12 py-10 text-sm text-ink-muted">Abriendo…</p>;
  }
  if (load.status === "error") {
    return (
      <p role="alert" className="p-8 text-sm text-danger-ink">
        No se pudo abrir el documento: {load.error.message}
      </p>
    );
  }
  return <LoadedEditor key={load.document.nodeId} document={load.document} showToolbar={showToolbar} />;
}

function LoadedEditor({ document, showToolbar }: { document: DocumentContent; showToolbar: boolean }) {
  const { api, registry, ledger } = useEditorServices();
  const ui = useEditorStoreApi();
  const binder = useBinderStoreApi();
  const stats = useStatsStoreApi();
  const { nodeId } = document;

  // Uno por montaje. Vive fuera de React: sus cambios no re-renderizan nada
  // salvo los suscritos al estado de guardado de este documento.
  const [saver] = useState(() => {
    const created: DocumentAutosaver = new DocumentAutosaver(
      {
        nodeId,
        save: trackedSave((id, body, nonTyped) => api.saveDocument(id, body, nonTyped), ledger),
        onUnchanged: (id) => ledger.discard(id),
        onState: (state) => ui.getState().setSaveState(nodeId, state),
        onSaved: (result) => {
          binder.getState().setWordCount(result.nodeId, result.wordCount);
          stats.getState().recordSave(result);
        },
        onRetired: () => registry.remove(created),
      },
      document.body,
      document.wordCount,
    );
    return created;
  });

  const editor = useEditor(
    {
      extensions: createExtensions({
        typewriter: () => {
          const s = ui.getState();
          return s.focusMode && s.typewriter;
        },
        tracking: { ledger, nodeId },
      }),
      content: document.body,
      contentType: "markdown",
      // TipTap no re-renderiza este componente por cada transacción; la barra
      // de formato se suscribe por su cuenta con `useEditorState`.
      shouldRerenderOnTransaction: false,
      editorProps: { attributes: { class: "rich-text", spellcheck: "true", lang: "es" } },
      // Solo marca «sucio»: ni serializa ni toca ningún store.
      onUpdate: () => saver.markDirty(),
      onBlur: () => void saver.flush(),
    },
    [],
  );

  useEffect(() => {
    registry.add(saver);
    // La línea base es el Markdown tal como lo serializa TipTap: abrir y cerrar
    // un documento sin tocarlo no lo reescribe.
    saver.attach(() => editor.getMarkdown(), editor.getMarkdown());
    ui.getState().setSaveState(nodeId, saver.saveState);
    return () => void saver.detach();
  }, [editor, saver, registry, ui, nodeId]);

  // Al entrar en modo foco, el cursor pasa al centro sin esperar a moverlo.
  useEffect(
    () =>
      ui.subscribe((s, prev) => {
        if (s.focusMode && !prev.focusMode && !editor.isDestroyed) {
          (editor.storage as { typewriterScroll?: { schedule?: (() => void) | null } }).typewriterScroll?.schedule?.();
        }
      }),
    [ui, editor],
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showToolbar && <EditorToolbar editor={editor} />}
      <div {...{ [SCROLL_CONTAINER_ATTR]: "" }} className="editor-scroll editor-surface min-h-0 flex-1 overflow-y-auto">
        <div className="editor-column mx-auto w-full px-12 pt-8 pb-16">
          <Breadcrumb nodeId={nodeId} />
          <SynopsisField nodeId={nodeId} />
          <DocumentTitle nodeId={nodeId} />
          <EditorContent editor={editor} />
          <SelectionBubble editor={editor} />
        </div>
      </div>
    </div>
  );
}
