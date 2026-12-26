import { BookOpen, FolderOpen } from "lucide-react";
import { useState, type ReactNode } from "react";

import { toAppError } from "../../../lib/tauri/call";
import type { BookSheet, BookSheets } from "../../../types/backend";
import { IconGlyph } from "../../binder/iconSet";
import { useProjectStore } from "../../project/projectStore";
import { samePath, shortPath } from "../../project/recentProjects";
import { Modal } from "../../shell/Modal";
import { useShell } from "../../shell/shellStore";
import { sheetTypeInfo, typeIcon, type SheetTypeKey } from "../sheetTypes";
import { useStory, useStoryStoreApi } from "../storyStore";

/** Ventana para traer fichas de otro libro de la saga. */
export function CopySheetsDialog() {
  const open = useStory((s) => s.sheetDialog?.kind === "copy");
  return open ? <CopySheets /> : null;
}

const keyOf = (sheet: BookSheet) => `${sheet.sheetType.type}.${sheet.sheetType.value}` as SheetTypeKey;
const count = (n: number) => `${n} ${n === 1 ? "ficha" : "fichas"}`;

function CopySheets() {
  const story = useStoryStoreApi();
  const [book, setBook] = useState<BookSheets | null>(null);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [withTemplates, setWithTemplates] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  const close = () => story.getState().openSheetDialog(null);
  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setFailure(null);
    try {
      await task();
    } catch (error) {
      setFailure(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };
  const read = (path: string) =>
    run(async () => {
      setBook(await story.getState().listBookSheets(path));
      setChosen(new Set());
      setWithTemplates(false);
    });
  const browse = async () => {
    try {
      const path = await story.getState().pickBook();
      if (path) await read(path);
    } catch (error) {
      setFailure(toAppError(error).message);
    }
  };

  const picked = book?.sheets.filter((s) => chosen.has(s.nodeId)) ?? [];
  const retyped = [...new Set(picked.filter((s) => s.customFields).map((s) => sheetTypeInfo(keyOf(s)).label))];

  const copy = () =>
    run(async () => {
      if (!book) return;
      const ids = picked.map((s) => s.nodeId);
      const copied = await story.getState().copyBookSheets(book.path, ids, withTemplates && retyped.length > 0);
      if (!copied) {
        setFailure(story.getState().error?.message ?? "No se pudieron copiar.");
        return;
      }
      const [first] = copied.createdIds;
      // Van en el orden del otro libro, igual que `picked`.
      if (first && picked[0]) {
        const { setSection, selectCharacter, selectWorld } = story.getState();
        const isCharacter = picked[0].sheetType.type === "character";
        setSection(isCharacter ? "characters" : "world");
        (isCharacter ? selectCharacter : selectWorld)(first);
      }
      const { missingImages } = copied;
      useShell.getState().notify({
        tone: "info",
        title: `${count(copied.createdIds.length)} de «${book.title}» en este libro`,
        body:
          missingImages > 0
            ? `${missingImages === 1 ? "Una imagen no estaba" : `${missingImages} imágenes no estaban`} en el otro libro.`
            : "Son copias: cambiarlas aquí no cambia el otro libro.",
      });
      close();
    });

  return (
    <Modal
      title="Copiar de otro libro"
      description={
        book
          ? `Fichas de «${book.title}». Se copian con sus notas, imágenes y relaciones; las escenas y tramas no.`
          : "Elige el libro de la saga del que quieres traer personajes o lugares. No se modifica."
      }
      onClose={close}
      footer={
        book && (
          <>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => setBook(null)}>
              Otro libro
            </button>
            <span className="flex-1" />
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || picked.length === 0}
              onClick={() => void copy()}
            >
              {busy ? "Copiando…" : picked.length === 0 ? "Copiar" : `Copiar ${count(picked.length)}`}
            </button>
          </>
        )
      }
    >
      {failure && (
        <p role="alert" className="mb-3 rounded-lg border border-danger-line bg-danger-tint px-2.5 py-2 text-xs text-danger-ink">
          {failure}
        </p>
      )}
      {book ? (
        <SheetChoice book={book} chosen={chosen} onChange={setChosen}>
          {retyped.length > 0 && (
            <label className="mt-3 flex items-start gap-2 rounded-lg bg-surface-1 px-3 py-2 text-[13px]">
              <input
                type="checkbox"
                checked={withTemplates}
                onChange={(e) => setWithTemplates(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                Usar aquí también los campos de {retyped.join(", ")}
                <span className="block text-xs text-ink-muted">
                  Ese libro los cambió. Sustituyen a los de este libro; lo ya escrito no se borra.
                </span>
              </span>
            </label>
          )}
        </SheetChoice>
      ) : (
        <BookChoice busy={busy} onPick={(path) => void read(path)} onBrowse={() => void browse()} />
      )}
    </Modal>
  );
}

function BookChoice({ busy, onPick, onBrowse }: { busy: boolean; onPick(path: string): void; onBrowse(): void }) {
  const recents = useProjectStore((s) => s.recents);
  const current = useProjectStore((s) => s.project?.path);
  const books = recents.filter((r) => !r.missing && !(current && samePath(r.path, current)));
  return (
    <div className="space-y-3">
      {books.length > 0 && (
        <ul aria-label="Libros recientes" className="max-h-72 space-y-1 overflow-y-auto">
          {books.map((b) => (
            <li key={b.path}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPick(b.path)}
                className="flex w-full items-center gap-3 rounded-lg border border-line px-3 py-2 text-left hover:bg-surface-1"
              >
                <BookOpen aria-hidden className="size-4 shrink-0 text-accent" />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium">{b.title}</span>
                  <span className="block truncate text-xs text-ink-muted">{shortPath(b.path)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn" disabled={busy} onClick={onBrowse}>
        <FolderOpen aria-hidden className="size-4" /> Buscar en el ordenador…
      </button>
    </div>
  );
}

function SheetChoice({
  book,
  chosen,
  onChange,
  children,
}: {
  book: BookSheets;
  chosen: ReadonlySet<string>;
  onChange(next: ReadonlySet<string>): void;
  children: ReactNode;
}) {
  const icons = useStory((s) => s.story?.typeIcons);
  const absent = book.sheets.filter((s) => !s.alreadyHere).map((s) => s.nodeId);
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    onChange(next);
  };
  if (book.sheets.length === 0) {
    return <p className="text-[13px] text-ink-muted">Ese libro no tiene fichas de personajes ni de mundo.</p>;
  }
  return (
    <>
      {absent.length > 0 && (
        <button type="button" className="btn btn-sm mb-2" onClick={() => onChange(new Set([...chosen, ...absent]))}>
          Marcar las que faltan
        </button>
      )}
      <div className="max-h-80 space-y-3 overflow-y-auto">
        {(["character", "world"] as const).map((group) => {
          const sheets = book.sheets.filter((s) => s.sheetType.type === group);
          if (sheets.length === 0) return null;
          const title = group === "character" ? "Personajes" : "Mundo";
          return (
            <section key={group} aria-label={title}>
              <h3 className="section-label mb-1">{title}</h3>
              {sheets.map((s) => (
                <label key={s.nodeId} className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-surface-1">
                  <input
                    type="checkbox"
                    checked={chosen.has(s.nodeId)}
                    onChange={() => toggle(s.nodeId)}
                    className="mt-1"
                  />
                  <span className="mt-0.5">
                    <IconGlyph icon={typeIcon(keyOf(s), icons)} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13.5px] [overflow-wrap:anywhere]">{s.title}</span>
                    {s.synopsis && <span className="line-clamp-1 text-xs text-ink-muted">{s.synopsis}</span>}
                    {s.alreadyHere && (
                      <span className="block text-xs text-warn-ink">Ya hay una ficha con este nombre: habría dos.</span>
                    )}
                  </span>
                </label>
              ))}
            </section>
          );
        })}
      </div>
      {children}
    </>
  );
}
