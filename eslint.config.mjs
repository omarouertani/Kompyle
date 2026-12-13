import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Icônes : toujours via @/components/icons (animées quand lucide-animated
  // les fournit, lucide-react sinon). Exceptions : l'adaptateur lui-même et le
  // rendu des icônes imprimées dans le CV (statiques, comme dans le PDF).
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/components/icons/**", "src/components/cv/canvas/FreeElementContent.tsx"],
    rules: {
      "no-restricted-imports": ["error", {
        paths: [{ name: "lucide-react", message: "Importez les icônes depuis \"@/components/icons\"." }],
      }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Local databases, archived workspaces and tooling examples are not app sources.
    ".kompyle-data/**",
    ".claude/skills/**",
    ".agents/skills/**",
    "graphify-out/**",
    "public/ocr/**",
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Standalone Node tooling (CommonJS scripts) for screenshots and the demo video.
    "demo-video/**",
    // Electron shell (CommonJS, own package.json) and its build output.
    "desktop/**",
  ]),
]);

export default eslintConfig;
