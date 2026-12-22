import { BookOpenText } from "lucide-react";

import { useStory } from "../storyStore";
import { CharactersView } from "./CharactersView";
import { EscaletaView } from "./EscaletaView";
import { PlotGrid } from "./PlotGrid";
import { SnowflakeWizard } from "./SnowflakeWizard";
import { WorldView } from "./WorldView";

/** Vista de la sección actual (salvo Escritura, que es el editor). */
export function StoryWorkspace() {
  const section = useStory((s) => s.section);
  const error = useStory((s) => s.error);
  const loaded = useStory((s) => s.story !== null);
  if (section === "writing") return null;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {error && (
        <p role="alert" className="shrink-0 border-b border-danger-line bg-danger-soft px-4 py-1.5 text-xs text-danger-ink">
          {error.message}
        </p>
      )}
      <div className="@container/view min-h-0 flex-1">
        {!loaded ? (
          <p className="flex items-center gap-2 p-8 text-sm text-ink-muted">
            <BookOpenText className="size-4 animate-pulse" aria-hidden /> Cargando la biblia del proyecto…
          </p>
        ) : section === "characters" ? (
          <CharactersView />
        ) : section === "world" ? (
          <WorldView />
        ) : section === "plotgrid" ? (
          <PlotGrid />
        ) : section === "escaleta" ? (
          <EscaletaView />
        ) : (
          <SnowflakeWizard />
        )}
      </div>
    </div>
  );
}
