import { ImageUp, Trash2 } from "lucide-react";
import { useState } from "react";

import type { ImageFailure } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { Modal } from "../../shell/Modal";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { mediaUrl, megabytes, unusedImages } from "../mediaModel";

/** Imágenes del proyecto para elegir una, y botón para subir más. */
export function ImageLibrary({
  selected,
  exclude = [],
  onPick,
}: {
  selected?: string;
  exclude?: readonly string[];
  /** `failed`: quedaron archivos sin importar, que se listan aquí. */
  onPick(assets: string[], failed: boolean): void;
}) {
  const story = useStoryStoreApi();
  const images = useStory((s) => s.story?.media) ?? {};
  const [failures, setFailures] = useState<ImageFailure[]>([]);
  const [busy, setBusy] = useState(false);
  const assets = Object.keys(images).filter((a) => !exclude.includes(a));

  const upload = async () => {
    setBusy(true);
    const result = await story.getState().importImages();
    setBusy(false);
    if (!result) return;
    setFailures(result.failed);
    if (result.assets.length > 0) onPick(result.assets, result.failed.length > 0);
  };

  return (
    <div className="space-y-3">
      <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void upload()}>
        <ImageUp aria-hidden className="size-4" /> {busy ? "Importando…" : "Subir del ordenador"}
      </button>
      <p className="text-xs text-ink-muted">
        JPG, PNG o WebP. Se guarda una copia en el proyecto, reducida si es muy grande y sin datos de ubicación.
      </p>
      {failures.length > 0 && (
        <div role="alert" className="rounded-lg border border-danger-line bg-danger-tint px-2.5 py-2 text-xs text-danger-ink">
          {failures.map((f, i) => (
            <p key={i}>
              {f.fileName}: {f.message}
            </p>
          ))}
        </div>
      )}
      {assets.length === 0 ? (
        <p className="text-[13px] text-ink-muted">Aún no hay más imágenes en el proyecto.</p>
      ) : (
        <div
          role="group"
          aria-label="Imágenes del proyecto"
          className="grid max-h-72 grid-cols-[repeat(auto-fill,minmax(5rem,1fr))] gap-2 overflow-y-auto p-0.5"
        >
          {assets.map((asset, i) => (
            <button
              key={asset}
              type="button"
              aria-label={images[asset]!.caption || images[asset]!.alt || `Imagen ${i + 1}`}
              aria-pressed={selected === undefined ? undefined : selected === asset}
              title={images[asset]!.caption || undefined}
              onClick={() => onPick([asset], false)}
              className={`aspect-square overflow-hidden rounded-lg border-2 bg-surface-2 ${
                selected === asset ? "border-accent" : "border-transparent hover:border-line-strong"
              }`}
            >
              <img alt="" loading="lazy" src={mediaUrl(asset, true)} className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
      <UnusedImages />
    </div>
  );
}

function UnusedImages() {
  const story = useStoryStoreApi();
  const state = useStory((s) => s);
  const index = useBinder((s) => s.index);
  const [asking, setAsking] = useState(false);
  const unused = unusedImages(state, index);
  if (unused.length === 0) return null;
  const size = megabytes(unused.reduce((sum, a) => sum + (state.story?.media[a]?.bytes ?? 0), 0));
  if (!asking) {
    return (
      <button type="button" className="btn btn-ghost btn-sm text-ink-muted" onClick={() => setAsking(true)}>
        <Trash2 aria-hidden className="size-3.5" /> {unused.length} sin usar ({size})
      </button>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-1 px-3 py-2 text-[13px]">
      <span className="min-w-0 flex-1 basis-52">
        Se borrarán del proyecto las imágenes que no usa ninguna ficha ni icono ({unused.length}). No se puede deshacer.
      </span>
      <button type="button" className="btn btn-sm" onClick={() => setAsking(false)}>
        Conservar
      </button>
      <button
        type="button"
        className="btn btn-sm text-danger-ink"
        onClick={() => {
          setAsking(false);
          void story.getState().removeUnusedImages();
        }}
      >
        Eliminar del proyecto
      </button>
    </div>
  );
}

export function ImageLibraryDialog({
  exclude,
  onPick,
  onClose,
}: {
  exclude: readonly string[];
  onPick(assets: string[]): void;
  onClose(): void;
}) {
  return (
    <Modal title="Añadir imagen" onClose={onClose}>
      <ImageLibrary
        exclude={exclude}
        onPick={(assets, failed) => {
          onPick(assets);
          if (!failed) onClose();
        }}
      />
    </Modal>
  );
}
