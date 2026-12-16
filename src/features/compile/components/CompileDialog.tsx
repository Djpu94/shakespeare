import { CheckCircle2, FileOutput, RotateCcw, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import type { AppErrorPayload, CompileConfig, CompilePreview, CompileResult } from "../../../types/backend";
import { toAppError } from "../../../lib/tauri/call";
import { useBinder } from "../../binder/binderStore";
import { type CompileApi, tauriCompileApi } from "../compileApi";
import {
  EXCLUSION_LABELS,
  FORMAT_INFO,
  forgetConfig,
  formatBytes,
  loadStoredConfig,
  reconcileConfig,
  storeConfig,
  suggestFileName,
} from "../compileModel";
import { CompileOptions } from "./CompileOptions";

const PREVIEW_DELAY_MS = 350;

type Load<T> = { status: "loading" } | { status: "ready"; data: T } | { status: "error"; error: AppErrorPayload };

type ExportState =
  | { status: "idle" }
  | { status: "working" }
  | { status: "done"; result: CompileResult }
  | { status: "error"; error: AppErrorPayload };

/**
 * Diálogo «Compilar»: configuración a la izquierda y vista previa (documento
 * o estructura) a la derecha. La vista previa se recalcula al cambiar algo;
 * exportar pide la ruta con el diálogo nativo y el backend escribe el archivo.
 */
export function CompileDialog({
  projectId,
  onClose,
  api = tauriCompileApi,
}: {
  projectId: string;
  onClose(): void;
  api?: CompileApi;
}) {
  const binder = useBinder((s) => s.snapshot);
  const [config, setConfig] = useState<Load<CompileConfig>>({ status: "loading" });
  const [preview, setPreview] = useState<Load<CompilePreview> | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedLayout, setSelectedLayout] = useState("");
  const [tab, setTab] = useState<"document" | "structure">("document");
  const [exporting, setExporting] = useState<ExportState>({ status: "idle" });
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const request = useRef(0);

  // Configuración: la guardada para este proyecto o la del backend. Antes,
  // se guarda lo pendiente del editor para compilar el texto actual.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        await api.flushPending();
        const stored = loadStoredConfig(projectId);
        const initial = stored ?? (await api.defaults());
        if (cancelled) return;
        setConfig({ status: "ready", data: reconcileConfig(initial, binder) });
        setSelectedLayout(initial.assignments.chapter);
      } catch (error) {
        if (!cancelled) setConfig({ status: "error", error: toAppError(error) });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Solo al abrir: el binder no cambia con el diálogo abierto (es modal).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentario anterior
  }, [api, projectId]);

  // Vista previa con retardo; descarta respuestas de peticiones viejas.
  const current = config.status === "ready" ? config.data : null;
  useEffect(() => {
    if (!current) return;
    storeConfig(projectId, current);
    const id = ++request.current;
    const timer = setTimeout(() => {
      // La vista previa anterior se mantiene visible mientras llega la nueva.
      setRefreshing(true);
      const settle = (next: Load<CompilePreview>) => {
        if (id !== request.current) return;
        setPreview(next);
        setRefreshing(false);
      };
      api.preview(current).then(
        (data) => settle({ status: "ready", data }),
        (error) => settle({ status: "error", error: toAppError(error) }),
      );
    }, PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [api, projectId, current]);

  // Foco dentro del diálogo y de vuelta donde estaba al cerrarlo.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus?.();
  }, []);

  const update = (next: CompileConfig) => {
    setConfig({ status: "ready", data: next });
    if (exporting.status !== "working") setExporting({ status: "idle" });
  };

  const reset = async () => {
    forgetConfig(projectId);
    try {
      const defaults = await api.defaults();
      update(defaults);
      setSelectedLayout(defaults.assignments.chapter);
    } catch (error) {
      setExporting({ status: "error", error: toAppError(error) });
    }
  };

  const runExport = async () => {
    if (!current) return;
    setExporting({ status: "working" });
    try {
      await api.flushPending();
      const path = await api.pickOutput(current.format, suggestFileName(current.document.title, current.format));
      if (!path) {
        setExporting({ status: "idle" });
        return;
      }
      setExporting({ status: "done", result: await api.run(current, path) });
    } catch (error) {
      setExporting({ status: "error", error: toAppError(error) });
    }
  };

  const ready = preview?.status === "ready" ? preview.data : null;
  const empty = ready !== null && ready.sections === 0;

  return (
    <div
      className="overlay fixed inset-0 z-50 grid place-items-center p-6"
      onMouseDown={() => exporting.status !== "working" && onClose()}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && exporting.status !== "working") {
            e.stopPropagation();
            onClose();
          }
        }}
        className="dlg flex h-full max-h-[52rem] w-full max-w-6xl flex-col overflow-hidden outline-none"
      >
        <header className="flex items-center gap-3 border-b border-line px-6 py-4">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent-strong">
            <FileOutput className="size-[18px]" />
          </span>
          <h2 id={titleId} className="min-w-0 flex-1 truncate font-serif text-[22px] font-semibold">
            Compilar manuscrito
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            disabled={exporting.status === "working"}
            className="btn-ghost btn-icon btn disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </header>

        {config.status === "loading" && <p className="p-6 text-sm text-ink-muted">Preparando…</p>}
        {config.status === "error" && (
          <p role="alert" className="p-6 text-sm text-danger-ink">
            No se pudo cargar la configuración: {config.error.message}
          </p>
        )}
        {current && (
          <div className="flex min-h-0 flex-1">
            <div className="w-[23rem] shrink-0 overflow-y-auto border-r border-line bg-panel">
              <CompileOptions
                config={current}
                onChange={update}
                binder={binder}
                selectedLayout={selectedLayout}
                onSelectLayout={setSelectedLayout}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col bg-canvas">
              <div className="flex items-center gap-3 border-b border-line px-4 py-2.5">
                <div role="tablist" aria-label="Vista previa" className="seg seg-sm">
                  {(
                    [
                      ["document", "Documento"],
                      ["structure", "Estructura"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={tab === id}
                      onClick={() => setTab(id)}
                      className="seg-tab"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="flex-1" />
                <span aria-live="polite" className="text-xs text-ink-muted">
                  {refreshing && !ready && "Generando vista previa…"}
                  {refreshing && ready && "Actualizando… · "}
                  {ready &&
                    `${ready.sections.toLocaleString("es")} ${ready.sections === 1 ? "sección" : "secciones"} · ${ready.wordCount.toLocaleString("es")} palabras`}
                </span>
              </div>
              <div className="min-h-0 flex-1">
                {preview?.status === "error" && (
                  <p role="alert" className="p-6 text-sm text-danger-ink">
                    {preview.error.message}
                  </p>
                )}
                {ready && empty && (
                  <p className="p-6 text-sm text-ink-muted">
                    Nada que compilar con este alcance y estos filtros. Revisa la pestaña Estructura.
                  </p>
                )}
                {ready && tab === "document" && !empty && (
                  // Sin `allow-scripts`: el HTML generado no tiene scripts y no puede ejecutarlos.
                  <iframe title="Vista previa del documento" sandbox="" srcDoc={ready.html} className="size-full border-0 bg-canvas" />
                )}
                {ready && tab === "structure" && <StructureList preview={ready} />}
              </div>
            </div>
          </div>
        )}

        <footer className="flex items-center gap-3 border-t border-line bg-panel px-6 py-3.5">
          <button
            type="button"
            onClick={() => void reset()}
            disabled={!current || exporting.status === "working"}
            className="btn btn-sm btn-ghost disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" /> Restablecer
          </button>
          <div aria-live="polite" className="min-w-0 flex-1 truncate text-xs">
            {exporting.status === "working" && <span className="text-ink-muted">Compilando…</span>}
            {exporting.status === "error" && (
              <span role="alert" className="text-danger-ink">
                No se pudo exportar: {exporting.error.message}
              </span>
            )}
            {exporting.status === "done" && (
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-accent-strong" title={exporting.result.path}>
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span className="truncate">
                    Guardado en {exporting.result.path} · {exporting.result.wordCount.toLocaleString("es")} palabras ·{" "}
                    {formatBytes(exporting.result.bytes)}
                  </span>
                </span>
                {exporting.result.warnings.map((warning) => (
                  <span key={warning} className="truncate text-warn-ink" title={warning}>
                    Aviso: {warning}
                  </span>
                ))}
              </span>
            )}
            {exporting.status === "idle" && (
              <span className="text-ink-muted">Los archivos del proyecto no se modifican al compilar.</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={exporting.status === "working"}
            className="btn disabled:opacity-50"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={!current || exporting.status === "working" || empty || preview?.status === "error"}
            onClick={() => void runExport()}
            className="btn btn-primary disabled:opacity-50"
          >
            <FileOutput className="size-4" />
            Exportar {current ? FORMAT_INFO[current.format].label : ""}…
          </button>
        </footer>
      </div>
    </div>
  );
}

function StructureList({ preview }: { preview: CompilePreview }) {
  if (preview.entries.length === 0) return <p className="p-6 text-sm text-ink-muted">El alcance está vacío.</p>;
  return (
    <ul aria-label="Estructura de la compilación" className="h-full overflow-y-auto py-2 text-sm">
      {preview.entries.map((entry) => (
        <li
          key={entry.nodeId}
          data-included={entry.included}
          className={`flex items-baseline gap-3 border-b border-line-soft px-5 py-1.5 ${entry.included ? "" : "text-ink-muted/60"}`}
          style={{ paddingLeft: `${1 + entry.depth * 1.25}rem` }}
        >
          <span className={`min-w-0 flex-1 truncate ${entry.included ? "" : "line-through"}`}>
            {entry.title}
            {entry.heading && entry.heading !== entry.title && <span className="ml-2 text-xs text-ink-muted">→ «{entry.heading}»</span>}
          </span>
          <span className="shrink-0 text-xs text-ink-muted">
            {entry.included
              ? `${entry.layoutName ?? ""}${entry.textIncluded ? "" : " · solo título"}`
              : entry.exclusion
                ? EXCLUSION_LABELS[entry.exclusion]
                : ""}
          </span>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-ink-muted">
            {entry.included && entry.textIncluded ? entry.wordCount.toLocaleString("es") : "—"}
          </span>
        </li>
      ))}
    </ul>
  );
}
