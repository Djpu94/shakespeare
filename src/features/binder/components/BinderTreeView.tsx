import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type MouseEvent } from "react";

import type { TaxonomyItem } from "../../../types/backend";
import { ancestorsOf, canDrag, dropPositionFor, resolveDrop, visibleRows, type DropPosition, type VisibleRow } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { aliasesOf, sheetKindOf } from "../../story/sheetTypes";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { useFacetMatcher } from "../useFacetMatcher";
import { BinderRow } from "./BinderRow";

const DRAG_MIME = "application/x-skakespeare-nodes";

interface DropHint {
  id: string;
  position: DropPosition;
}

/**
 * Lista de nodos del binder: el árbol (con filtro por título) o, si hay una
 * colección activa, sus nodos en una lista plana.
 */
export function BinderTreeView() {
  const store = useBinderStoreApi();
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const expanded = useBinder((s) => s.expanded);
  const filter = useBinder((s) => s.filter);
  const searchMode = useBinder((s) => s.searchMode);
  const selectedIds = useBinder((s) => s.selectedIds);
  const focusedId = useBinder((s) => s.focusedId);
  const renamingId = useBinder((s) => s.renamingId);
  const totals = useBinder((s) => s.totals);
  const taxonomy = useBinder((s) => s.snapshot?.taxonomy);
  const activeCollectionId = useBinder((s) => s.activeCollectionId);
  const collectionNodeIds = useBinder((s) => s.collectionNodeIds);

  const accepts = useFacetMatcher();
  // Solo al filtrar por texto: escribir en una ficha no debe recalcular el árbol.
  const sheets = useStory((s) => (filter.trim() !== "" && searchMode === "title" ? s : null));

  // El rol vive en la ficha, no en el árbol: al cambiar, la colección se reevalúa.
  const characters = useStory((s) => s.story?.characters);
  const world = useStory((s) => s.story?.world);
  const byType = useBinder((s) => {
    const definition = s.snapshot?.collections.collections.find((c) => c.id === s.activeCollectionId)?.definition;
    return definition?.type === "smart" && definition.conditions.some((c) => c.rule.field === "sheetType");
  });
  useEffect(() => {
    if (byType) void store.getState().refreshActiveCollection();
  }, [byType, characters, world, store]);

  const dragged = useRef<string[]>([]);
  const [dropHint, setDropHint] = useState<DropHint | null>(null);

  const flat = activeCollectionId !== null;
  const rows: VisibleRow[] = useMemo(() => {
    if (flat) {
      return collectionNodeIds
        .filter((id) => id in index.nodes && (!accepts || accepts(id)))
        .map((id) => ({ id, depth: 0, hasChildren: false, expanded: false, matches: true }));
    }
    return visibleRows(index, expanded, searchMode === "title" ? filter : "", accepts, (id) => (sheets ? aliasesOf(index, sheets, id) : []));
  }, [flat, collectionNodeIds, index, expanded, searchMode, filter, accepts, sheets]);

  const ordered = useMemo(() => rows.map((r) => r.id), [rows]);
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const labels = useMemo(() => byId(taxonomy?.labels), [taxonomy]);
  const statuses = useMemo(() => byId(taxonomy?.statuses), [taxonomy]);

  const actions = store.getState();

  const handleClick = (id: string, event: MouseEvent) => {
    const mode = event.shiftKey ? "range" : event.ctrlKey || event.metaKey ? "toggle" : "replace";
    actions.select(id, mode, ordered);
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    const state = store.getState();
    const focused = state.focusedId;
    const row = rows.find((r) => r.id === focused);
    const mod = event.ctrlKey || event.metaKey;

    const keys: Record<string, () => void> = {
      ArrowDown: () => state.moveFocus(1, ordered, event.shiftKey),
      ArrowUp: () => state.moveFocus(-1, ordered, event.shiftKey),
      Home: () => state.moveFocus(-ordered.length, ordered, event.shiftKey),
      End: () => state.moveFocus(ordered.length, ordered, event.shiftKey),
      ArrowRight: () => {
        if (!row?.hasChildren) return;
        if (!row.expanded) state.setExpanded(row.id, true);
        else state.moveFocus(1, ordered, false);
      },
      ArrowLeft: () => {
        if (!row) return;
        if (row.expanded && !flat) {
          state.setExpanded(row.id, false);
          return;
        }
        const parent = ancestorsOf(state.index, row.id).at(-1);
        if (parent && ordered.includes(parent)) state.select(parent, "replace", ordered);
      },
      F2: () => focused && state.startRename(focused),
      Delete: () => void state.removeSelection(),
      Backspace: () => mod && void state.removeSelection(),
      " ": () => {
        if (!focused) return;
        if (mod || !sheetKindOf(state.index, focused)) {
          state.select(focused, mod ? "toggle" : "replace", ordered);
          return;
        }
        const box = event.currentTarget.querySelector(`[data-node-id="${focused}"]`)?.getBoundingClientRect();
        story.getState().openPeek({ nodeId: focused, x: (box?.right ?? 0) + 8, y: box?.top ?? 0 });
      },
    };
    const modKeys: Record<string, () => void> = {
      a: () => state.selectAll(ordered),
      d: () => void state.duplicateSelection(),
      n: () => void state.createNode(),
    };

    const handler = mod ? modKeys[event.key.toLowerCase()] ?? keys[event.key] : keys[event.key];
    if (handler) {
      event.preventDefault();
      handler();
    }
  };

  // ------------------------------------------------------------ Arrastrar

  const startDrag = (id: string, event: DragEvent) => {
    const ids = selected.has(id) ? ordered.filter((r) => selected.has(r)) : [id];
    if (!canDrag(index, ids)) {
      event.preventDefault();
      return;
    }
    if (!selected.has(id)) actions.select(id, "replace", ordered);
    dragged.current = ids;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids));
    event.dataTransfer.setData("text/plain", ids.map((i) => index.nodes[i]?.title ?? "").join("\n"));
  };

  const dragOver = (id: string, event: DragEvent) => {
    if (dragged.current.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = rect.height > 0 ? (event.clientY - rect.top) / rect.height : 0.5;
    // En una colección (lista plana) solo tiene sentido soltar dentro de otro nodo.
    const position: DropPosition = flat ? "inside" : dropPositionFor(ratio, true);
    if (!resolveDrop(index, dragged.current, id, position)) {
      setDropHint(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropHint?.id !== id || dropHint.position !== position) setDropHint({ id, position });
  };

  const drop = (id: string, event: DragEvent) => {
    event.preventDefault();
    const hint = dropHint;
    const ids = dragged.current;
    endDrag();
    if (hint && hint.id === id) void actions.dropOn(ids, id, hint.position);
  };

  const endDrag = () => {
    dragged.current = [];
    setDropHint(null);
  };

  if (rows.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-sm text-ink-muted">
        {accepts ? "Nada coincide. Quita algún filtro." : flat ? "Esta colección está vacía." : filter ? "Ningún título ni alias coincide." : "El binder está vacío."}
      </p>
    );
  }

  return (
    <div
      role="tree"
      aria-label="Binder"
      aria-multiselectable
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className="flex flex-col gap-px px-1.5 py-1 outline-none focus-visible:ring-1 focus-visible:ring-accent/40"
    >
      {rows.map((row) => {
        const node = index.nodes[row.id]!;
        return (
          <BinderRow
            key={row.id}
            node={node}
            depth={row.depth}
            hasChildren={row.hasChildren}
            expanded={row.expanded}
            dimmed={!row.matches}
            selected={selected.has(row.id)}
            focused={focusedId === row.id}
            renaming={renamingId === row.id}
            wordCount={totals[row.id] ?? 0}
            label={node.labelId ? labels.get(node.labelId) : undefined}
            status={node.statusId ? statuses.get(node.statusId) : undefined}
            context={flat ? contextPath(row.id) : undefined}
            dropIndicator={dropHint?.id === row.id ? dropHint.position : null}
            draggable={!node.role}
            onToggle={() => actions.toggleExpanded(row.id)}
            onClick={(e) => handleClick(row.id, e)}
            onStartRename={() => actions.startRename(row.id)}
            onCommitRename={(title) => void actions.commitRename(row.id, title)}
            onCancelRename={actions.cancelRename}
            onDragStart={(e) => startDrag(row.id, e)}
            onDragOver={(e) => dragOver(row.id, e)}
            onDragLeave={() => dropHint?.id === row.id && setDropHint(null)}
            onDrop={(e) => drop(row.id, e)}
            onDragEnd={endDrag}
          />
        );
      })}
    </div>
  );

  function contextPath(id: string): string {
    return ancestorsOf(index, id)
      .map((a) => index.nodes[a]?.title)
      .filter(Boolean)
      .join(" › ");
  }
}

function byId(items: TaxonomyItem[] | undefined): Map<string, TaxonomyItem> {
  return new Map((items ?? []).map((i) => [i.id, i]));
}
