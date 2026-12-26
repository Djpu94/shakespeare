import { useEffect } from "react";

import type { BinderStore } from "../binder/binderStore";
import type { EditorStore } from "../editor/editorStore";
import type { StoryStore } from "../story/storyStore";

export const MENTIONS_DELAY_MS = 800;

/**
 * Relee las menciones, tras una pausa, cuando cambia algo de lo que dependen:
 * un documento guardado, los nombres del binder o los alias de las fichas.
 */
export function useMentionSync(binder: BinderStore, editor: EditorStore, story: StoryStore, delayMs = MENTIONS_DELAY_MS) {
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (story.getState().story) void story.getState().loadMentions();
      }, delayMs);
    };
    refresh();
    const stop = [
      binder.subscribe((s, prev) => {
        if (s.index !== prev.index) refresh();
      }),
      story.subscribe((s, prev) => {
        if (s.story?.characters !== prev.story?.characters || s.story?.world !== prev.story?.world) refresh();
      }),
      editor.subscribe((s, prev) => {
        if (s.saveStates === prev.saveStates) return;
        const saved = Object.entries(s.saveStates).some(
          ([id, state]) => state.savedAt !== null && state.savedAt !== prev.saveStates[id]?.savedAt,
        );
        if (saved) refresh();
      }),
    ];
    return () => {
      clearTimeout(timer);
      for (const off of stop) off();
    };
  }, [binder, editor, story, delayMs]);
}
