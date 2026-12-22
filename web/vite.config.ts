import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The pipeline's Zod schemas are the single source of truth for the results file.
const sharedDir = fileURLToPath(new URL("../pipeline/src", import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@shared": sharedDir },
    // schema.ts lives outside web/: make its `import "zod"` use web's copy, so there is one zod only.
    dedupe: ["zod"],
  },
  server: { fs: { allow: [".", sharedDir] } },
  test: { environment: "jsdom" },
});
