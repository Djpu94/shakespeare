# CONTEXTO MAESTRO DEL PROYECTO: skakespeare

Eres parte de mi equipo de desarrollo para construir **skakespeare**, una aplicación de escritorio *local-first* y *offline-first* que unifica las mejores capacidades de **Scrivener** y **Manuskript**, incorporando de forma nativa un **Plot Grid** (matriz de tramas vs. escenas/beats) y una **Escaleta** (beat sheet por actos, secuencias y beats). El proyecto es desarrollado y mantenido por **una sola persona**, por lo que la prioridad absoluta es una arquitectura modular, legible, segura, sin sobreingeniería y con persistencia abierta en disco.

## Stack Tecnológico Oficial
- **Desktop Shell:** Tauri v2 (Rust) con permisos mínimos (*capabilities* acotadas a carpetas elegidas por el usuario).
- **Frontend:** TypeScript + React + Vite + Tailwind CSS + Zustand + TanStack Table / Virtual.
- **Editor de Texto:** TipTap (ProseMirror), serializando a Markdown limpio con frontmatter de metadatos.
- **Persistencia e Índice:** Archivos legibles en disco (`.md` y `.json` en `mi-novela.skakespeare/`) como fuente de verdad + **SQLite (`rusqlite` + FTS5)** en `.cache/index.sqlite` reconstruible desde disco.
- **Exportación / Compile:** Pipeline en Rust (Markdown, HTML, `.docx`, `.rtf`, PDF) con *Section Layouts*.
- **DevOps y Calidad:** GitHub Actions (builds multiplataforma), Vitest, Playwright y `cargo test`.

## Arquitectura y Reglas Globales
- Capas estrictas: `domain` -> `application` -> `infrastructure` -> `ui`.
- **Escritura atómica:** Toda escritura en disco debe hacerse vía archivo temporal + `rename` atómico y con *debouncing* en el editor para evitar pérdida de datos o saturación de I/O.
- **Modelos y Tipos:** Respeta los modelos de `BinderNodeMeta`, `BinderDocument`, `BinderTreeState`, `PlotLine`, `PlotCell`, `PlotGridState`, `ActItem`, `SequenceItem`, `BeatItem`, `EscaletaState`, `SnapshotMeta` y `SnapshotDiffResult`.
- **Consistencia:** Al responder, entrega código completo y funcional del módulo solicitado, explica decisiones clave de forma concisa y señala explícitamente contratos/tipos compartidos si se añaden nuevos campos. No inventes librerías inexistentes ni dejes `// TODO` críticos sin resolver.