// Tiempo de trabajo ACTIVO: solo cuenta el tiempo entre interacciones
// (teclear, hacer clic, desplazarse) separadas por menos de una pausa.
// Sin React ni Tauri: `now` es inyectable para los tests.

/** Sin interactuar más de esto, el reloj se para (ese hueco no cuenta). */
export const IDLE_MS = 5 * 60_000;
/** Sin interactuar más de esto, lo siguiente es una sesión nueva. */
export const SESSION_GAP_MS = 30 * 60_000;

/** Tiempo pendiente de anotar en el registro del proyecto. */
export interface PendingTime {
  activeSeconds: number;
  /** Primera anotación de una sesión: el backend la cuenta. */
  newSession: boolean;
}

export type ActivityResult = "continued" | "newSession";

export class ActivityClock {
  private last: number | null = null;
  private sessionMs = 0;
  /** Milisegundos activos aún no anotados. */
  private pendingMs = 0;
  private sessionAnnounced = false;

  constructor(private readonly now: () => number = Date.now) {}

  /** Una interacción. Devuelve si abre una sesión nueva. */
  activity(): ActivityResult {
    const t = this.now();
    const gap = this.last === null ? Infinity : t - this.last;
    this.last = t;
    if (gap > SESSION_GAP_MS) {
      this.sessionMs = 0;
      this.sessionAnnounced = false;
      return "newSession";
    }
    if (gap > 0 && gap <= IDLE_MS) {
      this.sessionMs += gap;
      this.pendingMs += gap;
    }
    return "continued";
  }

  /** Segundos activos de la sesión actual. */
  get sessionSeconds(): number {
    return Math.floor(this.sessionMs / 1000);
  }

  /** Segundos activos aún no anotados (se suman a los de hoy al mostrarlos). */
  get pendingSeconds(): number {
    return Math.floor(this.pendingMs / 1000);
  }

  /**
   * Lo pendiente en segundos enteros, que deja de estarlo (el resto de
   * milisegundos espera a la próxima vez). `null` si no hay nada que anotar.
   */
  take(): PendingTime | null {
    const seconds = Math.floor(this.pendingMs / 1000);
    // Una sesión sin tiempo activo (un clic suelto) no se anota.
    if (seconds === 0) return null;
    this.pendingMs -= seconds * 1000;
    const pending = { activeSeconds: seconds, newSession: !this.sessionAnnounced };
    this.sessionAnnounced = true;
    return pending;
  }

  /** Devuelve lo tomado si no se pudo anotar. */
  restore(pending: PendingTime): void {
    this.pendingMs += pending.activeSeconds * 1000;
    if (pending.newSession) this.sessionAnnounced = false;
  }
}
