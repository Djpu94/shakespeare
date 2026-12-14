import type { DocumentSaved, NonTypedWords } from "../../types/backend";

/**
 * Palabras pegadas, cortadas o movidas en cada documento desde su último
 * guardado. Viajan con el guardado para que el backend no las cuente como
 * escritas: pegar una nota de referencia no es escribir 2.000 palabras.
 */
export class EditLedger {
  private readonly pending = new Map<string, NonTypedWords>();

  add(nodeId: string, part: Partial<NonTypedWords>): void {
    const current = this.pending.get(nodeId) ?? { pasted: 0, movedIn: 0, removed: 0 };
    const next = {
      pasted: current.pasted + (part.pasted ?? 0),
      movedIn: current.movedIn + (part.movedIn ?? 0),
      removed: current.removed + (part.removed ?? 0),
    };
    if (next.pasted + next.movedIn + next.removed > 0) this.pending.set(nodeId, next);
  }

  /** Lo pendiente del documento, que deja de estarlo (se envía con el guardado). */
  take(nodeId: string): NonTypedWords | undefined {
    const entry = this.pending.get(nodeId);
    this.pending.delete(nodeId);
    return entry;
  }

  /** Devuelve lo tomado si el guardado falló (se reintentará). */
  restore(nodeId: string, entry: NonTypedWords): void {
    this.add(nodeId, entry);
  }

  /** El texto volvió a ser el guardado (p. ej. pegar y deshacer): nada que descontar. */
  discard(nodeId: string): void {
    this.pending.delete(nodeId);
  }
}

export const editLedger = new EditLedger();

/**
 * Guardado que adjunta lo pendiente del registro. Si falla, lo devuelve al
 * registro para el reintento: así nunca se pierde ni se cuenta dos veces.
 */
export function trackedSave(
  save: (nodeId: string, body: string, nonTyped?: NonTypedWords) => Promise<DocumentSaved>,
  ledger: EditLedger,
): (nodeId: string, body: string) => Promise<DocumentSaved> {
  return async (nodeId, body) => {
    const nonTyped = ledger.take(nodeId);
    try {
      return await save(nodeId, body, nonTyped);
    } catch (error) {
      if (nonTyped) ledger.restore(nodeId, nonTyped);
      throw error;
    }
  };
}
