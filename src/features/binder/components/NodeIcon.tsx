import {
  BookMarked,
  BookOpen,
  Earth,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  LayoutTemplate,
  MapPin,
  StickyNote,
  Trash2,
  User,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { BinderNodeKind, BinderNodeMeta, BinderRole, NodeIcon as NodeIconData } from "../../../types/backend";
import { sheetTypeOf, typeIcon } from "../../story/sheetTypes";
import { useStory } from "../../story/storyStore";
import { useBinder } from "../binderStore";
import { IconGlyph, ICONS } from "../iconSet";

const ROLE_ICONS: Record<BinderRole, { icon: LucideIcon; className: string }> = {
  manuscript: { icon: BookOpen, className: "text-accent" },
  characters: { icon: Users, className: "text-plum" },
  world: { icon: Earth, className: "text-info" },
  research: { icon: FlaskConical, className: "text-warn" },
  templates: { icon: LayoutTemplate, className: "text-ink-muted" },
  trash: { icon: Trash2, className: "text-ink-muted" },
};

const KIND_ICONS: Record<BinderNodeKind, { icon: LucideIcon; className: string }> = {
  folder: { icon: Folder, className: "text-warn" },
  chapter: { icon: BookMarked, className: "text-ink-muted" },
  scene: { icon: FileText, className: "text-ink-faint" },
  character: { icon: User, className: "text-plum" },
  location: { icon: MapPin, className: "text-danger" },
  note: { icon: StickyNote, className: "text-ink-faint" },
};

/** Icono propio del nodo, el de su rol o categoría o, si no, el de su tipo. */
export function useNodeIcon(node: BinderNodeMeta): NodeIconData | null {
  const index = useBinder((s) => s.index);
  const type = useStory((s) => (node.role ? null : sheetTypeOf(index, s, node.id)));
  const custom = useStory((s) => s.story?.typeIcons);
  if (node.icon && (node.icon.image || node.icon.name in ICONS)) return node.icon;
  return type ? typeIcon(type, custom) : null;
}

export function NodeIcon({ node, expanded = false }: { node: BinderNodeMeta; expanded?: boolean }) {
  const icon = useNodeIcon(node);
  if (icon) return <IconGlyph icon={icon} />;
  const entry = node.role ? ROLE_ICONS[node.role] : KIND_ICONS[node.kind];
  const Icon = !node.role && node.kind === "folder" && expanded ? FolderOpen : entry.icon;
  return <Icon aria-hidden className={`size-4 shrink-0 ${entry.className}`} strokeWidth={1.75} />;
}
