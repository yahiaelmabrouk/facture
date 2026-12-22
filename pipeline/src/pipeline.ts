import { existsSync } from "node:fs";
import { mkdir, readdir, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import pLimit from "p-limit";
import { runChecks } from "./checks";
import { repairEncoding, type EncodingCheck } from "./encoding";
import type { ExtractResult } from "./extract";
import type { OcrResult } from "./ocr";
import { AuthError } from "./retry";
import {
  RunOutputSchema,
  type DocumentWarning,
  type FailureReason,
  type FailureStage,
  type FileResult,
  type RunOutput,
} from "./schema";

// The single-file steps, injected so tests can fake them. Each already retries its own API calls.
export type PipelineDeps = {
  ocr(filePath: string): Promise<OcrResult>;
  extract(ocr: Extract<OcrResult, { status: "ok" }>): Promise<ExtractResult>;
  concurrency: number;
};

export type PipelineRun = { output: RunOutput; abortReason: string | null };

// *.pdf (any case), sorted by name. Throws a clear error if there is nothing to process.
export async function findPdfs(dir: string): Promise<string[]> {
  if (!existsSync(dir)) throw new Error(`Invoices folder not found: ${dir}`);
  const pdfs = (await readdir(dir)).filter((name) => name.toLowerCase().endsWith(".pdf")).sort();
  if (pdfs.length === 0) throw new Error(`No PDF files in ${dir}`);
  return pdfs.map((name) => join(dir, name));
}

// Runs every file (at most `concurrency` at once), then writes the results.
// Exactly one result per input file, in input order. A refused API key stops new files
// from starting; the results so far are still written.
export async function runPipeline(
  filePaths: readonly string[],
  deps: PipelineDeps,
  outputFile: string,
): Promise<PipelineRun> {
  const limit = pLimit(deps.concurrency);
  let abortReason: string | null = null;

  const results = await Promise.all(
    filePaths.map((filePath) =>
      limit(async (): Promise<FileResult> => {
        if (abortReason !== null) {
          return failure(basename(filePath), "not_started", "auth", `Not processed: ${abortReason}`, 0);
        }
        const result = await processFile(filePath, deps);
        if (result.status === "failed" && result.error.reason === "auth") abortReason ??= result.error.message;
        return result;
      }),
    ),
  );

  const output = buildOutput(results);
  await writeJsonAtomically(outputFile, output);
  return { output, abortReason };
}

// One file: OCR -> encoding repair -> extract (validate + parse amounts and date) -> checks. Never throws.
export async function processFile(filePath: string, deps: PipelineDeps): Promise<FileResult> {
  const file = basename(filePath);
  const start = Date.now();
  const elapsed = () => Date.now() - start;
  let stage: FailureStage = "ocr";

  try {
    const ocr = await deps.ocr(filePath);
    if (ocr.status === "failed") return failure(file, "ocr", ocr.reason, ocr.message, elapsed());

    stage = "extract";
    // Broken characters (mojibake) would make amounts unparseable and names wrong: repair
    // them before the LLM sees the text, and say so in the result.
    const encoding = repairEncoding(ocr.markdown);
    const extraction = await deps.extract({ ...ocr, markdown: encoding.text });
    if (extraction.status === "failed") {
      return failure(file, "extract", extraction.reason, extraction.errors.join("; "), elapsed());
    }

    stage = "checks";
    const checks = runChecks(extraction.data);
    return {
      file,
      status: "ok",
      data: extraction.data,
      checks,
      warnings: encodingWarnings(encoding),
      provenance: {
        pageCount: ocr.pageCount,
        textLayer: ocr.textLayer,
        ocrModel: ocr.model,
        extractModel: extraction.model,
        extractAttempts: extraction.attempts,
      },
      durationMs: elapsed(),
    };
  } catch (error) {
    const reason: FailureReason = error instanceof AuthError ? "auth" : "unexpected";
    return failure(file, stage, reason, errorMessage(error), elapsed());
  }
}

// ---------- Helpers ----------

function encodingWarnings({ repairedCount, damagedCount }: EncodingCheck): DocumentWarning[] {
  const warnings: DocumentWarning[] = [];
  if (repairedCount > 0) {
    warnings.push({
      code: "encoding_repaired",
      message:
        `The document text had ${repairedCount} broken character(s) (e.g. "Ã©" instead of "é"), ` +
        "repaired automatically before extraction. Check names and descriptions against the PDF.",
    });
  }
  if (damagedCount > 0) {
    warnings.push({
      code: "encoding_damaged",
      message:
        `The document text has ${damagedCount} broken character(s) that could not be repaired. ` +
        "Values containing them may be missing or wrong: check them against the PDF.",
    });
  }
  return warnings;
}

function buildOutput(results: FileResult[]): RunOutput {
  const ok = results.filter((r) => r.status === "ok");
  // parse() also guarantees the file matches the UI contract and drops any extra field.
  return RunOutputSchema.parse({
    generatedAt: new Date().toISOString(),
    summary: {
      total: results.length,
      ok: ok.length,
      failed: results.length - ok.length,
      withFailedChecks: ok.filter((r) => r.checks.some((check) => !check.passed)).length,
    },
    results,
  });
}

// Write to a temp file, then rename: a crash can't leave a half-written results.json.
async function writeJsonAtomically(path: string, data: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const tempPath = `${path}.tmp`;
  await writeFile(tempPath, JSON.stringify(data, null, 2));
  await rename(tempPath, path);
}

function failure(
  file: string,
  stage: FailureStage,
  reason: FailureReason,
  message: string,
  durationMs: number,
): FileResult {
  return { file, status: "failed", error: { stage, reason, message }, checks: [], durationMs };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
