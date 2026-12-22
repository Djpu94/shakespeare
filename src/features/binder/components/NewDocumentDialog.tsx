import { useMemo, useState, type FormEvent } from "react";

import type { BinderNodeKind } from "../../../types/backend";
import { Modal } from "../../shell/Modal";
import { useShell } from "../../shell/shellStore";
import { ancestorsOf, childrenOf, isInTrash, type BinderIndex } from "../binderModel";
import { useBinder, useBinderStoreApi } from "../binderStore";

const KINDS: { value: BinderNodeKind; label: string; root: "manuscript" | "characters" | "world" | "research" }[] = [
  { value: "scene", label: "Escena", root: "manuscript" },
  { value: "chapter", label: "Capítulo", root: "manuscript" },
  { value: "note", label: "Nota", root: "research" },
  { value: "character", label: "Personaje", root: "characters" },
  { value: "location", label: "Lugar", root: "world" },
];

const nf = new Intl.NumberFormat("es-ES");

/** Contenedores donde se puede crear (carpetas y capítulos fuera de la papelera), con su sangría. */
function containers(index: BinderIndex): { id: string; title: string; depth: number }[] {
  const out: { id: string; title: string; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const id of childrenOf(index, parent)) {
      const node = index.nodes[id]!;
      if (node.role === "trash" || node.role === "templates" || isInTrash(index, id)) continue;
      if (node.kind === "folder" || node.kind === "chapter") {
        out.push({ id, title: node.title, depth });
        walk(id, depth + 1);
      }
    }
  };
  walk(null, 0);
  return out;
}

/** Destino por defecto: junto a lo seleccionado si encaja; si no, la raíz del tipo. */
function defaultParent(index: BinderIndex, kind: BinderNodeKind, selected: string | null): string | null {
  const root = index.roots[KINDS.find((k) => k.value === kind)!.root] ?? null;
  if (selected && index.nodes[selected] && root) {
    const chain = [...ancestorsOf(index, selected), selected];
    if (chain.includes(root)) {
      // El contenedor más cercano a la selección (ella misma si lo es).
      for (const id of chain.reverse()) {
        const n = index.nodes[id]!;
        if (kind === "scene" ? n.kind === "chapter" : n.kind === "folder") return id;
      }
    }
  }
  if (kind === "scene" && root) {
    const chapter = childrenOf(index, root).find((id) => index.nodes[id]?.kind === "chapter");
    return chapter ?? root;
  }
  return root;
}

/** «Nuevo documento» (tablero p13): título, tipo, ubicación, etiqueta y objetivo. */
export function NewDocumentDialog() {
  const close = useShell((s) => s.close);
  const binder = useBinderStoreApi();
  const index = useBinder((s) => s.index);
  const labels = useBinder((s) => s.snapshot?.taxonomy.labels ?? []);
  const selected = useBinder((s) => s.focusedId ?? s.selectedIds[0] ?? null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<BinderNodeKind>("scene");
  const [parent, setParent] = useState<string | null>(() => defaultParent(index, "scene", selected));
  const [labelId, setLabelId] = useState<string>("");
  const [goal, setGoal] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const places = useMemo(() => containers(index), [index]);
  const kindLabel = KINDS.find((k) => k.value === kind)!.label;

  const pickKind = (value: BinderNodeKind) => {
    setKind(value);
    setParent(defaultParent(index, value, selected));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !parent || busy) return;
    setBusy(true);
    const state = binder.getState();
    const id = await state.insertNode(parent, kind, title.trim(), childrenOf(state.index, parent).length);
    if (id) {
      const target = Number(goal);
      if (labelId || target > 0) {
        await binder.getState().updateNodeMetadata([id], {
          ...(labelId ? { labelId } : {}),
          ...(target > 0 ? { targetWords: Math.round(target) } : {}),
        });
      }
      binder.getState().reveal(id);
      close();
    } else setBusy(false);
  };

  return (
    <Modal
      title="Nuevo documento"
      onClose={close}
      width="max-w-[34rem]"
      footer={
        <>
          <button type="button" className="btn ml-auto" onClick={close}>
            Cancelar
          </button>
          <button type="submit" form="new-document" className="btn btn-primary" disabled={!title.trim() || !parent || busy}>
            Crear {kindLabel.toLowerCase()}
          </button>
        </>
      }
    >
      <form id="new-document" onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Título
          <input
            autoFocus
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === "scene" ? "La marea alta" : kind === "character" ? "Nombre del personaje" : "Título"}
            className="field h-10 bg-surface-0 text-sm font-normal"
          />
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-ink-soft">Tipo</span>
          <div role="radiogroup" aria-label="Tipo" className="seg self-start">
            {KINDS.map((k) => (
              <button key={k.value} type="button" role="radio" aria-checked={kind === k.value} data-on={kind === k.value || undefined} className="seg-tab" onClick={() => pickKind(k.value)}>
                {k.label}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
          Dentro de
          <select value={parent ?? ""} onChange={(e) => setParent(e.target.value || null)} className="field h-10 bg-surface-0 text-sm font-normal">
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                {"  ".repeat(p.depth)}
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Etiqueta
            <select value={labelId} onChange={(e) => setLabelId(e.target.value)} className="field h-10 bg-surface-0 text-sm font-normal">
              <option value="">Sin etiqueta</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-[13px] font-semibold text-ink-soft">
            Objetivo
            <span className="field flex h-10 items-center gap-2 bg-surface-0 text-sm font-normal">
              <input
                type="number"
                min={0}
                step={100}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder={nf.format(2000)}
                aria-label="Objetivo de palabras"
                className="min-w-0 flex-1 bg-transparent tabular-nums outline-none"
              />
              <span className="text-xs text-ink-muted">palabras</span>
            </span>
          </label>
        </div>
      </form>
    </Modal>
  );
}
