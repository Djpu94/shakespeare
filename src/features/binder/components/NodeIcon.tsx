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

import type { BinderNodeKind, BinderNodeMeta, BinderRole } from "../../../types/backend";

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

export function NodeIcon({ node, expanded = false }: { node: BinderNodeMeta; expanded?: boolean }) {
  const entry = node.role ? ROLE_ICONS[node.role] : KIND_ICONS[node.kind];
  const Icon = !node.role && node.kind === "folder" && expanded ? FolderOpen : entry.icon;
  return <Icon aria-hidden className={`size-4 shrink-0 ${entry.className}`} strokeWidth={1.75} />;
}
