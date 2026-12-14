# syntax=docker/dockerfile:1.7
#
# Entorno de compilación reproducible de skakespeare (Tauri v2 + React) para Linux.
#
#   Imagen de herramientas (Rust + Node + dependencias de WebKitGTK):
#     docker build --target toolchain -t skakespeare-builder .
#
#   Verificación completa (typecheck, Vitest, build web, cargo test, clippy):
#     docker build --target test .
#
#   Paquetes Linux (.deb y .AppImage) exportados a ./out:
#     docker build --target artifacts --output type=local,dest=out .
#
# Las cachés de npm, cargo y target/ son montajes de BuildKit: no engordan las
# capas y se reutilizan entre compilaciones.

ARG RUST_VERSION=1
ARG NODE_VERSION=24
ARG DEBIAN_RELEASE=bookworm

FROM node:${NODE_VERSION}-${DEBIAN_RELEASE} AS node

# ------------------------------------------------------------------ toolchain
FROM rust:${RUST_VERSION}-${DEBIAN_RELEASE} AS toolchain

# Dependencias de sistema de Tauri v2 en Linux (WebKitGTK 4.1) y de los bundlers.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      build-essential \
      curl \
      wget \
      file \
      patchelf \
      xdg-utils \
      libwebkit2gtk-4.1-dev \
      libxdo-dev \
      libssl-dev \
      libayatana-appindicator3-dev \
      librsvg2-dev \
 && rm -rf /var/lib/apt/lists/*

# Node desde la imagen oficial (misma versión que en CI), sin repositorios externos.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx \
 && rustup component add clippy rustfmt \
 && node --version && npm --version && cargo --version

ENV CARGO_TERM_COLOR=always \
    CI=true
WORKDIR /app

LABEL org.opencontainers.image.title="skakespeare-builder" \
      org.opencontainers.image.description="Rust + Node + WebKitGTK para compilar skakespeare (Tauri v2) en Linux" \
      org.opencontainers.image.licenses="UNLICENSED"

# ---------------------------------------------------------------------- deps
FROM toolchain AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# -------------------------------------------------------------------- source
FROM deps AS source
COPY . .

# ---------------------------------------------------------------------- test
FROM source AS test
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/app/src-tauri/target \
    npm run typecheck \
 && npm test \
 && npm run build \
 && cd src-tauri \
 && cargo fmt --check \
 && cargo test --all-targets \
 && cargo clippy --all-targets -- -D warnings

# -------------------------------------------------------------------- bundle
FROM source AS bundle
# linuxdeploy (AppImage) necesita FUSE; dentro de un contenedor se extrae y ejecuta.
ENV APPIMAGE_EXTRACT_AND_RUN=1
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/usr/local/cargo/git \
    --mount=type=cache,target=/app/src-tauri/target \
    npm run tauri build -- --bundles deb,appimage \
 && mkdir -p /out \
 && cp src-tauri/target/release/bundle/deb/*.deb /out/ \
 && cp src-tauri/target/release/bundle/appimage/*.AppImage /out/

# ----------------------------------------------------------------- artifacts
FROM scratch AS artifacts
COPY --from=bundle /out/ /
