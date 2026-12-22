import type { Editor } from "@tiptap/react";
import { useState } from "react";
import { createPortal } from "react-dom";

import { Modal } from "../../shell/Modal";
import { repeatedWords, rhythm, sentences } from "../textTools";
import { finalText } from "../tiptap/trackChanges";

export type TextTool = "repeats" | "rhythm";

/** Resultados que se muestran de una vez. */
const LIMIT = 40;
/** Barras del gráfico: con más dejan de distinguirse. */
const BARS = 150;

const decimal = (n: number) => n.toLocaleString("es", { maximumFractionDigits: 1 });
const percent = (n: number) => `${Math.round(n * 100)} %`;

/** «Buscar duplicados» y «Analizador de ritmo» sobre el texto abierto. */
export function TextToolDialog({
  editor,
  tool,
  onFind,
  onClose,
}: {
  editor: Editor;
  tool: TextTool;
  /** Cierra y busca ese texto en el documento. */
  onFind(query: string): void;
  onClose(): void;
}) {
  // Una foto del texto al abrir: el diálogo es modal.
  const [text] = useState(() => finalText(editor.state.doc));
  // Fuera de la cinta: su contenedor recortaría la ventana.
  return createPortal(
    tool === "repeats" ? (
      <Modal
        title="Palabras repetidas"
        description="Palabras que reaparecen a menos de 60 palabras de la anterior. Elige una para verla en el texto."
        onClose={onClose}
      >
        <Repeats text={text} onFind={onFind} />
      </Modal>
    ) : (
      <Modal title="Ritmo de las frases" description="Palabras de cada frase, en orden de lectura." onClose={onClose} width="max-w-2xl">
        <RhythmReport text={text} onFind={onFind} />
      </Modal>
    ),
    document.body,
  );
}

function Repeats({ text, onFind }: { text: string; onFind(query: string): void }) {
  const [list] = useState(() => repeatedWords(text));
  if (list.length === 0) return <p className="text-sm text-ink-muted">No hay palabras repetidas cerca unas de otras.</p>;
  return (
    <>
      <ul className="flex flex-col">
        {list.slice(0, LIMIT).map((r) => (
          <li key={r.word}>
            <button
              type="button"
              onClick={() => onFind(r.word)}
              className="flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-surface-1"
            >
              <span className="font-serif text-base text-ink">{r.word}</span>
              <span className="text-xs text-ink-muted tabular-nums">
                {r.close} {r.close === 1 ? "cercana" : "cercanas"} · {r.total} en total
              </span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > LIMIT && <p className="pt-2 text-xs text-ink-muted">Se muestran las {LIMIT} más repetidas de {list.length}.</p>}
    </>
  );
}

function RhythmReport({ text, onFind }: { text: string; onFind(query: string): void }) {
  const [list] = useState(() => sentences(text));
  const summary = rhythm(list);
  if (!summary) return <p className="text-sm text-ink-muted">Escribe algo para analizar su ritmo.</p>;
  const shown = list.slice(0, BARS);
  const max = Math.max(...shown.map((s) => s.words));
  const longest = [...list].sort((a, b) => b.words - a.words).slice(0, 3);
  const facts = [
    ["Frases", String(list.length)],
    ["Media", `${decimal(summary.average)} palabras`],
    ["Variación", `± ${decimal(summary.variation)}`],
    ["Cortas (hasta 8)", percent(summary.short)],
    ["Largas (más de 25)", percent(summary.long)],
  ] as const;
  return (
    <div className="flex flex-col gap-4">
      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt className="text-xs text-ink-muted">{name}</dt>
            <dd className="text-sm font-semibold text-ink tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div>
        <div role="img" aria-label={`Largo de las frases, de 1 a ${max} palabras`} className="flex h-32 items-end gap-0.5 border-b border-line-strong">
          {shown.map((s, i) => (
            <span
              key={i}
              title={`${s.words} palabras: ${s.text}`}
              className="max-w-5 min-w-px flex-1 rounded-t-sm bg-accent hover:bg-warn"
              style={{ height: `${(s.words / max) * 100}%` }}
            />
          ))}
        </div>
        <p className="pt-1.5 text-xs text-ink-muted">
          La barra más alta son {max} palabras.{list.length > BARS && ` Se dibujan las ${BARS} primeras frases.`}
        </p>
      </div>
      <div>
        <h3 className="pb-1 text-xs font-semibold text-ink-soft">Frases más largas</h3>
        <ul className="flex flex-col">
          {longest.map((s, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => onFind(s.text.slice(0, 60))}
                className="flex w-full cursor-pointer items-baseline gap-3 rounded-md px-2 py-1.5 text-left hover:bg-surface-1"
              >
                <span className="min-w-0 flex-1 truncate font-serif text-[15px] text-ink">{s.text}</span>
                <span className="text-xs text-ink-muted tabular-nums">{s.words} palabras</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
