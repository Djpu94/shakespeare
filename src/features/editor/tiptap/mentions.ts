/**
 * Menciones de fichas: `[texto](sk:id)`. El texto es de quien escribe («el
 * farero») y el enlace solo dice a qué ficha apunta; al compilar desaparece
 * (`domain/mentions.rs`).
 */
import { Extension, Mark, mergeAttributes, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const MENTION = "mention";

// Corchetes escapados o de un nivel, como los que entiende el backend.
const LABEL = String.raw`(?:\\.|\[(?:\\.|[^\[\]\\])*\]|[^\[\]\\])+?`;
const LINK = new RegExp(String.raw`^\[(${LABEL})\]\(sk:([A-Za-z0-9_-]+)\)`);
const LINK_START = new RegExp(String.raw`\[${LABEL}\]\(sk:`);

export const Mention = Mark.create({
  name: MENTION,
  // Escribir justo detrás no alarga la mención.
  inclusive: false,
  excludes: "mention link",
  addAttributes: () => ({
    id: {
      default: "",
      parseHTML: (el: HTMLElement) => el.getAttribute("data-mention") ?? "",
      renderHTML: (attrs: Record<string, unknown>) => ({ "data-mention": attrs.id }),
    },
  }),
  parseHTML: () => [{ tag: "span[data-mention]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "mention" }), 0],
  parseMarkdown: (token, helpers) =>
    helpers.applyMark(MENTION, helpers.parseInline(token.tokens ?? []), { id: token.target as string }),
  renderMarkdown: (node, helpers) => `[${helpers.renderChildren(node)}](sk:${String(node.attrs?.id ?? "")})`,
  markdownTokenizer: {
    name: MENTION,
    level: "inline",
    start: (src: string) => (src.includes("](sk:") ? src.search(LINK_START) : -1),
    tokenize(src, _tokens, lexer) {
      const match = LINK.exec(src);
      return match
        ? { type: MENTION, raw: match[0], text: match[1]!, target: match[2]!, tokens: lexer.inlineTokens(match[1]!) }
        : undefined;
    },
  },
});

/** Lo que se está escribiendo tras `@` o `#`. */
export interface Suggestion {
  /** Posición del signo. */
  from: number;
  to: number;
  trigger: "@" | "#";
  query: string;
}

interface MentionState {
  suggestion: Suggestion | null;
  /** Dónde se cerró el selector: no vuelve a abrirse ahí. */
  dismissed: number | null;
  off: DecorationSet;
}

type MentionMeta = { dismiss: true } | { alive: ReadonlySet<string> };

const mentionKey = new PluginKey<MentionState>("mentions");
const MAX_QUERY = 60;
const TRIGGER = /(?:^|[^\p{L}\p{N}_@#/&.])([@#])([^@#\ufffc\n]*)$/u;

function readSuggestion(state: EditorState): Suggestion | null {
  const { $from, empty } = state.selection;
  const parent = $from.parent;
  if (!empty || !parent.isTextblock || parent.type.spec.code) return null;
  if ($from.marks().some((m) => m.type.name === "code" || m.type.name === MENTION)) return null;
  const start = Math.max(0, $from.parentOffset - MAX_QUERY);
  const match = TRIGGER.exec(parent.textBetween(start, $from.parentOffset, undefined, "\ufffc"));
  if (!match) return null;
  const trigger = match[1] as Suggestion["trigger"];
  const query = match[2]!;
  // «# » a principio de línea es un título, y «#3» un número.
  if (/^\s/.test(query) || (trigger === "#" && !/^\p{L}/u.test(query))) return null;
  return { from: $from.pos - query.length - 1, to: $from.pos, trigger, query };
}

/** Selector abierto; solo se abre al escribir, no al pasar el cursor por encima. */
export const suggestionOf = (state: EditorState): Suggestion | null => mentionKey.getState(state)?.suggestion ?? null;

const setMeta = (editor: Editor, meta: MentionMeta) => {
  if (!editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(mentionKey, meta).setMeta("addToHistory", false));
};
export const dismissSuggestion = (editor: Editor) => setMeta(editor, { dismiss: true });
/** Fichas que existen: las menciones a las demás se ven como texto normal. */
export const setAliveSheets = (editor: Editor, alive: ReadonlySet<string>) => setMeta(editor, { alive });

function offDecorations(doc: PMNode, alive: ReadonlySet<string>): DecorationSet {
  const out: Decoration[] = [];
  doc.descendants((node, pos) => {
    const mark = node.isText && node.marks.find((m) => m.type.name === MENTION);
    if (mark && !alive.has(mark.attrs.id as string)) {
      out.push(Decoration.inline(pos, pos + node.nodeSize, { class: "mention-off" }));
    }
  });
  return DecorationSet.create(doc, out);
}

export const Mentions = Extension.create({
  name: "mentions",
  addProseMirrorPlugins() {
    return [
      new Plugin<MentionState>({
        key: mentionKey,
        state: {
          init: () => ({ suggestion: null, dismissed: null, off: DecorationSet.empty }),
          apply(tr, prev, _old, state) {
            const meta = tr.getMeta(mentionKey) as MentionMeta | undefined;
            const off = meta && "alive" in meta ? offDecorations(tr.doc, meta.alive) : prev.off.map(tr.mapping, tr.doc);
            const moved = (pos: number | null | undefined) => (pos == null ? null : tr.mapping.map(pos, -1));
            const found = readSuggestion(state);
            let dismissed = moved(prev.dismissed);
            if (meta && "dismiss" in meta) dismissed = found?.from ?? null;
            if (found?.from !== dismissed) dismissed = null;
            const open = found && dismissed === null && (tr.docChanged || moved(prev.suggestion?.from) === found.from);
            return { suggestion: open ? found : null, dismissed, off };
          },
        },
        props: { decorations: (state) => mentionKey.getState(state)?.off },
      }),
    ];
  },
});

/** Sustituye el tramo por `text` enlazado a la ficha. */
export function insertMention(editor: Editor, range: { from: number; to: number }, text: string, id: string) {
  const { state } = editor;
  const marks = state.doc.resolve(range.to).marks().filter((m) => m.type.name !== "link");
  const mention = state.schema.marks[MENTION]!.create({ id });
  editor.view.dispatch(
    state.tr.replaceWith(range.from, range.to, state.schema.text(text, mention.addToSet(marks))).scrollIntoView(),
  );
}

/** Enlaza un tramo sin cambiar su texto. */
export function linkRange(editor: Editor, range: { from: number; to: number }, id: string) {
  editor.view.dispatch(editor.state.tr.addMark(range.from, range.to, editor.state.schema.marks[MENTION]!.create({ id })));
}

/** Sigue un tramo mientras el documento cambia; la función devuelta da dónde está ahora. */
export function followRange(editor: Editor, range: { from: number; to: number }) {
  let { from, to } = range;
  const onTransaction = ({ transaction, appendedTransactions }: { transaction: EditorState["tr"]; appendedTransactions?: EditorState["tr"][] }) => {
    for (const tr of [transaction, ...(appendedTransactions ?? [])]) {
      from = tr.mapping.map(from, 1);
      to = tr.mapping.map(to, -1);
    }
  };
  editor.on("transaction", onTransaction);
  return () => {
    editor.off("transaction", onTransaction);
    return !editor.isDestroyed && from < to ? { from, to } : null;
  };
}

/** Texto seleccionado que puede ser un nombre: dentro de un párrafo, corto y sin enlazar. */
export function selectedName(state: EditorState): { from: number; to: number; text: string } | null {
  const { $from, $to, from, to } = state.selection;
  if (from === to || !$from.sameParent($to) || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const raw = state.doc.textBetween(from, to, undefined, "\ufffc");
  const text = raw.trim();
  if (!text || text.length > MAX_QUERY || /[\ufffc\n]/.test(text) || !/\p{L}/u.test(text)) return null;
  const { mention, code } = state.schema.marks;
  if (state.doc.rangeHasMark(from, to, mention!) || (code && state.doc.rangeHasMark(from, to, code))) return null;
  const start = from + raw.indexOf(text);
  return { from: start, to: start + text.length, text };
}

const UNLINKABLE = new Set([MENTION, "deletion", "link", "code"]);

/** Enlaza cada aparición (palabra completa) de `texts` aún sin enlazar en un documento. Devuelve cuántas. */
export function linkOccurrences(editor: Editor, texts: readonly string[], id: string, nodeId?: string): number {
  if (texts.length === 0) return 0;
  const { state } = editor;
  const names = [...texts]
    .sort((a, b) => b.length - a.length)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"));
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.join("|")})(?![\\p{L}\\p{N}])`, "gu");
  const mark = state.schema.marks[MENTION]!.create({ id });
  const { tr } = state;
  let count = 0;
  const visit = (node: PMNode, pos: number) => {
    // En Scrivenings, solo el segmento de ese documento.
    if (nodeId !== undefined && typeof node.attrs.nodeId === "string" && node.attrs.nodeId !== nodeId) return false;
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    let text = "";
    node.forEach((child) => {
      const free = child.isText && !child.marks.some((m) => UNLINKABLE.has(m.type.name));
      text += free ? child.text! : "\ufffc".repeat(child.nodeSize);
    });
    for (const match of text.matchAll(pattern)) {
      const from = pos + 1 + match.index;
      tr.addMark(from, from + match[0].length, mark);
      count += 1;
    }
    return false;
  };
  state.doc.descendants(visit);
  if (count > 0) editor.view.dispatch(tr);
  return count;
}
