import { Modal } from "./Modal";
import { useShell } from "./shellStore";
import { MOD_KEY, useShortcutActions, type ShellAction } from "./shortcuts";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
const SHIFT = isMac ? "⇧" : "Mayús";

/** Atajos que atiende cada panel (no son acciones de la ventana). */
const LOCAL: { group: string; items: [string, string[]][] }[] = [
  {
    group: "Texto",
    items: [
      ["Negrita", [MOD_KEY, "B"]],
      ["Cursiva", [MOD_KEY, "I"]],
      ["Deshacer / rehacer", [MOD_KEY, "Z"]],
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
      ["Enviar a la papelera", ["Supr"]],
      ["Seleccionar varios", [SHIFT, "Clic"]],
    ],
  },
];

/** Hoja de atajos de teclado (tablero p14). */
export function ShortcutsDialog() {
  const close = useShell((s) => s.close);
  const actions = useShortcutActions().filter((a) => a.keys);
  const groups: ShellAction["group"][] = ["Vistas", "Escritura", "Proyecto"];

  return (
    <Modal
      title="Atajos de teclado"
      description={`En macOS, ${"⌘"} sustituye a Ctrl.`}
      onClose={close}
      width="max-w-[52rem]"
      bodyClassName="px-5 pt-2 pb-5"
      footer={
        <button type="button" className="btn btn-primary ml-auto" onClick={close}>
          Entendido
        </button>
      }
    >
      <div className="grid grid-cols-2 gap-x-10">
        {groups.map((group) => (
          <section key={group} className="mt-2">
            <p className="section-label px-1 py-1.5">{group}</p>
            {actions
              .filter((a) => a.group === group)
              .map((a) => (
                <Row key={a.id} label={a.label.replace(/^Ir a /, "")} keys={a.keys!} />
              ))}
          </section>
        ))}
        {LOCAL.map(({ group, items }) => (
          <section key={group} className="mt-2">
            <p className="section-label px-1 py-1.5">{group}</p>
            {items.map(([label, keys]) => (
              <Row key={label} label={label} keys={keys} />
            ))}
          </section>
        ))}
      </div>
    </Modal>
  );
}

function Row({ label, keys }: { label: string; keys: string[] }) {
  return (
    <div className="flex h-[42px] items-center gap-1.5 border-b border-line-soft px-1 text-[13.5px]">
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {keys.map((k) => (
        <span key={k} className="kbd">
          {k}
        </span>
      ))}
    </div>
  );
}
