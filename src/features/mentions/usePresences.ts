import { useMemo } from "react";

import { useBinder } from "../binder/binderStore";
import { useStory } from "../story/storyStore";
import { presencesOf, type Presence } from "./mentionModel";

/** Apariciones de todas las fichas; se recalculan solo si cambia algo de lo que salen. */
export function usePresences(): Presence[] {
  const index = useBinder((s) => s.index);
  const mentions = useStory((s) => s.mentions);
  const story = useStory((s) => s.story);
  const characterDrafts = useStory((s) => s.characterDrafts);
  const worldDrafts = useStory((s) => s.worldDrafts);
  return useMemo(
    () => presencesOf(index, { story, characterDrafts, worldDrafts }, mentions),
    [index, mentions, story, characterDrafts, worldDrafts],
  );
}
