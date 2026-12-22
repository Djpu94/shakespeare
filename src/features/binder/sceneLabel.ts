import { ancestorsOf, type BinderIndex } from "./binderModel";

const NUMBERED = /^((?:Escena|Cap[íi]tulo|Acto|Parte|Secuencia)\s+(?:\d+|[IVXLC]+))\s*[:.–—-]\s*(\S.*)$/iu;

/** «Escena 1: La llegada» → `{ prefix: "Escena 1", name: "La llegada" }`. Sin número, solo el nombre. */
export function splitTitle(title: string): { prefix: string | null; name: string } {
  const match = NUMBERED.exec(title.trim());
  return match ? { prefix: match[1]!, name: match[2]! } : { prefix: null, name: title };
}

/**
 * Dónde está una escena, en corto: «Acto I • Cap. 1 • Escena 1». Las carpetas
 * sin número van con su título; la raíz («Manuscrito») no se nombra.
 */
export function sceneTrail(index: BinderIndex, id: string): string {
  const parents = ancestorsOf(index, id)
    .filter((a) => index.nodes[a]?.role == null)
    .map((a) => splitTitle(index.nodes[a]?.title ?? ""))
    .map(({ prefix, name }) => prefix ?? name);
  const own = splitTitle(index.nodes[id]?.title ?? "").prefix;
  return [...parents, ...(own ? [own] : [])].map((part) => part.replace(/^Cap[íi]tulo\s+(?=\d|[IVXLC]+$)/iu, "Cap. ")).join(" • ");
}
