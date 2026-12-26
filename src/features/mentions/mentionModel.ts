// Quién aparece dónde y qué fichas se ofrecen al escribir. Sin React ni Tauri.

import type { DocumentMentions, PlotCell } from "../../types/backend";
import { fold, type BinderIndex } from "../binder/binderModel";
import { allBeats } from "../story/escaletaModel";
import { isActive } from "../story/plotGridModel";
import { manuscriptScenes, titleOf } from "../story/storyModel";
import { aliasesOf, sheetIds, sheetKindOf, type SheetKind } from "../story/sheetTypes";
import { characterOf, escaletaOf, plotCellsOf, worldEntryOf, type SheetData } from "../story/storyStore";

/** Una ficha en un documento y por qué se cuenta. */
export interface Presence {
  nodeId: string;
  sheetId: string;
  /** «2 menciones», «Punto de vista», «Lugar», «Plot Grid», «Añadida a mano». */
  reasons: string[];
  /** Cómo se la nombra: el texto de sus menciones. */
  texts: readonly string[];
}

export const quoted = (texts: readonly string[]) => texts.map((t) => `«${t}»`).join(", ");

/**
 * Apariciones de las fichas: menciones, punto de vista y lugar de la escaleta,
 * celdas del Plot Grid y escenas añadidas a mano. Lo detectado sin confirmar no cuenta.
 */
export function presencesOf(index: BinderIndex, story: SheetData, mentions: readonly DocumentMentions[]): Presence[] {
  const found = new Map<string, Presence>();
  const sheets = new Set(sheetIds(index));
  const add = (nodeId: string, sheetId: string | null, reason: string, texts: readonly string[] = []) => {
    if (!sheetId || !sheets.has(sheetId) || !(nodeId in index.nodes)) return;
    const key = `${nodeId} ${sheetId}`;
    const entry = found.get(key) ?? { nodeId, sheetId, reasons: [], texts };
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
    found.set(key, entry);
  };
  for (const doc of mentions) {
    for (const m of doc.mentions) {
      if (m.linked > 0) add(doc.nodeId, m.targetId, m.linked === 1 ? "1 mención" : `${m.linked} menciones`, m.linkedAs);
    }
  }
  const escaleta = escaletaOf(story);
  for (const beat of escaleta ? allBeats(escaleta) : []) {
    for (const nodeId of beat.linkedNodeIds) {
      add(nodeId, beat.povCharacterId, "Punto de vista");
      add(nodeId, beat.locationId, "Lugar");
    }
  }
  for (const cell of plotCellsOf(story) as readonly PlotCell[]) {
    if (isActive(cell)) for (const id of cell.characterIds) add(cell.nodeId, id, "Plot Grid");
  }
  for (const id of sheets) {
    const sheet = sheetKindOf(index, id) === "character" ? characterOf(story, id) : worldEntryOf(story, id);
    for (const nodeId of sheet.sceneIds) add(nodeId, id, "Añadida a mano");
  }
  return [...found.values()];
}

/** Escenas en las que aparece una ficha, en orden de lectura. */
export function appearancesOf(presences: readonly Presence[], index: BinderIndex, sheetId: string): Presence[] {
  const mine = new Map(presences.filter((p) => p.sheetId === sheetId).map((p) => [p.nodeId, p]));
  return manuscriptScenes(index).flatMap((id) => mine.get(id) ?? []);
}

/** Reparto de un documento: quien narra primero y el resto como en el binder. */
export function castOf(presences: readonly Presence[], index: BinderIndex, nodeId: string): Presence[] {
  const mine = new Map(presences.filter((p) => p.nodeId === nodeId).map((p) => [p.sheetId, p]));
  const cast = sheetIds(index).flatMap((id) => mine.get(id) ?? []);
  const pov = (p: Presence) => p.reasons.includes("Punto de vista");
  return [...cast.filter(pov), ...cast.filter((p) => !pov(p))];
}

/** Escenas que nombran la ficha sin enlazarla (y sin haberlo descartado). */
export function unlinkedScenesOf(mentions: readonly DocumentMentions[], index: BinderIndex, sheetId: string): string[] {
  const found = new Set(
    mentions
      .filter((d) => !d.ignored.includes(sheetId) && d.mentions.some((m) => m.targetId === sheetId && m.detected > 0))
      .map((d) => d.nodeId),
  );
  return manuscriptScenes(index).filter((id) => found.has(id));
}

export interface SheetMatch {
  id: string;
  /** Nombre o alias que coincide: es lo que se escribe. */
  name: string;
}

const namesOf = (index: BinderIndex, story: SheetData, id: string) => [titleOf(index, id), ...aliasesOf(index, story, id)];

const MAX_MATCHES = 8;

/** Fichas cuyo nombre o alias tiene una palabra que empieza por `query`. */
export function matchSheets(index: BinderIndex, story: SheetData, kind: SheetKind, query: string): SheetMatch[] {
  const needle = fold(query);
  const ranked = sheetIds(index).flatMap((id) => {
    if (sheetKindOf(index, id) !== kind) return [];
    const names = namesOf(index, story, id);
    const starts = names.find((n) => fold(n).startsWith(needle));
    const name = starts ?? names.find((n) => fold(n).includes(` ${needle}`));
    return name ? [{ id, name, rank: starts ? 0 : 1 }] : [];
  });
  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_MATCHES)
    .map(({ id, name }) => ({ id, name }));
}

/** Ficha que se llama exactamente así (sin mirar tildes ni mayúsculas). */
export function sheetNamed(index: BinderIndex, story: SheetData, name: string): string | null {
  const wanted = fold(name);
  return sheetIds(index).find((id) => namesOf(index, story, id).some((n) => fold(n) === wanted)) ?? null;
}

const startsUpper = (text: string) => text !== text.toLowerCase() && text[0] === text[0]!.toUpperCase();

/**
 * Nombre de la ficha que se ofrece crear: una palabra que no es ya una ficha y
 * que va en mayúscula o no se parece a ninguna otra.
 */
export function newSheetName(kind: SheetKind, query: string, matches: readonly SheetMatch[]): string | null {
  if (query.length < 2 || /\s/.test(query) || matches.some((m) => fold(m.name) === fold(query))) return null;
  if (matches.length > 0 && !startsUpper(query)) return null;
  return kind === "character" ? query[0]!.toUpperCase() + query.slice(1) : query;
}
