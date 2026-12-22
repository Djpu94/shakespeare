import { Plus } from "lucide-react";
import { useEffect } from "react";

import { useBinder, useBinderStoreApi } from "../../binder/binderStore";
import { childrenOf } from "../../binder/binderModel";
import { characterIds, CHARACTER_ROLES, labelOf, titleOf } from "../storyModel";
import { characterOf, plotLinesOf, useStory, useStoryStoreApi } from "../storyStore";
import {
  Avatar,
  EmptyState,
  FormCard,
  NodeNameInput,
  OpenDocumentButton,
  PlotToggles,
  ScenePicker,
  SelectField,
  SideItem,
  SideList,
  TextField,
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
          <button type="button" onClick={() => void create()} className="btn btn-primary btn-sm">
            <Plus className="size-3.5" aria-hidden /> Nuevo personaje
          </button>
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
  const role = useStory((s) => characterOf(s, nodeId).role);
  return (
    <SideItem selected={selected} onSelect={() => story.getState().selectCharacter(nodeId)}>
      <Avatar name={title} className="size-[30px] text-xs" />
      <span className="min-w-0 flex-1 truncate">{title}</span>
      <span className="shrink-0 text-xs font-normal text-ink-muted">{labelOf(CHARACTER_ROLES, role)}</span>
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
        <Avatar name={name} className="size-[76px] rounded-[18px] text-2xl" />
        <div className="min-w-0 flex-1">
          <NodeNameInput nodeId={nodeId} label="Nombre del personaje" />
          <div className="mt-1.5 flex gap-1.5 px-1.5">
            <span className={`chip font-semibold ${toneOf(name)}`}>{labelOf(CHARACTER_ROLES, sheet.role)}</span>
            {sheet.sceneIds.length > 0 && (
              <span className="chip">
                Aparece en {sheet.sceneIds.length} {sheet.sceneIds.length === 1 ? "escena" : "escenas"}
              </span>
            )}
          </div>
        </div>
        <OpenDocumentButton nodeId={nodeId} />
      </header>
      <FormCard title="Identidad">
        <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
          <SelectField label="Rol" value={sheet.role} options={CHARACTER_ROLES} onChange={(role) => update({ role })} />
          <TextField
            label="En una frase"
            rows={1}
            value={sheet.summary}
            placeholder="Quién es y qué le pasa, en una frase"
            onChange={(summary) => update({ summary })}
          />
        </div>
      </FormCard>
      <FormCard title="Motor dramático">
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Motivación"
            value={sheet.motivation}
            placeholder="Qué le mueve en el fondo"
            onChange={(motivation) => update({ motivation })}
          />
          <TextField
            label="Meta"
            value={sheet.goal}
            placeholder="Qué quiere conseguir"
            onChange={(goal) => update({ goal })}
          />
          <TextField
            label="Conflicto"
            value={sheet.conflict}
            placeholder="Qué se lo impide"
            onChange={(conflict) => update({ conflict })}
          />
          <TextField
            label="Arco"
            value={sheet.arc}
            placeholder="Cómo cambia (epifanía)"
            onChange={(arc) => update({ arc })}
          />
        </div>
      </FormCard>
      <FormCard title="En la historia">
        <div className="grid gap-4 sm:grid-cols-2">
          <ScenePicker label="Escenas" value={sheet.sceneIds} onChange={(sceneIds) => update({ sceneIds })} />
          <PlotToggles lines={lines} value={sheet.plotLineIds} onChange={(plotLineIds) => update({ plotLineIds })} />
        </div>
      </FormCard>
      <FormCard title="Notas">
        <TextField label="Notas" rows={5} value={sheet.notes} onChange={(notes) => update({ notes })} />
      </FormCard>
    </article>
  );
}
