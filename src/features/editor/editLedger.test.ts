import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DocumentSaved } from "../../types/backend";
import { countWords } from "../../lib/words";
import { EditLedger, trackedSave } from "./editLedger";
import { editTrackingKey, wordsByDocument } from "./tiptap/editTracking";
import { createExtensions } from "./tiptap/extensions";

let editor: Editor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
});

const result = { nodeId: "e1" } as DocumentSaved;

describe("registro de ediciones", () => {
  it("acumula por documento, se entrega una vez y vuelve si el guardado falla", async () => {
    const ledger = new EditLedger();
    ledger.add("e1", { pasted: 40 });
    ledger.add("e1", { removed: 5 });
    ledger.add("e2", { pasted: 0 });

    const save = vi.fn().mockRejectedValueOnce(new Error("sin disco")).mockResolvedValue(result);
    const tracked = trackedSave(save, ledger);
    await expect(tracked("e1", "texto")).rejects.toThrow("sin disco");
    expect(save).toHaveBeenLastCalledWith("e1", "texto", { pasted: 40, movedIn: 0, removed: 5 });

    await tracked("e1", "texto");
    expect(save).toHaveBeenLastCalledWith("e1", "texto", { pasted: 40, movedIn: 0, removed: 5 });
    await tracked("e1", "texto 2");
    expect(save).toHaveBeenLastCalledWith("e1", "texto 2", undefined);
    // Un registro vacío no se guarda.
    expect(ledger.take("e2")).toBeUndefined();
  });

  it("cuenta palabras como el backend", () => {
    expect(countWords("Hola, mundo — ¿qué tal? 42 …")).toBe(5);
    expect(countWords("   ")).toBe(0);
  });

  it("pegar anota las palabras en el documento donde caen", () => {
    const ledger = new EditLedger();
    editor = new Editor({
      extensions: createExtensions({ tracking: { ledger, nodeId: "e1" } }),
      content: "Uno dos.",
    });
    const e = editor;
    const source = new Editor({ extensions: createExtensions(), content: "Tres cuatro cinco." });
    const slice = source.state.doc.slice(0, source.state.doc.content.size);
    source.destroy();
    // Como ProseMirror al pegar: todos los `transformPasted`, en cadena.
    let pasted = slice;
    e.view.someProp("transformPasted", (f) => {
      pasted = f(pasted, e.view, false);
    });
    expect(ledger.take("e1")).toEqual({ pasted: 3, movedIn: 0, removed: 0 });
  });

  it("cortar en Scrivenings anota lo que sale de cada segmento", () => {
    const ledger = new EditLedger();
    editor = new Editor({
      extensions: createExtensions({
        scrivenings: {
          documents: [
            { nodeId: "e1", body: "La luz giraba." },
            { nodeId: "e2", body: "Huida por el puerto." },
          ],
        },
        tracking: { ledger, nodeId: null },
      }),
    });
    const e = editor;
    let from = -1;
    let to = -1;
    e.state.doc.descendants((node, pos) => {
      if (node.isText && node.text!.startsWith("La luz")) from = pos + 3; // «luz giraba.»
      if (node.isText && node.text!.startsWith("Huida")) to = pos + 5; // «Huida»
    });
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, from, to)));
    expect([...wordsByDocument(e.state.doc, from, to, null)]).toEqual([
      ["e1", 2],
      ["e2", 1],
    ]);
    const cut = editTrackingKey.get(e.state)!.props.handleDOMEvents!.cut!;
    cut.call(editTrackingKey.get(e.state)!, e.view, new Event("cut") as ClipboardEvent);
    expect(ledger.take("e1")).toEqual({ pasted: 0, movedIn: 0, removed: 2 });
    expect(ledger.take("e2")).toEqual({ pasted: 0, movedIn: 0, removed: 1 });
  });
});
