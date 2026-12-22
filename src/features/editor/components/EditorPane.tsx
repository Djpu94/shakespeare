import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Columns2,
  FileText,
  Layers,
  LayoutGrid,
  ListTree,
  LoaderCircle,
  Maximize2,
  PenLine,
  Rows2,
  Scissors,
  X,
} from "lucide-react";
import { useState } from "react";
import { useShallow } from "zustand/react/shallow";

import { ancestorsOf } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { Corkboard } from "../../views/components/Corkboard";
import { Outliner } from "../../views/components/Outliner";
import { autosaveRegistry, type SaveState } from "../autosave";
import { useEditorStoreApi, useEditorUi, type DocumentGroup, type PaneId, type ViewMode } from "../editorStore";
import { PaneContext } from "../ribbonStore";
import { formatWords } from "../scrivenings/segments";
import { FirstSceneState, useManuscriptHasScenes } from "./FirstSceneState";
import { IconButton } from "./IconButton";
import { RichEditor } from "./RichEditor";
import { ScriveningsEditor } from "./ScriveningsEditor";
import { formatNumber } from "../../stats/statsModel";

export function EditorPane({ pane }: { pane: PaneId }) {
  const ui = useEditorStoreApi();
  const nodeId = useEditorUi((s) => s.panes[pane] ?? null);
  const isActive = useEditorUi((s) => s.activePane === pane);
  const isSplit = useEditorUi((s) => s.panes.secondary !== undefined);
  const focusMode = useEditorUi((s) => s.focusMode);
  const node = useBinder((s) => (nodeId ? s.index.nodes[nodeId] : undefined));
  const revision = useEditorUi((s) => (nodeId ? s.revisions[nodeId] ?? 0 : 0));
  const group = useEditorUi((s) => s.groups[pane]);
  const scrivenings = group?.mode === "scrivenings";
  // Corkboard y Outliner: vistas de organización, sin editor de texto.
  const board = group?.mode === "corkboard" || group?.mode === "outliner";
  // Revisión conjunta: restaurar cualquiera de los documentos recarga el compuesto.
  const groupRevision = useEditorUi((s) => group?.nodeIds.map((id) => s.revisions[id] ?? 0).join(",") ?? "");

  const actions = ui.getState();
  const label = pane === "primary" ? "Panel principal" : "Panel secundario";

  return (
    <PaneContext value={pane}>
    <section
      aria-label={label}
      data-active={isActive || undefined}
      onPointerDownCapture={() => actions.setActivePane(pane)}
      onFocusCapture={() => actions.setActivePane(pane)}
      className="@container flex h-full min-h-0 min-w-0 flex-col bg-surface-0"
    >
      {!focusMode && (
        <header
          className={`flex h-9 shrink-0 items-center gap-2 border-b px-3.5 text-[12.5px] ${
            isSplit && isActive
              ? "border-line bg-canvas shadow-[inset_0_-2px_0_var(--color-accent)]"
              : isSplit
                ? "border-line bg-panel"
                : "border-line bg-canvas"
          }`}
        >
          {group && (scrivenings || board) ? (
            <GroupTitle group={group} />
          ) : node ? (
            <Trail id={node.id} />
          ) : (
            <span className="text-ink-muted">{isSplit ? label : "Sin documento"}</span>
          )}
          <span className="flex-1" />
          {node && nodeId && !scrivenings && !board && <SaveIndicator nodeId={nodeId} />}
          {group?.mode === "single" && <GroupNavigator pane={pane} group={group} current={nodeId} />}
          {group && !board && <ViewModeToggle pane={pane} mode={group.mode} />}
          {!isSplit && (
            <span className="hidden shrink-0 @xl:flex">
              <IconButton label="Dividir en vertical" onClick={() => actions.openSplit("vertical")}>
                <Columns2 className="size-4" />
              </IconButton>
              <IconButton label="Dividir en horizontal" onClick={() => actions.openSplit("horizontal")}>
                <Rows2 className="size-4" />
              </IconButton>
            </span>
          )}
          {isSplit && pane === "primary" && <OrientationToggle />}
          {((node && !board) || scrivenings) && (
            <IconButton label="Modo foco (Ctrl+Mayús+F)" onClick={() => actions.setFocusMode(true)}>
              <Maximize2 className="size-4" />
            </IconButton>
          )}
          {(isSplit || nodeId || group) && (
            <IconButton label={isSplit ? "Cerrar panel" : "Cerrar documento"} onClick={() => actions.closePane(pane)}>
              <X className="size-4" />
            </IconButton>
          )}
        </header>
      )}
      <div className="min-h-0 flex-1">
        {group?.mode === "corkboard" ? (
          <Corkboard key={group.key} pane={pane} items={group.items} />
        ) : group?.mode === "outliner" ? (
          <Outliner key={group.key} pane={pane} items={group.items} />
        ) : group && scrivenings ? (
          group.nodeIds.length > 0 ? (
            // La clave del grupo solo cambia si hay que recargar (otra selección,
            // documentos borrados o una instantánea restaurada); dividir una escena no.
            <ScriveningsEditor
              key={`${group.key}:${groupRevision}`}
              pane={pane}
              nodeIds={group.nodeIds}
              showToolbar={!focusMode}
            />
          ) : (
            <EmptyGroup />
          )
        ) : nodeId && node ? (
          // La revisión cambia al restaurar una instantánea: el editor se recrea con el texto nuevo.
          <div className="flex h-full min-h-0 flex-col">
            <SaveErrorBanner nodeId={nodeId} />
            <div className="min-h-0 flex-1">
              <RichEditor key={`${nodeId}:${revision}`} nodeId={nodeId} showToolbar={!focusMode} />
            </div>
          </div>
        ) : (
          <EmptyPane isSplit={isSplit} />
        )}
      </div>
    </section>
    </PaneContext>
  );
}

const MODES: { mode: ViewMode; label: string; short: string; icon: typeof FileText }[] = [
  { mode: "single", label: "Documento único", short: "Documento único", icon: FileText },
  { mode: "scrivenings", label: "Scrivenings: todos como un texto continuo", short: "Scrivenings", icon: Layers },
];

/**
 * Conmutador Documento único / Scrivenings; solo aparece con un grupo de texto
 * abierto (Corkboard y Outliner se eligen en el selector de vistas de la cabecera).
 */
function ViewModeToggle({ pane, mode }: { pane: PaneId; mode: ViewMode }) {
  const ui = useEditorStoreApi();
  return (
    <div role="group" aria-label="Modo de vista" className="flex shrink-0 gap-0.5 rounded-md bg-surface-1 p-0.5">
      {MODES.map(({ mode: value, label, short, icon: Icon }) => (
        <button
          key={value}
          type="button"
          title={label}
          aria-label={label}
          aria-pressed={mode === value}
          onClick={() => ui.getState().setViewMode(pane, value)}
          className="flex h-6 cursor-pointer items-center gap-1.5 rounded px-2 text-xs text-ink-muted hover:text-ink aria-pressed:bg-surface-0 aria-pressed:text-accent aria-pressed:shadow-(--shadow-tab)"
        >
          <Icon className="size-3.5" aria-hidden />
          <span aria-hidden className="hidden @5xl:inline">
            {short}
          </span>
        </button>
      ))}
    </div>
  );
}

/** En Documento único con un grupo: anterior / siguiente dentro del grupo. */
function GroupNavigator({ pane, group, current }: { pane: PaneId; group: DocumentGroup; current: string | null }) {
  const ui = useEditorStoreApi();
  const at = current ? group.nodeIds.indexOf(current) : -1;
  const go = (delta: number) => {
    const target = group.nodeIds[at + delta];
    if (target) ui.getState().setCurrent(pane, target);
  };
  return (
    <span className="flex shrink-0 items-center text-xs text-ink-muted">
      <IconButton label="Documento anterior del grupo" disabled={at <= 0} onClick={() => go(-1)}>
        <ChevronLeft className="size-4" />
      </IconButton>
      <span aria-label="Posición en el grupo">
        {at + 1} / {group.nodeIds.length}
      </span>
      <IconButton
        label="Documento siguiente del grupo"
        disabled={at === -1 || at >= group.nodeIds.length - 1}
        onClick={() => go(1)}
      >
        <ChevronRight className="size-4" />
      </IconButton>
    </span>
  );
}

const STATUS_RANK: Record<SaveState["status"], number> = { saved: 0, dirty: 1, saving: 2, error: 3 };

/** Título del grupo, estado de guardado conjunto y palabras totales. */
function GroupTitle({ group }: { group: DocumentGroup }) {
  const source = useBinder((s) => (group.sourceId ? s.index.nodes[group.sourceId] : undefined));
  const words = useBinder((s) =>
    group.nodeIds.reduce((sum, id) => sum + (s.snapshot?.wordCounts[id] ?? 0), 0),
  );
  const statuses = useEditorUi(useShallow((s) => group.nodeIds.map((id) => s.saveStates[id]?.status ?? "saved")));
  const worst = statuses.reduce<SaveState["status"]>((a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a), "saved");
  const count = group.nodeIds.length;
  const Icon = group.mode === "corkboard" ? LayoutGrid : group.mode === "outliner" ? ListTree : Layers;

  return (
    <>
      <Icon className="size-4 shrink-0 text-accent" aria-hidden />
      {source ? <Trail id={source.id} /> : <span className="font-semibold">Selección</span>}
      <span className="flex-1" />
      <span
        role="status"
        title={SAVE_LABELS[worst]}
        className={`flex shrink-0 items-center gap-1 text-xs ${worst === "error" ? "text-danger-ink" : "text-ink-muted"}`}
      >
        <SaveIcon status={worst} />
        <span className={worst === "saved" ? "sr-only" : ""}>{SAVE_LABELS[worst]}</span>
        <span className="hidden tabular-nums @xl:inline">
          {count} {count === 1 ? "documento" : "documentos"} · {formatWords(words)}
        </span>
      </span>
      {group.mode === "scrivenings" && (
        <span className="hidden shrink-0 items-center gap-1 text-xs text-ink-muted @4xl:flex" title="Dividir la escena en el cursor">
          <Scissors className="size-3.5" aria-hidden /> Ctrl+K
        </span>
      )}
    </>
  );
}

function SaveIcon({ status }: { status: SaveState["status"] }) {
  return {
    saved: <Check className="size-3.5" />,
    dirty: <PenLine className="size-3.5" />,
    saving: <LoaderCircle className="size-3.5 animate-spin" />,
    error: <CircleAlert className="size-3.5 text-danger-ink" />,
  }[status];
}

function EmptyGroup() {
  const hasScenes = useManuscriptHasScenes();
  if (!hasScenes) return <FirstSceneState />;
  return (
    <EmptyState title="Carpeta sin texto" body="Esta carpeta todavía no tiene documentos con texto. Crea una escena dentro desde el binder." />
  );
}

function OrientationToggle() {
  const ui = useEditorStoreApi();
  const orientation = useEditorUi((s) => s.orientation);
  const vertical = orientation === "vertical";
  return (
    <IconButton
      label={vertical ? "Apilar paneles" : "Paneles lado a lado"}
      onClick={() => ui.getState().setOrientation(vertical ? "horizontal" : "vertical")}
    >
      {vertical ? <Rows2 className="size-4" /> : <Columns2 className="size-4" />}
    </IconButton>
  );
}

const SAVE_LABELS: Record<SaveState["status"], string> = {
  saved: "Guardado",
  dirty: "Sin guardar",
  saving: "Guardando…",
  error: "Error al guardar",
};

/** Guardado, palabras y estado del documento, a la derecha de la ruta. */
function SaveIndicator({ nodeId }: { nodeId: string }) {
  const save = useEditorUi((s) => s.saveStates[nodeId]);
  const words = useBinder((s) => s.snapshot?.wordCounts[nodeId]);
  const statusId = useBinder((s) => s.index.nodes[nodeId]?.statusId);
  const status = useBinder((s) => s.snapshot?.taxonomy.statuses.find((t) => t.id === statusId)?.name);
  if (!save) return null;

  return (
    <span
      role="status"
      title={save.error?.message ?? SAVE_LABELS[save.status]}
      className={`flex shrink-0 items-center gap-1 text-xs tabular-nums ${save.status === "error" ? "text-danger-ink" : "text-ink-muted"}`}
    >
      <SaveIcon status={save.status} />
      <span className={save.status === "saved" ? "sr-only" : ""}>{SAVE_LABELS[save.status]}</span>
      <span className="hidden @md:inline">
        {words !== undefined && `${formatNumber(words)} ${words === 1 ? "palabra" : "palabras"}`}
        {status && ` • ${status}`}
      </span>
    </span>
  );
}

/** Ruta en el binder: «Acto I › Capítulo 1 › Escena 1». Cada tramo abre su carpeta. */
function Trail({ id }: { id: string }) {
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  // La raíz («Manuscrito») sobra: el binder ya la enseña.
  const parents = ancestorsOf(index, id).filter((a) => index.nodes[a]?.role == null);
  return (
    <nav aria-label="Ubicación" className="flex min-w-0 items-center gap-1.5">
      {parents.map((a) => (
        <span key={a} className="hidden min-w-0 shrink items-center gap-1.5 @lg:flex">
          <button
            type="button"
            onClick={() => binder.getState().select(a, "replace", [a])}
            className="max-w-40 cursor-pointer truncate text-ink-muted hover:text-ink hover:underline"
          >
            {index.nodes[a]!.title}
          </button>
          <ChevronRight className="size-3 shrink-0 text-ink-faint" aria-hidden />
        </span>
      ))}
      <span aria-current="location" className="truncate font-semibold">
        {index.nodes[id]?.title}
      </span>
    </nav>
  );
}

function EmptyPane({ isSplit }: { isSplit: boolean }) {
  const hasScenes = useManuscriptHasScenes();
  const loaded = useBinder((s) => s.snapshot !== null);
  if (!isSplit && loaded && !hasScenes) return <FirstSceneState />;
  return isSplit ? (
    <EmptyState
      title="Panel de referencia"
      body="Selecciona en el binder la escena, nota o ficha que quieras ver en este panel."
    />
  ) : (
    <EmptyState
      title="Elige qué escribir"
      body="Selecciona un documento del binder para empezar a escribir, o crea uno nuevo con el botón +."
    />
  );
}

/** Error al guardar (tablero p15), sin tecnicismos: el detalle queda en el título. */
function SaveErrorBanner({ nodeId }: { nodeId: string }) {
  const save = useEditorUi((s) => s.saveStates[nodeId]);
  const [retrying, setRetrying] = useState(false);
  if (save?.status !== "error") return null;
  return (
    <div role="alert" className="flex shrink-0 items-start gap-3 border-b border-danger-line bg-danger-tint px-5 py-3 text-[13px]">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-danger-ink" aria-hidden />
      <div className="min-w-0 flex-1" title={save.error?.message}>
        <p className="font-semibold text-danger-ink">No pudimos guardar tus últimos cambios</p>
        <p className="mt-0.5 text-ink-soft">
          Tu texto sigue a salvo en esta ventana. Comprueba que la carpeta del proyecto siga conectada y vuelve a intentarlo.
        </p>
      </div>
      <button
        type="button"
        className="btn btn-sm shrink-0"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          void autosaveRegistry.flushNode(nodeId).finally(() => setRetrying(false));
        }}
      >
        {retrying ? "Reintentando…" : "Reintentar"}
      </button>
    </div>
  );
}

/** Estado vacío del tablero (p15): icono en una baldosa, título serif y texto. */
function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="grid h-full place-items-center px-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <span className="grid size-[72px] place-items-center rounded-2xl bg-surface-1 text-ink-muted">
          <PenLine className="size-7" aria-hidden strokeWidth={1.6} />
        </span>
        <h2 className="serif-title text-xl">{title}</h2>
        <p className="text-[13.5px] leading-relaxed text-ink-muted">{body}</p>
      </div>
    </div>
  );
}
