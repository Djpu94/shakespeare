// Lógica de las imágenes de las fichas. Posiciones en milésimas del ancho o del
// alto y aumento en porcentaje, como en `domain/media.rs`.

import { convertFileSrc } from "@tauri-apps/api/core";
import type { CSSProperties } from "react";

import type { Framing, ImagePin, SheetMedia, StoryBible } from "../../types/backend";
import type { BinderIndex } from "../binder/binderModel";
import type { StoryData } from "../story/storyStore";

export const FULL = 1000;
export const MAX_ZOOM = 500;

/** Dirección de una imagen de `media/`; la sirve el backend (commands/media.rs). */
export function mediaUrl(asset: string, thumb = false): string {
  const url = "__TAURI_INTERNALS__" in window ? convertFileSrc(asset, "skmedia") : `skmedia://localhost/${asset}`;
  return thumb ? `${url}?thumb` : url;
}

/** Encuadre del retrato: el elegido o la imagen principal centrada. */
export function portraitOf(media: SheetMedia): Framing | null {
  if (media.portrait) return media.portrait;
  const main = media.images[0];
  return main ? { asset: main, x: FULL / 2, y: FULL / 2, zoom: 100 } : null;
}

/**
 * Estilo de un `<img>` que llena su marco con el encuadre dado. Con el mismo
 * punto como posición y como origen del aumento, la imagen nunca deja huecos.
 */
export function framingStyle({ x, y, zoom }: Framing): CSSProperties {
  const at = `${x / 10}% ${y / 10}%`;
  return { objectFit: "cover", objectPosition: at, transformOrigin: at, transform: `scale(${zoom / 100})` };
}

export const clampMille = (value: number) => Math.round(Math.min(FULL, Math.max(0, value)));

export function withImages(media: SheetMedia, assets: readonly string[]): SheetMedia {
  return { ...media, images: [...new Set([...media.images, ...assets])] };
}

export function withoutImage(media: SheetMedia, asset: string): SheetMedia {
  return {
    images: media.images.filter((a) => a !== asset),
    portrait: media.portrait?.asset === asset ? null : media.portrait,
    pins: media.pins.filter((p) => p.asset !== asset),
  };
}

export function withMain(media: SheetMedia, asset: string): SheetMedia {
  return { ...media, images: [asset, ...media.images.filter((a) => a !== asset)] };
}

export function withPin(media: SheetMedia, at: number, patch: Partial<ImagePin>): SheetMedia {
  return { ...media, pins: media.pins.map((p, i) => (i === at ? { ...p, ...patch } : p)) };
}

/** Imágenes que no usa ninguna ficha ni icono. El backend lo vuelve a comprobar al borrar. */
export function unusedImages(state: StoryData, index: BinderIndex): string[] {
  const story: StoryBible | null = state.story;
  if (!story) return [];
  const sheets = [
    ...story.characters,
    ...story.world,
    ...Object.values(state.characterDrafts),
    ...Object.values(state.worldDrafts),
  ];
  const icons = [
    ...Object.values(story.typeIcons.characters),
    ...Object.values(story.typeIcons.world),
    ...Object.values(index.nodes).map((n) => n.icon),
  ];
  const used = new Set([...sheets.flatMap((s) => s.media.images), ...icons.map((i) => i?.image)]);
  return Object.keys(story.media).filter((asset) => !used.has(asset));
}

export const megabytes = (bytes: number) =>
  `${(bytes / 1_000_000).toLocaleString("es", { maximumFractionDigits: 1 })} MB`;
