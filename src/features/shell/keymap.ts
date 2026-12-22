/**
 * Atajos personalizables de la ventana del proyecto.
 *
 * Una combinación se guarda como texto normalizado: modificadores en orden
 * fijo y la tecla física (`Mod+Shift+F`, `Mod+Alt+S`, `Mod+1`, `Mod+\`).
 * `Mod` es Ctrl en Windows/Linux y ⌘ en macOS. Los cambios se guardan en
 * `localStorage` (por equipo), igual que los proyectos recientes.
 */
import { create } from "zustand";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** Combinaciones de fábrica por acción (ver `useShortcutActions`). */
export const DEFAULT_KEYMAP: Readonly<Record<string, string>> = {
  "view-editor": "Mod+1",
  "view-corkboard": "Mod+2",
  "view-outliner": "Mod+3",
  "view-plotgrid": "Mod+4",
  "view-escaleta": "Mod+5",
  "view-characters": "Mod+6",
  "view-world": "Mod+7",
  "view-snowflake": "Mod+8",
  focus: "Mod+Shift+F",
  snapshot: "Mod+Alt+S",
  split: "Mod+\\",
  inspector: "Mod+I",
  palette: "Mod+K",
  compile: "Mod+Shift+E",
  goals: "Mod+Shift+G",
  binder: "Mod+Alt+B",
  newdoc: "Mod+Alt+N",
  shortcuts: "Mod+/",
};

/** Combinaciones que pertenecen al texto o al sistema y no se pueden asignar. */
export const RESERVED: Readonly<Record<string, string>> = {
  "Mod+B": "Negrita",
  "Mod+U": "Subrayado",
  "Mod+Z": "Deshacer",
  "Mod+Y": "Rehacer",
  "Mod+Shift+Z": "Rehacer",
  "Mod+C": "Copiar",
  "Mod+V": "Pegar",
  "Mod+X": "Cortar",
  "Mod+A": "Seleccionar todo",
  "Mod+S": "Guardar ahora",
  "Mod+Shift+S": "Tachado",
  "Mod+Shift+B": "Cita",
  "Mod+N": "Nuevo elemento del binder",
  "Mod+D": "Duplicar en el binder",
  "Mod+E": "Código",
  "Mod+F": "Buscar en el documento",
  "Mod+H": "Reemplazar",
  "Mod+W": "Cerrar la ventana",
  "Mod+Q": "Salir",
};

const KEY_NAMES: Record<string, string> = {
  Backslash: "\\",
  IntlBackslash: "\\",
  Slash: "/",
  Period: ".",
  Comma: ",",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
  Space: "Space",
  Enter: "Enter",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

/** Tecla física de un evento («F», «1», «\»…), o `null` si es un modificador. */
function keyOf(event: Pick<KeyboardEvent, "code" | "key">): string | null {
  const { code } = event;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return code.slice(6);
  if (/^F\d{1,2}$/.test(code)) return code;
  if (code in KEY_NAMES) return KEY_NAMES[code]!;
  if (["Control", "Meta", "Shift", "Alt", "AltGraph", "OS"].includes(event.key)) return null;
  return null;
}

type KeyEventLike = Pick<KeyboardEvent, "code" | "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** Combinación normalizada de un evento de teclado. */
export function comboFromEvent(event: KeyEventLike): string | null {
  const key = keyOf(event);
  if (!key) return null;
  const parts: string[] = [];
  if (event.ctrlKey || event.metaKey) parts.push("Mod");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(key);
  return parts.join("+");
}

/** ¿Se puede usar como atajo global? Pide Ctrl/⌘ (o una tecla F) para no robar letras al texto. */
export function isAssignable(combo: string): boolean {
  const parts = combo.split("+");
  const key = parts.at(-1)!;
  return parts.includes("Mod") || /^F\d{1,2}$/.test(key);
}

/** Teclas para mostrar: `Mod+Shift+F` → [Ctrl, Mayús, F]. */
export function comboLabels(combo: string): string[] {
  return combo.split("+").map((p) => {
    if (p === "Mod") return isMac ? "⌘" : "Ctrl";
    if (p === "Shift") return isMac ? "⇧" : "Mayús";
    if (p === "Alt") return isMac ? "⌥" : "Alt";
    return p;
  });
}

const KEY = "skakespeare.keymap";

function readOverrides(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object") return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        ([id, combo]) => id in DEFAULT_KEYMAP && typeof combo === "string" && isAssignable(combo),
      ),
    ) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeOverrides(overrides: Record<string, string>) {
  try {
    localStorage.setItem(KEY, JSON.stringify(overrides));
  } catch {
    // Sin almacenamiento: los cambios duran hasta cerrar la app.
  }
}

/** Mapa efectivo: fábrica + cambios del usuario. */
export function resolveKeymap(overrides: Record<string, string>): Record<string, string> {
  return { ...DEFAULT_KEYMAP, ...overrides };
}

/**
 * Conflictos de un mapa: para cada acción cuya combinación ya usa otra acción
 * o el texto, el nombre de lo que la usa. `labelOf` traduce un id de acción.
 */
export function findConflicts(map: Record<string, string>, labelOf: (id: string) => string): Record<string, string> {
  const out: Record<string, string> = {};
  const owners = new Map<string, string>();
  for (const [id, combo] of Object.entries(map)) {
    const reserved = RESERVED[combo];
    if (reserved) {
      out[id] = reserved;
      continue;
    }
    const other = owners.get(combo);
    if (other) {
      out[id] = labelOf(other);
      out[other] ??= labelOf(id);
    } else owners.set(combo, id);
  }
  return out;
}

interface KeymapState {
  overrides: Record<string, string>;
  /** Sustituye todos los cambios (el diálogo guarda de una vez). */
  save(map: Record<string, string>): void;
  reset(): void;
}

export const useKeymap = create<KeymapState>()((set) => ({
  overrides: readOverrides(),
  save: (map) => {
    const overrides = Object.fromEntries(Object.entries(map).filter(([id, combo]) => DEFAULT_KEYMAP[id] !== combo));
    writeOverrides(overrides);
    set({ overrides });
  },
  reset: () => {
    writeOverrides({});
    set({ overrides: {} });
  },
}));

/** Combinación vigente de una acción. */
export function comboOf(id: string): string | undefined {
  return useKeymap.getState().overrides[id] ?? DEFAULT_KEYMAP[id];
}

/** ¿El evento dispara la acción `id` según el mapa vigente? */
export function matchesAction(event: KeyEventLike, id: string): boolean {
  const combo = comboOf(id);
  return combo !== undefined && comboFromEvent(event) === combo;
}
