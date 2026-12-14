# Origen de las skills instaladas (2026-12-13)

| Paquete | Repo | Commit | Skills |
|---|---|---|---|
| Jeffallan claude-skills (MIT) | https://github.com/jeffallan/claude-skills (plugin/skills/) | 06f89ec | 72 |
| Tauri 2 Claude Skill Package | https://github.com/OpenAEC-Foundation/Tauri-2-Claude-Skill-Package (skills/source/*/) | ebe35c0 | 27 (tauri-*) |
| Anthropic skills | https://github.com/anthropics/skills (skills/) | c82f95b | frontend-design, brand-guidelines |

Para actualizar: volver a clonar el repo y reemplazar las carpetas correspondientes.

## Depuración para skakespeare (2026-12-13)

Se conservaron 40 skills (39 instaladas + `contexto`) alineadas con el stack: Tauri v2 + Rust, TypeScript + React, SQLite/FTS5, Vitest/Playwright, GitHub Actions.
Las 62 descartadas (otros lenguajes/frameworks, cloud/K8s, ML, web con auth/servidor, Tauri móvil y migración v1→v2, etc.) se movieron a `../skills-descartadas/`; se pueden borrar o restaurar moviendo la carpeta de vuelta.
