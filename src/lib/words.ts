/**
 * Palabras de un texto, con la misma regla que el backend (`count_words`):
 * fragmentos separados por espacios con al menos una letra o un número.
 */
export function countWords(text: string): number {
  let count = 0;
  for (const token of text.split(/\s+/)) if (/[\p{L}\p{N}]/u.test(token)) count++;
  return count;
}
