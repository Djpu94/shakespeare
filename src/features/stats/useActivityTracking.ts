import { useEffect } from "react";

import type { StatsStore } from "./statsStore";

/** Cada cuánto se refresca el reloj en pantalla. */
const TICK_MS = 15_000;
/** Cada cuánto se anota el tiempo activo en el registro del proyecto. */
const FLUSH_MS = 60_000;

const ACTIVITY_EVENTS = ["keydown", "pointerdown", "wheel"] as const;

/**
 * Mide el tiempo activo del proyecto abierto (`project`; otro valor reinicia): cualquier tecla,
 * clic o desplazamiento en la ventana es actividad. El tiempo se anota cada
 * minuto, al ocultar la ventana y al cerrar el proyecto.
 */
export function useActivityTracking(store: StatsStore, project: object | null): void {
  useEffect(() => {
    if (!project) return;
    const { recordActivity, tick, flushTime } = store.getState();
    const onActivity = () => recordActivity();
    const onHidden = () => {
      if (document.visibilityState === "hidden") void flushTime();
    };
    const onUnload = () => void flushTime();

    for (const type of ACTIVITY_EVENTS) window.addEventListener(type, onActivity, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onHidden);
    window.addEventListener("pagehide", onUnload);
    const ticker = setInterval(tick, TICK_MS);
    const flusher = setInterval(() => void flushTime(), FLUSH_MS);

    return () => {
      for (const type of ACTIVITY_EVENTS) window.removeEventListener(type, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", onHidden);
      window.removeEventListener("pagehide", onUnload);
      clearInterval(ticker);
      clearInterval(flusher);
      void flushTime();
    };
  }, [store, project]);
}
