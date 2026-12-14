# skakespeare

Aplicación de escritorio *local-first* para escritores (Tauri v2 + React + SQLite): binder al estilo Scrivener, Plot Grid y Escaleta.

## Desarrollo

```bash
npm ci
npm run tauri dev      # app con recarga en caliente
npm test               # Vitest
npm run typecheck      # TypeScript
cd src-tauri && cargo test
```

## Compilar con Docker (sin instalar Rust)

La imagen contiene Rust, Node y las dependencias de WebKitGTK necesarias para compilar en Linux.

```bash
# Comprobación completa: typecheck, Vitest, build web, cargo test y clippy
docker build --target test .

# Paquetes Linux (.deb y .AppImage) exportados a ./out
docker build --target artifacts --output type=local,dest=out .

# Solo la imagen de herramientas
docker build --target toolchain -t skakespeare-builder .
```

## CI/CD (GitHub Actions)

| Workflow | Cuándo | Qué hace |
|---|---|---|
| `ci.yml` | push a `main` y `feature/**`, pull requests | Frontend (typecheck, Vitest, build), Rust (`fmt`, `clippy -D warnings`, `test`), imagen Docker y paquetes Linux como artefactos |
| `release.yml` | tag `v*` | Instaladores de Windows, macOS (ARM e Intel) y Linux en un release en borrador |

- La imagen `ghcr.io/<owner>/skakespeare-builder` se publica en GHCR solo desde `main` (etiquetas `latest` y `sha-…`).
- Las ramas que todavía no contienen la app (sin `package.json` o `src-tauri/Cargo.toml`) solo construyen la imagen de herramientas.
- Para publicar una versión: actualiza `version` en `src-tauri/tauri.conf.json` y `package.json`, crea el tag `vX.Y.Z` y haz push del tag.

Los instaladores no están firmados. Windows SmartScreen y macOS Gatekeeper mostrarán un aviso hasta que se configuren los certificados de firma.
