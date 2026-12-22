import { ChevronRight } from "lucide-react";
import { useEffect, useRef, type DragEvent, type MouseEvent } from "react";

import type { BinderNodeMeta, TaxonomyItem } from "../../../types/backend";
import type { DropPosition } from "../binderModel";
import { NameInput } from "./NameInput";
import { NodeIcon } from "./NodeIcon";
import { formatNumber } from "../../stats/statsModel";

export interface BinderRowProps {
  node: BinderNodeMeta;
  depth: number;
  hasChildren: boolean;
  expanded: boolean;
  /** Antepasado mostrado solo como contexto de un filtro. */
  dimmed: boolean;
  selected: boolean;
  focused: boolean;
  renaming: boolean;
  wordCount: number;
  label: TaxonomyItem | undefined;
  status: TaxonomyItem | undefined;
  /** Ruta del nodo, en vistas planas (colecciones). */
  context?: string;
  dropIndicator: DropPosition | null;
  draggable: boolean;
  onToggle(): void;
  onClick(event: MouseEvent): void;
  onStartRename(): void;
  onCommitRename(title: string): void;
  onCancelRename(): void;
  onDragStart(event: DragEvent): void;
  onDragOver(event: DragEvent): void;
  onDragLeave(): void;
  onDrop(event: DragEvent): void;
  onDragEnd(): void;
}

const INDENT_PX = 14;

export function BinderRow(props: BinderRowProps) {
  const { node, depth, hasChildren, expanded, selected, focused, renaming, dropIndicator } = props;
  const ref = useRef<HTMLDivElement>(null);
  const isRoot = node.role !== null;
  const container = !isRoot && hasChildren;

  useEffect(() => {
    if (focused) ref.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);

  return (
    <div
      ref={ref}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={hasChildren ? expanded : undefined}
      data-node-id={node.id}
      draggable={props.draggable && !renaming}
      onClick={props.onClick}
      onDoubleClick={props.onStartRename}
      onDragStart={props.onDragStart}
      onDragOver={props.onDragOver}
      onDragLeave={props.onDragLeave}
      onDrop={props.onDrop}
      onDragEnd={props.onDragEnd}
      className={[
        "group relative flex min-h-[29px] cursor-default items-center gap-2 rounded-md py-1 pr-2 text-[13px] leading-[1.3] transition-colors",
        isRoot && depth === 0 ? "mt-2.5 first:mt-0" : "",
        selected
          ? "bg-card text-ink before:absolute before:inset-y-0 before:-left-2.5 before:w-[3px] before:bg-accent"
          : "text-ink-soft hover:bg-surface-2/70",
        focused && !selected ? "ring-1 ring-inset ring-line-strong" : "",
        dropIndicator === "inside" ? "bg-accent-soft ring-1 ring-inset ring-accent" : "",
        props.dimmed ? "opacity-50" : "",
      ].join(" ")}
      style={{ paddingLeft: 6 + depth * INDENT_PX }}
    >
      {props.label?.color && (
        <span
          aria-hidden
          className={`absolute inset-y-[7px] w-[3px] rounded-full left-[3px]`}
          style={{ backgroundColor: props.label.color }}
        />
      )}
      {dropIndicator === "before" && <DropLine position="top" indent={6 + depth * INDENT_PX} />}
      {dropIndicator === "after" && <DropLine position="bottom" indent={6 + depth * INDENT_PX} />}

      <button
        type="button"
        tabIndex={-1}
        aria-label={expanded ? "Contraer" : "Desplegar"}
        onClick={(e) => {
          e.stopPropagation();
          props.onToggle();
        }}
        className={`grid size-4 shrink-0 place-items-center rounded text-ink-muted hover:text-ink ${hasChildren ? "" : "invisible"}`}
      >
        <ChevronRight className={`size-3.5 transition-transform ${expanded ? "rotate-90" : ""}`} />
      </button>

      <NodeIcon node={node} expanded={expanded} />

      {renaming ? (
        <NameInput
          initialValue={node.title}
          ariaLabel="Nuevo título"
          onCommit={props.onCommitRename}
          onCancel={props.onCancelRename}
        />
      ) : (
        <span className="flex min-w-0 flex-1 items-baseline gap-2">
          <span
            className={`line-clamp-2 [overflow-wrap:anywhere] ${isRoot ? "text-[11px] font-medium tracking-[0.05em] text-ink-soft uppercase group-hover:text-ink" : ""} ${
              isRoot && selected ? "text-ink" : ""
            } ${container ? "text-ink" : ""}`}
          >
            {node.title}
          </span>
          {props.context && <span className="truncate text-xs text-ink-muted">{props.context}</span>}
        </span>
      )}

      {!renaming && (
        <span className="flex shrink-0 items-center gap-2 text-xs text-ink-muted tabular-nums">
          {props.wordCount > 0 && (
            <span title="Palabras" className="hidden group-hover:inline">
              {formatNumber(props.wordCount)}
            </span>
          )}
          {props.status && (
            <span className="flex items-center gap-1.5" title={`Estado: ${props.status.name}`}>
              <span className="hidden group-hover:inline">{props.status.name}</span>
              <span
                aria-hidden
                className="size-2 rounded-full"
                style={{ backgroundColor: props.status.color ?? "currentColor" }}
              />
            </span>
          )}
        </span>
      )}
    </div>
  );
}

function DropLine({ position, indent }: { position: "top" | "bottom"; indent: number }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute right-1 h-0.5 rounded-full bg-accent ${position === "top" ? "-top-px" : "-bottom-px"}`}
      style={{ left: indent }}
    />
  );
}

