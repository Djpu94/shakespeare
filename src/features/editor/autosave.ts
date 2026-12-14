import { toAppError } from "../../lib/tauri/call";
import type { AppErrorKind, AppErrorPayload, DocumentSaved } from "../../types/backend";

export type SaveStatus = "saved" | "dirty" | "saving" | "error";

export interface SaveState {
  status: SaveStatus;
  error: AppErrorPayload | null;
  savedAt: string | null;
  /** Recuento según el último guardado (o la carga). */
  wordCount: number | null;
}

export interface AutosaverOptions {
  nodeId: string;
  save(nodeId: string, body: string): Promise<DocumentSaved>;
  /** Pausa sin cambios tras la que se guarda. */
  delayMs?: number;
  /** Espera antes de reintentar un guardado fallido. */
  retryMs?: number;
  onState?(state: SaveState): void;
  onSaved?(result: DocumentSaved): void;
  /** El texto volvió a ser el que consta en disco (p. ej. pegar y deshacer). */
  onUnchanged?(nodeId: string): void;
  /** Ya desacoplado del editor y sin nada pendiente: puede olvidarse. */
  onRetired?(): void;
}

export const AUTOSAVE_DELAY_MS = 600;
const RETRY_DELAY_MS = 3000;

/** Errores en los que reintentar no sirve (el nodo ya no existe, es una carpeta...). */
const FATAL_ERRORS: ReadonlySet<AppErrorKind> = new Set(["nodeNotFound", "notADocument", "noProjectOpen"]);

/**
 * Autoguardado de un documento, sin React.
 *
 * - `markDirty()` es O(1): no serializa el documento. El Markdown se obtiene
 *   de la fuente (`attach`) solo cuando vence el *debounce* o al hacer `flush`.
 * - Como mucho un guardado en vuelo: los siguientes se encadenan, así que
 *   un texto antiguo nunca pisa a uno más reciente.
 * - `detach()` captura el texto *en ese momento* (el editor puede destruirse
 *   justo después) y lo guarda.
 * - Un fallo transitorio conserva el texto no guardado y reintenta.
 */
export class DocumentAutosaver {
  readonly nodeId: string;
  private readonly options: AutosaverOptions;
  private source: (() => string) | null = null;
  /** Último texto que consta en disco. */
  private baseline: string;
  /** Texto capturado cuyo guardado falló y aún no se ha reintentado. */
  private unsaved: string | null = null;
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private chain: Promise<void> = Promise.resolve();
  private state: SaveState;

  constructor(options: AutosaverOptions, baseline: string, wordCount: number | null = null) {
    this.nodeId = options.nodeId;
    this.options = options;
    this.baseline = baseline;
    this.state = { status: "saved", error: null, savedAt: null, wordCount };
  }

  get saveState(): SaveState {
    return this.state;
  }

  get hasPendingChanges(): boolean {
    return this.dirty || this.unsaved !== null;
  }

  attach(source: () => string, baseline?: string): void {
    this.source = source;
    if (baseline !== undefined && !this.hasPendingChanges) this.baseline = baseline;
  }

  markDirty(): void {
    if (!this.source) return;
    this.dirty = true;
    if (this.state.status !== "saving") this.emit({ status: "dirty" });
    this.schedule(this.options.delayMs ?? AUTOSAVE_DELAY_MS);
  }

  /** Guarda ya lo pendiente; se resuelve cuando no queda nada en vuelo. Nunca rechaza. */
  flush(): Promise<void> {
    this.clearTimer();
    const body = this.capture();
    if (body !== null) this.enqueue(body);
    return this.chain;
  }

  /**
   * Olvida los cambios pendientes sin guardarlos. Solo tras sustituir el
   * documento en disco (restaurar una instantánea): guardarlos pisaría lo restaurado.
   */
  discard(): void {
    this.clearTimer();
    this.dirty = false;
    this.unsaved = null;
    this.emit({ status: "saved", error: null });
  }

  /** Último guardado del editor que se desmonta. */
  detach(): Promise<void> {
    const done = this.flush();
    this.source = null;
    void done.then(() => this.retireIfIdle());
    return done;
  }

  private capture(): string | null {
    if (this.dirty && this.source) {
      this.dirty = false;
      this.unsaved = null;
      return this.source();
    }
    const pending = this.unsaved;
    this.unsaved = null;
    return pending;
  }

  private enqueue(body: string): void {
    this.chain = this.chain.then(() => this.persist(body));
  }

  private async persist(body: string): Promise<void> {
    if (body === this.baseline) {
      this.options.onUnchanged?.(this.nodeId);
      if (!this.dirty) this.emit({ status: "saved", error: null });
      return;
    }
    this.emit({ status: "saving", error: null });
    try {
      const result = await this.options.save(this.nodeId, body);
      this.baseline = body;
      this.options.onSaved?.(result);
      this.emit({
        status: this.dirty ? "dirty" : "saved",
        error: null,
        savedAt: result.savedAt,
        wordCount: result.wordCount,
      });
    } catch (raw) {
      const error = toAppError(raw);
      // Si mientras tanto se siguió escribiendo, el próximo guardado ya lleva ese texto.
      if (!this.dirty) this.unsaved = body;
      this.emit({ status: "error", error });
      if (!FATAL_ERRORS.has(error.kind)) this.schedule(this.options.retryMs ?? RETRY_DELAY_MS);
    }
  }

  private schedule(delay: number): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.flush().then(() => this.retireIfIdle());
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private retireIfIdle(): void {
    if (!this.source && !this.hasPendingChanges && this.timer === null) this.options.onRetired?.();
  }

  private emit(patch: Partial<SaveState>): void {
    const next = { ...this.state, ...patch };
    const changed = (Object.keys(next) as (keyof SaveState)[]).some((k) => next[k] !== this.state[k]);
    if (!changed) return;
    this.state = next;
    this.options.onState?.(next);
  }
}

/** Autoguardados vivos, para guardarlo todo antes de cerrar la ventana o el proyecto. */
export class AutosaveRegistry {
  private readonly savers = new Set<DocumentAutosaver>();
  /** Otros guardados diferidos (fichas de la biblia, Snowflake) que también deben vaciarse. */
  private readonly flushers = new Set<() => Promise<void>>();

  /** Registra un guardado más para `flushAll`; devuelve cómo quitarlo. */
  addFlusher(flush: () => Promise<void>): () => void {
    this.flushers.add(flush);
    return () => this.flushers.delete(flush);
  }

  add(saver: DocumentAutosaver): void {
    this.savers.add(saver);
  }

  remove(saver: DocumentAutosaver): void {
    this.savers.delete(saver);
  }

  get size(): number {
    return this.savers.size;
  }

  async flushAll(): Promise<void> {
    await Promise.all([
      ...[...this.savers].map((saver) => saver.flush()),
      ...[...this.flushers].map((flush) => flush()),
    ]);
  }

  discardNode(nodeId: string): void {
    for (const saver of this.savers) if (saver.nodeId === nodeId) saver.discard();
  }

  /** Guarda lo pendiente de un documento (incluido un editor recién cerrado). */
  async flushNode(nodeId: string): Promise<void> {
    await Promise.all([...this.savers].filter((s) => s.nodeId === nodeId).map((s) => s.flush()));
  }
}

export const autosaveRegistry = new AutosaveRegistry();
