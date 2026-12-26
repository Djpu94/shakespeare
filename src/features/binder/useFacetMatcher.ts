import { useMemo } from "react";

import { sheetTypeOf } from "../story/sheetTypes";
import { useStory } from "../story/storyStore";
import { isInTrash } from "./binderModel";
import { facetCount, useBinder } from "./binderStore";

/** Comprueba si un nodo pasa los filtros activos; `null` si no hay ninguno. */
export function useFacetMatcher(): ((id: string) => boolean) | null {
  const facets = useBinder((s) => s.facets);
  const index = useBinder((s) => s.index);
  const story = useStory((s) => s);
  const filtering = facetCount(facets) > 0;
  // Sin filtros no depende de la biblia: escribir en una ficha no recalcula el árbol.
  const source = filtering ? story : null;
  return useMemo(() => {
    if (!source) return null;
    return (id) => {
      const node = index.nodes[id];
      if (!node || node.role || isInTrash(index, id)) return false;
      if (facets.labelId && node.labelId !== facets.labelId) return false;
      if (facets.statusId && node.statusId !== facets.statusId) return false;
      if (facets.types.length === 0) return true;
      const type = sheetTypeOf(index, source, id);
      return type !== null && facets.types.includes(type);
    };
  }, [source, index, facets]);
}
