// Tipos de ficha: rol de un personaje o categoría de un elemento del mundo.
// En la interfaz se usan como clave de texto («character.antagonist»).

import type { CharacterRole, IconTone, NodeIcon, SheetType, TypeIcons, WorldCategory } from "../../types/backend";
import { isInTrash, rootRoleOf, type BinderIndex } from "../binder/binderModel";
import { characterOf, worldEntryOf, type SheetData } from "./storyStore";

export type SheetTypeKey = `character.${CharacterRole}` | `world.${WorldCategory}`;

export interface SheetTypeInfo {
  key: SheetTypeKey;
  label: string;
  group: "Personajes" | "Mundo";
  icon: NodeIcon;
}

const info = (key: SheetTypeKey, label: string, name: string, tone: IconTone): SheetTypeInfo => ({
  key,
  label,
  group: key.startsWith("character.") ? "Personajes" : "Mundo",
  icon: { name, tone },
});

/** En el orden de los filtros, con su icono de serie. */
export const SHEET_TYPES: readonly SheetTypeInfo[] = [
  info("character.protagonist", "Protagonista", "star", "accent"),
  info("character.antagonist", "Antagonista", "swords", "danger"),
  info("character.secondary", "Secundario", "user", "plum"),
  info("character.minor", "Episódico", "footprints", "warn"),
  info("character.other", "Otro personaje", "paw-print", "neutral"),
  info("world.place", "Lugar", "map-pin", "info"),
  info("world.culture", "Cultura", "drama", "rose"),
  info("world.organization", "Organización", "landmark", "plum"),
  info("world.system", "Magia / tecnología", "wand-sparkles", "accent"),
  info("world.history", "Historia", "hourglass", "warn"),
  info("world.object", "Objeto", "key-round", "danger"),
  info("world.other", "Otro elemento", "shapes", "neutral"),
];

const BY_KEY = new Map(SHEET_TYPES.map((t) => [t.key, t]));
export const sheetTypeInfo = (key: SheetTypeKey): SheetTypeInfo => BY_KEY.get(key)!;

export function toSheetType(key: SheetTypeKey): SheetType {
  const [type, value] = key.split(".");
  return { type, value } as SheetType;
}

/** Tipo de la ficha de un nodo; `null` si no puede tenerla. Mismo criterio que `sheet_types` en Rust. */
export function sheetTypeOf(index: BinderIndex, story: SheetData, id: string): SheetTypeKey | null {
  const kind = sheetKindOf(index, id);
  if (!kind) return null;
  return kind === "character" ? `character.${characterOf(story, id).role}` : `world.${worldEntryOf(story, id).category}`;
}

export type SheetKind = "character" | "world";

/** Qué clase de ficha tiene un nodo: manda la carpeta raíz y, fuera de ellas, el tipo del nodo. */
export function sheetKindOf(index: BinderIndex, id: string): SheetKind | null {
  const node = index.nodes[id];
  if (!node || node.kind === "folder") return null;
  const root = rootRoleOf(index, id);
  if (root === "characters" || (root !== "world" && node.kind === "character")) return "character";
  return root === "world" || node.kind === "location" ? "world" : null;
}

/** Fichas fuera de la papelera, en el orden del binder. */
export const sheetIds = (index: BinderIndex): string[] =>
  index.displayOrder.filter((id) => sheetKindOf(index, id) !== null && !isInTrash(index, id));

/** Icono de un tipo: el elegido por el usuario o el de serie. */
export function typeIcon(key: SheetTypeKey, custom: TypeIcons | undefined): NodeIcon {
  const type = toSheetType(key);
  const chosen = type.type === "character" ? custom?.characters[type.value] : custom?.world[type.value];
  return chosen ?? sheetTypeInfo(key).icon;
}

/** Otros nombres de la ficha de un nodo. */
export function aliasesOf(index: BinderIndex, story: SheetData, id: string): readonly string[] {
  const type = sheetTypeOf(index, story, id);
  if (!type) return [];
  return type.startsWith("character.") ? characterOf(story, id).aliases : worldEntryOf(story, id).aliases;
}
