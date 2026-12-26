import { Plus, Trash2 } from "lucide-react";
import { useEffect } from "react";

import { childrenOf } from "../../binder/binderModel";
import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { ImagesCard } from "../../media/components/ImagesCard";
import { mediaUrl } from "../../media/mediaModel";
import { characterIds, incomingRelations, labelOf, titleOf, WORLD_CATEGORIES, worldIds } from "../storyModel";
import { useStory, useStoryStoreApi, worldEntriesOf, worldEntryOf } from "../storyStore";
import { withField, WORLD_TEMPLATES } from "../sheetTemplates";
import { SheetFieldsForm } from "./SheetFieldsForm";
import {
  AliasesField,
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
          <button
            type="button"
            onClick={() => void create()}
            className="btn btn-primary btn-sm"
          >
            <Plus className="size-3.5" aria-hidden /> Nuevo elemento
          </button>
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
  const index = useBinder((s) => s.index);
  const entry = useStory((s) => worldEntryOf(s, nodeId));
  const world = useStory(worldEntriesOf);
  const update = (patch: Partial<typeof entry>) => story.getState().updateWorld(nodeId, patch);
  // Destinos posibles: personajes y otras fichas de mundo.
  const targets = [...characterIds(index), ...worldIds(index)].filter(
    (id) => id !== nodeId && !entry.relations.some((r) => r.targetId === id),
  );
  const incoming = incomingRelations(world, nodeId);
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
          key={entry.category}
          nodeId={nodeId}
          template={WORLD_TEMPLATES[entry.category]}
          fields={entry.fields}
          stashLabel="de otra categoría"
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

      <section aria-label="Relaciones" className="space-y-2.5 rounded-xl border border-line bg-surface-0 px-4 py-3.5">
        <h3 className="section-label">Relaciones</h3>
        {entry.relations.length === 0 && <p className="text-xs text-ink-faint italic">Sin relaciones.</p>}
        <ul className="space-y-1">
          {entry.relations.map((relation, i) => (
            <li key={relation.targetId} className="flex items-center gap-2 text-sm">
              <input
                aria-label={`Relación con ${titleOf(index, relation.targetId)}`}
                value={relation.label}
                placeholder="relación (p. ej. capital de)"
                onChange={(e) =>
                  update({
                    relations: entry.relations.map((r, k) => (k === i ? { ...r, label: e.target.value } : r)),
                  })
                }
                className="field h-8 w-48 bg-surface-0 px-2.5 text-xs"
              />
              <span className="min-w-0 flex-1 truncate">{titleOf(index, relation.targetId)}</span>
              <button
                type="button"
                aria-label={`Quitar relación con ${titleOf(index, relation.targetId)}`}
                onClick={() =>
                  update({
                    relations: entry.relations.filter((_, k) => k !== i),
                  })
                }
                className="rounded-md p-1.5 text-ink-muted hover:bg-surface-2 hover:text-danger-ink"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <select
          aria-label="Añadir relación"
          value=""
          disabled={targets.length === 0}
          onChange={(e) =>
            e.target.value &&
            update({
              relations: [...entry.relations, { targetId: e.target.value, label: "" }],
            })
          }
          className="field h-8 bg-surface-0 text-xs"
        >
          <option value="">Añadir relación con…</option>
          {targets.map((id) => (
            <option key={id} value={id}>
              {titleOf(index, id)}
            </option>
          ))}
        </select>
        {incoming.length > 0 && (
          <p className="text-xs text-ink-muted">
            Mencionado en:{" "}
            {incoming.map((r, i) => (
              <span key={r.fromId}>
                {i > 0 && ", "}
                {titleOf(index, r.fromId)}
                {r.label && ` (${r.label})`}
              </span>
            ))}
          </p>
        )}
      </section>

      <FormCard title="En la historia">
        <ScenePicker label="Escenas" value={entry.sceneIds} onChange={(sceneIds) => update({ sceneIds })} />
      </FormCard>
    </article>
  );
}
