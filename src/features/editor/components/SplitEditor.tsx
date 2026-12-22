import { useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

import { docViewStyle, useDocView } from "../docView";
import { useEditorStoreApi, useEditorUi, type PaneId } from "../editorStore";
import { EditorPane } from "./EditorPane";
import { FocusModeBar } from "./FocusModeBar";

/**
 * Área de edición: uno o dos paneles independientes (cada uno con su
 * documento, su scroll y su historial de deshacer) en vertical u horizontal.
 *
 * El modo foco no cambia el árbol de componentes: oculta con CSS el panel
 * inactivo y el resto de la interfaz, para que el editor no se recree y
 * conserve cursor, selección e historial.
 */
export function SplitEditor() {
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const orientation = useEditorUi((s) => s.orientation);
  const ratio = useEditorUi((s) => s.splitRatio);
  const focusMode = useEditorUi((s) => s.focusMode);
  const activePane = useEditorUi((s) => s.activePane);
  const focusWidth = useEditorUi((s) => s.focusWidth);
  const typewriter = useEditorUi((s) => s.typewriter);

  const vertical = orientation === "vertical";
  const view = useDocView();
  const style = { ...docViewStyle(view), "--editor-width": `${focusWidth}px` } as CSSProperties;

  const paneStyle = (pane: PaneId): CSSProperties => {
    if (!isSplit || focusMode) return { flex: "1 1 0%" };
    const share = pane === "primary" ? ratio : 1 - ratio;
    return { flex: `${share} 1 0%` };
  };
  const hidden = (pane: PaneId) => focusMode && isSplit && activePane !== pane;

  return (
    <div
      style={style}
      data-focus-mode={focusMode || undefined}
      data-indent={view.indent === "none" ? undefined : view.indent}
      data-typewriter={(focusMode ? typewriter : view.typewriter) || undefined}
      className={`editor-area relative flex h-full min-h-0 ${focusMode ? "pb-9" : ""} ${vertical ? "flex-row" : "flex-col"}`}
    >
      <div style={paneStyle("primary")} hidden={hidden("primary")} className="min-h-0 min-w-0">
        <EditorPane pane="primary" />
      </div>
      {isSplit && !focusMode && <SplitDivider vertical={vertical} />}
      {isSplit && (
        <div style={paneStyle("secondary")} hidden={hidden("secondary")} className="min-h-0 min-w-0">
          <EditorPane pane="secondary" />
        </div>
      )}
      {focusMode && <FocusModeBar />}
    </div>
  );
}

const KEY_STEP = 0.05;

function SplitDivider({ vertical }: { vertical: boolean }) {
  const ui = useEditorStoreApi();
  const ratio = useEditorUi((s) => s.splitRatio);
  const dragging = useRef(false);

  const ratioAt = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.parentElement!.getBoundingClientRect();
    return vertical ? (event.clientX - box.left) / box.width : (event.clientY - box.top) / box.height;
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label="Redimensionar paneles"
      aria-orientation={vertical ? "vertical" : "horizontal"}
      aria-valuemin={20}
      aria-valuemax={80}
      aria-valuenow={Math.round(ratio * 100)}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (dragging.current) ui.getState().setSplitRatio(ratioAt(event));
      }}
      onPointerUp={(event) => {
        dragging.current = false;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onDoubleClick={() => ui.getState().setSplitRatio(0.5)}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        const back = vertical ? "ArrowLeft" : "ArrowUp";
        const forward = vertical ? "ArrowRight" : "ArrowDown";
        if (event.key !== back && event.key !== forward) return;
        event.preventDefault();
        ui.getState().setSplitRatio(ratio + (event.key === forward ? KEY_STEP : -KEY_STEP));
      }}
      className={`shrink-0 bg-line outline-none hover:bg-accent/60 focus-visible:bg-accent ${
        vertical ? "w-1 cursor-col-resize" : "h-1 cursor-row-resize"
      }`}
    />
  );
}
