import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect, useRef, useState } from "react";

import { toAppError } from "../../../lib/tauri/call";
import type { AppErrorPayload, DocumentContent } from "../../../types/backend";
import { childrenOf } from "../../binder/binderModel";
import { useBinderStoreApi, type BinderStore } from "../../binder/binderStore";
import { useStatsStoreApi } from "../../stats/statsStore";
import { DocumentAutosaver } from "../autosave";
import { countWords } from "../../../lib/words";
import { useEditorServices } from "../editorContext";
import { trackedSave } from "../editLedger";
import { useEditorStoreApi, type PaneId } from "../editorStore";
import {
  segmentAt,
  segmentMarkdown,
  segmentsOf,
  splitSegmentTr,
  touchedByUpdate,
  type SegmentMetaSource,
} from "../scrivenings/segments";
import { createExtensions } from "../tiptap/extensions";
import { SCROLL_CONTAINER_ATTR } from "../tiptap/typewriterScroll";
import { EditorToolbar } from "./EditorToolbar";
import { SelectionBubble } from "./SelectionBubble";

type LoadState =
  | { status: "loading" }
  | { status: "ready"; documents: DocumentContent[] }
  | { status: "error"; error: AppErrorPayload };

export interface ScriveningsEditorProps {
  pane: PaneId;
  /** Documentos al montar; los que se añadan al dividir los gestiona el propio editor. */
  nodeIds: string[];
  showToolbar?: boolean;
}

/**
 * Scrivenings: los documentos de un grupo como un manuscrito continuo en un
 * único TipTap. Cada fragmento sigue siendo su propio `.md`: tiene su propio
 * autoguardado y solo se reescribe el archivo de los fragmentos editados.
 */
export function ScriveningsEditor({ pane, nodeIds, showToolbar = true }: ScriveningsEditorProps) {
  const { api, registry } = useEditorServices();
  const [ids] = useState(nodeIds);
  const [load, setLoad] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setLoad({ status: "loading" });
    // Lo que otro editor tenga pendiente de estos documentos se guarda antes de leerlos.
    Promise.all(ids.map((id) => registry.flushNode(id).then(() => api.getDocument(id)))).then(
      (documents) => !cancelled && setLoad({ status: "ready", documents }),
      (error: unknown) => !cancelled && setLoad({ status: "error", error: toAppError(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [api, registry, ids]);

  if (load.status === "loading") {
    return <p className="p-8 text-sm text-ink-muted">Abriendo {ids.length} documentos…</p>;
  }
  if (load.status === "error") {
    return (
      <p role="alert" className="p-8 text-sm text-danger-ink">
        No se pudieron abrir los documentos: {load.error.message}
      </p>
    );
  }
  return <LoadedScrivenings pane={pane} documents={load.documents} showToolbar={showToolbar} />;
}

/** Cabeceras de segmento: título y palabras salen del binder, no del documento. */
function binderMeta(binder: BinderStore): SegmentMetaSource {
  return {
    get(nodeId) {
      const s = binder.getState();
      const node = s.index.nodes[nodeId];
      if (!node) return undefined;
      return { title: node.title, wordCount: s.snapshot?.wordCounts[nodeId] ?? null };
    },
    subscribe(listener) {
      return binder.subscribe((s, prev) => {
        if (s.index !== prev.index || s.snapshot !== prev.snapshot) listener();
      });
    },
  };
}

function LoadedScrivenings({
  pane,
  documents,
  showToolbar,
}: {
  pane: PaneId;
  documents: DocumentContent[];
  showToolbar: boolean;
}) {
  const { api, registry, ledger } = useEditorServices();
  const ui = useEditorStoreApi();
  const binder = useBinderStoreApi();
  const stats = useStatsStoreApi();
  const [splitError, setSplitError] = useState<string | null>(null);

  // Un autoguardado por documento. Viven fuera de React, como en <RichEditor>.
  const [savers] = useState(() => new Map<string, DocumentAutosaver>());
  const editorRef = useRef<Editor | null>(null);
  const splitRef = useRef<(pos: number) => void>(() => {});

  const saverFor = (nodeId: string, baseline: string, wordCount: number | null) => {
    const existing = savers.get(nodeId);
    if (existing) return existing;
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
      baseline,
      wordCount,
    );
    savers.set(nodeId, created);
    registry.add(created);
    created.attach(() => markdownOf(nodeId) ?? baseline);
    ui.getState().setSaveState(nodeId, created.saveState);
    return created;
  };

  /** Markdown actual de un documento del grupo; `undefined` si ya no está. */
  const markdownOf = (nodeId: string): string | undefined => {
    const editor = editorRef.current;
    if (!editor || editor.isDestroyed) return undefined;
    const segment = segmentsOf(editor.state.doc).find((s) => s.nodeId === nodeId);
    return segment && segmentMarkdown((json) => editor.markdown!.serialize(json), segment.node);
  };

  const [meta] = useState(() => binderMeta(binder));
  const editor = useEditor(
    {
      extensions: createExtensions({
        typewriter: () => {
          const s = ui.getState();
          return s.focusMode && s.typewriter;
        },
        scrivenings: {
          documents: documents.map(({ nodeId, body }) => ({ nodeId, body })),
          meta,
          onSplitRequest: (pos) => splitRef.current(pos),
        },
        tracking: { ledger, nodeId: null },
      }),
      shouldRerenderOnTransaction: false,
      editorProps: { attributes: { class: "rich-text scrivenings", spellcheck: "true", lang: "es" } },
      // Solo se marcan «sucios» los documentos que tocó la transacción.
      onUpdate: ({ transaction, appendedTransactions }) => {
        for (const nodeId of touchedByUpdate(transaction, appendedTransactions)) savers.get(nodeId)?.markDirty();
      },
      // El documento actual del panel (inspector, instantáneas) sigue al cursor.
      onSelectionUpdate: ({ editor: e }) => {
        const segment = segmentAt(e.state.doc, e.state.selection.head);
        if (segment) ui.getState().setCurrent(pane, segment.nodeId);
      },
      onBlur: () => {
        for (const saver of savers.values()) void saver.flush();
      },
    },
    [],
  );
  editorRef.current = editor;

  useEffect(() => {
    // Líneas base con la serialización de TipTap: abrir sin tocar no reescribe nada.
    for (const doc of documents) {
      saverFor(doc.nodeId, markdownOf(doc.nodeId) ?? doc.body, doc.wordCount);
    }
    return () => {
      for (const saver of savers.values()) void saver.detach();
      savers.clear();
    };
    // Una vez por montaje: el editor y la lista inicial no cambian.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentario anterior
  }, [editor]);

  // Ctrl+K: lo que sigue al cursor pasa a un documento nuevo del binder.
  splitRef.current = (pos) => {
    void splitAt(pos);
  };
  const splitting = useRef(false);
  async function splitAt(pos: number) {
    if (splitting.current || editor.isDestroyed) return;
    const segment = segmentAt(editor.state.doc, pos);
    const { index } = binder.getState();
    const node = segment && index.nodes[segment.nodeId];
    if (!segment || !node) return;

    // Orden de lectura: si el documento tiene hijos, su continuación es el
    // primer hijo; si no, el hermano siguiente.
    const hasChildren = childrenOf(index, node.id).length > 0;
    const parentId = hasChildren ? node.id : node.parentId;
    const position = hasChildren ? 0 : childrenOf(index, node.parentId).indexOf(node.id) + 1;
    const kind = node.kind === "chapter" && hasChildren ? "scene" : node.kind;

    splitting.current = true;
    setSplitError(null);
    // Sin edición mientras se crea el nodo: `pos` sigue siendo válida al volver.
    editor.setEditable(false, false);
    try {
      const newId = await binder.getState().insertNode(parentId, kind, `${node.title} (cont.)`, position);
      if (editor.isDestroyed) return;
      if (!newId) {
        setSplitError(binder.getState().error?.message ?? "No se pudo crear el documento nuevo.");
        return;
      }
      // El archivo nuevo está vacío; su autoguardado escribirá el texto movido.
      saverFor(newId, "", 0);
      editor.setEditable(true, false);
      const tr = splitSegmentTr(editor.state, pos, newId);
      if (tr) {
        editor.view.dispatch(tr);
        // El texto que pasa a la escena nueva se movió, no se escribió ni se borró.
        const moved = segmentsOf(editor.state.doc).find((s) => s.nodeId === newId);
        const words = moved ? countWords(moved.node.textBetween(0, moved.node.content.size, " ", " ")) : 0;
        if (words > 0) {
          ledger.add(segment.nodeId, { removed: words });
          ledger.add(newId, { movedIn: words });
        }
      }
      ui.getState().insertIntoGroup(pane, segment.nodeId, newId);
      ui.getState().setCurrent(pane, newId);
      editor.commands.focus();
    } finally {
      splitting.current = false;
      if (!editor.isDestroyed && !editor.isEditable) editor.setEditable(true, false);
    }
  }

  // «Mostrar» un documento del grupo (desde el binder o al abrir): cursor al principio y a la vista.
  useEffect(() => {
    const reveal = (nodeId: string) => {
      if (editor.isDestroyed) return;
      const segment = segmentsOf(editor.state.doc).find((s) => s.nodeId === nodeId);
      if (!segment) return;
      editor.commands.setTextSelection(segment.from + 2);
      const dom = editor.view.nodeDOM(segment.from) as HTMLElement | null;
      dom?.scrollIntoView?.({ block: "start" });
    };
    const initial = ui.getState().panes[pane];
    if (initial && initial !== documents[0]?.nodeId) reveal(initial);
    return ui.subscribe((s, prev) => {
      if (s.reveal && s.reveal !== prev.reveal && s.reveal.pane === pane) {
        reveal(s.reveal.nodeId);
        editor.commands.focus();
      }
    });
  }, [ui, editor, pane, documents]);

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
      {splitError && (
        <p role="alert" className="shrink-0 border-b border-line px-3 py-1 text-xs text-danger-ink">
          No se pudo dividir la escena: {splitError}
        </p>
      )}
      <div {...{ [SCROLL_CONTAINER_ATTR]: "" }} className="editor-scroll editor-surface min-h-0 flex-1 overflow-y-auto">
        <div className="editor-column mx-auto w-full px-12 py-10">
          <EditorContent editor={editor} />
          <SelectionBubble editor={editor} />
        </div>
      </div>
    </div>
  );
}
