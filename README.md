# skakespeare

**Entorno de escritura de escritorio para novela, guion y ensayo.** Reúne en una sola ventana el manuscrito, la estructura de la historia y sus personajes, y lo guarda todo en tu equipo, en archivos que cualquier editor de texto puede abrir.

Combina el *binder* y la compilación al estilo de Scrivener con la planificación narrativa de Manuskript, y añade dos herramientas propias: el **Plot Grid** (escenas × tramas) y la **Escaleta** (actos › secuencias › beats).

| | |
|---|---|
| **Versión** | 0.1.0, en desarrollo |
| **Plataformas** | Windows, macOS (Apple Silicon e Intel) y Linux |
| **Tecnología** | Tauri 2, Rust, React 19, TypeScript 7, TipTap y SQLite |
| **Conexión** | No la necesita: sin cuentas, sin servidor y sin telemetría |
| **Idioma** | Español |

## Contenido

1. [Objetivos](#objetivos)
2. [Funcionalidades](#funcionalidades)
3. [Primeros pasos](#primeros-pasos)
4. [Atajos de teclado](#atajos-de-teclado)
5. [Formato del proyecto en disco](#formato-del-proyecto-en-disco)
6. [Arquitectura](#arquitectura)
7. [Integridad de los datos](#integridad-de-los-datos)
8. [Seguridad y privacidad](#seguridad-y-privacidad)
9. [Diseño de la interfaz](#diseño-de-la-interfaz)
10. [Desarrollo](#desarrollo)
11. [Pruebas y calidad](#pruebas-y-calidad)
12. [CI/CD y publicación](#cicd-y-publicación)
13. [Limitaciones conocidas](#limitaciones-conocidas)
14. [Licencia](#licencia)

---

## Objetivos

### Qué problema resuelve

Escribir una obra larga suele repartir el trabajo entre un procesador de textos, una hoja de cálculo para las tramas, notas sueltas de personajes y copias de seguridad hechas a mano. skakespeare une esas piezas: una escena es **el mismo elemento** en el editor, en el tablero, en la cuadrícula de tramas y en la escaleta. Si la renombras o la mueves en un sitio, cambia en todos.

### Principios

- **Tus textos son tuyos.** El manuscrito es Markdown y el resto es JSON, dentro de una carpeta normal. Puedes copiarla, respaldarla o versionarla con Git.
- **Local y sin conexión.** Ninguna función depende de internet.
- **No perder texto.** Autoguardado, escritura atómica, instantáneas inmutables y papelera.
- **Planificar y escribir en el mismo lugar.** La estructura enlaza con las escenas reales en vez de vivir en un documento aparte.
- **Métricas honestas.** Pegar o mover texto no cuenta como escribir, y dejar la ventana abierta no cuenta como trabajar.
- **Mantenible por una sola persona.** Capas claras, pocas dependencias y ninguna abstracción sin un uso real.

### Qué no pretende ser

- Un editor colaborativo ni un servicio en la nube.
- Un maquetador profesional: exporta un manuscrito limpio, no sustituye a InDesign.
- Un generador de texto: no incluye asistentes de IA.

---

## Funcionalidades

### Inicio y proyectos

- **Lanzador** con el último proyecto, los recientes (hasta 12), búsqueda, filtro por tipo y proyectos fijados. Avisa si una carpeta se movió o ya no está.
- **Asistente de proyecto nuevo** en tres pasos: lo básico, estructura y revisión. Permite elegir tipo (novela, guion, ensayo o en blanco), premisa, plantilla de escaleta y objetivo de palabras.
- **Explorador «Abrir proyecto»** con lugares habituales, historial y búsqueda. Muestra una vista previa (palabras, meta, escenas, personajes, tramas y esquema) sin abrir el proyecto.

Un proyecto nuevo incluye seis carpetas del sistema (Manuscrito, Personajes, Mundo, Investigación, Plantillas y Papelera), un capítulo con una escena vacía, etiquetas y estados iniciales y una escaleta.

### Binder

El árbol que organiza todo el proyecto.

- Tipos de elemento: carpeta, capítulo, escena, personaje, lugar y nota.
- Crear, renombrar, arrastrar, duplicar con su contenido y seleccionar varios.
- **Papelera** que recuerda la ubicación original. El borrado definitivo solo es posible desde ella.
- **Metadatos** por elemento: sinopsis, etiqueta, estado, palabras clave, objetivo de palabras e «Incluir en la compilación».
- **Colecciones** manuales (una lista elegida) o inteligentes (reglas por tipo, etiqueta, estado, palabra clave, título, texto, ubicación o compilación, combinadas con «todas» o «alguna»).
- **Búsqueda** por título o en el texto completo. No distingue tildes: `cancion` encuentra «canción».

### Editor

- Texto enriquecido sobre TipTap: tres niveles de título, negrita, cursiva, tachado, código, listas, citas, enlaces y separadores. Todo tiene equivalente en Markdown estándar; por eso **no hay subrayado**.
- **Autoguardado** tras 600 ms sin escribir, al cambiar de documento y al cerrar la ventana. `Ctrl+S` solo lo adelanta.
- **Editor dividido**: dos paneles, en vertical u horizontal, cada uno con su documento, desplazamiento e historial.
- **Scrivenings**: varios documentos como un texto continuo. Cada fragmento se sigue guardando en su propio archivo, y `Ctrl+K` divide una escena por el cursor.
- **Modo foco**: oculta la interfaz, atenúa los párrafos inactivos, permite ajustar el ancho (480–1200 px) y ofrece desplazamiento de máquina de escribir.
- **Temas de lectura**: Claro, Sepia y Noche.
- **Inspector** con los metadatos del documento, sus tramas, beats y personajes, y sus instantáneas.

### Corkboard y Outliner

- **Corkboard**: una tarjeta por escena con sinopsis y estado. Reordenar tarjetas reordena el manuscrito.
- **Outliner**: tabla editable en el sitio, con columnas configurables (sinopsis, palabras, objetivo, progreso, etiqueta, estado, palabras clave y modificación), ordenación y filas virtualizadas.

### Plot Grid

Una matriz con las escenas en filas, en orden de lectura, y las tramas en columnas.

- Cada celda recoge el **papel** de la trama en la escena (planteamiento, escalada, punto medio, giro, crisis, resolución, mención o ninguno), un resumen de hasta 280 caracteres, una **intensidad** de 1 a 5 y los personajes implicados.
- Las tramas tienen categoría (principal, subtrama, arco de personaje o tema), color, resolución prevista y un máximo de escenas seguidas que pueden estar ausentes.
- **Alertas de coherencia**: tramas ausentes demasiado tiempo, escenas sin ninguna trama activa, tramas sin resolver, que siguen después de su resolución o que aún no aparecen.
- Se recorre con las flechas. Reordenar filas cambia el orden real en el binder.

### Escaleta

La estructura dramática en tres niveles: **actos › secuencias › beats**.

- Plantillas: tres actos, *Save the Cat* (15 beats), viaje del héroe (12 etapas) o libre.
- Cada beat admite objetivo, conflicto, desenlace, punto de vista, lugar, tiempo narrativo y extensión estimada.
- **Enlace en ambos sentidos con el manuscrito**: vincula escenas existentes o crea la escena desde el beat, colocada donde le corresponde.
- Compara el peso previsto de cada acto con las palabras estimadas y las ya escritas.
- Las referencias a elementos borrados **se marcan, no se eliminan**: si restauras la escena, el enlace vuelve. La limpieza es siempre a petición.

### Personajes y mundo

- **Personajes**: papel, motivación, meta, conflicto, arco, resumen, notas, escenas y tramas.
- **Mundo**: lugares, culturas, organizaciones, sistemas, historia y objetos, con descripción, reglas y relaciones con otras fichas.
- El nombre de una ficha es el título de su elemento en el binder, así que renombrar actualiza todas las vistas.

### Método Snowflake

Un asistente de cinco pasos: premisa, párrafo de cinco frases, personajes, sinopsis extendida y lista de escenas. Desde él se pueden:

- **Generar escenas** en el binder, vinculadas a su trama y a su personaje.
- **Generar la escaleta** y la trama principal a partir del párrafo.

Repetir la generación actualiza lo ya creado sin duplicarlo, y respeta las sinopsis que hayas cambiado a mano.

### Instantáneas

- Copias inmutables de un documento, con etiqueta opcional.
- **Comparación** con el borrador actual, por líneas y con las palabras cambiadas resaltadas.
- **Restauración segura**: si el borrador actual no está ya guardado en otra instantánea, antes se crea una automática.

### Objetivos y estadísticas

- Objetivos de manuscrito, diario (palabras o minutos; basta cumplir uno), de sesión y por documento.
- Rachas con hasta tres días de descanso por semana que no las rompen.
- **Palabras tecleadas**: lo pegado se muestra aparte. Mover texto o restaurar una instantánea no suma.
- **Tiempo activo**: el reloj se detiene tras 5 minutos sin actividad, y una pausa de más de 30 abre una sesión nueva.

### Compilar y exportar

Convierte el manuscrito en un solo archivo **DOCX, PDF, HTML o Markdown**.

- **Alcance**: el manuscrito, una carpeta o una colección, con filtro por estado.
- **Section Layouts**: formato propio para carpetas, capítulos, escenas y notas. Definen título y plantilla (`Capítulo {n}: {title}`), numeración (arábiga, romana o en palabras), alineación, separadores y saltos de página.
- **Documento**: portada, autor, tamaño (A4, A5 o carta), cuerpo, interlineado, márgenes y sangría.
- **Vista previa** del documento y de su estructura, con el motivo de cada elemento excluido.

Compilar **solo lee** el proyecto: el archivo de salida se rechaza si cae dentro de su carpeta.

### Búsqueda rápida

`Ctrl+K` abre una paleta que busca documentos por título, coincidencias en el texto y acciones de la aplicación.

---

## Primeros pasos

### Instalar

Cuando haya versiones publicadas, los instaladores estarán en la sección *Releases* del repositorio. Se generan sin firma comercial mientras no se configuren certificados: [docs/RELEASE.md](docs/RELEASE.md) explica los avisos que muestra cada sistema.

### Ejecutar desde el código

Necesitas:

- **Node.js 24**, la versión que usa el CI.
- **Rust estable** reciente, con `cargo`.
- Los [requisitos de Tauri 2](https://v2.tauri.app/start/prerequisites/) para tu sistema: Build Tools de C++ y WebView2 en Windows, Xcode Command Line Tools en macOS o WebKitGTK 4.1 en Linux.

```bash
git clone https://github.com/Djpu94/shakespeare.git
cd shakespeare
npm ci
npm run tauri dev
```

La primera compilación de Rust tarda varios minutos; las siguientes son incrementales.

> `npm run dev` por sí solo sirve la interfaz en el navegador, pero sin backend: no puede crear ni abrir proyectos.

### Un primer recorrido

1. Pulsa **Nuevo proyecto**, elige título, carpeta y estructura.
2. Escribe en la primera escena, o empieza por **Snowflake** si solo tienes una idea.
3. Crea tus tramas en **Plot Grid** y marca en qué escenas aparecen.
4. Enlaza las escenas con los beats de la **Escaleta**.
5. Guarda una instantánea antes de una revisión grande.
6. Pulsa **Compilar** para obtener el manuscrito.

---

## Atajos de teclado

En macOS, `Ctrl` es `⌘`. Los de la primera tabla se cambian desde *Atajos de teclado* (`Ctrl+/`), que avisa de los conflictos.

| Acción | Atajo |
|---|---|
| Editor, Corkboard, Outliner | `Ctrl+1`, `Ctrl+2`, `Ctrl+3` |
| Plot Grid, Escaleta | `Ctrl+4`, `Ctrl+5` |
| Personajes, Mundo, Snowflake | `Ctrl+6`, `Ctrl+7`, `Ctrl+8` |
| Búsqueda rápida | `Ctrl+K` |
| Modo foco | `Ctrl+Mayús+F` |
| Crear instantánea | `Ctrl+Alt+S` |
| Dividir el editor | `Ctrl+\` |
| Inspector (fuera del texto) | `Ctrl+I` |
| Mostrar u ocultar el binder | `Ctrl+Alt+B` |
| Nuevo documento | `Ctrl+Alt+N` |
| Objetivos y estadísticas | `Ctrl+Mayús+G` |
| Compilar | `Ctrl+Mayús+E` |
| Hoja de atajos | `Ctrl+/` |

Estos son fijos y dependen de dónde esté el foco:

| Contexto | Atajos |
|---|---|
| Texto | `Ctrl+B` negrita, `Ctrl+I` cursiva, `Ctrl+Z` deshacer, `Ctrl+S` guardar ahora, `Esc` salir del modo foco |
| Scrivenings | `Ctrl+K` divide el documento por el cursor |
| Binder | `Ctrl+N` nuevo, `Ctrl+D` duplicar, `F2` renombrar, `Supr` a la papelera |
| Lanzador | `Ctrl+N` nuevo proyecto, `Ctrl+O` abrir, `Intro` continuar el último |

---

## Formato del proyecto en disco

Un proyecto es una carpeta con extensión `.skakespeare`:

```text
Mi novela.skakespeare/
├── project.json              título, fechas, objetivos y registro diario de escritura
├── snowflake.json            asistente Snowflake
├── .gitignore                excluye .cache/
├── binder/
│   ├── tree.json             elementos y metadatos, como lista plana (parentId + order)
│   ├── taxonomy.json         etiquetas, estados y palabras clave
│   ├── collections.json      colecciones manuales e inteligentes
│   └── docs/<id>.md          texto de cada documento
├── bible/
│   ├── characters.json       fichas de personajes
│   └── world.json            fichas de mundo
├── plots/
│   ├── plot_lines.json       tramas
│   └── plot_cells.json       celdas del Plot Grid, con clave nodeId::lineId
├── escaleta/
│   └── acts.json             actos › secuencias › beats
├── snapshots/
│   ├── <id>.json             metadatos y hash SHA-256
│   └── blobs/<id>.md         texto de la instantánea, de solo lectura
└── .cache/
    └── index.sqlite          índice de búsqueda, desechable
```

`snowflake.json` y algunos archivos secundarios aparecen al usar su función por primera vez.

Cada documento es Markdown con un encabezado informativo:

```markdown
---
id: 3f0c1a52-8b1e-4d0f-9a57-0c2f6b7d9e11
kind: scene
title: "La llegada al faro"
---

El mar llevaba tres días sin hablar.
```

**Si editas a mano o con otra herramienta:**

- Puedes cambiar el cuerpo de los `.md` libremente. Hazlo con el proyecto cerrado en la aplicación, para que el autoguardado no pise tus cambios.
- El encabezado se regenera desde `tree.json` en cada guardado: cambiar ahí el título no tiene efecto.
- Los elementos se relacionan por `id`, nunca por nombre.
- `.cache/` se puede borrar sin perder nada: se reconstruye al abrir.
- Los JSON llevan `formatVersion` (actualmente `1`). Una versión posterior a la que conoce la aplicación se rechaza en lugar de interpretarse mal.

Las preferencias de cada equipo (proyectos recientes, atajos, tema de lectura, columnas, disposición del editor y configuración de compilación) no viajan con el proyecto: se guardan en el almacenamiento local de la aplicación.

---

## Arquitectura

### Vista general

```mermaid
flowchart TB
    subgraph WebView["Interfaz · React + TypeScript"]
        UI["Componentes"] --> Stores["Stores de Zustand"]
        Stores --> API["APIs por función"]
        API --> Call["call() · invoke tipado"]
    end
    subgraph Rust["Backend · Rust"]
        Commands["commands<br/>frontera IPC"] --> App["application<br/>casos de uso y puertos"]
        App --> Domain["domain<br/>modelos y reglas puras"]
        App --> Exporter["exporter<br/>compilación pura"]
        Exporter --> Domain
        Infra["infrastructure<br/>archivos y SQLite"] -. implementa los puertos .-> App
    end
    Call <-->|"IPC de Tauri"| Commands
    Infra --> Disk[("Carpeta .skakespeare<br/>fuente de verdad")]
    Infra --> Index[(".cache/index.sqlite<br/>caché derivada")]
```

La interfaz no toca el disco: cada lectura o escritura del proyecto pasa por un comando de Rust.

### Backend (`src-tauri/src/`)

Las dependencias apuntan hacia el dominio. Hay una excepción: `compile_service` usa directamente la escritura atómica de `infrastructure`, sin pasar por un puerto.

| Capa | Responsabilidad |
|---|---|
| `domain/` | Modelos y reglas sin E/S: árbol del binder, tramas, escaleta, Snowflake, métricas y diff |
| `application/` | Casos de uso, errores y puertos (`ProjectStore` y `ProjectIndex`) |
| `infrastructure/` | Implementación de los puertos: escritura atómica, repositorio de archivos e índice SQLite |
| `exporter/` | Resolución, maquetación y exportadores. Sin E/S |
| `commands/` | Traduce las llamadas de la interfaz a casos de uso |

El estado global se limita al proyecto abierto y su índice, protegidos por un `Mutex`.

#### Comandos IPC

| Módulo | Qué cubre |
|---|---|
| `project` | Crear, abrir y reindexar |
| `browse` | Listar carpetas y unidades, y vista previa de un proyecto |
| `binder` | Árbol, papelera, metadatos, taxonomía, colecciones y búsqueda |
| `document` | Leer y guardar texto |
| `snapshot` | Crear, listar, comparar y restaurar |
| `writing` | Objetivos, estadísticas y tiempo activo |
| `story` | Personajes, mundo, tramas, Plot Grid, escaleta y Snowflake |
| `compile` | Valores iniciales, vista previa y exportación |

La lista completa se registra en [`lib.rs`](src-tauri/src/lib.rs), y sus tipos de TypeScript están en [`backend.ts`](src/types/backend.ts). Los errores cruzan la frontera como `{ kind, message }`: `kind` es estable para el código y `message` está redactado para el usuario.

### Interfaz (`src/`)

Organizada por función, no por tipo de archivo:

```text
src/
├── App.tsx                 composición de la ventana y conexión entre stores
├── index.css               sistema de diseño (tokens y componentes base)
├── types/backend.ts        contrato con Rust
├── lib/                    invoke tipado y utilidades de texto
└── features/
    ├── project/            lanzador, asistente y explorador
    ├── shell/              cabecera, paleta, atajos, diálogos y avisos
    ├── binder/             árbol, colecciones y búsqueda
    ├── editor/             TipTap, autoguardado, panel dividido y Scrivenings
    ├── inspector/          panel del documento activo
    ├── views/              Corkboard y Outliner
    ├── story/              Plot Grid, Escaleta, personajes, mundo y Snowflake
    ├── snapshots/          instantáneas y comparación
    ├── stats/              objetivos, rachas y tiempo activo
    └── compile/            diálogo de compilación
```

El patrón habitual separa tres piezas:

- `*Model.ts`: lógica pura, fácil de probar.
- `*Store.ts`: estado con Zustand y llamadas al backend, con la API inyectable en las pruebas.
- `components/`: presentación.

### Recorrido de un guardado

```mermaid
sequenceDiagram
    participant E as Editor
    participant A as Autoguardado
    participant S as document_service
    participant D as Disco
    participant I as Índice SQLite
    E->>A: cambio (sin serializar)
    Note over A: 600 ms sin escribir
    A->>S: save_binder_document (Markdown)
    S->>D: escritura atómica de docs/<id>.md
    S->>I: actualiza solo ese documento
    S-->>A: palabras y actividad del día
    A-->>E: «Guardado»
```

Hay como mucho un guardado en curso por documento, de modo que un texto antiguo no puede pisar a uno nuevo. Un fallo transitorio conserva el texto y se reintenta.

### Índice de búsqueda

SQLite con FTS5, en modo WAL. Es una **caché derivada, nunca la fuente de verdad**:

- Se actualiza de forma incremental con cada cambio.
- Al abrir un proyecto, se compara una huella del disco (número de archivos, bytes y última modificación). Si no coincide, el índice se reconstruye.
- Si está dañado o tiene otro esquema, se recrea.

### Compilación

1. **Resolver**: árbol, alcance y filtros producen una lista ordenada, con los motivos de exclusión.
2. **Maquetar**: los *Section Layouts* la convierten en un `CompiledDocument` independiente del formato.
3. **Exportar**: cada exportador lo escribe en su formato.

Todo es Rust puro, sin programas externos: `pulldown-cmark` interpreta Markdown, `zip` empaqueta el DOCX y `pdf-writer` con `ttf-parser` generan el PDF con la fuente Crimson Text incrustada. El proyecto solo se bloquea durante la lectura, no mientras se genera el archivo.

### Decisiones de diseño

| Decisión | Motivo | Coste asumido |
|---|---|---|
| Archivos como fuente de verdad, SQLite como caché | Formato abierto, respaldable y versionable | Hay que mantener ambos sincronizados |
| Tauri en vez de Electron | Usa el WebView del sistema y permite un backend en Rust | El motor web varía según la plataforma |
| Árbol guardado como lista plana | Diffs más limpios y estado normalizado | Hay que validar ciclos y padres al leer |
| Referencias por `id` | Renombrar no rompe nada | Los nombres de archivo no son legibles |
| Sin acceso a archivos desde JavaScript | Menor superficie de ataque | Cada operación necesita un comando |
| DOCX y PDF generados en Rust | Mismo resultado en todos los sistemas, sin instalar nada | Maquetación más sencilla |

---

## Integridad de los datos

- **Escritura atómica**: se escribe un temporal en la misma carpeta, se sincroniza y se renombra. Un corte de luz deja la versión anterior o la nueva, nunca una mezcla.
- **Orden seguro**: los documentos nuevos se escriben antes que el árbol que los menciona, y los borrados se eliminan después.
- **Instantáneas inmutables**: se crean una vez, quedan en solo lectura y se verifican con SHA-256 antes de usarse. No se borran ni al eliminar su documento.
- **Cierre ordenado**: la ventana espera hasta 5 segundos a los guardados pendientes.
- **Validación al leer**: identificadores seguros y únicos, padres existentes y árbol sin ciclos.

Nada de esto sustituye a una copia de seguridad: guarda la carpeta del proyecto también en otro disco.

---

## Seguridad y privacidad

- **Permisos mínimos** en Tauri: diálogos nativos y cierre de la ventana. No se habilita el plugin de sistema de archivos.
- **Política de seguridad de contenido** limitada a recursos propios, sin scripts remotos.
- **Rutas protegidas**: los identificadores que forman nombres de archivo solo admiten letras, números, `-` y `_`, lo que impide salir de la carpeta del proyecto.
- **Contenido escapado**: el HTML incluido en un texto se exporta como texto, y la vista previa se muestra en un `iframe` aislado.
- **Sin telemetría** ni peticiones de red propias de la aplicación.

Los proyectos **no están cifrados**. Si lo necesitas, usa el cifrado de disco del sistema.

---

## Diseño de la interfaz

La dirección actual se llama **«papel cálido»**: superficies en capas que recuerdan a un escritorio con papeles, para que el texto sea lo más nítido de la pantalla.

### Color

| Uso | Token | Valor |
|---|---|---|
| Papel (editor y tarjetas) | `surface-0` | `#FBF8F3` |
| Lienzo | `canvas` | `#F3EEE5` |
| Barras y binder | `surface-1` | `#EFE8DC` |
| Tinta | `ink` | `#2A251F` |
| Acción y selección, verde musgo | `accent` | `#3F6B58` |
| Avisos y borradores, ámbar | `warn` | `#C98A2B` |
| Peligro, terracota | `danger` | `#A4472A` |

El modo foco y el tema Noche usan un papel oscuro y tibio (`#1E1A16`) con acento ámbar (`#D4A15A`).

### Tipografía

- **Figtree** para la interfaz.
- **Newsreader** para el manuscrito y los títulos.

Ambas van incluidas en la aplicación, así que no se descargan de internet.

### Criterios

- Los tokens y los componentes base (botones, campos, diálogos, píldoras) viven en [`src/index.css`](src/index.css).
- El color tiene significado: verde para actuar, ámbar para avisar, terracota para lo destructivo.
- Los controles tienen foco visible y nombres accesibles, y los diálogos atrapan el foco y se cierran con `Esc`.
- Los estados vacíos proponen el siguiente paso, y los errores explican qué ocurrió y qué hacer.

---

## Desarrollo

### Comandos

| Comando | Qué hace |
|---|---|
| `npm run tauri dev` | Aplicación completa con recarga en caliente |
| `npm run tauri build` | Instaladores para el sistema actual, en `src-tauri/target/release/bundle/` |
| `npm run build` | Typecheck y compilación de la interfaz |
| `npm run typecheck` | Comprueba los tipos |
| `npm test` | Pruebas de la interfaz |
| `npm run test:watch` | Pruebas en modo continuo |
| `npm run lint:setup` | Instala ESLint; hace falta una sola vez |
| `npm run lint` | ESLint, sin admitir avisos |

ESLint vive en `tools/eslint/` con sus propias dependencias porque `typescript-eslint` necesita la API de TypeScript 6, que TypeScript 7 ya no expone.

### Estructura del repositorio

```text
├── src/                  interfaz
├── src-tauri/            backend, permisos, iconos y fuentes del PDF
├── tools/eslint/         configuración aislada de ESLint
├── docs/RELEASE.md       publicación y firma
├── .github/workflows/    CI, releases e imagen de Docker
└── Dockerfile            entorno de compilación para Linux
```

### Añadir una función

1. Define el modelo y sus reglas en `domain/`, con pruebas.
2. Escribe el caso de uso en `application/`. Si necesita disco o índice, amplía el puerto y su implementación.
3. Expón el comando en `commands/` y regístralo en `lib.rs`.
4. Declara sus tipos en `src/types/backend.ts`.
5. Crea el modelo, el store y los componentes en `src/features/<función>/`.

Dos reglas al tocar el formato: un campo nuevo debe tener valor por defecto para que los proyectos existentes sigan abriendo, y `FORMAT_VERSION` solo aumenta con cambios incompatibles. Si cambia el esquema del índice, incrementa `SCHEMA_VERSION`.

### Flujo de trabajo

Cada función se desarrolla en su rama (`feature/<nombre>`), con commits descriptivos y un pull request. Conviene pasar antes las comprobaciones de la sección siguiente.

### Compilar con Docker

Para Linux, sin instalar Rust ni WebKitGTK:

```bash
# Tipos, pruebas, build web, cargo fmt, cargo test y clippy
docker build --target test .

# Paquetes .deb y .AppImage en ./out
docker build --target artifacts --output type=local,dest=out .

# Solo la imagen de herramientas
docker build --target toolchain -t skakespeare-builder .
```

---

## Pruebas y calidad

```bash
npm run typecheck
npm run lint
npm test

cd src-tauri
cargo fmt --check
cargo test
cargo clippy --all-targets -- -D warnings
```

- **Interfaz**: Vitest y Testing Library sobre los modelos, los stores y los componentes principales, con el backend sustituido por dobles.
- **Backend**: pruebas unitarias junto a cada módulo.
- **Integración** (`src-tauri/src/integration_tests/`): casos completos sobre un proyecto real en disco. Comprueban, entre otras cosas, que el índice incremental es idéntico, tabla a tabla, al reconstruido desde cero.

---

## CI/CD y publicación

| Workflow | Cuándo | Qué hace |
|---|---|---|
| `ci.yml` | Pull requests y cambios en `main`, salvo los que solo tocan documentación | Tipos, ESLint, Vitest y build web; `cargo test` y compilación de prueba en Linux, macOS y Windows; `fmt` y `clippy` en Linux |
| `release.yml` | Tags `v*` | Instaladores de los tres sistemas en un release en borrador |
| `docker.yml` | Cambios en `Dockerfile`, o a mano | Imagen de herramientas y paquetes de Linux |

La versión se define solo en `package.json`. Para publicar desde `main`:

```bash
npm version patch -m "chore(release): v%s"
git push --follow-tags
```

Después hay que revisar y publicar el borrador en GitHub. El proceso completo, con la firma para macOS y Windows, está en [docs/RELEASE.md](docs/RELEASE.md).

---

## Limitaciones conocidas

- **Un proyecto abierto a la vez**, sin edición simultánea ni sincronización propia.
- **Sin importación** desde Scrivener, Word u otros formatos.
- **Exportación** a DOCX, PDF, HTML y Markdown. RTF está previsto, pero no implementado.
- **PDF**: sin partición silábica, kerning ni ligaduras. Los caracteres que no tiene la fuente incrustada salen como `?`, con un aviso.
- **Sin subrayado**, porque Markdown estándar no lo contempla.
- **Sin pruebas de extremo a extremo** de la aplicación empaquetada.
- **Interfaz solo en español.**

---

## Licencia

El repositorio no incluye todavía una licencia. Mientras no se añada una, no se concede permiso para copiar, modificar ni distribuir el código.

La fuente Crimson Text, incluida para generar los PDF, se distribuye bajo la SIL Open Font License 1.1 ([texto completo](src-tauri/assets/fonts/OFL.txt)).
