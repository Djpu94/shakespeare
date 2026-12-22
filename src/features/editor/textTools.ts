/** Herramientas de revisión: palabras repetidas y ritmo de las frases. */

const STOPWORDS = new Set(
  (
    "ante antes aquel aquella aquellas aquellos aunque bajo cada casi como cual cuales cuando cuanto desde donde durante ella ellas ello ellos " +
    "entonces entre eran eras eres esas esos esta estaba estaban estado estan estar estas este esto estos estoy fueron habia habian haber " +
    "hacia hasta incluso luego mientras misma mismas mismo mismos mucha muchas mucho muchos nada nadie nunca otra otras otro otros para pero " +
    "poco porque pues quien quienes sera sido siempre sino sobre solo somos suya suyas suyo suyos tambien tampoco tanta tanto tenia tiene " +
    "tienen toda todas todavia todo todos tras unas unos usted ustedes vosotros nosotros"
  ).split(" "),
);

const fold = (word: string) => word.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export interface Repeat {
  word: string;
  /** Veces que reaparece a menos de `window` palabras de la anterior. */
  close: number;
  total: number;
}

/** Palabras con peso que se repiten cerca; de más a menos. */
export function repeatedWords(text: string, window = 60): Repeat[] {
  const seen = new Map<string, Repeat & { last: number }>();
  let at = 0;
  for (const word of text.match(/[\p{L}\p{M}]+/gu) ?? []) {
    at++;
    const key = fold(word);
    if (key.length < 4 || STOPWORDS.has(key)) continue;
    const entry = seen.get(key);
    if (!entry) {
      seen.set(key, { word: word.toLowerCase(), close: 0, total: 1, last: at });
      continue;
    }
    entry.total++;
    if (at - entry.last <= window) entry.close++;
    entry.last = at;
  }
  return [...seen.values()]
    .filter((r) => r.close > 0)
    .map(({ word, close, total }) => ({ word, close, total }))
    .sort((a, b) => b.close - a.close || b.total - a.total || a.word.localeCompare(b.word, "es"));
}

export interface Sentence {
  text: string;
  words: number;
}

export function sentences(text: string): Sentence[] {
  return text
    .split(/\n+|(?<=[.!?…]["»”’)]*)\s+(?=[^\p{Ll}])/u)
    .map((s) => s.trim())
    .map((s) => ({ text: s, words: s.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)?.length ?? 0 }))
    .filter((s) => s.words > 0);
}

export interface Rhythm {
  average: number;
  /** Desviación típica: baja = frases de largo parecido. */
  variation: number;
  /** Proporción de frases de hasta 8 palabras y de más de 25. */
  short: number;
  long: number;
}

export function rhythm(list: readonly Sentence[]): Rhythm | null {
  if (list.length === 0) return null;
  const n = list.length;
  const average = list.reduce((sum, s) => sum + s.words, 0) / n;
  return {
    average,
    variation: Math.sqrt(list.reduce((sum, s) => sum + (s.words - average) ** 2, 0) / n),
    short: list.filter((s) => s.words <= 8).length / n,
    long: list.filter((s) => s.words > 25).length / n,
  };
}
