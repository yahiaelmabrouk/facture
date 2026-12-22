// CLI entry point: npm run pipeline -- [invoicesDir]
// PDFs -> OCR -> LLM extraction -> checks -> out/results.json
import { existsSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, REPO_ROOT } from "./config";
import { extractInvoice } from "./extract";
import { createMistralClient, ocrPdf } from "./ocr";
import { findPdfs, runPipeline } from "./pipeline";
import type { FileResult } from "./schema";

async function main(): Promise<number> {
  const envFile = join(REPO_ROOT, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile); // doesn't override variables already set

  const config = loadConfig(process.argv.slice(2));
  const files = await findPdfs(config.inputDir);
  const client = createMistralClient(); // one client for both steps; fails here if the key is missing
  console.log(`Processing ${files.length} invoice(s) from ${config.inputDir}, ${config.concurrency} at a time`);

  const { output, abortReason } = await runPipeline(
    files,
    {
      ocr: (filePath) => ocrPdf(filePath, { client }),
      extract: (ocr) => extractInvoice(ocr, { client }),
      concurrency: config.concurrency,
    },
    config.outputFile,
  );

  printTable(output.results);
  const { total, ok, failed, withFailedChecks } = output.summary;
  console.log(`${total} invoice(s): ${ok} ok (${withFailedChecks} with failed checks), ${failed} failed.`);
  console.log(`Results written to ${config.outputFile}`);

  if (abortReason !== null) {
    console.error(`Run stopped early: ${abortReason}`);
    return 1;
  }
  return 0; // the run completed, even if some invoices failed
}

function printTable(results: FileResult[]): void {
  console.table(
    results.map((r) => ({
      file: r.file,
      status: r.status,
      "failed checks": r.checks.filter((check) => !check.passed).map((check) => check.name).join(", "),
      error: r.status === "failed" ? shorten(`${r.error.stage}/${r.error.reason}: ${r.error.message}`) : "",
    })),
  );
}

function shorten(text: string, max = 90): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

main().then(
  (exitCode) => {
    process.exitCode = exitCode;
  },
  (error: unknown) => {
    // Fatal before or outside the run: missing folder, no PDFs, missing key.
    console.error(`Pipeline stopped: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  },
);
