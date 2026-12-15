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
      className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6"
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
        className="flex h-full max-h-[52rem] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-line bg-surface-1 shadow-2xl outline-none"
      >
        <header className="flex items-center gap-3 border-b border-line px-4 py-3">
          <FileOutput className="size-4 text-accent" aria-hidden />
          <h2 id={titleId} className="min-w-0 flex-1 truncate font-medium">
            Compilar manuscrito
          </h2>
          <button
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
            disabled={exporting.status === "working"}
            className="grid size-7 place-items-center rounded-md text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </header>

        {config.status === "loading" && <p className="p-6 text-sm text-ink-muted">Preparando…</p>}
        {config.status === "error" && (
          <p role="alert" className="p-6 text-sm text-rose-300">
            No se pudo cargar la configuración: {config.error.message}
          </p>
        )}
        {current && (
          <div className="flex min-h-0 flex-1">
            <div className="w-[23rem] shrink-0 overflow-y-auto border-r border-line">
              <CompileOptions
                config={current}
                onChange={update}
                binder={binder}
                selectedLayout={selectedLayout}
                onSelectLayout={setSelectedLayout}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col bg-surface-0">
              <div className="flex items-center gap-3 border-b border-line px-4 py-2">
                <div role="tablist" aria-label="Vista previa" className="flex gap-1 rounded-lg bg-surface-2 p-0.5">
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
                      className={`rounded-md px-2.5 py-0.5 text-xs ${tab === id ? "bg-surface-3 text-ink" : "text-ink-muted hover:text-ink"}`}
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
                  <p role="alert" className="p-6 text-sm text-rose-300">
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
                  <iframe title="Vista previa del documento" sandbox="" srcDoc={ready.html} className="size-full border-0 bg-[#f4f1ea]" />
                )}
                {ready && tab === "structure" && <StructureList preview={ready} />}
              </div>
            </div>
          </div>
        )}

        <footer className="flex items-center gap-3 border-t border-line px-4 py-3">
          <button
            type="button"
            onClick={() => void reset()}
            disabled={!current || exporting.status === "working"}
            className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
          >
            <RotateCcw className="size-3.5" /> Restablecer
          </button>
          <div aria-live="polite" className="min-w-0 flex-1 truncate text-xs">
            {exporting.status === "working" && <span className="text-ink-muted">Compilando…</span>}
            {exporting.status === "error" && (
              <span role="alert" className="text-rose-300">
                No se pudo exportar: {exporting.error.message}
              </span>
            )}
            {exporting.status === "done" && (
              <span className="flex flex-col gap-0.5">
                <span className="flex items-center gap-1.5 text-emerald-300" title={exporting.result.path}>
                  <CheckCircle2 className="size-3.5 shrink-0" />
                  <span className="truncate">
                    Guardado en {exporting.result.path} · {exporting.result.wordCount.toLocaleString("es")} palabras ·{" "}
                    {formatBytes(exporting.result.bytes)}
                  </span>
                </span>
                {exporting.result.warnings.map((warning) => (
                  <span key={warning} className="truncate text-highlight" title={warning}>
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
            className="rounded-md px-3 py-1.5 text-sm text-ink-muted hover:bg-surface-2 hover:text-ink disabled:opacity-50"
          >
            Cerrar
          </button>
          <button
            type="button"
            disabled={!current || exporting.status === "working" || empty || preview?.status === "error"}
            onClick={() => void runExport()}
            className="flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-sm font-semibold text-accent-ink hover:bg-accent/90 disabled:opacity-50"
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
          className={`flex items-baseline gap-3 px-4 py-1 ${entry.included ? "" : "text-ink-muted/60"}`}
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
