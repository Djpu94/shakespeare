# skakespeare

Aplicación de escritorio *local-first* para escritores (Tauri v2 + React + SQLite): binder al estilo Scrivener, Plot Grid y Escaleta.

## Desarrollo

```bash
npm ci
npm run lint:setup     # una vez: instala ESLint (tools/eslint)
npm run tauri dev      # app con recarga en caliente
npm test               # Vitest
npm run typecheck      # TypeScript (tsc 7)
npm run lint           # ESLint
cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings
```

ESLint vive en `tools/eslint/` con su propio `package.json`. `typescript-eslint` necesita la API JS de TypeScript ≤ 6, y el proyecto usa TypeScript 7, que ya no la expone. Ahí, TypeScript 6 solo se usa para parsear; el typecheck lo hace `tsc` 7.

Las pruebas de integración de Rust (`src-tauri/src/integration_tests/`) recorren casos de uso completos sobre un proyecto real en disco y el índice SQLite. Entre otras cosas comprueban que el índice que se mantiene de forma incremental es idéntico, tabla a tabla, al que da reconstruirlo desde disco.

## Compilar y exportar el manuscrito

Botón **Compilar** de la cabecera. Se elige el alcance (manuscrito, carpeta o colección), se filtra por «Incluir en la compilación» y por estado, se asigna un *Section Layout* a cada tipo de sección (carpeta, capítulo, escena, nota) y se ve una vista previa (documento y estructura) antes de exportar a Markdown, HTML, DOCX o PDF.

- Backend en `src-tauri/src/exporter/` (puro, sin E/S) y `application/compile_service.rs` (lee el proyecto y escribe el archivo final).
- Compilar **solo lee** el proyecto. El archivo de salida se escribe de forma atómica y se rechaza si cae dentro de la carpeta del proyecto. La configuración se guarda en el almacenamiento local de la app, no en el proyecto.
- Crates, todas en Rust puro y sin dependencias del sistema: `pulldown-cmark` (Markdown → HTML y bloques), `zip` (paquete DOCX, solo *deflate*), `pdf-writer` + `ttf-parser` (PDF con la fuente Crimson Text incrustada, licencia SIL OFL, en `src-tauri/assets/fonts/`).
- Los cuatro exportadores se compilan siempre. No son *features* opcionales de Cargo porque `tauri dev` compila con `--no-default-features` y los desactivaría.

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
| `ci.yml` | pull requests y push a `main` (no si solo cambia documentación) | Frontend: `tsc`, ESLint, Vitest y build web. Rust en Linux, macOS y Windows: `cargo test` y compilación de prueba de Tauri (`--debug --no-bundle`); `fmt` y `clippy -D warnings` solo en Linux |
| `release.yml` | tag `v*` | Instaladores de Windows, macOS (ARM e Intel) y Linux en un release en borrador. Ver [docs/RELEASE.md](docs/RELEASE.md) |
| `docker.yml` | cambios en `Dockerfile`, o a mano | Imagen de herramientas (publicada en GHCR desde `main`) y paquetes Linux hechos en Docker |

- Cachés: npm (`setup-node`) y Cargo (`Swatinem/rust-cache`). La de Cargo solo se guarda desde `main`; los PR la reutilizan sin llenar el límite de 10 GB.
- Para ejecutar el CI en una rama sin PR: *Actions → CI → Run workflow*.
- Publicar una versión: `npm version X.Y.Z && git push --follow-tags`. Los detalles y la firma están en [docs/RELEASE.md](docs/RELEASE.md).
