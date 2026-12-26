import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import type { ImageInfo, ImagePin } from "../../../types/backend";
import { clampMille, FULL, mediaUrl } from "../mediaModel";

const KEY_STEP = 10;
const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
};

/** Un punto de esta imagen y su posición en `SheetMedia.pins`. */
export interface PlacedPin {
  pin: ImagePin;
  at: number;
  name: string;
}

/** Imagen entera con sus puntos, que se arrastran o se mueven con las flechas. */
export function PinnedImage({
  asset,
  info,
  pins,
  active,
  onSelect,
  onMove,
}: {
  asset: string;
  info: ImageInfo | undefined;
  pins: readonly PlacedPin[];
  active: number | null;
  onSelect(at: number): void;
  onMove(at: number, x: number, y: number): void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ at: number; x: number; y: number } | null>(null);
  const [missing, setMissing] = useState(false);

  const place = (event: PointerEvent, at: number) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    setDrag({
      at,
      x: clampMille(((event.clientX - box.left) / box.width) * FULL),
      y: clampMille(((event.clientY - box.top) / box.height) * FULL),
    });
  };

  const onKeyDown = (event: KeyboardEvent, { at, pin }: PlacedPin) => {
    const step = ARROWS[event.key];
    if (!step) return;
    event.preventDefault();
    onMove(at, clampMille(pin.x + step[0]), clampMille(pin.y + step[1]));
  };

  if (missing) {
    return (
      <p className="rounded-lg border border-dashed border-line-strong p-6 text-center text-[13px] text-ink-muted">
        Falta el archivo de esta imagen en la carpeta «media» del proyecto.
      </p>
    );
  }
  return (
    <div className="flex justify-center rounded-lg bg-surface-1">
      <div ref={frame} className="relative">
        <img
          src={mediaUrl(asset)}
          alt={info?.alt || info?.caption || ""}
          width={info?.width}
          height={info?.height}
          draggable={false}
          onError={() => setMissing(true)}
          className="block h-auto max-h-80 w-auto max-w-full rounded-lg"
        />
        {pins.map((placed, i) => {
          const { at, pin, name } = placed;
          const { x, y } = drag?.at === at ? drag : pin;
          return (
            <button
              key={at}
              type="button"
              aria-label={name ? `Punto ${i + 1}: ${name}` : `Punto ${i + 1}`}
              aria-pressed={active === at}
              title={name || undefined}
              onClick={() => onSelect(at)}
              onKeyDown={(e) => onKeyDown(e, placed)}
              onPointerDown={(e) => e.currentTarget.setPointerCapture?.(e.pointerId)}
              onPointerMove={(e) => e.buttons === 1 && place(e, at)}
              onPointerUp={() => {
                if (drag) onMove(drag.at, drag.x, drag.y);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
              style={{ left: `${x / 10}%`, top: `${y / 10}%` }}
              className={`absolute grid size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none place-items-center rounded-full border-2 border-white text-[11px] font-bold shadow-md ${
                active === at ? "bg-ink text-surface-0 ring-2 ring-white" : "bg-accent text-white"
              }`}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}
