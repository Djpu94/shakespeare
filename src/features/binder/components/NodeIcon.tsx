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
  manuscript: { icon: BookOpen, className: "text-sky-400" },
  characters: { icon: Users, className: "text-violet-400" },
  world: { icon: Earth, className: "text-emerald-400" },
  research: { icon: FlaskConical, className: "text-amber-400" },
  templates: { icon: LayoutTemplate, className: "text-slate-400" },
  trash: { icon: Trash2, className: "text-slate-500" },
};

const KIND_ICONS: Record<BinderNodeKind, { icon: LucideIcon; className: string }> = {
  folder: { icon: Folder, className: "text-amber-300" },
  chapter: { icon: BookMarked, className: "text-sky-300" },
  scene: { icon: FileText, className: "text-indigo-300" },
  character: { icon: User, className: "text-violet-300" },
  location: { icon: MapPin, className: "text-rose-400" },
  note: { icon: StickyNote, className: "text-slate-300" },
};

export function NodeIcon({ node, expanded = false }: { node: BinderNodeMeta; expanded?: boolean }) {
  const entry = node.role ? ROLE_ICONS[node.role] : KIND_ICONS[node.kind];
  const Icon = !node.role && node.kind === "folder" && expanded ? FolderOpen : entry.icon;
  return <Icon aria-hidden className={`size-4 shrink-0 ${entry.className}`} strokeWidth={1.75} />;
}
