// ESLint del frontend. Se ejecuta desde la raíz: `npm run lint`.
//
// Vive en su propio paquete porque typescript-eslint carga la API JS de
// TypeScript (≤ 6.0) y el proyecto usa TypeScript 7, que ya no la expone.
// Aquí TypeScript 6 solo se usa para parsear; el typecheck real es `tsc` (7).
import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "src-tauri/**", "tools/**", "node_modules/**", "coverage/**"] },
  {
    files: ["src/**/*.{ts,tsx}", "vite.config.ts"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser },
    },
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      // `_` marca a propósito lo que se descarta (desestructuración, parámetros).
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" },
      ],
    },
  },
);
