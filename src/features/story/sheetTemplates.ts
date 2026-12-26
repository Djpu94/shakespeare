// Plantillas de las fichas: qué campos enseña cada rol o categoría. Las de aquí
// son las de serie; el autor puede cambiarlas (`SheetTemplates`).
//
// Son datos, no componentes: la ficha guarda valores por id de campo y aquí se
// decide cuáles se ven. Un valor sin sitio en la plantilla actual nunca se
// borra: se aparta (ver `layoutFields`).

import type {
  CharacterRole,
  FieldDef,
  FieldKind,
  FieldValue,
  SheetFields,
  SheetTemplate,
  SheetTemplates,
  SheetType,
  WorldCategory,
} from "../../types/backend";

export type { FieldDef, SheetTemplate };

/** Más campos de entrada convierten la ficha en un formulario que rellenar. */
export const MAX_ALWAYS_VISIBLE = 5;
/** A partir de aquí se sugiere llevar el texto al documento. */
export const SOFT_FIELD_CHARS = 280;
export const SCALE_AXES = ["Cuerpo", "Mente", "Voluntad", "Encanto"] as const;

const text = (id: string, label: string, hint?: string): FieldDef => ({ id, label, kind: "text", hint });
const list = (id: string, label: string, hint?: string): FieldDef => ({ id, label, kind: "list", hint });
const ref = (id: string, label: string, to: FieldDef["to"]): FieldDef => ({ id, label, kind: "ref", to });

const FIELD_LIST: readonly FieldDef[] = [
  // Personajes
  text("goal", "Meta", "Qué quiere conseguir, en concreto"),
  text("need", "Necesidad", "Lo que le hace falta aunque no lo sepa"),
  text("wound", "Herida o mentira", "Lo que le pasó, o lo que cree por ello"),
  text("arc", "Arco", "De qué a qué cambia"),
  text("voice", "Voz", "Cómo habla: ritmo, muletillas, lo que evita decir"),
  text("motivation", "Motivación", "Qué le mueve en el fondo"),
  text("conflict", "Conflicto", "Qué se lo impide"),
  list("limits", "Límites", "Lo que nunca haría, uno por línea"),
  { id: "stats", label: "Atributos", kind: "scale" },
  text("contradiction", "Contradicción", "Dos cosas ciertas que no encajan"),
  text("secret", "Secreto", "Qué oculta y a quién"),
  list("hooks", "Ganchos de escena", "Situaciones que piden una escena, una por línea"),
  text("reason", "Por qué cree tener razón", "Su versión, contada por él o ella"),
  text("edge", "Ventaja", "Qué tiene que el protagonista no"),
  text("line", "Qué línea cruza", "El momento en que ya no hay vuelta"),
  text("weakness", "Debilidad", "Por dónde se le puede vencer"),
  ref("mirror", "Espejo de", "characters"),
  text("function", "Función en la trama", "Qué dejaría de funcionar sin este personaje"),
  text("loyalty", "Lealtad", "De parte de quién está, y hasta cuándo"),
  text("trait", "Rasgo que se recuerda", "Un detalle que el lector reconozca al volver"),
  text("contribution", "Qué aporta a la escena"),
  text("look", "Aspecto", "Lo que se ve primero"),
  text("nature", "Qué es", "Animal, voz, dios, narrador…"),
  // Mundo
  text("description", "Descripción"),
  text("senses", "Lo que se percibe al llegar", "Olor, luz, ruido"),
  text("happens", "Qué ocurre aquí"),
  ref("within", "Dentro de", "world"),
  ref("ruler", "Quién manda", "any"),
  text("dangers", "Peligros"),
  text("change", "Cómo cambia", "Qué es distinto al final de la historia"),
  text("values", "Qué valoran"),
  text("punishes", "Qué castigan"),
  text("custom", "Costumbre visible en escena"),
  text("speech", "Habla y nombres"),
  text("beliefs", "Creencias"),
  text("innerConflict", "Conflicto interno"),
  text("claims", "Qué dice querer"),
  text("wants", "Qué quiere de verdad"),
  ref("leader", "Quién la dirige", "characters"),
  text("means", "Medios", "Dinero, gente, armas, favores"),
  text("ranks", "Rangos"),
  text("enemies", "Enemigos"),
  text("allows", "Qué permite"),
  text("cost", "Qué cuesta"),
  text("cannot", "Qué no puede hacer"),
  text("users", "Quién la usa"),
  text("failures", "Fallos"),
  text("origin", "Origen"),
  text("when", "Cuándo"),
  text("event", "Qué pasó"),
  text("version", "Qué se cree que pasó"),
  text("aftermath", "Consecuencias hoy"),
  text("witnesses", "Testigos"),
  text("whatItIs", "Qué es"),
  ref("owner", "Quién lo tiene", "any"),
  text("matters", "Por qué importa"),
  text("journey", "Recorrido por la trama"),
  text("objectLimits", "Límites", "Qué no puede hacer"),
  // Formato 1: solo quedan aquí si el nodo ya tenía otra sinopsis u otro texto.
  text("summary", "Frase anterior"),
  text("notes", "Notas anteriores"),
];

const FIELDS: ReadonlyMap<string, FieldDef> = new Map(FIELD_LIST.map((def) => [def.id, def]));

export const CHARACTER_TEMPLATES: Record<CharacterRole, SheetTemplate> = {
  protagonist: {
    always: ["goal", "need", "wound", "arc", "voice"],
    suggested: ["motivation", "conflict", "limits", "stats", "contradiction", "secret", "hooks", "look"],
  },
  antagonist: {
    always: ["goal", "reason", "edge", "line", "voice"],
    suggested: ["motivation", "conflict", "arc", "weakness", "mirror", "limits", "stats", "secret", "hooks", "look"],
  },
  secondary: {
    always: ["function", "goal", "voice"],
    suggested: ["motivation", "conflict", "arc", "loyalty", "secret", "limits", "stats", "hooks", "look"],
  },
  minor: {
    always: ["trait", "contribution"],
    suggested: ["voice", "look", "goal", "motivation", "conflict", "arc"],
  },
  other: {
    always: ["nature", "function"],
    suggested: ["goal", "motivation", "conflict", "arc", "voice", "look", "limits", "secret", "stats", "hooks"],
  },
};

export const WORLD_TEMPLATES: Record<WorldCategory, SheetTemplate> = {
  place: { always: ["senses", "happens", "within"], suggested: ["description", "ruler", "dangers", "change"] },
  culture: {
    always: ["values", "punishes", "custom"],
    suggested: ["description", "speech", "beliefs", "innerConflict"],
  },
  organization: { always: ["claims", "wants", "leader"], suggested: ["description", "means", "ranks", "enemies"] },
  system: { always: ["allows", "cost", "cannot"], suggested: ["description", "users", "failures", "origin"] },
  history: { always: ["when", "event", "version"], suggested: ["description", "aftermath", "witnesses"] },
  object: {
    always: ["whatItIs", "owner", "matters"],
    suggested: ["description", "look", "journey", "objectLimits"],
  },
  other: { always: ["description"], suggested: ["origin", "change", "matters", "ruler", "within"] },
};

function kindOf(value: FieldValue): FieldKind {
  if (typeof value === "string") return "text";
  if (Array.isArray(value)) return "list";
  return "nodeId" in value && typeof value.nodeId === "string" ? "ref" : "scale";
}

export const isCustomField = (id: string): boolean => id.startsWith("custom-");

export const builtInTemplate = (type: SheetType): SheetTemplate =>
  type.type === "character" ? CHARACTER_TEMPLATES[type.value] : WORLD_TEMPLATES[type.value];

/** Plantilla de un tipo: la del autor o la de serie. */
export function templateOf(type: SheetType, custom: SheetTemplates | undefined): SheetTemplate {
  const own = type.type === "character" ? custom?.characters[type.value] : custom?.world[type.value];
  return own ?? builtInTemplate(type);
}

/** Campos de serie que usa algún rol, o alguna categoría. */
export function builtInFieldIds(type: SheetType): string[] {
  const templates: SheetTemplate[] = Object.values(type.type === "character" ? CHARACTER_TEMPLATES : WORLD_TEMPLATES);
  return [...new Set(templates.flatMap((t) => [...t.always, ...t.suggested]))];
}

/** Definición del campo (`custom`: las del autor); manda la forma del valor guardado, si la hay. */
export function fieldDef(id: string, value?: FieldValue, custom: readonly FieldDef[] = []): FieldDef {
  const def = custom.find((f) => f.id === id) ?? FIELDS.get(id) ?? { id, label: id, kind: "text" as const };
  if (value === undefined || value === "") return def;
  const kind = kindOf(value);
  // Una opción y una fecha también se guardan como texto.
  return kind === "text" && (def.kind === "option" || def.kind === "date") ? def : { ...def, kind };
}

/** Reparte los campos de una ficha. `touched`: añadidos o editados ahora, aunque estén vacíos. */
export function layoutFields(
  template: SheetTemplate,
  fields: SheetFields,
  touched: ReadonlySet<string>,
  custom?: readonly FieldDef[],
) {
  const shown = (id: string) => touched.has(id) || (fields[id] !== undefined && fields[id] !== "");
  const define = (id: string) => fieldDef(id, fields[id], custom);
  const known = new Set([...template.always, ...template.suggested]);
  const present = new Set([...Object.keys(fields), ...touched]);
  return {
    visible: [...template.always, ...template.suggested.filter(shown)].map(define),
    addable: template.suggested.filter((id) => !shown(id)).map(define),
    stashed: [...present].filter((id) => !known.has(id) && shown(id)).map(define),
  };
}

/** Copia con el campo cambiado; `null` lo quita. */
export function withField(fields: SheetFields, id: string, value: FieldValue | null): SheetFields {
  const { [id]: _previous, ...rest } = fields;
  return value === null ? rest : { ...rest, [id]: value };
}
