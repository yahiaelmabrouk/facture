import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { Mistral } from "@mistralai/mistralai";
import type { RequestOptions } from "@mistralai/mistralai/lib/sdks.js";
import type { OCRRequest, OCRResponse } from "@mistralai/mistralai/models/components";
import { MistralError } from "@mistralai/mistralai/models/errors";
import {
  getDocument,
  InvalidPDFException,
  PasswordException,
  type PDFDocumentProxy,
} from "pdfjs-dist/legacy/build/pdf.mjs";
import { mapWithConcurrency } from "./concurrency";
import { looksGarbled } from "./encoding";
import { AuthError, DEFAULT_RETRY, withRetry, type RetryOptions } from "./retry";
import type { TextLayer } from "./schema";

export const OCR_MODEL = "mistral-ocr-latest";

export type OcrFailureReason = "unreadable" | "protected" | "empty" | "too_large" | "api_error";

export type OcrResult =
  | { status: "ok"; file: string; markdown: string; pageCount: number; model: string; textLayer: TextLayer }
  | { status: "failed"; file: string; reason: OcrFailureReason; message: string };

// The only part of the Mistral client we use. A real `Mistral` fits; tests pass a fake.
export type OcrClient = {
  ocr: { process(request: OCRRequest, options?: RequestOptions): Promise<OCRResponse> };
};

export type OcrOptions = {
  client: OcrClient;
  maxBytes: number;
  maxPages: number;
  timeoutMs: number;
  concurrency: number;
  retry: RetryOptions;
};

// Mistral OCR limits (docs.mistral.ai, known limitations): 50 MB and 1,000 pages per document.
export const DEFAULT_OCR_OPTIONS: Omit<OcrOptions, "client"> = {
  maxBytes: 50_000_000,
  maxPages: 1_000,
  timeoutMs: 120_000,
  concurrency: 3,
  retry: DEFAULT_RETRY,
};

export function createMistralClient(): Mistral {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) throw new Error("MISTRAL_API_KEY is not set. Copy .env.example to .env and add your key.");
  // SDK retries are off: withRetry() handles them, so the two don't stack.
  return new Mistral({ apiKey, retryConfig: { strategy: "none" } });
}

// ---------- Public API ----------

export async function ocrPdf(filePath: string, overrides: Partial<OcrOptions> = {}): Promise<OcrResult> {
  const options = resolveOptions(overrides);
  const file = basename(filePath);
  const start = Date.now();

  let result: OcrResult;
  try {
    result = await processFile(filePath, file, options);
  } catch (error) {
    if (error instanceof AuthError) throw error; // refused key: the caller stops the run
    result = failed(file, "api_error", `Unexpected error: ${errorMessage(error)}`);
  }

  logResult(result, Date.now() - start);
  return result;
}

export async function ocrPdfs(filePaths: readonly string[], overrides: Partial<OcrOptions> = {}): Promise<OcrResult[]> {
  const options = resolveOptions(overrides); // creates the client once, fails fast without a key
  return mapWithConcurrency(filePaths, options.concurrency, (filePath) => ocrPdf(filePath, options));
}

// OCR output made only of image placeholders like ![img-0.jpeg](img-0.jpeg) has no text.
export function hasRealText(markdown: string): boolean {
  return markdown.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\s/g, "").length > 0;
}

// ---------- Steps ----------

async function processFile(filePath: string, file: string, options: OcrOptions): Promise<OcrResult> {
  // 1. Local checks first: no point paying for a call that cannot succeed.
  let bytes: Buffer;
  try {
    const { size } = await stat(filePath);
    if (size === 0) return failed(file, "empty", "The file is empty (0 bytes).");
    if (size > options.maxBytes) {
      return failed(file, "too_large", `The file is ${toMb(size)} MB; the limit is ${toMb(options.maxBytes)} MB.`);
    }
    bytes = await readFile(filePath);
  } catch (error) {
    return failed(file, "unreadable", `Cannot read the file: ${errorMessage(error)}`);
  }

  if (!bytes.subarray(0, 1024).toString("latin1").includes("%PDF-")) {
    return failed(file, "unreadable", "This is not a PDF (no %PDF- header).");
  }

  const check = await inspectPdf(bytes);
  let textLayer: TextLayer = "unknown";
  switch (check.kind) {
    case "protected":
      return failed(file, "protected", "The PDF is password-protected.");
    case "corrupted":
      return failed(file, "unreadable", `The PDF is corrupted: ${check.message}`);
    case "unknown":
      // The local parser failed for another reason: let the API decide.
      console.warn(`[ocr] ${file}: local PDF check failed (${check.message}); sending to OCR anyway`);
      break;
    case "ok":
      if (check.pageCount === 0) return failed(file, "empty", "The PDF has no pages.");
      if (check.pageCount > options.maxPages) {
        return failed(file, "too_large", `The PDF has ${check.pageCount} pages; the limit is ${options.maxPages}.`);
      }
      textLayer = check.textLayer;
      if (textLayer === "garbled") console.warn(`[ocr] ${file}: the PDF's own text layer has broken characters`);
  }

  // 2. OCR call. A scanned PDF with no text layer is fine: OCR reads the page images.
  return callOcr(bytes, file, textLayer, options);
}

type PdfCheck =
  | { kind: "ok"; pageCount: number; textLayer: TextLayer }
  | { kind: "protected" }
  | { kind: "corrupted"; message: string }
  | { kind: "unknown"; message: string };

// Opens the PDF locally. Print/copy restrictions don't block opening, so those PDFs pass.
async function inspectPdf(bytes: Buffer): Promise<PdfCheck> {
  // pdfjs takes ownership of the array it receives, so give it a copy.
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise;
    return { kind: "ok", pageCount: doc.numPages, textLayer: await checkTextLayer(doc) };
  } catch (error) {
    if (error instanceof PasswordException) return { kind: "protected" };
    if (error instanceof InvalidPDFException) return { kind: "corrupted", message: error.message };
    return { kind: "unknown", message: errorMessage(error) };
  } finally {
    await task.destroy();
  }
}

// The PDF's own text (first pages only: enough to spot a broken encoding, and cheap).
// Only informative: extraction always uses the OCR output.
async function checkTextLayer(doc: PDFDocumentProxy, maxPages = 3): Promise<TextLayer> {
  try {
    let text = "";
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      text += content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
    }
    if (text.trim() === "") return "none";
    return looksGarbled(text) ? "garbled" : "ok";
  } catch {
    return "unknown";
  }
}

async function callOcr(bytes: Buffer, file: string, textLayer: TextLayer, options: OcrOptions): Promise<OcrResult> {
  const request: OCRRequest = {
    model: OCR_MODEL,
    document: { type: "document_url", documentUrl: `data:application/pdf;base64,${bytes.toString("base64")}` },
    includeImageBase64: false, // we only need the text
  };

  let response: OCRResponse;
  try {
    response = await withRetry(
      () => options.client.ocr.process(request, { timeoutMs: options.timeoutMs, retries: { strategy: "none" } }),
      options.retry,
    );
  } catch (error) {
    return apiFailure(error, file);
  }

  const pages = [...response.pages].sort((a, b) => a.index - b.index);
  const markdown = pages.map((page) => page.markdown).join("\n\n");
  if (!hasRealText(markdown)) return failed(file, "empty", "OCR found no text in the document.");
  return { status: "ok", file, markdown, pageCount: pages.length, model: OCR_MODEL, textLayer };
}

// Turns an error that survived the retries into a result (or a run-stopping error).
function apiFailure(error: unknown, file: string): OcrResult {
  if (error instanceof AuthError) throw error;
  if (!(error instanceof MistralError)) {
    return failed(file, "api_error", `Mistral API call failed: ${errorMessage(error)}`);
  }
  const status = error.statusCode;
  // Heuristic: a 400/422 whose message is about the document means the file itself was rejected.
  if ((status === 400 || status === 422) && /document|pdf|file|corrupt|parse/i.test(error.body)) {
    return failed(file, "unreadable", `Mistral rejected the document: ${shorten(error.body)}`);
  }
  return failed(file, "api_error", `Mistral API error (HTTP ${status}): ${shorten(error.body)}`);
}

// ---------- Helpers ----------

function resolveOptions(overrides: Partial<OcrOptions>): OcrOptions {
  return { ...DEFAULT_OCR_OPTIONS, ...overrides, client: overrides.client ?? createMistralClient() };
}

function failed(file: string, reason: OcrFailureReason, message: string): OcrResult {
  return { status: "failed", file, reason, message };
}

// One line per file. Never logs document content.
function logResult(result: OcrResult, durationMs: number): void {
  const detail = result.status === "ok" ? `${result.pageCount} page(s)` : result.reason;
  console.log(`[ocr] ${result.file} | ${result.status} | ${detail} | ${(durationMs / 1000).toFixed(1)}s`);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shorten(text: string, max = 200): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function toMb(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}
