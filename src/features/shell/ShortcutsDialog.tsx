import { RotateCcw } from "lucide-react";
import { useMemo, useState } from "react";

import { comboFromEvent, comboLabels, DEFAULT_KEYMAP, findConflicts, isAssignable, resolveKeymap, useKeymap } from "./keymap";
import { Modal } from "./Modal";
import { useShell } from "./shellStore";
import { MOD_KEY, useShortcutActions, type ShellAction } from "./shortcuts";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
const SHIFT = isMac ? "⇧" : "Mayús";

/** Atajos que atiende cada panel (no se pueden cambiar). */
const LOCAL: { group: string; items: [string, string[]][] }[] = [
  {
    group: "Texto",
    items: [
      ["Negrita", [MOD_KEY, "B"]],
      ["Cursiva", [MOD_KEY, "I"]],
      ["Deshacer / rehacer", [MOD_KEY, "Z"]],
      ["Guardar ahora", [MOD_KEY, "S"]],
      ["Mencionar un personaje", ["@"]],
      ["Mencionar algo del mundo", ["#"]],
      ["Abrir una mención al lado", [MOD_KEY, "Clic"]],
      ["Partir el documento (Scrivenings)", [MOD_KEY, "K"]],
      ["Salir del modo foco", ["Esc"]],
    ],
  },
  {
    group: "Binder",
    items: [
      ["Nuevo elemento", [MOD_KEY, "N"]],
      ["Duplicar", [MOD_KEY, "D"]],
      ["Renombrar", ["F2"]],
      ["Vista rápida de una ficha", ["Espacio"]],
      ["Enviar a la papelera", ["Supr"]],
      ["Seleccionar varios", [SHIFT, "Clic"]],
    ],
  },
];

const short = (label: string) => label.replace(/^Ir a /, "");

/** Hoja de atajos de teclado (tablero p14): clic en un atajo para cambiarlo. */
export function ShortcutsDialog() {
  const close = useShell((s) => s.close);
  const actions = useShortcutActions().filter((a) => a.combo);
  const overrides = useKeymap((s) => s.overrides);
  const [draft, setDraft] = useState<Record<string, string>>(() => resolveKeymap(overrides));
  const [recording, setRecording] = useState<string | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const groups: ShellAction["group"][] = ["Vistas", "Escritura", "Proyecto"];

  const labelOf = useMemo(() => {
    const byId = new Map(actions.map((a) => [a.id, short(a.label)]));
    return (id: string) => byId.get(id) ?? id;
  }, [actions]);
  const conflicts = useMemo(() => findConflicts(draft, labelOf), [draft, labelOf]);
  const dirty = Object.keys(DEFAULT_KEYMAP).some((id) => draft[id] !== resolveKeymap(overrides)[id]);
  const isDefault = Object.keys(DEFAULT_KEYMAP).every((id) => draft[id] === DEFAULT_KEYMAP[id]);
  const hasConflicts = Object.keys(conflicts).length > 0;

  const save = () => {
    useKeymap.getState().save(draft);
    useShell.getState().notify({ tone: "success", title: "Atajos guardados" });
    close();
  };

  const onRecordKey = (id: string, event: React.KeyboardEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === "Escape") {
      setRecording(null);
      setHint(null);
      return;
    }
    const combo = comboFromEvent(event.nativeEvent);
    if (!combo) return; // Solo un modificador: seguir esperando.
    if (!isAssignable(combo)) {
      setHint(`Combina la tecla con ${MOD_KEY} (o usa una tecla F).`);
      return;
    }
    setDraft((d) => ({ ...d, [id]: combo }));
    setRecording(null);
    setHint(null);
  };

  return (
    <Modal
      title="Atajos de teclado"
      description="Haz clic en un atajo para cambiarlo. Los del texto y el binder son fijos."
      onClose={close}
      width="max-w-[56rem]"
      bodyClassName="px-5 pt-2 pb-5"
      footer={
        <>
          <button type="button" className="btn btn-ghost" disabled={isDefault} onClick={() => setDraft({ ...DEFAULT_KEYMAP })}>
            <RotateCcw className="size-3.5" aria-hidden /> Restablecer
          </button>
          <span className="min-w-0 flex-1 truncate text-xs text-danger-ink" aria-live="polite">
            {hasConflicts ? "Resuelve los atajos repetidos antes de guardar." : ""}
          </span>
          <button type="button" className="btn" onClick={close}>
            Cancelar
          </button>
          <button type="button" className="btn btn-primary" disabled={!dirty || hasConflicts} onClick={save}>
            Guardar
          </button>
        </>
      }
    >
      <div className="grid grid-cols-2 gap-x-10">
        {groups.map((group) => (
          <section key={group} className="mt-2">
            <p className="section-label px-1 py-1.5">{group}</p>
            {actions
              .filter((a) => a.group === group)
              .map((a) => {
                const combo = draft[a.id]!;
                const isRecording = recording === a.id;
                const conflict = conflicts[a.id];
                return (
                  <div key={a.id} className="border-b border-line-soft px-1 py-1.5">
                    <div className="flex min-h-[30px] items-center gap-2 text-[13.5px]">
                      <span className="min-w-0 flex-1 truncate">{short(a.label)}</span>
                      <button
                        type="button"
                        data-keycapture={isRecording ? "" : undefined}
                        aria-label={`Cambiar el atajo de «${short(a.label)}» (ahora ${comboLabels(combo).join("+")})`}
                        aria-pressed={isRecording}
                        onClick={() => {
                          setRecording(isRecording ? null : a.id);
                          setHint(null);
                        }}
                        onKeyDown={isRecording ? (e) => onRecordKey(a.id, e) : undefined}
                        onBlur={() => isRecording && setRecording(null)}
                        className={`flex items-center gap-1 rounded-lg px-1.5 py-1 ${
                          isRecording
                            ? "bg-accent-soft ring-2 ring-accent"
                            : conflict
                              ? "bg-danger-soft ring-1 ring-danger-line"
                              : "hover:bg-surface-1"
                        }`}
                      >
                        {isRecording ? (
                          <span className="px-1 text-xs font-medium text-accent-strong">Pulsa la combinación…</span>
                        ) : (
                          comboLabels(combo).map((k, i) => (
                            <span key={i} className="kbd">
                              {k}
                            </span>
                          ))
                        )}
                      </button>
                    </div>
                    {isRecording && hint && <p className="pt-1 text-xs text-warn-ink">{hint}</p>}
                    {!isRecording && conflict && (
                      <p className="pt-1 text-xs text-danger-ink">
                        Ya lo usa «{conflict}»
                        {DEFAULT_KEYMAP[a.id] !== combo && (
                          <>
                            {" · "}
                            <button type="button" className="font-semibold underline" onClick={() => setDraft((d) => ({ ...d, [a.id]: DEFAULT_KEYMAP[a.id]! }))}>
                              volver al original
                            </button>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                );
              })}
          </section>
        ))}
        {LOCAL.map(({ group, items }) => (
          <section key={group} className="mt-2">
            <p className="section-label px-1 py-1.5">{group}</p>
            {items.map(([label, keys]) => (
              <div key={label} className="flex h-[42px] items-center gap-1.5 border-b border-line-soft px-1 text-[13.5px] text-ink-soft">
                <span className="min-w-0 flex-1 truncate">{label}</span>
                {keys.map((k) => (
                  <span key={k} className="kbd">
                    {k}
                  </span>
                ))}
              </div>
            ))}
          </section>
        ))}
      </div>
    </Modal>
  );
}
