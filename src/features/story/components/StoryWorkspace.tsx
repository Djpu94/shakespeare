import { BookOpenText, Globe2, PenLine, Snowflake, Spline, UserRound, type LucideIcon } from "lucide-react";

import { useStory, useStoryStoreApi, type StorySection } from "../storyStore";
import { CharactersView } from "./CharactersView";
import { PlotsView } from "./PlotsView";
import { SnowflakeWizard } from "./SnowflakeWizard";
import { WorldView } from "./WorldView";

const SECTIONS: { id: StorySection; label: string; icon: LucideIcon }[] = [
  { id: "writing", label: "Escritura", icon: PenLine },
  { id: "characters", label: "Personajes", icon: UserRound },
  { id: "world", label: "Mundo", icon: Globe2 },
  { id: "plots", label: "Tramas", icon: Spline },
  { id: "snowflake", label: "Snowflake", icon: Snowflake },
];

/** Pestañas de la cabecera: el editor o una de las vistas de la historia. */
export function SectionTabs() {
  const story = useStoryStoreApi();
  const section = useStory((s) => s.section);
  return (
    <nav aria-label="Secciones" className="flex items-center gap-0.5">
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-current={section === id ? "page" : undefined}
          onClick={() => story.getState().setSection(id)}
          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-xs ${
            section === id ? "bg-surface-3 text-ink" : "text-ink-muted hover:bg-surface-2 hover:text-ink"
          }`}
        >
          <Icon className="size-3.5" aria-hidden /> {label}
        </button>
      ))}
    </nav>
  );
}

/** Vista de la sección actual (salvo Escritura, que es el editor). */
export function StoryWorkspace() {
  const section = useStory((s) => s.section);
  const error = useStory((s) => s.error);
  const loaded = useStory((s) => s.story !== null);
  if (section === "writing") return null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error && (
        <p role="alert" className="shrink-0 border-b border-line bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300">
          {error.message}
        </p>
      )}
      <div className="min-h-0 flex-1">
        {!loaded ? (
          <p className="flex items-center gap-2 p-8 text-sm text-ink-muted">
            <BookOpenText className="size-4" aria-hidden /> Cargando la biblia del proyecto…
          </p>
        ) : section === "characters" ? (
          <CharactersView />
        ) : section === "world" ? (
          <WorldView />
        ) : section === "plots" ? (
          <PlotsView />
        ) : (
          <SnowflakeWizard />
        )}
      </div>
    </div>
  );
}
