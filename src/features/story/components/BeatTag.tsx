import { beatTone, type BeatTone } from "../escaletaModel";

const TONE_CLASS: Record<BeatTone, string> = {
  setup: "border-accent/40 bg-accent/10 text-accent",
  escalation: "border-highlight/40 bg-highlight/10 text-highlight",
  twist: "border-violet-400/40 bg-violet-400/10 text-violet-300",
  payoff: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  neutral: "border-line bg-surface-2 text-ink-muted",
};

/** Etiqueta de un beat («Catalyst», «Midpoint»…) con el color de su familia. */
export function BeatTag({ tag }: { tag: string }) {
  if (!tag.trim()) return null;
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded-full border px-2 py-px text-[10px] font-semibold uppercase tracking-wide ${TONE_CLASS[beatTone(tag)]}`}
    >
      {tag}
    </span>
  );
}
