import type { Framing } from "../../../types/backend";
import { Avatar } from "../../story/components/storyFields";
import { characterOf, useStory } from "../../story/storyStore";
import { framingStyle, mediaUrl, portraitOf } from "../mediaModel";

/** Imagen recortada por su marco (el tamaño y las esquinas los pone `className`). */
export function FramedImage({ framing, thumb, className = "" }: { framing: Framing; thumb?: boolean; className?: string }) {
  return (
    <span aria-hidden className={`block shrink-0 overflow-hidden bg-surface-2 ${className}`}>
      <img alt="" src={mediaUrl(framing.asset, thumb)} draggable={false} className="size-full" style={framingStyle(framing)} />
    </span>
  );
}

/** Retrato del personaje; sin imagen, sus iniciales. */
export function SheetPortrait({
  nodeId,
  name,
  large = false,
  className,
}: {
  nodeId: string;
  name: string;
  /** Usa la imagen completa en vez de la miniatura. */
  large?: boolean;
  className: string;
}) {
  const media = useStory((s) => characterOf(s, nodeId).media);
  const framing = portraitOf(media);
  if (!framing) return <Avatar name={name} className={className} />;
  return <FramedImage framing={framing} thumb={!large} className={`rounded-full ${className}`} />;
}
