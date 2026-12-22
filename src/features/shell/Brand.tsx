import { Feather } from "lucide-react";
import { useId } from "react";

const S_PATH = "M71 27C66 14 32 12 31 33C30 53 71 47 70 69C69 90 34 89 28 74";

/** Líneas paralelas grabadas a lo largo de la S: trazos alternos cada vez más finos. */
function engraved(widths: readonly number[]) {
  return widths.map((width, i) => (
    <path key={width} d={S_PATH} fill="none" stroke={i % 2 === 0 ? "#fff" : "#000"} strokeWidth={width} strokeLinecap="butt" />
  ));
}

/** Monograma de skakespeare: una S grabada a dos líneas. */
export function BrandMark({ className = "size-7" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="16 6 68 88" className={className} aria-hidden>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        {engraved([18, 9])}
        <path d="M74 14V31M25 70V87" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" />
      </mask>
      <rect width="100" height="100" fill="currentColor" mask={`url(#${id})`} />
    </svg>
  );
}

/** Emblema completo (S grabada y pluma), para la portada del lanzador. */
export function BrandEmblem({ className = "h-28" }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="14 0 78 100" className={className} aria-hidden>
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
        {engraved([24, 21.6, 18.4, 16, 12.8, 10.4, 7.2, 4.8, 1.6])}
        {/* Hueco para la pluma. */}
        <path d="M86 4C68 10 50 30 41 58L22 94L52 62C72 56 86 34 86 4Z" fill="#000" stroke="#000" strokeWidth="5" />
      </mask>
      <rect width="100" height="100" fill="currentColor" mask={`url(#${id})`} />
      <g fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round">
        <path d="M85 5C67 11 53 26 48 40L52 39L45 50L44 60C50 59 56 57 61 53L57 53C64 50 70 44 74 37L70 38C79 29 85 17 85 5Z" />
        <path d="M82 9L41 64" />
        <path d="M76 14L73 21M70 18L67 28M63 25L60 37M56 33L53 46M80 20L72 23M76 29L65 32M69 39L58 42M61 49L50 52" strokeWidth="0.9" />
        <path d="M37 62L45 68" strokeWidth="3.4" />
        <path d="M36 65L28 72L20 95L40 80L43 70Z" />
        <path d="M20 95L32 79" />
        <circle cx="33" cy="77.5" r="1.9" fill="currentColor" />
      </g>
    </svg>
  );
}

/** Marca con el nombre. `feather`: variante del lanzador y del modo foco. */
export function Brand({ feather = false, wordmarkClass = "" }: { feather?: boolean; wordmarkClass?: string }) {
  return (
    <span className="flex shrink-0 items-center gap-2 text-accent">
      {feather ? <Feather className="size-6" strokeWidth={1.8} aria-hidden /> : <BrandMark className="h-7 w-[22px]" />}
      <span className={`font-serif text-[21px] leading-none font-medium tracking-[-0.01em] ${wordmarkClass}`}>skakespeare</span>
    </span>
  );
}
