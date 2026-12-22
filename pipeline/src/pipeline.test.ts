import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { ChatCompletionResponse } from "@mistralai/mistralai/models/components";
import { MistralError } from "@mistralai/mistralai/models/errors";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractInvoice, type ChatClient, type ExtractResult } from "./extract";
import type { OcrResult } from "./ocr";
import { findPdfs, runPipeline, type PipelineDeps } from "./pipeline";
import { RunOutputSchema } from "./schema";
import { amount, extractedInvoice } from "./testing/fixtures";

// ---------- Setup ----------

let dir: string;
let outputFile: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pipeline-test-"));
  outputFile = join(dir, "out", "results.json");
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.useFakeTimers();
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(dir, { recursive: true, force: true });
});

const files = (...names: string[]) => names.map((name) => join("/invoices", name));

// Fake steps: OCR always succeeds, extraction returns a consistent invoice.
type OcrOk = Extract<OcrResult, { status: "ok" }>;
type ExtractOk = Extract<ExtractResult, { status: "ok" }>;
const okOcr = async (filePath: string): Promise<OcrOk> => ({
  status: "ok",
  file: basename(filePath),
  markdown: "# FACTURE",
  pageCount: 1,
  model: "mistral-ocr-latest",
  textLayer: "ok",
});
const okExtract = async (ocr: OcrOk): Promise<ExtractOk> => ({
  status: "ok",
  file: ocr.file,
  data: extractedInvoice(),
  attempts: 1,
  model: "mistral-medium-latest",
});

function deps(overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  return { ocr: vi.fn(okOcr), extract: vi.fn(okExtract), concurrency: 3, ...overrides };
}

// Starts the run, lets every timer (backoff, fake delays) fire, then returns the result.
async function run(filePaths: string[], pipelineDeps: PipelineDeps) {
  const promise = runPipeline(filePaths, pipelineDeps, outputFile);
  await vi.runAllTimersAsync();
  return promise;
}

// ---------- Real extraction with a fake Mistral client, to test API retries ----------

function chatResponse(content: string): ChatCompletionResponse {
  return {
    id: "test",
    object: "chat.completion",
    model: "mistral-medium-latest",
    created: 0,
    usage: {},
    choices: [{ index: 0, finishReason: "stop", message: { role: "assistant", content } }],
  };
}

function httpError(status: number): MistralError {
  return new MistralError(`HTTP ${status}`, {
    response: new Response("{}", { status }),
    request: new Request("https://api.mistral.ai/v1/chat/completions"),
    body: "{}",
  });
}

const validLlmJson = JSON.stringify({
  supplierName: { value: "Méca Précision", reason: null },
  invoiceNumber: { value: "F-1", reason: null },
  date: { value: "2024-03-15", reason: null },
  totalHT: { value: "100,00 €", reason: null },
  totalTTC: { value: "120,00 €", reason: null },
  lineItems: [],
});

function fakeChat(...answers: Array<string | Error>) {
  const complete = vi.fn<ChatClient["chat"]["complete"]>();
  for (const answer of answers) {
    if (answer instanceof Error) complete.mockRejectedValueOnce(answer);
    else complete.mockResolvedValueOnce(chatResponse(answer));
  }
  // Default retry options: real backoff delays, skipped by the fake timers.
  const extract = (ocr: OcrOk) => extractInvoice(ocr, { client: { chat: { complete } } });
  return { extract, complete };
}

// ---------- Tests ----------

describe("runPipeline", () => {
  it("writes one entry per file, in input order, with a summary", async () => {
    const failingChecks = extractedInvoice({ totalTTC: amount("1400.00") }); // wrong VAT
    const extract = vi.fn(async (ocr: OcrOk): Promise<ExtractResult> =>
      ocr.file === "b.pdf" ? { ...(await okExtract(ocr)), data: failingChecks } : okExtract(ocr),
    );
    const { output, abortReason } = await run(files("a.pdf", "b.pdf", "c.pdf"), deps({ extract }));

    expect(abortReason).toBeNull();
    expect(output.results.map((r) => [r.file, r.status])).toEqual([
      ["a.pdf", "ok"],
      ["b.pdf", "ok"], // a failed check is a warning, not a failure
      ["c.pdf", "ok"],
    ]);
    expect(output.summary).toEqual({ total: 3, ok: 3, failed: 0, withFailedChecks: 1 });

    const written = RunOutputSchema.parse(JSON.parse(await readFile(outputFile, "utf8")));
    expect(written).toEqual(output);
    expect(JSON.stringify(written)).not.toContain("# FACTURE"); // no OCR markdown in the file
    expect(existsSync(`${outputFile}.tmp`)).toBe(false);
  });

  it("keeps going when one file throws, and records the stage", async () => {
    const ocr = vi.fn(async (filePath: string) => {
      if (filePath.endsWith("b.pdf")) throw new Error("disk exploded");
      return okOcr(filePath);
    });
    const extract = vi.fn(async (o: OcrOk) => {
      if (o.file === "c.pdf") throw new Error("bug in extraction");
      return okExtract(o);
    });
    const { output } = await run(files("a.pdf", "b.pdf", "c.pdf", "d.pdf"), deps({ ocr, extract }));

    expect(output.results.map((r) => (r.status === "ok" ? "ok" : `${r.error.stage}/${r.error.reason}`))).toEqual([
      "ok",
      "ocr/unexpected",
      "extract/unexpected",
      "ok",
    ]);
    expect(output.summary).toMatchObject({ total: 4, ok: 2, failed: 2 });
  });

  it("records where the data comes from", async () => {
    const extract = vi.fn(async (ocr: OcrOk): Promise<ExtractResult> => ({ ...(await okExtract(ocr)), attempts: 2 }));
    const { output } = await run(files("a.pdf"), deps({ extract }));

    expect(output.results[0]).toMatchObject({
      status: "ok",
      warnings: [],
      provenance: {
        pageCount: 1,
        textLayer: "ok",
        ocrModel: "mistral-ocr-latest",
        extractModel: "mistral-medium-latest",
        extractAttempts: 2,
      },
    });
  });

  it("repairs broken characters before extraction, and warns", async () => {
    const ocr = vi.fn(async (filePath: string): Promise<OcrResult> => ({
      ...(await okOcr(filePath)),
      markdown: "Date d'Ã©mission · P.U. 187,40 â‚¬",
      textLayer: "garbled",
    }));
    const pipelineDeps = deps({ ocr });
    const { output } = await run(files("hydrofluid.pdf"), pipelineDeps);

    expect(pipelineDeps.extract).toHaveBeenCalledWith(
      expect.objectContaining({ markdown: "Date d'émission · P.U. 187,40 €" }),
    );
    const result = output.results[0];
    expect(result?.status === "ok" && result.warnings.map((w) => w.code)).toEqual(["encoding_repaired"]);
    expect(result?.status === "ok" && result.provenance.textLayer).toBe("garbled");
  });

  it("warns when broken characters cannot be repaired", async () => {
    const ocr = vi.fn(async (filePath: string): Promise<OcrResult> => ({
      ...(await okOcr(filePath)),
      markdown: "Total 562,20 â■¬",
    }));
    const { output } = await run(files("a.pdf"), deps({ ocr }));

    const result = output.results[0];
    expect(result?.status === "ok" && result.warnings.map((w) => w.code)).toEqual(["encoding_damaged"]);
  });

  it("carries an OCR failure without calling extraction", async () => {
    const ocr = vi.fn(async (filePath: string): Promise<OcrResult> => ({
      status: "failed",
      file: basename(filePath),
      reason: "protected",
      message: "The PDF is password-protected.",
    }));
    const pipelineDeps = deps({ ocr });
    const { output } = await run(files("a.pdf"), pipelineDeps);

    expect(output.results[0]).toMatchObject({ status: "failed", error: { stage: "ocr", reason: "protected" } });
    expect(pipelineDeps.extract).not.toHaveBeenCalled();
  });

  it("never runs more files at once than the concurrency limit", async () => {
    let running = 0;
    let maxRunning = 0;
    const ocr = vi.fn(async (filePath: string) => {
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running--;
      return okOcr(filePath);
    });
    await run(files("a.pdf", "b.pdf", "c.pdf", "d.pdf", "e.pdf"), deps({ ocr, concurrency: 2 }));

    expect(maxRunning).toBe(2);
    expect(ocr).toHaveBeenCalledTimes(5);
  });

  it("retries a 429 on the API call only, without paying for OCR again", async () => {
    const { extract, complete } = fakeChat(httpError(429), validLlmJson);
    const pipelineDeps = deps({ extract });
    const { output } = await run(files("a.pdf"), pipelineDeps);

    expect(output.results[0]?.status).toBe("ok");
    expect(complete).toHaveBeenCalledTimes(2);
    expect(pipelineDeps.ocr).toHaveBeenCalledTimes(1);
  });

  it("does not retry a 400", async () => {
    const { extract, complete } = fakeChat(httpError(400));
    const { output } = await run(files("a.pdf"), deps({ extract }));

    expect(output.results[0]).toMatchObject({ status: "failed", error: { stage: "extract", reason: "api_error" } });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("stops starting files on 401, marks the rest, and still writes the results", async () => {
    const { extract } = fakeChat(httpError(401));
    const pipelineDeps = deps({ extract, concurrency: 1 });
    const { output, abortReason } = await run(files("a.pdf", "b.pdf", "c.pdf"), pipelineDeps);

    expect(abortReason).toMatch(/HTTP 401/);
    expect(output.results.map((r) => (r.status === "ok" ? "ok" : `${r.error.stage}/${r.error.reason}`))).toEqual([
      "extract/auth",
      "not_started/auth",
      "not_started/auth",
    ]);
    expect(pipelineDeps.ocr).toHaveBeenCalledTimes(1);
    expect(RunOutputSchema.parse(JSON.parse(await readFile(outputFile, "utf8"))).summary.failed).toBe(3);
  });
});

describe("findPdfs", () => {
  it("finds *.pdf in any case, sorted by name", async () => {
    for (const name of ["b.PDF", "a.pdf", "notes.txt"]) await writeFile(join(dir, name), "x");
    expect((await findPdfs(dir)).map((p) => basename(p))).toEqual(["a.pdf", "b.PDF"]);
  });

  it("fails clearly on a missing folder or a folder without PDFs", async () => {
    await expect(findPdfs(join(dir, "nope"))).rejects.toThrow(/not found/);
    await expect(findPdfs(dir)).rejects.toThrow(/No PDF files/);
  });
});
