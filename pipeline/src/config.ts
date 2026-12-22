import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "../..");

export type Config = {
  inputDir: string;
  outputFile: string;
  concurrency: number; // invoices processed at the same time
};

// Read on demand (not at import), after .env is loaded. The CLI argument wins over the env.
export function loadConfig(args: readonly string[], env: NodeJS.ProcessEnv = process.env): Config {
  return {
    inputDir: args[0] ?? env.INVOICES_DIR ?? join(REPO_ROOT, "invoices"),
    outputFile: env.OUTPUT_FILE ?? join(REPO_ROOT, "out", "results.json"),
    concurrency: positiveInteger(env.CONCURRENCY, 3),
  };
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
