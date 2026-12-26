import { Fragment } from "react";

import { SNIPPET_END, SNIPPET_START } from "../../../types/backend";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { useFacetMatcher } from "../useFacetMatcher";
import { NodeIcon } from "./NodeIcon";

/** Resultados de la búsqueda de texto completo (FTS5). */
export function SearchResultList() {
  const store = useBinderStoreApi();
  const accepts = useFacetMatcher();
  const allHits = useBinder((s) => s.searchHits);
  const hits = accepts ? allHits.filter((hit) => accepts(hit.nodeId)) : allHits;
  const searching = useBinder((s) => s.searching);
  const nodes = useBinder((s) => s.index.nodes);
  const selectedIds = useBinder((s) => s.selectedIds);

  if (hits.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-sm text-ink-muted">
        {searching ? "Buscando…" : "Sin resultados en el texto."}
      </p>
    );
  }

  return (
    <ul aria-label="Resultados de búsqueda" className="flex flex-col gap-0.5 py-1">
      {hits.map((hit) => {
        const node = nodes[hit.nodeId];
        if (!node) return null;
        const selected = selectedIds.includes(hit.nodeId);
        return (
          <li key={hit.nodeId}>
            <button
              type="button"
              onClick={() => store.getState().reveal(hit.nodeId)}
              className={`flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left ${selected ? "bg-surface-0 shadow-[inset_3px_0_0_var(--color-accent)]" : "hover:bg-surface-2/70"}`}
            >
              <span className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
                <NodeIcon node={node} />
                <span className="truncate">{hit.title}</span>
                {hit.inTrash && <span className="ml-auto text-xs text-ink-muted">en la papelera</span>}
              </span>
              {hit.snippet && (
                <span className="line-clamp-2 pl-5.5 text-xs text-ink-muted">
                  <Highlighted text={hit.snippet} />
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Pinta los marcadores del fragmento como <mark> sin interpretar HTML. */
export function Highlighted({ text }: { text: string }) {
  const parts = text.split(SNIPPET_START);
  return (
    <>
      {parts.map((part, i) => {
        if (i === 0) return <Fragment key={i}>{part}</Fragment>;
        const [match = "", rest = ""] = part.split(SNIPPET_END);
        return (
          <Fragment key={i}>
            <mark className="rounded-[3px] bg-mark px-0.5 text-inherit">{match}</mark>
            {rest}
          </Fragment>
        );
      })}
    </>
  );
}
