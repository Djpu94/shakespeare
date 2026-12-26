import { Search } from "lucide-react";
import { useState } from "react";

import type { IconTone, NodeIcon } from "../../../types/backend";
import { Modal } from "../../shell/Modal";
import { ImageLibrary } from "../../media/components/ImageLibrary";
import { sheetTypeInfo, sheetTypeOf, toSheetType, typeIcon } from "../../story/sheetTypes";
import { useStory, useStoryStoreApi } from "../../story/storyStore";
import { fold, isInTrash } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";
import { IconGlyph, ICONS, TONES } from "../iconSet";

const PREVIEW_ROWS = 4;

/** Ventana para cambiar el icono de los nodos de `iconTargets`. */
export function IconDialog() {
  const targets = useBinder((s) => s.iconTargets);
  return targets.length > 0 ? <IconPicker key={targets.join()} targets={targets} /> : null;
}

function IconPicker({ targets }: { targets: string[] }) {
  const binder = useBinderStoreApi();
  const storyApi = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const story = useStory((s) => s);
  const custom = story.story?.typeIcons;

  // El alcance «todos» solo tiene sentido si lo elegido es de un mismo tipo.
  const types = new Set(targets.map((id) => sheetTypeOf(index, story, id)));
  const type = types.size === 1 ? [...types][0]! : null;
  const first = index.nodes[targets[0]!];
  const [draft, setDraft] = useState<NodeIcon>(
    () => first?.icon ?? (type ? typeIcon(type, custom) : { name: "star", tone: "neutral" }),
  );
  const [wholeType, setWholeType] = useState(false);
  const [fromImage, setFromImage] = useState(Boolean(draft.image));
  const [query, setQuery] = useState("");

  const close = () => binder.getState().chooseIcon([]);
  const apply = async (icon: NodeIcon | null) => {
    close();
    const own = targets.filter((id) => index.nodes[id]?.icon);
    if (type && wholeType) {
      await storyApi.getState().setTypeIcon(toSheetType(type), icon);
      // Lo elegido debe seguir al tipo: su icono propio lo taparía.
      if (icon && own.length > 0) await binder.getState().updateNodeMetadata(own, { icon: null });
    } else {
      await binder.getState().updateNodeMetadata(targets, { icon });
    }
  };

  const q = fold(query.trim());
  const shown = Object.entries(ICONS).filter(([, o]) => fold(`${o.label} ${o.words}`).includes(q));
  const preview = (
    wholeType
      ? index.displayOrder.filter(
          (id) => !isInTrash(index, id) && sheetTypeOf(index, story, id) === type && (targets.includes(id) || !index.nodes[id]!.icon),
        )
      : targets
  ).slice(0, PREVIEW_ROWS);
  const canReset = wholeType
    ? Boolean(type && typeIcon(type, custom) !== sheetTypeInfo(type).icon)
    : targets.some((id) => index.nodes[id]?.icon);
  const onlyLabel = targets.length === 1 ? `Solo ${first?.title ?? ""}` : `Solo estos ${targets.length}`;

  return (
    <Modal
      title="Cambiar icono"
      onClose={close}
      footer={
        <>
          {canReset && (
            <button type="button" className="btn btn-ghost" onClick={() => void apply(null)}>
              {wholeType ? "Usar el de serie" : "Usar el de su tipo"}
            </button>
          )}
          <span className="flex-1" />
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" onClick={() => void apply(draft)}>
            Guardar
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {type && (
          <div className="flex flex-wrap items-center gap-1.5">
            <div role="group" aria-label="A quién se aplica" className="flex min-w-0 flex-wrap gap-1.5">
              {[false, true].map((all) => (
                <button
                  key={String(all)}
                  type="button"
                  aria-pressed={wholeType === all}
                  onClick={() => setWholeType(all)}
                  className={`max-w-full truncate rounded-full border px-3 py-1 text-[13px] ${
                    wholeType === all
                      ? "border-accent bg-accent-soft font-medium text-accent-strong"
                      : "border-line hover:bg-surface-1"
                  }`}
                >
                  {all ? `Todos: ${sheetTypeInfo(type).label}` : onlyLabel}
                </button>
              ))}
            </div>
            {wholeType && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  close();
                  storyApi.getState().openSheetDialog({ kind: "template", sheetType: toSheetType(type) });
                }}
              >
                Editar campos
              </button>
            )}
          </div>
        )}
        <div role="group" aria-label="Clase de icono" className="flex gap-1">
          {[false, true].map((image) => (
            <button
              key={String(image)}
              type="button"
              aria-pressed={fromImage === image}
              onClick={() => setFromImage(image)}
              className="rounded-md px-2.5 py-1 text-[13px] text-ink-muted hover:text-ink aria-pressed:bg-surface-2 aria-pressed:font-medium aria-pressed:text-ink"
            >
              {image ? "Imagen" : "Dibujo"}
            </button>
          ))}
        </div>
        {fromImage ? (
          <ImageLibrary
            selected={draft.image ?? ""}
            onPick={(assets) => setDraft((d) => ({ ...d, image: assets[0] }))}
          />
        ) : (
          <>
        <div className="field flex h-9 items-center gap-2 px-2.5">
          <Search aria-hidden className="size-4 text-ink-muted" />
          <input
            aria-label="Buscar icono"
            placeholder="Barco, corona, luna…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none"
          />
        </div>
        <div role="group" aria-label="Iconos" className="grid max-h-56 grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1 overflow-y-auto">
          {shown.map(([name, option]) => (
            <button
              key={name}
              type="button"
              aria-label={option.label}
              title={option.label}
              aria-pressed={!draft.image && draft.name === name}
              onClick={() => setDraft((d) => ({ name, tone: d.tone }))}
              className={`grid h-10 place-items-center rounded-lg border ${
                !draft.image && draft.name === name ? "border-accent bg-accent-soft" : "border-transparent hover:bg-surface-2"
              }`}
            >
              <IconGlyph icon={{ name, tone: draft.tone }} className="size-[18px]" />
            </button>
          ))}
          {shown.length === 0 && <p className="col-span-full py-3 text-[13px] text-ink-muted">Ningún icono coincide.</p>}
        </div>
        <div role="group" aria-label="Color" className="flex gap-2">
          {(Object.keys(TONES) as IconTone[]).map((tone) => (
            <button
              key={tone}
              type="button"
              aria-label={TONES[tone].label}
              title={TONES[tone].label}
              aria-pressed={draft.tone === tone}
              onClick={() => setDraft((d) => ({ name: d.name, tone }))}
              className={`grid size-8 place-items-center rounded-full border-2 ${TONES[tone].className} ${
                draft.tone === tone ? "border-ink" : "border-transparent hover:border-line-strong"
              }`}
            >
              <span aria-hidden className="size-5 rounded-full bg-current" />
            </button>
          ))}
        </div>
          </>
        )}
        <div>
          <p className="section-label mb-1.5">Así se verá</p>
          <ul className="space-y-1.5 rounded-lg border border-line bg-surface-1 px-3 py-2.5 text-[13px]">
            {preview.map((id) => (
              <li key={id} className="flex items-center gap-2">
                <IconGlyph icon={draft} />
                <span className="truncate">{index.nodes[id]?.title}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}
