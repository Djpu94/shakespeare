import { beatTone, type BeatTone } from "../escaletaModel";

const TONE_CLASS: Record<BeatTone, string> = {
  setup: "border-accent/40 bg-accent/10 text-accent",
  escalation: "border-warn/40 bg-highlight/10 text-warn-ink",
  twist: "border-plum/40 bg-plum-soft text-plum-ink",
  payoff: "border-accent-line bg-accent-soft text-accent-strong",
  neutral: "border-line bg-surface-2 text-ink-muted",
};

/** Etiqueta de un beat («Catalyst», «Midpoint»…) con el color de su familia. */
export function BeatTag({ tag }: { tag: string }) {
  if (!tag.trim()) return null;
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded-[5px] border px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide ${TONE_CLASS[beatTone(tag)]}`}
    >
      {tag}
    </span>
  );
}
