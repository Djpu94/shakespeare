import { Crop, ExternalLink, ImagePlus, MapPinPlus, Star, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";

import type { ImageNotes, SheetMedia } from "../../../types/backend";
import { useBinder } from "../../binder/binderStore";
import { characterIds, titleOf, worldIds } from "../../story/storyModel";
import { FormCard, inputClass } from "../../story/components/storyFields";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { FULL, mediaUrl, portraitOf, withImages, withMain, withoutImage, withPin } from "../mediaModel";
import { ImageLibraryDialog } from "./ImageLibrary";
import { PinnedImage } from "./PinnedImage";
import { PortraitDialog } from "./PortraitDialog";

/** Imágenes de una ficha: principal, galería, puntos y pie de foto. */
export function ImagesCard({
  nodeId,
  media,
  portrait = false,
  onChange,
}: {
  nodeId: string;
  media: SheetMedia;
  /** La ficha tiene retrato (personajes). */
  portrait?: boolean;
  onChange(media: SheetMedia): void;
}) {
  const library = useStory((s) => s.story?.media);
  const index = useBinder((s) => s.index);
  const [chosen, setChosen] = useState<string | null>(null);
  const [activePin, setActivePin] = useState<number | null>(null);
  const [dialog, setDialog] = useState<"add" | "portrait" | null>(null);

  const { images } = media;
  const current = chosen && images.includes(chosen) ? chosen : (images[0] ?? null);
  const pins = media.pins
    .map((pin, at) => ({ pin, at, name: pin.label || (pin.nodeId ? titleOf(index, pin.nodeId) : "") }))
    .filter(({ pin }) => pin.asset === current);
  const active = pins.find((p) => p.at === activePin);

  const show = (asset: string) => {
    setChosen(asset);
    setActivePin(null);
  };
  const addPin = () => {
    if (!current) return;
    onChange({ ...media, pins: [...media.pins, { asset: current, x: FULL / 2, y: FULL / 2, label: "", nodeId: null }] });
    setActivePin(media.pins.length);
  };

  return (
    <FormCard title="Imágenes">
      {current && (
        <>
          <PinnedImage
            key={current}
            asset={current}
            info={library?.[current]}
            pins={pins}
            active={activePin}
            onSelect={setActivePin}
            onMove={(at, x, y) => onChange(withPin(media, at, { x, y }))}
          />
          {active && (
            <PinEditor
              key={active.at}
              label={active.pin.label}
              target={active.pin.nodeId}
              exclude={nodeId}
              onChange={(patch) => onChange(withPin(media, active.at, patch))}
              onRemove={() => {
                onChange({ ...media, pins: media.pins.filter((_, i) => i !== active.at) });
                setActivePin(null);
              }}
            />
          )}
          <div className="flex flex-wrap gap-1">
            <button type="button" className="btn btn-ghost btn-sm" onClick={addPin}>
              <MapPinPlus aria-hidden className="size-3.5" /> Añadir punto
            </button>
            {portrait && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDialog("portrait")}>
                <Crop aria-hidden className="size-3.5" /> Encuadrar retrato
              </button>
            )}
            {current !== images[0] && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => {
                onChange(withMain(media, current));
                show(current);
              }}>
                <Star aria-hidden className="size-3.5" /> Hacer principal
              </button>
            )}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                onChange(withoutImage(media, current));
                setChosen(null);
                setActivePin(null);
              }}
            >
              <Trash2 aria-hidden className="size-3.5" /> Quitar de la ficha
            </button>
          </div>
          <NotesFields key={`notes-${current}`} asset={current} />
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {images.length > 1 &&
          images.map((asset, i) => (
            <button
              key={asset}
              type="button"
              aria-label={`Imagen ${i + 1} de ${images.length}`}
              aria-pressed={asset === current}
              title={i === 0 ? "Principal" : library?.[asset]?.caption || undefined}
              onClick={() => show(asset)}
              className={`size-16 overflow-hidden rounded-lg border-2 bg-surface-2 ${
                asset === current ? "border-accent" : "border-transparent hover:border-line-strong"
              }`}
            >
              <img alt="" src={mediaUrl(asset, true)} className="size-full object-cover" />
            </button>
          ))}
        <button
          type="button"
          onClick={() => setDialog("add")}
          className={`flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-line-strong px-3 text-[13px] text-ink-muted hover:border-accent hover:text-accent-strong ${
            current ? "h-16" : "h-20 w-full"
          }`}
        >
          <ImagePlus aria-hidden className="size-4" /> Añadir imagen
        </button>
      </div>
      {dialog === "add" && (
        <ImageLibraryDialog
          exclude={images}
          onClose={() => setDialog(null)}
          onPick={(assets) => {
            onChange(withImages(media, assets));
            show(assets[0]!);
          }}
        />
      )}
      {dialog === "portrait" && current && (
        <PortraitDialog
          initial={
            media.portrait?.asset === current
              ? media.portrait
              : { ...portraitOf({ images: [current], portrait: null, pins: [] })! }
          }
          onClose={() => setDialog(null)}
          onSave={(framing) => onChange({ ...media, portrait: framing })}
        />
      )}
    </FormCard>
  );
}

function PinEditor({
  label,
  target,
  exclude,
  onChange,
  onRemove,
}: {
  label: string;
  target: string | null;
  exclude: string;
  onChange(patch: { label?: string; nodeId?: string | null }): void;
  onRemove(): void;
}) {
  const index = useBinder((s) => s.index);
  const story = useStoryStoreApi();
  const characters = characterIds(index).filter((id) => id !== exclude);
  const world = worldIds(index).filter((id) => id !== exclude);
  const open = (id: string) => {
    const s = story.getState();
    if (characters.includes(id)) {
      s.selectCharacter(id);
      s.setSection("characters");
    } else {
      s.selectWorld(id);
      s.setSection("world");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface-1 px-3 py-2">
      <CommitInput
        label="Nombre del punto"
        hiddenLabel
        placeholder="Qué señala"
        value={label}
        onCommit={(next) => onChange({ label: next })}
      />
      <select
        aria-label="Ficha del punto"
        value={target ?? ""}
        onChange={(e) => onChange({ nodeId: e.target.value || null })}
        className={`${inputClass} h-8 min-h-0 w-auto max-w-full min-w-0 flex-1 basis-40 text-xs`}
      >
        <option value="">Sin enlace a otra ficha</option>
        <optgroup label="Personajes">
          {characters.map((id) => (
            <option key={id} value={id}>
              {titleOf(index, id)}
            </option>
          ))}
        </optgroup>
        <optgroup label="Mundo">
          {world.map((id) => (
            <option key={id} value={id}>
              {titleOf(index, id)}
            </option>
          ))}
        </optgroup>
      </select>
      {target && (
        <button type="button" className="btn btn-sm max-w-full" onClick={() => open(target)}>
          <ExternalLink aria-hidden className="size-3.5" /> <span className="truncate">Abrir {titleOf(index, target)}</span>
        </button>
      )}
      <button type="button" className="btn btn-ghost btn-sm" onClick={onRemove}>
        Quitar punto
      </button>
    </div>
  );
}

function NotesFields({ asset }: { asset: string }) {
  const story = useStoryStoreApi();
  const info = useStory((s) => s.story?.media[asset]);
  if (!info) return null;
  const save = (patch: Partial<ImageNotes>) => {
    const { caption, credit, alt } = info;
    void story.getState().updateImageNotes(asset, { caption, credit, alt, ...patch });
  };
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <CommitInput label="Pie de foto" value={info.caption} onCommit={(caption) => save({ caption })} />
      <CommitInput label="Crédito" placeholder="Autor o procedencia" value={info.credit} onCommit={(credit) => save({ credit })} />
      <div className="sm:col-span-2">
        <CommitInput
          label="Texto alternativo"
          placeholder="Qué se ve, para lectores de pantalla"
          value={info.alt}
          onCommit={(alt) => save({ alt })}
        />
      </div>
    </div>
  );
}

/** Campo que se guarda al salir o con Intro. */
function CommitInput({
  label,
  value,
  placeholder,
  hiddenLabel = false,
  onCommit,
}: {
  label: string;
  value: string;
  placeholder?: string;
  hiddenLabel?: boolean;
  onCommit(value: string): void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const next = draft.trim();
    if (next !== value) onCommit(next);
  };
  return (
    <div className={hiddenLabel ? "min-w-0 flex-1 basis-40" : "space-y-1"}>
      <label htmlFor={id} className={hiddenLabel ? "sr-only" : "section-label block"}>
        {label}
      </label>
      <input
        id={id}
        value={draft}
        placeholder={placeholder}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        className={`${inputClass} ${hiddenLabel ? "h-8 min-h-0 text-xs" : ""}`}
      />
    </div>
  );
}
