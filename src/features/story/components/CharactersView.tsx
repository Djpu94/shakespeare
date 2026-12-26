import { Plus } from "lucide-react";
import { useEffect } from "react";

import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { childrenOf } from "../../binder/binderModel";
import { NodeIcon } from "../../binder/components/NodeIcon";
import { ImagesCard } from "../../media/components/ImagesCard";
import { SheetPortrait } from "../../media/components/SheetPortrait";
import { characterIds, CHARACTER_ROLES, labelOf, titleOf } from "../storyModel";
import { characterOf, plotLinesOf, useStory, useStoryStoreApi } from "../storyStore";
import { withField } from "../sheetTemplates";
import { AppearanceChip, Appearances } from "../../mentions/components/Appearances";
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
  PlotToggles,
  ScenePicker,
  SelectField,
  SideItem,
  SideList,
  toneOf,
} from "./storyFields";

/** Personajes: lista (nodos del binder bajo «Personajes») y ficha del elegido. */
export function CharactersView() {
  const binder = useBinderStoreApi();
  const story = useStoryStoreApi();
  const index = useBinder((s) => s.index);
  const selected = useStory((s) => s.selectedCharacterId);
  const ids = characterIds(index);
  const current = selected && ids.includes(selected) ? selected : (ids[0] ?? null);
  const focused = useBinder((s) => s.focusedId);

  // Elegir la ficha en el binder la abre aquí.
  useEffect(() => {
    if (focused && ids.includes(focused)) story.getState().selectCharacter(focused);
    // `ids` cambia de identidad en cada render: basta con reaccionar al foco.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentario anterior
  }, [focused, story]);

  const create = async () => {
    const root = index.roots.characters;
    if (!root) return;
    const id = await binder.getState().insertNode(root, "character", "Nuevo personaje", childrenOf(index, root).length);
    if (id) story.getState().selectCharacter(id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col @min-[46rem]/view:flex-row">
      <SideList
        title="Personajes"
        action={
          <>
            <CopyFromBookButton />
            <button
              type="button"
              aria-label="Nuevo personaje"
              onClick={() => void create()}
              className="btn btn-primary btn-sm"
            >
              <Plus className="size-3.5" aria-hidden /> Nuevo
            </button>
          </>
        }
      >
        {ids.length === 0 && <p className="px-2.5 py-2 text-xs text-ink-muted">Aún no hay personajes.</p>}
        {ids.map((id) => (
          <CharacterItem key={id} nodeId={id} selected={id === current} />
        ))}
      </SideList>
      <div className="min-w-0 flex-1 overflow-y-auto">
        {current ? (
          <CharacterSheetForm key={current} nodeId={current} />
        ) : (
          <EmptyState>Crea un personaje para empezar su ficha.</EmptyState>
        )}
      </div>
    </div>
  );
}

function CharacterItem({ nodeId, selected }: { nodeId: string; selected: boolean }) {
  const story = useStoryStoreApi();
  const title = useBinder((s) => titleOf(s.index, nodeId));
  const node = useBinder((s) => s.index.nodes[nodeId]);
  const role = useStory((s) => characterOf(s, nodeId).role);
  return (
    <SideItem selected={selected} onSelect={() => story.getState().selectCharacter(nodeId)}>
      <SheetPortrait nodeId={nodeId} name={title} className="size-[30px] text-xs" />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        <span className="block truncate text-xs font-normal text-ink-muted">{labelOf(CHARACTER_ROLES, role)}</span>
      </span>
      {node && <NodeIcon node={node} />}
    </SideItem>
  );
}

export function CharacterSheetForm({ nodeId }: { nodeId: string }) {
  const story = useStoryStoreApi();
  const sheet = useStory((s) => characterOf(s, nodeId));
  const lines = useStory(plotLinesOf);
  const name = useBinder((s) => titleOf(s.index, nodeId));
  const update = (patch: Parameters<ReturnType<typeof story.getState>["updateCharacter"]>[1]) =>
    story.getState().updateCharacter(nodeId, patch);

  return (
    <article aria-label="Ficha de personaje" className="mx-auto max-w-4xl space-y-3.5 px-7 py-6">
      <header className="flex flex-wrap items-center gap-4">
        <SheetPortrait nodeId={nodeId} name={name} large className="size-[76px] rounded-[18px] text-2xl" />
        <div className="min-w-0 flex-1">
          <NodeNameInput nodeId={nodeId} label="Nombre del personaje" />
          <div className="mt-1.5 flex items-center gap-1.5 px-1.5">
            <NodeIconButton nodeId={nodeId} />
            <span className={`chip font-semibold ${toneOf(name)}`}>{labelOf(CHARACTER_ROLES, sheet.role)}</span>
            <AppearanceChip sheetId={nodeId} />
          </div>
        </div>
        <OpenDocumentButton nodeId={nodeId} />
      </header>
      <FormCard title="Identidad">
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <SelectField label="Rol" value={sheet.role} options={CHARACTER_ROLES} onChange={(role) => update({ role })} />
          <AliasesField value={sheet.aliases} onChange={(aliases) => update({ aliases })} />
        </div>
        <OneLineField nodeId={nodeId} placeholder="Quién es y qué le pasa, en una frase" />
      </FormCard>
      <ImagesCard nodeId={nodeId} media={sheet.media} portrait onChange={(media) => update({ media })} />
      <FormCard title="Esencia">
        <SheetFieldsForm
          nodeId={nodeId}
          type={{ type: "character", value: sheet.role }}
          fields={sheet.fields}
          onChange={(id, value) => update({ fields: withField(sheet.fields, id, value) })}
        />
      </FormCard>
      <RelationsCard nodeId={nodeId} />
      <FormCard title="En la historia">
        <Appearances sheetId={nodeId} />
        <div className="grid gap-4 sm:grid-cols-2">
          <ScenePicker label="Escenas" value={sheet.sceneIds} onChange={(sceneIds) => update({ sceneIds })} />
          <PlotToggles lines={lines} value={sheet.plotLineIds} onChange={(plotLineIds) => update({ plotLineIds })} />
        </div>
      </FormCard>
    </article>
  );
}
