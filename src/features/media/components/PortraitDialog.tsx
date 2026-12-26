import { useId, useState } from "react";

import type { Framing } from "../../../types/backend";
import { Modal } from "../../shell/Modal";
import { FULL, MAX_ZOOM } from "../mediaModel";
import { FramedImage } from "./SheetPortrait";

/** Encuadre cuadrado del retrato a partir de una imagen de la ficha. */
export function PortraitDialog({
  initial,
  onSave,
  onClose,
}: {
  initial: Framing;
  onSave(framing: Framing): void;
  onClose(): void;
}) {
  const [draft, setDraft] = useState(initial);
  const set = (patch: Partial<Framing>) => setDraft((d) => ({ ...d, ...patch }));
  return (
    <Modal
      title="Encuadrar retrato"
      width="max-w-md"
      onClose={onClose}
      footer={
        <>
          <span className="flex-1" />
          <button type="button" className="btn" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            Guardar
          </button>
        </>
      }
    >
      <div className="flex flex-wrap items-end justify-center gap-5">
        <FramedImage framing={draft} className="size-52 rounded-[18px]" />
        <FramedImage framing={draft} className="size-[30px] rounded-full" />
      </div>
      <div className="mt-5 space-y-3">
        <Slider label="Aumento" min={100} max={MAX_ZOOM} value={draft.zoom} onChange={(zoom) => set({ zoom })} />
        <Slider label="Horizontal" min={0} max={FULL} value={draft.x} onChange={(x) => set({ x })} />
        <Slider label="Vertical" min={0} max={FULL} value={draft.y} onChange={(y) => set({ y })} />
      </div>
    </Modal>
  );
}

function Slider({
  label,
  min,
  max,
  value,
  onChange,
}: {
  label: string;
  min: number;
  max: number;
  value: number;
  onChange(value: number): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <label htmlFor={id} className="w-20 shrink-0">
        {label}
      </label>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={10}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-w-0 flex-1 accent-accent"
      />
    </div>
  );
}
