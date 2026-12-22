import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { OCRResponse } from "@mistralai/mistralai/models/components";
import { MistralError } from "@mistralai/mistralai/models/errors";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createMistralClient, ocrPdf, ocrPdfs, type OcrClient, type OcrOptions } from "./ocr";
import { AuthError } from "./retry";
import { makePdf } from "./testing/makePdf";

// ---------- Fixtures ----------

let dir: string;
const path = (name: string) => join(dir, name);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "ocr-test-"));
  await writeFile(path("one-page.pdf"), makePdf());
  await writeFile(path("two-pages.pdf"), makePdf({ pages: 2 }));
  await writeFile(path("empty.pdf"), "");
  await writeFile(path("not-a-pdf.pdf"), "Just a text file renamed to .pdf");
  await writeFile(path("corrupted.pdf"), "%PDF-1.4\n\u0000\u0001 garbage, no objects, no xref");
  await writeFile(path("protected.pdf"), makePdf({ encrypted: true }));
  await writeFile(path("clean-text.pdf"), makePdf({ text: "Facture n° 42 - Date d'émission : 28 mai 2026" }));
  // Like invoice 4: UTF-8 text written as if it were Latin-1.
  await writeFile(path("garbled-text.pdf"), makePdf({ text: "Facture nÂ° 42 - Date d'Ã©mission : 28 mai 2026" }));
});

afterAll(() => rm(dir, { recursive: true, force: true }));

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

// ---------- Fake Mistral client ----------

function ocrResponse(pages: Array<{ index: number; markdown: string }>): OCRResponse {
  return {
    model: "mistral-ocr-latest",
    usageInfo: { pagesProcessed: pages.length },
    pages: pages.map((page) => ({ ...page, images: [], dimensions: null })),
  };
}

function httpError(status: number, body = "{}", headers: Record<string, string> = {}): MistralError {
  return new MistralError(`HTTP ${status}`, {
    response: new Response(body, { status, headers }),
    request: new Request("https://api.mistral.ai/v1/ocr"),
    body,
  });
}

// Each call to the fake returns the next answer: a response, or an error to throw.
function fakeOptions(...answers: Array<OCRResponse | Error>): { options: Partial<OcrOptions>; process: ReturnType<typeof vi.fn<OcrClient["ocr"]["process"]>> } {
  const process = vi.fn<OcrClient["ocr"]["process"]>();
  for (const answer of answers) {
    if (answer instanceof Error) process.mockRejectedValueOnce(answer);
    else process.mockResolvedValueOnce(answer);
  }
  return {
    options: { client: { ocr: { process } }, retry: { maxRetries: 3, baseDelayMs: 0, maxDelayMs: 0 } },
    process,
  };
}

const textPage = ocrResponse([{ index: 0, markdown: "Facture n° 42" }]);

// ---------- Tests ----------

describe("ocrPdf", () => {
  it.each([
    ["one-page.pdf", "none"],
    ["clean-text.pdf", "ok"],
    ["garbled-text.pdf", "garbled"],
  ])("reports the PDF's own text layer of %s as %s, and still uses OCR", async (file, textLayer) => {
    const { options, process } = fakeOptions(textPage);
    const result = await ocrPdf(path(file), options);

    expect(result).toMatchObject({ status: "ok", textLayer, markdown: "Facture n° 42" });
    expect(process).toHaveBeenCalledTimes(1);
  });

  it("joins pages in index order, even when the API returns them out of order", async () => {
    const { options, process } = fakeOptions(
      ocrResponse([
        { index: 1, markdown: "Page two" },
        { index: 0, markdown: "Page one" },
      ]),
    );
    const result = await ocrPdf(path("two-pages.pdf"), options);

    expect(result).toEqual({
      status: "ok",
      file: "two-pages.pdf",
      markdown: "Page one\n\nPage two",
      pageCount: 2,
      model: "mistral-ocr-latest",
      textLayer: "none", // these test pages have no text
    });
    const request = process.mock.calls[0]?.[0];
    expect(request?.model).toBe("mistral-ocr-latest");
    expect(request?.includeImageBase64).toBe(false);
    expect(request?.document).toMatchObject({ type: "document_url", documentUrl: expect.stringMatching(/^data:application\/pdf;base64,/) });
  });

  it.each([
    ["empty.pdf", "empty"],
    ["not-a-pdf.pdf", "unreadable"],
    ["corrupted.pdf", "unreadable"],
    ["protected.pdf", "protected"],
    ["missing.pdf", "unreadable"],
  ])("rejects %s locally as %s, without calling the API", async (file, reason) => {
    const { options, process } = fakeOptions();
    const result = await ocrPdf(path(file), options);

    expect(result).toMatchObject({ status: "failed", file, reason });
    expect(process).not.toHaveBeenCalled();
  });

  it("rejects a PDF over the page limit without calling the API", async () => {
    const { options, process } = fakeOptions();
    const result = await ocrPdf(path("two-pages.pdf"), { ...options, maxPages: 1 });

    expect(result).toMatchObject({ status: "failed", reason: "too_large" });
    expect(process).not.toHaveBeenCalled();
  });

  it("returns empty when OCR finds only image placeholders", async () => {
    const { options } = fakeOptions(ocrResponse([{ index: 0, markdown: "![img-0.jpeg](img-0.jpeg)\n\n  " }]));
    expect(await ocrPdf(path("one-page.pdf"), options)).toMatchObject({ status: "failed", reason: "empty" });
  });

  it("retries after a 429, then succeeds", async () => {
    const { options, process } = fakeOptions(httpError(429, "{}", { "retry-after": "0" }), textPage);
    const result = await ocrPdf(path("one-page.pdf"), options);

    expect(result).toMatchObject({ status: "ok", markdown: "Facture n° 42" });
    expect(process).toHaveBeenCalledTimes(2);
  });

  it("gives up after 3 retries on repeated 500s", async () => {
    const { options, process } = fakeOptions(httpError(500), httpError(500), httpError(500), httpError(500));
    const result = await ocrPdf(path("one-page.pdf"), options);

    expect(result).toMatchObject({ status: "failed", reason: "api_error" });
    expect(process).toHaveBeenCalledTimes(4);
  });

  it("does not retry a 400, and maps a rejected document to unreadable", async () => {
    const { options, process } = fakeOptions(httpError(400, '{"message":"Invalid document"}'));
    const result = await ocrPdf(path("one-page.pdf"), options);

    expect(result).toMatchObject({ status: "failed", reason: "unreadable" });
    expect(process).toHaveBeenCalledTimes(1);
  });

  it("aborts on 401 instead of returning a result", async () => {
    const { options } = fakeOptions(httpError(401));
    await expect(ocrPdf(path("one-page.pdf"), options)).rejects.toThrow(AuthError);
  });
});

describe("ocrPdfs", () => {
  it("keeps going when some files fail, and keeps the input order", async () => {
    const { options, process } = fakeOptions(textPage, textPage);
    const files = ["one-page.pdf", "empty.pdf", "not-a-pdf.pdf", "two-pages.pdf"];
    const results = await ocrPdfs(files.map(path), options);

    expect(results.map((r) => [r.file, r.status])).toEqual([
      ["one-page.pdf", "ok"],
      ["empty.pdf", "failed"],
      ["not-a-pdf.pdf", "failed"],
      ["two-pages.pdf", "ok"],
    ]);
    expect(process).toHaveBeenCalledTimes(2);
  });

  it("stops the whole run on 401", async () => {
    const { options } = fakeOptions(httpError(401), textPage);
    await expect(ocrPdfs([path("one-page.pdf"), path("two-pages.pdf")], { ...options, concurrency: 1 })).rejects.toThrow(
      AuthError,
    );
  });
});

describe("createMistralClient", () => {
  it("fails with a clear message when the key is missing", () => {
    vi.stubEnv("MISTRAL_API_KEY", "");
    expect(() => createMistralClient()).toThrow(/MISTRAL_API_KEY is not set/);
    vi.unstubAllEnvs();
  });
});
