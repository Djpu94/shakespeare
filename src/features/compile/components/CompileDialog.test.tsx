import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi, type Mocked } from "vitest";

import type { CompileConfig, CompilePreview } from "../../../types/backend";
import type { BinderApi } from "../../binder/binderApi";
import { BinderStoreContext, createBinderStore } from "../../binder/binderStore";
import { snapshot } from "../../binder/testing/fixtures";
import type { CompileApi } from "../compileApi";
import { sampleConfig } from "../testing/fixtures";
import { CompileDialog } from "./CompileDialog";

function previewFor(config: CompileConfig): CompilePreview {
  return {
    entries: [
      {
        nodeId: "cap1",
        title: "Capítulo uno",
        kind: "chapter",
        depth: 0,
        included: true,
        textIncluded: true,
        exclusion: null,
        layoutName: "Capítulo numerado",
        heading: "Capítulo 1: Capítulo uno",
        wordCount: 0,
      },
      {
        nodeId: "e2",
        title: "Huida",
        kind: "scene",
        depth: 1,
        included: false,
        textIncluded: false,
        exclusion: "excludedFromCompile",
        layoutName: null,
        heading: null,
        wordCount: 0,
      },
    ],
    sections: 1,
    wordCount: 12345,
    html: `<!DOCTYPE html><p>${config.document.title}</p>`,
    availableFormats: ["markdown", "html", "docx", "pdf"],
  };
}

function setup() {
  const order: string[] = [];
  const api: Mocked<CompileApi> = {
    defaults: vi.fn(async () => sampleConfig()),
    preview: vi.fn(async (config: CompileConfig) => previewFor(config)),
    run: vi.fn(async (config: CompileConfig, path: string) => {
      order.push(`run:${path}`);
      return { path, format: config.format, bytes: 2048, sections: 1, wordCount: 12345 };
    }),
    pickOutput: vi.fn(async (_format, name: string) => {
      order.push(`pick:${name}`);
      return `C:/Exportaciones/${name}`;
    }),
    flushPending: vi.fn(async () => void order.push("flush")),
  };
  const binder = createBinderStore({} as BinderApi);
  binder.getState().adoptSnapshot(snapshot());
  const onClose = vi.fn();
  render(
    <BinderStoreContext.Provider value={binder}>
      <CompileDialog projectId="p1" api={api} onClose={onClose} />
    </BinderStoreContext.Provider>,
  );
  return { api, order, onClose };
}

describe("CompileDialog", () => {
  beforeEach(() => localStorage.clear());

  it("carga la configuración, muestra la vista previa y la estructura", async () => {
    const { api, order } = setup();
    expect(await screen.findByTitle("Vista previa del documento")).toHaveAttribute("sandbox", "");
    expect(order[0]).toBe("flush");
    expect(api.preview).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/1 sección · 12\.345 palabras/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: "Estructura" }));
    const list = screen.getByRole("list", { name: "Estructura de la compilación" });
    expect(within(list).getByText(/«Capítulo 1: Capítulo uno»/)).toBeInTheDocument();
    expect(within(list).getByText("Desmarcado «Incluir en la compilación»")).toBeInTheDocument();
  });

  it("recalcula la vista previa al cambiar opciones y las recuerda", async () => {
    const { api } = setup();
    await screen.findByTitle("Vista previa del documento");

    await userEvent.click(screen.getByRole("radio", { name: "PDF" }));
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Qué compilar" }), "folder:cap1");
    await userEvent.click(screen.getByRole("button", { name: /Borrador/ }));

    await waitFor(() =>
      expect(api.preview).toHaveBeenLastCalledWith(
        expect.objectContaining({
          format: "pdf",
          scope: { type: "folder", nodeId: "cap1" },
          filter: expect.objectContaining({ statusIds: ["s1"] }),
        }),
      ),
    );
    const stored = JSON.parse(localStorage.getItem("skakespeare.compile.p1")!) as CompileConfig;
    expect(stored.format).toBe("pdf");
  });

  it("edita un Section Layout", async () => {
    const { api } = setup();
    await screen.findByTitle("Vista previa del documento");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Layout a editar" }), "scene");
    const text = screen.getByRole("textbox", { name: "Texto del separador" });
    await userEvent.clear(text);
    await userEvent.type(text, "~");
    await waitFor(() => {
      const last = api.preview.mock.lastCall![0];
      expect(last.layouts.find((l) => l.id === "scene")!.separator).toEqual({ type: "text", text: "~" });
    });
  });

  it("exporta: guarda lo pendiente, pide la ruta y escribe con el backend", async () => {
    const { api, order } = setup();
    await screen.findByTitle("Vista previa del documento");
    await userEvent.click(screen.getByRole("button", { name: /Exportar Word/ }));

    expect(await screen.findByText(/Guardado en C:\/Exportaciones\/La novela\.docx/)).toBeInTheDocument();
    expect(order.slice(-3)).toEqual(["flush", "pick:La novela.docx", "run:C:/Exportaciones/La novela.docx"]);
    expect(api.run).toHaveBeenCalledWith(expect.objectContaining({ format: "docx" }), "C:/Exportaciones/La novela.docx");
  });

  it("cancelar el diálogo de guardado no exporta; los errores se muestran", async () => {
    const { api } = setup();
    await screen.findByTitle("Vista previa del documento");
    api.pickOutput.mockResolvedValueOnce(null);
    await userEvent.click(screen.getByRole("button", { name: /Exportar/ }));
    await waitFor(() => expect(api.pickOutput).toHaveBeenCalled());
    expect(api.run).not.toHaveBeenCalled();

    api.run.mockRejectedValueOnce({ kind: "invalidOutputPath", message: "ruta de salida no válida: dentro del proyecto" });
    await userEvent.click(screen.getByRole("button", { name: /Exportar/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("dentro del proyecto");
  });

  it("se cierra con Escape", async () => {
    const { onClose } = setup();
    await screen.findByTitle("Vista previa del documento");
    await act(async () => {
      await userEvent.keyboard("{Escape}");
    });
    expect(onClose).toHaveBeenCalled();
  });
});
