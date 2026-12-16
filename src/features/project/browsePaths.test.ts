import { describe, expect, it } from "vitest";

import { baseName, fileTypeLabel, formatModified, parentOf, splitPath } from "./browsePaths";

describe("splitPath", () => {
  it("parte rutas de Windows desde la unidad", () => {
    expect(splitPath("C:\\Users\\ana\\Escritura")).toEqual([
      { label: "C:", path: "C:\\" },
      { label: "Users", path: "C:\\Users" },
      { label: "ana", path: "C:\\Users\\ana" },
      { label: "Escritura", path: "C:\\Users\\ana\\Escritura" },
    ]);
  });

  it("parte rutas POSIX desde la raíz", () => {
    expect(splitPath("/home/ana")).toEqual([
      { label: "/", path: "/" },
      { label: "home", path: "/home" },
      { label: "ana", path: "/home/ana" },
    ]);
  });

  it("la raíz de una unidad no tiene carpeta superior", () => {
    expect(parentOf("D:\\")).toBeNull();
    expect(parentOf("D:\\Libros")).toBe("D:\\");
    expect(parentOf("/")).toBeNull();
  });
});

describe("nombres y tipos", () => {
  it("quita la extensión del proyecto", () => {
    expect(baseName("C:\\Escritura\\El faro.skakespeare")).toBe("El faro");
    expect(baseName("/home/ana/notas")).toBe("notas");
  });

  it("describe el tipo de archivo", () => {
    expect(fileTypeLabel("Referencias.pdf")).toBe("Documento PDF");
    expect(fileTypeLabel("datos.xyz")).toBe("Archivo XYZ");
    expect(fileTypeLabel("LEEME")).toBe("Archivo");
  });

  it("formatea la fecha de modificación", () => {
    const now = new Date(2026, 11, 15, 18, 0).getTime();
    expect(formatModified(new Date(2026, 11, 15, 16, 12).toISOString(), now)).toBe("Hoy, 16:12");
    expect(formatModified(new Date(2026, 11, 14, 11, 15).toISOString(), now)).toBe("Ayer, 11:15");
    expect(formatModified(null, now)).toBe("—");
  });
});
