import { useEffect, useState } from "react";

import { call } from "../../lib/tauri/call";
import type { ProjectPeek } from "../../types/backend";

/** Resumen (palabras, escenas, tramas…) de cada proyecto sin abrirlo; `null` si no se pudo leer. */
export function usePeeks(paths: readonly string[]): Readonly<Record<string, ProjectPeek | null>> {
  const [peeks, setPeeks] = useState<Record<string, ProjectPeek | null>>({});
  const key = paths.join("\n");
  useEffect(() => {
    let alive = true;
    // De una en una: cada lectura recorre una carpeta y el lanzador no tiene prisa.
    void (async () => {
      for (const path of key.split("\n").filter(Boolean)) {
        const peek = await call("peek_project", { path }).catch(() => null);
        if (!alive) return;
        setPeeks((all) => ({ ...all, [path]: peek }));
      }
    })();
    return () => {
      alive = false;
    };
  }, [key]);
  return peeks;
}
