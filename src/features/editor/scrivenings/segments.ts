import { combineTransactionSteps, Extension, Node, type JSONContent } from "@tiptap/core";
import { Fragment, Slice, type Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, Selection, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import type { Transform } from "@tiptap/pm/transform";
import type { EditorView, NodeView } from "@tiptap/pm/view";
import { formatNumber } from "../../stats/statsModel";

/**
 * Scrivenings: varios documentos del binder en un único ProseMirror.
 *
 *   doc
 *   ├─ scrivSegment {nodeId: "e1"}   ← un .md del binder
 *   │   ├─ heading
 *   │   └─ paragraph …
 *   └─ scrivSegment {nodeId: "e2"}
 *       └─ paragraph …
 *
 * Invariante: la lista de segmentos (sus `nodeId`, en orden) solo cambia con
 * transacciones marcadas con `STRUCTURE_META` (cargar y dividir una escena).
 * Cualquier otra que fusione, borre o cree segmentos se rechaza. Así cada
 * bloque pertenece siempre a un único documento y se guarda en su archivo.
 */

export const SEGMENT = "scrivSegment";
/** Meta que autoriza cambiar la lista de segmentos. */
export const STRUCTURE_META = "scriveningsStructure";

export interface SegmentInfo {
  nodeId: string;
  index: number;
  /** Posición antes del nodo segmento. */
  from: number;
  /** Posición después del nodo segmento. */
  to: number;
  node: PMNode;
}

export function segmentsOf(doc: PMNode): SegmentInfo[] {
  const out: SegmentInfo[] = [];
  doc.forEach((node, offset, index) => {
    out.push({ nodeId: node.attrs.nodeId as string, index, from: offset, to: offset + node.nodeSize, node });
  });
  return out;
}

/** Segmento cuyo contenido contiene `pos`; `null` si `pos` está entre dos segmentos. */
export function segmentAt(doc: PMNode, pos: number): SegmentInfo | null {
  const $pos = doc.resolve(pos);
  if ($pos.depth < 1) return null;
  const node = $pos.node(1);
  const from = $pos.before(1);
  return { nodeId: node.attrs.nodeId as string, index: $pos.index(0), from, to: from + node.nodeSize, node };
}

/** La selección abarca más de un segmento (o el hueco entre ellos). */
export function crossesSegments(state: EditorState): boolean {
  const { from, to } = state.selection;
  const a = segmentAt(state.doc, from);
  const b = segmentAt(state.doc, to);
  return !a || !b || a.index !== b.index;
}

function sameStructure(a: PMNode, b: PMNode): boolean {
  if (a.childCount !== b.childCount) return false;
  for (let i = 0; i < a.childCount; i++) {
    const x = a.child(i);
    const y = b.child(i);
    if (x.type !== y.type || x.attrs.nodeId !== y.attrs.nodeId) return false;
  }
  return true;
}

/**
 * Documentos cuyo contenido ha cambiado en `transform` (posiblemente de más,
 * nunca de menos: guardar un documento sin cambios no escribe nada).
 */
export function touchedSegmentIds(transform: Transform): Set<string> {
  const ids = new Set<string>();
  const doc = transform.doc;
  const last = doc.childCount - 1;
  if (last < 0) return ids;
  const indexAt = (pos: number, side: -1 | 1) => {
    const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
    if ($pos.depth >= 1) return $pos.index(0);
    // Entre dos segmentos: cuenta el del lado indicado.
    return Math.max(0, Math.min(last, side < 0 ? $pos.index(0) - 1 : $pos.index(0)));
  };

  transform.steps.forEach((step, i) => {
    const map = step.getMap();
    const ranges: [number, number][] = [];
    map.forEach((_oldFrom, _oldTo, from, to) => ranges.push([from, to]));
    // Pasos de marcas y atributos: no desplazan posiciones, su mapa está vacío.
    const s = step as unknown as { from?: unknown; to?: unknown; pos?: unknown };
    if (typeof s.from === "number" && typeof s.to === "number") ranges.push([map.map(s.from, -1), map.map(s.to, 1)]);
    else if (typeof s.pos === "number") ranges.push([map.map(s.pos, -1), map.map(s.pos, 1) + 1]);

    const rest = transform.mapping.slice(i + 1);
    for (const [from, to] of ranges) {
      const a = indexAt(rest.map(from, -1), -1);
      const b = indexAt(rest.map(to, 1), 1);
      for (let k = Math.min(a, b); k <= Math.max(a, b); k++) ids.add(doc.child(k).attrs.nodeId as string);
    }
  });
  return ids;
}

/**
 * Borra `from..to` sin cruzar límites: en cada segmento afectado se borra su
 * parte; un segmento cubierto por completo queda con un párrafo vacío (el
 * documento sigue existiendo, vacío). Devuelve la posición del cursor.
 */
export function deleteAcrossSegments(tr: Transaction, from: number, to: number): number {
  const paragraph = tr.doc.type.schema.nodes.paragraph!;
  const parts = segmentsOf(tr.doc)
    .map((seg) => {
      const start = seg.from + 1;
      const end = seg.to - 1;
      return { start, end, a: Math.max(from, start), b: Math.min(to, end) };
    })
    .filter((p) => p.a < p.b || (p.a === p.b && from <= p.start && to >= p.end));
  if (parts.length === 0) return from;

  for (const p of [...parts].reverse()) {
    if (p.a <= p.start && p.b >= p.end) tr.replaceWith(p.start, p.end, paragraph.create());
    else tr.delete(p.a, p.b);
  }
  return parts[0]!.a;
}

/** Sustituye la selección por `insert` (texto o slice) respetando los límites. */
function replaceAcross(state: EditorState, insert: (tr: Transaction, at: number) => void): Transaction {
  const tr = state.tr;
  const at = deleteAcrossSegments(tr, state.selection.from, state.selection.to);
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size))));
  insert(tr, tr.selection.from);
  return tr.scrollIntoView();
}

/**
 * Pegar dentro de un segmento nunca debe crear segmentos: se desenvuelven los
 * que traiga el portapapeles (texto copiado de este mismo editor).
 */
export function unwrapSegments(slice: Slice): Slice {
  let has = false;
  slice.content.forEach((node) => {
    if (node.type.name === SEGMENT) has = true;
  });
  if (!has) return slice;
  const blocks: PMNode[] = [];
  slice.content.forEach((node) => {
    if (node.type.name === SEGMENT) node.content.forEach((child) => blocks.push(child));
    else blocks.push(node);
  });
  return new Slice(Fragment.from(blocks), Math.max(0, slice.openStart - 1), Math.max(0, slice.openEnd - 1));
}

/**
 * Parte el segmento que contiene `pos` en dos: el segundo pasa a ser el
 * documento `newNodeId`. Dentro de un bloque de primer nivel se corta en el
 * cursor; dentro de una lista o cita, tras el bloque completo.
 *
 * No entra en el historial: crear la escena en el binder tampoco se deshace.
 */
export function splitSegmentTr(state: EditorState, pos: number, newNodeId: string): Transaction | null {
  const segment = segmentAt(state.doc, pos);
  if (!segment) return null;
  const type = state.schema.nodes[SEGMENT]!;
  const tr = state.tr.setMeta(STRUCTURE_META, true).setMeta("addToHistory", false);
  const $pos = state.doc.resolve(pos);
  let cursor: number;

  if ($pos.depth === 2 && $pos.parent.isTextblock) {
    tr.split(pos, 2, [{ type, attrs: { nodeId: newNodeId } }]);
    cursor = tr.mapping.map(pos, 1);
  } else {
    const after = $pos.depth >= 2 ? $pos.after(2) : pos;
    const segmentEnd = segment.to - 1;
    if (after >= segmentEnd) {
      const paragraph = state.schema.nodes.paragraph!.create();
      tr.insert(segment.to, type.create({ nodeId: newNodeId }, paragraph));
      cursor = segment.to + 2;
    } else {
      tr.split(after, 1, [{ type, attrs: { nodeId: newNodeId } }]);
      cursor = tr.mapping.map(after, 1) + 1;
    }
  }
  return tr.setSelection(TextSelection.near(tr.doc.resolve(cursor))).scrollIntoView();
}

/** Documento JSON compuesto a partir del JSON (ya parseado del Markdown) de cada documento. */
export function compositeContent(parts: { nodeId: string; content: JSONContent[] | undefined }[]): JSONContent {
  return {
    type: "doc",
    content: parts.map(({ nodeId, content }) => ({
      type: SEGMENT,
      attrs: { nodeId },
      content: content && content.length > 0 ? content : [{ type: "paragraph" }],
    })),
  };
}

// ------------------------------------------------------------- Extensiones

/** Datos de la cabecera de cada segmento; viven fuera del documento (binder). */
export interface SegmentMetaSource {
  get(nodeId: string): { title: string; wordCount: number | null } | undefined;
  /** Avisa cuando cambian títulos o recuentos; devuelve la baja. */
  subscribe(listener: () => void): () => void;
}

export interface ScriveningsOptions {
  meta: SegmentMetaSource | null;
  /** Ctrl+K: dividir la escena en el cursor (crea el documento en el binder). */
  onSplitRequest: ((pos: number) => void) | null;
}

export interface ScriveningsDocumentInput {
  nodeId: string;
  /** Markdown sin frontmatter, tal como está en disco. */
  body: string;
}

/**
 * Compone el contenido inicial a partir del Markdown de cada documento. Corre
 * en `onBeforeCreate` después de la extensión Markdown (menor prioridad), que
 * es quien crea el parser: así no hay una transacción de carga en el historial.
 */
export const ScriveningsContent = Extension.create<{ documents: ScriveningsDocumentInput[] }>({
  name: "scriveningsContent",
  priority: 10,

  addOptions() {
    return { documents: [] };
  },

  onBeforeCreate() {
    const markdown = this.editor.markdown;
    if (!markdown) throw new Error("Scrivenings necesita la extensión Markdown");
    this.editor.options.content = compositeContent(
      this.options.documents.map(({ nodeId, body }) => ({
        nodeId,
        content: body.trim() === "" ? [] : markdown.parse(body).content,
      })),
    );
  },
});

/** Igual que el `Document` de StarterKit (incluido su Markdown), pero hecho de segmentos. */
export const ScriveningsDocument = Node.create({
  name: "doc",
  topNode: true,
  content: `${SEGMENT}+`,
  renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : ""),
});

/** Formato de número compartido por cabeceras y paneles. */
export const formatWords = (n: number) => `${formatNumber(n)} ${n === 1 ? "palabra" : "palabras"}`;

export const ScriveningsSegment = Node.create<ScriveningsOptions>({
  name: SEGMENT,
  content: "block+",
  // Los bordes del segmento son un límite que Retroceso, Supr, unir o
  // levantar bloques no cruzan.
  isolating: true,
  defining: true,
  selectable: false,
  draggable: false,
  // `getMarkdown()` del conjunto (p. ej. para exportar): los documentos seguidos.
  renderMarkdown: (node, h) => (node.content ? h.renderChildren(node.content, "\n\n") : ""),

  addOptions() {
    return { meta: null, onSplitRequest: null };
  },

  addAttributes() {
    return {
      nodeId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-node-id"),
        renderHTML: (attrs) => ({ "data-node-id": attrs.nodeId as string }),
      },
    };
  },

  parseHTML() {
    return [{ tag: "section[data-scrivenings-segment]" }];
  },

  // Solo contenido: es lo que va al portapapeles. La cabecera es de la vista.
  renderHTML({ HTMLAttributes }) {
    return ["section", { ...HTMLAttributes, "data-scrivenings-segment": "" }, 0];
  },

  addNodeView() {
    const meta = this.options.meta;
    return ({ node, view, getPos }) => createSegmentView(node, view, getPos, meta);
  },
});

/**
 * Vista DOM (sin React) de un segmento: cabecera no editable con el título y
 * las palabras del documento, y el contenido editable debajo.
 */
function createSegmentView(
  initial: PMNode,
  view: EditorView,
  getPos: () => number | undefined,
  meta: SegmentMetaSource | null,
): NodeView {
  let node = initial;
  const dom = document.createElement("section");
  dom.className = "scriv-segment";
  dom.setAttribute("data-scrivenings-segment", "");

  const header = document.createElement("div");
  header.className = "scriv-segment-header";
  header.contentEditable = "false";
  const title = document.createElement("span");
  title.className = "scriv-segment-title";
  const words = document.createElement("span");
  words.className = "scriv-segment-words";
  header.append(title, words);

  // Clic en la cabecera: cursor al principio de ese documento.
  header.addEventListener("mousedown", (event) => {
    event.preventDefault();
    const pos = getPos();
    if (pos === undefined) return;
    const tr = view.state.tr.setSelection(Selection.near(view.state.doc.resolve(pos + 1)));
    view.dispatch(tr.scrollIntoView());
    view.focus();
  });

  const contentDOM = document.createElement("div");
  contentDOM.className = "scriv-segment-content";
  dom.append(header, contentDOM);

  // Se llama en cada cambio del binder: solo toca el DOM si algo cambió.
  const setText = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const render = () => {
    const nodeId = node.attrs.nodeId as string;
    const info = meta?.get(nodeId);
    const name = info?.title ?? "Sin título";
    if (dom.getAttribute("data-node-id") !== nodeId) dom.setAttribute("data-node-id", nodeId);
    if (dom.getAttribute("aria-label") !== name) dom.setAttribute("aria-label", name);
    setText(title, name);
    setText(words, info?.wordCount != null ? formatWords(info.wordCount) : "");
  };
  render();
  const unsubscribe = meta?.subscribe(render);

  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== node.type) return false;
      const changed = next.attrs.nodeId !== node.attrs.nodeId;
      node = next;
      if (changed) render();
      return true;
    },
    // La cabecera no es contenido: sus cambios no son ediciones.
    ignoreMutation: (mutation) => header.contains(mutation.target as globalThis.Node),
    stopEvent: (event) => header.contains(event.target as globalThis.Node),
    destroy: () => unsubscribe?.(),
  };
}

const boundaryKey = new PluginKey("scriveningsBoundaries");

function moveToSegment(view: EditorView, index: number, edge: "start" | "end"): boolean {
  const segments = segmentsOf(view.state.doc);
  const target = segments[index];
  if (!target) return false;
  const pos = edge === "start" ? target.from + 1 : target.to - 1;
  const selection = Selection.near(view.state.doc.resolve(pos), edge === "start" ? 1 : -1);
  view.dispatch(view.state.tr.setSelection(selection).scrollIntoView());
  return true;
}

/** ¿El cursor está en el primer/último bloque de texto de su segmento? */
function atSegmentEdge(state: EditorState, dir: -1 | 1): SegmentInfo | null {
  const { $head } = state.selection;
  const segment = segmentAt(state.doc, $head.pos);
  if (!segment || !$head.parent.isTextblock) return null;
  const boundary = dir > 0 ? $head.after() : $head.before();
  const next = Selection.findFrom(state.doc.resolve(boundary), dir, true);
  if (next && next.from > segment.from && next.to < segment.to) return null;
  return segment;
}

/**
 * Comportamiento en los límites entre documentos:
 * - rechaza transacciones que fusionen, borren o creen segmentos;
 * - borrar, escribir o pegar sobre una selección que cruza límites borra la
 *   parte de cada documento por separado (ninguno desaparece);
 * - las flechas saltan de un documento al siguiente sin pasar por la cabecera;
 * - Ctrl+K divide la escena en el cursor.
 */
export const ScriveningsBoundaries = Extension.create<Pick<ScriveningsOptions, "onSplitRequest">>({
  name: "scriveningsBoundaries",
  // Antes que los atajos de StarterKit: Retroceso/Supr/Intro con una
  // selección que cruza límites se resuelven aquí.
  priority: 1000,

  addOptions() {
    return { onSplitRequest: null };
  },

  addKeyboardShortcuts() {
    return {
      "Mod-k": () => {
        const request = this.options.onSplitRequest;
        if (!request) return false;
        request(this.editor.state.selection.from);
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: boundaryKey,

        filterTransaction(tr, state) {
          if (!tr.docChanged || tr.getMeta(STRUCTURE_META) || sameStructure(state.doc, tr.doc)) return true;
          return false;
        },

        props: {
          transformPasted: (slice) => unwrapSegments(slice),

          handleKeyDown(view, event) {
            const { state } = view;
            const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
            const key = event.key;

            if (crossesSegments(state) && !state.selection.empty) {
              if (key === "Backspace" || key === "Delete") {
                view.dispatch(replaceAcross(state, () => {}));
                return true;
              }
              if (key === "Enter") {
                // Se borra la selección y el Intro normal parte el bloque.
                view.dispatch(replaceAcross(state, () => {}));
                return false;
              }
            }

            if (!plain || event.shiftKey || !state.selection.empty) return false;
            if (key === "ArrowDown" || key === "ArrowRight") {
              const edge = (key === "ArrowDown" ? view.endOfTextblock("down") : view.endOfTextblock("right"))
                ? atSegmentEdge(state, 1)
                : null;
              return edge ? moveToSegment(view, edge.index + 1, "start") : false;
            }
            if (key === "ArrowUp" || key === "ArrowLeft") {
              const edge = (key === "ArrowUp" ? view.endOfTextblock("up") : view.endOfTextblock("left"))
                ? atSegmentEdge(state, -1)
                : null;
              return edge ? moveToSegment(view, edge.index - 1, "end") : false;
            }
            return false;
          },

          handleTextInput(view, _from, _to, text) {
            if (!crossesSegments(view.state)) return false;
            view.dispatch(replaceAcross(view.state, (tr, at) => tr.insertText(text, at)));
            return true;
          },

          handlePaste(view, _event, slice) {
            if (!crossesSegments(view.state)) return false;
            view.dispatch(replaceAcross(view.state, (tr) => tr.replaceSelection(slice)));
            return true;
          },

          handleDOMEvents: {
            // Cortar copia al portapapeles y luego borra con un `deleteSelection`
            // que el filtro rechazaría: se sustituye por el borrado por partes.
            cut(view) {
              if (!crossesSegments(view.state) || view.state.selection.empty) return false;
              queueMicrotask(() => {
                if (!view.isDestroyed && crossesSegments(view.state)) view.dispatch(replaceAcross(view.state, () => {}));
              });
              return false;
            },
          },
        },
      }),
    ];
  },
});

/** Combina una transacción y las añadidas por plugins para saber qué documentos tocaron. */
export function touchedByUpdate(transaction: Transaction, appended: readonly Transaction[]): Set<string> {
  if (appended.length === 0) return touchedSegmentIds(transaction);
  return touchedSegmentIds(combineTransactionSteps(transaction.before, [transaction, ...appended]));
}

/** Markdown de un segmento, idéntico al que produciría su documento abierto solo. */
export function segmentMarkdown(
  serialize: (json: JSONContent) => string,
  segment: PMNode,
): string {
  return serialize({ type: "doc", content: (segment.content.toJSON() ?? []) as JSONContent[] });
}
