import { Plus } from "lucide-react";
import { useEffect } from "react";

import { childrenOf } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { ImagesCard } from "../../media/components/ImagesCard";
import { mediaUrl } from "../../media/mediaModel";
import { labelOf, titleOf, WORLD_CATEGORIES, worldIds } from "../storyModel";
import { useStory, useStoryStoreApi, worldEntryOf } from "../storyStore";
import { withField } from "../sheetTemplates";
import { Appearances } from "../../mentions/components/Appearances";
import { RelationsCard } from "./RelationsCard";
import { SheetFieldsForm } from "./SheetFieldsForm";
import {
  AliasesField,
  CopyFromBookButton,
  EmptyState,
  FormCard,
  NodeIconButton,
  NodeNameInput,
  OneLineField,
  OpenDocumentButton,
  ScenePicker,
  SelectField,
  SideItem,
  SideList,
  TextField,
} from "./storyFields";

/** Mundo: lugares, culturas, sistemas... (nodos del binder bajo «Mundo»). */
export function WorldView() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const selected = useStory((s) => s.selectedWorldId);
  const ids = worldIds(index);
  const current = selected && ids.includes(selected) ? selected : (ids[0] ?? null);
  const focused = useBinder((s) => s.focusedId);

  // Elegir la ficha en el binder la abre aquí.
  useEffect(() => {
    if (focused && ids.includes(focused)) story.getState().selectWorld(focused);
    // `ids` cambia de identidad en cada render: basta con reaccionar al foco.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentario anterior
  }, [focused, story]);

  const create = async () => {
    const root = index.roots.world;
    if (!root) return;
    const id = await binder.getState().insertNode(root, "location", "Nuevo elemento", childrenOf(index, root).length);
    if (id) story.getState().selectWorld(id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col @min-[46rem]/view:flex-row">
      <SideList
        title="Mundo"
        action={
          <>
            <CopyFromBookButton />
            <button
              type="button"
              aria-label="Nuevo elemento"
              onClick={() => void create()}
              className="btn btn-primary btn-sm"
            >
              <Plus className="size-3.5" aria-hidden /> Nuevo
            </button>
          </>
        }
      >
        {ids.length === 0 && <p className="px-2.5 py-2 text-xs text-ink-muted">Aún no hay elementos del mundo.</p>}
        {ids.map((id) => (
          <WorldItem key={id} nodeId={id} selected={id === current} />
        ))}
      </SideList>
      <div className="min-w-0 flex-1 overflow-y-auto">
        {current ? (
          <WorldEntryForm key={current} nodeId={current} />
        ) : (
          <EmptyState>Crea un lugar, cultura o sistema para empezar su ficha.</EmptyState>
        )}
      </div>
    </div>
  );
}

function WorldItem({ nodeId, selected }: { nodeId: string; selected: boolean }) {
  const story = useStoryStoreApi();
  const title = useBinder((s) => titleOf(s.index, nodeId));
  const node = useBinder((s) => s.index.nodes[nodeId]);
  const category = useStory((s) => worldEntryOf(s, nodeId).category);
  return (
    <SideItem selected={selected} onSelect={() => story.getState().selectWorld(nodeId)}>
      <span aria-hidden className="grid size-[30px] shrink-0 place-items-center rounded-full bg-surface-0">
        {node && <NodeIcon node={node} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        <span className="block truncate text-xs font-normal text-ink-muted">{labelOf(WORLD_CATEGORIES, category)}</span>
      </span>
    </SideItem>
  );
}

export function WorldEntryForm({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const entry = useStory((s) => worldEntryOf(s, nodeId));
  const update = (patch: Partial<typeof entry>) => story.getState().updateWorld(nodeId, patch);
  const cover = entry.media.images[0];

  return (
    <article aria-label="Ficha de mundo" className="mx-auto max-w-4xl space-y-3.5 px-7 py-6">
      <header
        className={
          cover
            ? "relative flex h-60 flex-wrap content-end items-end gap-2 overflow-hidden rounded-xl bg-surface-2 p-4 [&_input:not(:focus):not(:hover)]:text-white"
            : "flex flex-wrap items-center gap-2"
        }
      >
        {cover && (
          <>
            <img alt="" src={mediaUrl(cover)} className="absolute inset-0 size-full object-cover" />
            {/* Oscurece solo el pie: el título se lee con cualquier imagen. */}
            <span aria-hidden className="absolute inset-0 bg-linear-to-t from-black/75 via-black/20 to-transparent" />
          </>
        )}
        <span className="relative">
          <NodeIconButton nodeId={nodeId} />
        </span>
        <div className="relative min-w-0 flex-1 basis-60">
          <NodeNameInput nodeId={nodeId} label="Nombre del elemento" />
        </div>
        <span className="relative">
          <OpenDocumentButton nodeId={nodeId} />
        </span>
      </header>
      <FormCard title="Identidad">
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <SelectField
            label="Categoría"
            value={entry.category}
            options={WORLD_CATEGORIES}
            onChange={(category) => update({ category })}
          />
          <AliasesField value={entry.aliases} onChange={(aliases) => update({ aliases })} />
        </div>
        <OneLineField nodeId={nodeId} placeholder="Qué es, en una frase" />
      </FormCard>
      <ImagesCard nodeId={nodeId} media={entry.media} onChange={(media) => update({ media })} />
      <FormCard title="Ficha">
        <SheetFieldsForm
          nodeId={nodeId}
          type={{ type: "world", value: entry.category }}
          fields={entry.fields}
          onChange={(id, value) => update({ fields: withField(entry.fields, id, value) })}
        />
        <TextField
          label="Reglas"
          rows={4}
          value={entry.rules}
          placeholder="Lo que la historia no puede romper: costes, límites, leyes…"
          onChange={(rules) => update({ rules })}
        />
      </FormCard>

      <RelationsCard nodeId={nodeId} />
      <FormCard title="En la historia">
        <Appearances sheetId={nodeId} />
        <ScenePicker label="Escenas" value={entry.sceneIds} onChange={(sceneIds) => update({ sceneIds })} />
      </FormCard>
    </article>
  );
}
