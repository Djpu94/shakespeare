/** Tema de lectura de la página del editor (tablero p15): Claro, Sepia o Noche. */
import { create } from "zustand";

export type ReadingTheme = "light" | "sepia" | "night";

export const READING_THEMES: readonly { value: ReadingTheme; label: string; paper: string; ink: string }[] = [
  { value: "light", label: "Claro", paper: "#FBF8F3", ink: "#2A251F" },
  { value: "sepia", label: "Sepia", paper: "#F1E6D0", ink: "#3B2E20" },
  { value: "night", label: "Noche", paper: "#1E1A16", ink: "#E9E0D2" },
];

const KEY = "skakespeare.readingTheme";

function read(): ReadingTheme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "sepia" || v === "night" ? v : "light";
  } catch {
    return "light";
  }
}

export const useReadingTheme = create<{ theme: ReadingTheme; setTheme(theme: ReadingTheme): void }>()((set) => ({
  theme: read(),
  setTheme: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      // Sin almacenamiento: dura hasta cerrar la app.
    }
    set({ theme });
  },
}));
