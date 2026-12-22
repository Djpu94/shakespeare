/**
 * Control de cambios. Con el modo activo, lo que se escribe queda marcado como
 * añadido (`<ins>`) y lo que se borra sigue en el texto marcado como borrado
 * (`<del>`), hasta que se acepta o se rechaza.
 *
 * - Un salto de párrafo añadido o borrado se marca con un «¶» al final del
 *   párrafo: al aceptar un salto borrado (o rechazar uno añadido) se unen.
 * - Borrar algo que uno mismo añadió lo quita sin dejar rastro.
 * - No se registran, y se aplican tal cual: el formato y la estructura (títulos,
 *   listas, separadores), los saltos de línea, los comentarios y el código.
 *
 * El backend da por aceptados los cambios al contar y compilar
 * (`domain/annotations.rs`).
 */
import { Extension, Mark, mergeAttributes, type Command, type Editor, type JSONContent } from "@tiptap/core";
import { ChangeSet, type TokenEncoder } from "@tiptap/pm/changeset";
import { Fragment, Slice, type Mark as PMMark, type Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { ReplaceStep, type StepMap } from "@tiptap/pm/transform";

import { SEGMENT, STRUCTURE_META } from "../scrivenings/segments";

export type ChangeKind = "insertion" | "deletion";

const PILCROW = "¶";
const TAGS = { insertion: "ins", deletion: "del" } as const;
const key = new PluginKey("trackChanges");

// ------------------------------------------------------------- Marcado

function changeMark(name: ChangeKind) {
  const tag = TAGS[name];
  const pattern = new RegExp(`^<${tag}>([\\s\\S]*?)</${tag}>`);
  return Mark.create({
    name,
    inclusive: false,
    excludes: "insertion deletion",
    // Antes que el tachado, que también reconoce `<del>`.
    priority: 1100,
    parseHTML: () => [{ tag: `${tag}[data-change]` }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes, { "data-change": name }), 0],
    parseMarkdown: (token, helpers) => helpers.applyMark(name, helpers.parseInline(token.tokens ?? [])),
    markdownTokenizer: {
      name,
      level: "inline",
      start: (src: string) => src.indexOf(`<${tag}>`),
      tokenize(src, _tokens, lexer) {
        const match = pattern.exec(src);
        return match ? { type: name, raw: match[0], text: match[1]!, tokens: lexer.inlineTokens(match[1]!) } : undefined;
      },
    },
  });
}

export const Insertion = changeMark("insertion");
export const Deletion = changeMark("deletion");

const RUN = "changeRun";
const kindOfJson = (node: JSONContent) => node.marks?.find((m) => m.type === "insertion" || m.type === "deletion")?.type;

/**
 * Agrupa cada cambio en un nodo que solo existe al serializar. Así `<ins>` y
 * `<del>` envuelven a las demás marcas y nunca se cruzan con ellas
 * (`**a<ins>b</ins>**c` no sería negrita al volver a abrirlo), y los espacios
 * de sus bordes no se salen.
 */
export function groupChanges(node: JSONContent): JSONContent {
  if (!node.content) return node;
  const content: JSONContent[] = [];
  for (const child of node.content) {
    const kind = kindOfJson(child);
    if (!kind) {
      content.push(groupChanges(child));
      continue;
    }
    const bare = { ...child, marks: child.marks!.filter((m) => m.type !== kind) };
    const last = content[content.length - 1];
    if (last?.type === RUN && last.attrs!.kind === kind) last.content!.push(bare);
    else content.push({ type: RUN, attrs: { kind }, content: [bare] });
  }
  return { ...node, content };
}

/** Escribe los cambios agrupados. Va después de la extensión Markdown, que crea el serializador. */
export const ChangeMarkdown = Extension.create({
  name: RUN,
  priority: 20,
  renderMarkdown: (node, helpers) => {
    const tag = TAGS[node.attrs!.kind as ChangeKind];
    return `<${tag}>${helpers.renderChildren(node.content ?? [])}</${tag}>`;
  },
  onBeforeCreate() {
    const { markdown } = this.editor;
    if (!markdown) throw new Error("El control de cambios necesita la extensión Markdown");
    const serialize = markdown.serialize.bind(markdown);
    markdown.serialize = (json: JSONContent) => serialize(groupChanges(json));
  },
});

// ------------------------------------------------------------ Consultas

const kindOf = (marks: readonly PMMark[]): ChangeKind | null =>
  (marks.find((m) => m.type.name === "insertion" || m.type.name === "deletion")?.type.name as ChangeKind) ?? null;

/** Cambio del «¶» con el que acaba el bloque, si acaba con uno. */
function pilcrowAtEnd(block: PMNode): ChangeKind | null {
  const last = block.lastChild;
  return last?.isText && last.text!.endsWith(PILCROW) ? kindOf(last.marks) : null;
}

/** El texto tal como queda si se aceptan los cambios. */
export function finalText(doc: PMNode, from = 0, to = doc.content.size, separator = "\n"): string {
  let out = "";
  let pending = false;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    if (pending) out += separator;
    node.forEach((child, offset) => {
      const start = pos + 1 + offset;
      if (start >= to || start + child.nodeSize <= from) return;
      const kind = kindOf(child.marks);
      if (kind === "deletion") return;
      if (child.type.name === "hardBreak") out += separator;
      else if (child.isText) {
        const text = child.text!.slice(Math.max(0, from - start), to - start);
        out += kind ? text.replaceAll(PILCROW, "") : text;
      }
    });
    // Un salto borrado une este párrafo con el siguiente.
    pending = pilcrowAtEnd(node) !== "deletion";
    return false;
  });
  return out;
}

interface Piece {
  kind: ChangeKind;
  from: number;
  /** Fin del texto, sin contar el «¶». */
  to: number;
  /** Termina en un «¶»: el cambio incluye el salto de párrafo. */
  pilcrow: boolean;
}

export interface Change {
  kind: ChangeKind;
  from: number;
  to: number;
  pieces: Piece[];
}

/** Cambios del documento, en orden. Uno que sigue en el párrafo siguiente cuenta como el mismo. */
export function listChanges(doc: PMNode): Change[] {
  const out: Change[] = [];
  let open: Change | null = null;
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    let last: Change | null = null;
    block.forEach((node, offset) => {
      const kind = kindOf(node.marks);
      const from = pos + 1 + offset;
      if (!kind) {
        last = null;
        return;
      }
      const end = from + node.nodeSize;
      const previous: Change | null = last ?? (offset === 0 ? open : null);
      const pilcrow = offset + node.nodeSize === block.content.size && Boolean(node.text?.endsWith(PILCROW));
      const piece: Piece = { kind, from, to: pilcrow ? end - 1 : end, pilcrow };
      if (previous?.kind === kind) {
        previous.pieces.push(piece);
        previous.to = end;
        last = previous;
      } else {
        last = { kind, from, to: end, pieces: [piece] };
        out.push(last);
      }
    });
    open = pilcrowAtEnd(block) ? last : null;
    return false;
  });
  return out;
}

/** Quita el formato de la selección sin aceptar ni rechazar sus cambios. */
export const clearFormatting: Command = ({ tr, state, dispatch }) => {
  const { from, to } = state.selection;
  if (dispatch) {
    for (const [name, type] of Object.entries(state.schema.marks)) {
      if (name !== "insertion" && name !== "deletion") tr.removeMark(from, to, type);
    }
  }
  return true;
};

// ------------------------------------------------------------- Registro

/** Lo que se inserta y borra sin registrar. */
function untracked(node: PMNode, parent: PMNode | null): boolean {
  return (
    node.type.name === "comment" ||
    node.type.name === "hardBreak" ||
    node.marks.some((m) => m.type.name === "code") ||
    !parent?.type.allowsMarkType(node.type.schema.marks.insertion!)
  );
}

/** Comienzo del texto del bloque que sigue a `pos`, dentro del mismo documento del binder. */
function nextTextblock(doc: PMNode, pos: number): { start: number; node: PMNode } | null {
  const $pos = doc.resolve(pos);
  const limit = $pos.depth > 0 && $pos.node(1).type.name === SEGMENT ? $pos.end(1) : doc.content.size;
  let found: { start: number; node: PMNode } | null = null;
  const after = $pos.depth > 0 ? $pos.after() : pos;
  if (after < limit) {
    doc.nodesBetween(after, limit, (node, at) => {
      if (found) return false;
      if (node.isTextblock && at >= after) found = { start: at + 1, node };
      return !node.isTextblock;
    });
  }
  return found;
}

/** Une el bloque de texto que acaba en `end` con el siguiente; si uno está vacío, desaparece. */
function joinNext(tr: Transaction, end: number) {
  const $end = tr.doc.resolve(end);
  const next = nextTextblock(tr.doc, end);
  const remove = (from: number, to: number) => {
    tr.deleteRange(from, to);
  };
  if ($end.parent.content.size === 0) {
    const $before = tr.doc.resolve($end.before());
    if (next || $before.parent.childCount > 1) remove($end.before(), $end.after());
  } else if (next) {
    if (next.node.content.size === 0) remove(next.start - 1, next.start + 1);
    else tr.delete(end, next.start);
  }
}

interface Op {
  at: number;
  run(): void;
}

/** De atrás adelante: las posiciones anteriores siguen siendo válidas. */
const runBackwards = (ops: Op[]) => ops.sort((a, b) => b.at - a.at).forEach((op) => op.run());

/**
 * Bloques de texto cuyo salto de párrafo entero cae en `from..to`: se cierran
 * ahí y además se abren ahí, ellos u otro posterior. Cerrar sin abrir es solo
 * estructura (p. ej. envolver un párrafo en una lista).
 */
function breaksIn(doc: PMNode, from: number, to: number): Set<PMNode> {
  const out = new Set<PMNode>();
  if (from === to) return out;
  let closed: PMNode | null = null;
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true;
    const opens = pos >= from && pos < to;
    if (opens && closed) out.add(closed);
    const end = pos + 1 + node.content.size;
    closed = from <= end && end < to ? node : null;
    if (opens && closed) out.add(node);
    return false;
  });
  return out;
}

function addPilcrow(tr: Transaction, block: PMNode, end: number, kind: ChangeKind) {
  const mark = tr.doc.type.schema.marks[kind]!;
  if (block.type.allowsMarkType(mark)) tr.insert(end, tr.doc.type.schema.text(PILCROW, [mark.create()]));
}

function markInserted(tr: Transaction, from: number, to: number) {
  const ops: Op[] = [];
  const insertion = tr.doc.type.schema.marks.insertion!;
  const breaks = breaksIn(tr.doc, from, to);
  let moved: ChangeKind | null = null;
  tr.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.isTextblock) {
      const end = pos + 1 + node.content.size;
      // El párrafo vacío con el que el editor cierra el documento no es un cambio.
      const blank = pos >= from && node.content.size === 0 && node === parent?.lastChild;
      const own = pilcrowAtEnd(node);
      if (breaks.has(node) && !blank) {
        if (own && pos < from) moved = own;
        if (!own) ops.push({ at: end, run: () => addPilcrow(tr, node, end, "insertion") });
        if (own === "deletion") ops.push({ at: end, run: () => tr.addMark(end - 1, end, insertion.create()) });
      } else if (moved && !own) {
        // Se partió detrás de un «¶»: ese salto es ahora el del último bloque.
        const kind = moved;
        ops.push({ at: end, run: () => addPilcrow(tr, node, end, kind) });
      }
    } else if (node.isInline && !untracked(node, parent) && kindOf(node.marks) !== "insertion") {
      const a = Math.max(from, pos);
      const b = Math.min(to, pos + node.nodeSize);
      if (a < b) ops.push({ at: a, run: () => tr.addMark(a, b, insertion.create()) });
    }
  });
  runBackwards(ops);
}

function markDeleted(tr: Transaction, from: number, to: number) {
  const ops: Op[] = [];
  const deletion = tr.doc.type.schema.marks.deletion!;
  const breaks = breaksIn(tr.doc, from, to);
  tr.doc.nodesBetween(from, to, (node, pos, parent) => {
    if (node.isTextblock) {
      if (!breaks.has(node)) return;
      const end = pos + 1 + node.content.size;
      const pilcrow = pilcrowAtEnd(node);
      if (pilcrow === null) ops.push({ at: end, run: () => addPilcrow(tr, node, end, "deletion") });
      // Un salto propio, aún sin aceptar: se deshace de verdad.
      if (pilcrow === "insertion") {
        ops.push({
          at: end,
          run: () => {
            tr.delete(end - 1, end);
            joinNext(tr, end - 1);
          },
        });
      }
      return;
    }
    if (!node.isLeaf) return;
    const kind = kindOf(node.marks);
    if (kind === "deletion") return;
    const a = Math.max(from, pos);
    let b = Math.min(to, pos + node.nodeSize);
    // Su bloque trata el «¶» final, salvo si es lo único borrado del salto: entonces se deshace el salto.
    const pilcrow = kind && node === parent?.lastChild && node.text?.endsWith(PILCROW) && b === pos + node.nodeSize;
    const undo = pilcrow && !breaks.has(parent!);
    if (pilcrow && !undo) b--;
    if (a >= b) return;
    const drop = kind === "insertion" || !node.isInline || untracked(node, parent);
    ops.push({
      at: a,
      run: () => {
        if (drop) tr.delete(a, b);
        else tr.addMark(a, b, deletion.create());
        if (undo) joinNext(tr, a);
      },
    });
  });
  runBackwards(ops);
}

/** ¿Hay texto en el rango, o un salto de párrafo? Si no, es solo estructura. */
function removesText(doc: PMNode, from: number, to: number): boolean {
  if (from === to) return false;
  let found = breaksIn(doc, from, to).size > 0;
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isInline && pos < to && pos + node.nodeSize > from) found = true;
    return !found;
  });
  return found;
}

/** Contenido sin rastro de cambios: lo borrado fuera y lo añadido como texto normal. */
function withoutChanges(slice: Slice): Slice {
  const clean = (fragment: Fragment): Fragment => {
    const out: PMNode[] = [];
    fragment.forEach((node) => {
      const kind = kindOf(node.marks);
      if (kind === "deletion") return;
      if (!node.isText) {
        out.push(node.copy(clean(node.content)).mark(node.marks.filter((m) => m.type.name !== kind)));
        return;
      }
      const text = kind ? node.text!.replaceAll(PILCROW, "") : node.text!;
      if (text) out.push(node.type.schema.text(text, node.marks.filter((m) => m.type.name !== kind)));
    });
    return Fragment.from(out);
  };
  return new Slice(clean(slice.content), slice.openStart, slice.openEnd);
}

/** Un «¶» que ya no está al final: vuelve a él si se escribió detrás; si los párrafos se unieron, sobra. */
function tidyPilcrows(tr: Transaction, from: number, to: number) {
  const ops: Op[] = [];
  tr.doc.nodesBetween(Math.max(0, from), Math.min(to, tr.doc.content.size), (block, pos) => {
    if (!block.isTextblock) return true;
    const end = pos + 1 + block.content.size;
    block.forEach((node, offset, index) => {
      const kind = kindOf(node.marks);
      if (!kind || !node.text?.includes(PILCROW)) return;
      const start = pos + 1 + offset;
      for (let at = node.text.indexOf(PILCROW); at !== -1; at = node.text.indexOf(PILCROW, at + 1)) {
        const here = start + at;
        if (here + 1 === end) continue;
        let typed = kind === "insertion";
        for (let i = index + 1; i < block.childCount; i++) typed &&= kindOf(block.child(i).marks) === "insertion";
        typed ||= from > here && to >= end;
        ops.push({
          at: here,
          run: () => {
            if (typed && !pilcrowAtEnd(block)) addPilcrow(tr, block, end, kind);
            tr.delete(here, here + 1);
          },
        });
      }
    });
    return false;
  });
  runBackwards(ops);
}

function hasInline(slice: Slice): boolean {
  let found = false;
  slice.content.descendants((node) => {
    if (node.isInline) found = true;
    return !found;
  });
  return found;
}

/** Una letra ya añadida no es la misma que esa letra en el texto original. */
const tokens: TokenEncoder<string | number> = {
  encodeCharacter: (char, marks) => (kindOf(marks) ? `${char}${kindOf(marks)}` : char),
  encodeNodeStart: (node) => node.type.name,
  encodeNodeEnd: () => -1,
  compareTokens: (a, b) => a === b,
};

interface Range {
  fromA: number;
  toA: number;
  fromB: number;
  toB: number;
}

/**
 * Lo cambiado, sin partir una sustitución por las letras que coincidan («viejo»
 * por «nuevo» es un cambio, no tres). Si un paso deja el mismo texto, solo
 * cuenta lo que lo envuelve.
 */
function changedRanges(before: PMNode, after: PMNode, maps: readonly StepMap[]): Range[] {
  const none: TokenEncoder<string | number> = { ...tokens, compareTokens: () => false };
  const whole = ChangeSet.create(before, undefined, none).addSteps(after, maps, null).changes;
  const fine = ChangeSet.create(before, undefined, tokens).addSteps(after, maps, null).changes;
  return whole.flatMap((w) => {
    const inside = fine.filter((c) => c.fromA >= w.fromA && c.toA <= w.toA && c.fromB >= w.fromB && c.toB <= w.toB);
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (!first || !last) return [];
    const text = (doc: PMNode, a: number, b: number) => doc.textBetween(a, b, "\n", "\ufffc").trim();
    const sameText = text(before, w.fromA, w.toA) === text(after, w.fromB, w.toB);
    const ranges = sameText ? inside : [{ fromA: first.fromA, toA: last.toA, fromB: first.fromB, toB: last.toB }];
    return ranges.map((c) => withoutRetyping(before, after, c));
  });
}

/** Quita de los bordes el cambio de tipo de un bloque (párrafo → título): no se registra. */
function withoutRetyping(before: PMNode, after: PMNode, change: Range): Range {
  let { fromA, toA, fromB, toB } = change;
  const opens = (doc: PMNode, pos: number, to: number) => {
    const node = doc.resolve(pos).nodeAfter;
    return node !== null && !node.isLeaf && pos < to && pos + node.nodeSize > to;
  };
  const closes = (doc: PMNode, pos: number, from: number) => {
    const node = doc.resolve(pos).nodeBefore;
    return node !== null && !node.isLeaf && pos > from && pos - node.nodeSize < from;
  };
  while (opens(before, fromA, toA) && opens(after, fromB, toB)) {
    fromA++;
    fromB++;
  }
  while (closes(before, toA, fromA) && closes(after, toB, fromB)) {
    toA--;
    toB--;
  }
  return { fromA, toA, fromB, toB };
}

/** Marca los cambios de `steps` en `newState`; `null` si no hay forma de reponer por partes lo borrado. */
function track(
  steps: readonly Transaction[],
  oldState: EditorState,
  newState: EditorState,
  enabled: boolean,
  rebuild = false,
): Transaction | null {
  const tr = newState.tr;
  const before = oldState.doc;
  const maps = steps.flatMap((t) => t.mapping.maps);
  const changes = changedRanges(before, newState.doc, maps);
  if (changes.length === 0) return tr;
  const { head } = newState.selection;
  let caret: { pos: number; assoc: -1 | 1; after: number } | null = null;

  if (rebuild) {
    // Se vuelve al texto anterior, por bloques enteros, y se repite el cambio encima.
    const $a = before.resolve(changes[0]!.fromA);
    const $b = before.resolve(changes[changes.length - 1]!.toA);
    const a = $a.depth > 0 ? $a.before(1) : $a.pos;
    const b = $b.depth > 0 ? $b.after(1) : $b.pos;
    tr.step(new ReplaceStep(a, newState.doc.content.size - (before.content.size - b), before.slice(a, b)));
  }

  for (const { fromA, toA, fromB, toB } of enabled ? [...changes].reverse() : []) {
    const removes = removesText(before, fromA, toA);
    if (!rebuild && !removes) {
      if (fromB < toB) markInserted(tr, fromB, toB);
      continue;
    }
    const added = withoutChanges(newState.doc.slice(fromB, toB));
    const from = rebuild ? fromA : fromB;
    const end = from + (toA - fromA);
    // Se repone lo borrado, exactamente donde estaba, para marcarlo.
    if (!rebuild) {
      try {
        tr.step(new ReplaceStep(fromB, toB, before.slice(fromA, toA)));
      } catch {
        return null;
      }
    }
    const typed = hasInline(added);
    // Lo escrito va delante del «¶» seleccionado: el salto sigue ahí.
    const $end = tr.doc.resolve(end);
    const keep = typed && end > from && $end.parentOffset === $end.parent.content.size && pilcrowAtEnd($end.parent);
    const stop = keep ? end - 1 : end;
    let after = stop;
    if (typed) {
      // Por tamaño: el paso puede reescribir también el cierre del párrafo.
      const size = tr.doc.content.size;
      tr.replace(stop, stop, added);
      after = stop + tr.doc.content.size - size;
    }
    if (head >= fromB && head <= toB && (removes || typed)) {
      const forward = oldState.selection.empty && oldState.selection.head === fromA;
      caret = typed
        ? { pos: after, assoc: 1, after: tr.steps.length }
        : { pos: forward ? stop : from, assoc: forward ? 1 : -1, after: tr.steps.length };
    }
    if (typed) markInserted(tr, stop, after);
    if (removes) markDeleted(tr, from, stop);
  }

  const done = tr.mapping.maps.length;
  const own = tr.mapping.slice(0, done);
  for (const { fromB, toB } of changes) {
    const later = tr.mapping.slice(done);
    tidyPilcrows(tr, later.map(own.map(fromB, -1), -1), later.map(own.map(toB, 1), 1));
  }
  if (caret) {
    const pos = tr.mapping.slice(caret.after).map(caret.pos, caret.assoc);
    tr.setSelection(TextSelection.near(tr.doc.resolve(pos), caret.assoc));
  }
  return tr;
}

/**
 * Lo próximo que se escriba nace ya marcado: el navegador no tiene que rehacer
 * el texto a media composición (tildes, teclados con IME).
 */
function storeMarks(tr: Transaction, state: EditorState, enabled: boolean) {
  const { selection, schema } = state;
  if (!(tr.selection instanceof TextSelection) || !tr.selection.empty || !selection.empty) return;
  const { $from } = tr.selection;
  const marks = (tr.docChanged ? null : state.storedMarks) ?? $from.marks();
  const plain = marks.filter((m) => m.type.name !== "insertion" && m.type.name !== "deletion");
  const allowed = $from.parent.type.allowsMarkType(schema.marks.insertion!) && !plain.some((m) => m.type.name === "code");
  const wanted = enabled && allowed ? schema.marks.insertion!.create().addToSet(plain) : plain;
  const now = tr.docChanged ? null : state.storedMarks;
  if (wanted.length !== marks.length || wanted.some((m) => !m.isInSet(marks)) || (now === null && tr.docChanged && kindOf(marks))) {
    tr.setStoredMarks(wanted);
  }
}

export interface TrackChangesOptions {
  /** Se consulta en cada edición: se activa y desactiva sin recrear el editor. */
  isEnabled: () => boolean;
}

export const TrackChanges = Extension.create<TrackChangesOptions>({
  name: "trackChanges",
  addOptions: () => ({ isEnabled: () => false }),
  addProseMirrorPlugins() {
    const { isEnabled } = this.options;
    return [
      new Plugin({
        key,
        appendTransaction(transactions, oldState, newState) {
          if (transactions.some((t) => t.getMeta(key))) return null;
          const enabled = isEnabled();
          const edits = transactions.filter((t) => t.docChanged);
          // Deshacer, cargar un documento o dividir una escena no son ediciones.
          const skip = edits.some(
            (t) =>
              t.getMeta("history$") ||
              t.getMeta(STRUCTURE_META) ||
              t.getMeta("preventUpdate") !== undefined ||
              t.getMeta("addToHistory") === false,
          );
          const tracked =
            edits.length > 0 && !skip
              ? (track(transactions, oldState, newState, enabled) ?? track(transactions, oldState, newState, enabled, true))
              : null;
          const tr = tracked ?? newState.tr;
          storeMarks(tr, newState, enabled);
          return tr.docChanged || tr.storedMarksSet || tr.selectionSet ? tr.setMeta(key, true) : null;
        },
        props: { transformPasted: withoutChanges },
      }),
    ];
  },
});

// --------------------------------------------------------- Aceptar y rechazar

/** Los cambios que toca la selección o el que está junto al cursor. */
export function changesAtSelection(state: EditorState): Change[] {
  const { from, to, empty } = state.selection;
  const all = listChanges(state.doc);
  if (!empty) return all.filter((c) => c.from < to && c.to > from);
  const here = all.find((c) => c.from <= from && from < c.to) ?? all.find((c) => c.to === from);
  return here ? [here] : [];
}

/** Aplica los cambios: aceptar quita lo borrado; rechazar, lo añadido. */
export function resolveChanges(tr: Transaction, changes: readonly Change[], accept: boolean): Transaction {
  const pieces = changes.flatMap((c) => c.pieces).sort((a, b) => b.from - a.from);
  for (const { kind, from, to, pilcrow } of pieces) {
    const remove = (kind === "deletion") === accept;
    if (pilcrow) tr.delete(to, to + 1);
    if (from < to) {
      if (remove) tr.delete(from, to);
      else tr.removeMark(from, to, tr.doc.type.schema.marks[kind]);
    }
    if (pilcrow && remove) joinNext(tr, remove ? from : to);
  }
  return tr.setMeta(key, true);
}

/** Selecciona el cambio siguiente al cursor; tras el último, vuelve al primero. */
export function selectNextChange(editor: Editor): boolean {
  const all = listChanges(editor.state.doc);
  const next = all.find((c) => c.from >= editor.state.selection.to) ?? all[0];
  if (!next) return false;
  editor.chain().focus().setTextSelection({ from: next.from, to: next.to }).scrollIntoView().run();
  return true;
}

/**
 * Acepta o rechaza lo seleccionado (o el cambio del cursor) y pasa al
 * siguiente. Sin ningún cambio ahí, solo lleva al siguiente.
 */
export function reviewChange(editor: Editor, accept: boolean) {
  const changes = changesAtSelection(editor.state);
  if (changes.length > 0) {
    const tr = resolveChanges(editor.state.tr, changes, accept);
    const pos = tr.mapping.map(changes[0]!.from, -1);
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
    editor.view.dispatch(tr);
  }
  if (!selectNextChange(editor)) editor.commands.focus();
}
