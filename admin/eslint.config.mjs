// ESLint 9 flat config (replaces .eslintrc.json; Next.js 16 removed `next lint`).
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  ...nextVitals,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
  {
    rules: {
      "react/no-unescaped-entities": "off",
      "react-hooks/exhaustive-deps": "warn",
      // New React Compiler advice in eslint-plugin-react-hooks 7 (performance hints about existing
      // code, not bugs): shown as warnings so they can be cleaned up over time.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/immutability": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
      "react-hooks/purity": "warn",
      "react-hooks/static-components": "warn",
      "react-hooks/incompatible-library": "warn",
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/lib/mock-data/*", "../mock-data/*", "**/mock-data/**"],
              message: "Direct import of mock-data is forbidden. Access data strictly through @/lib/data.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["lib/data/**/*", "scripts/**/*"],
    rules: { "no-restricted-imports": "off" },
  },
]);
