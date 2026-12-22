import type { ChatCompletionResponse } from "@mistralai/mistralai/models/components";
import { MistralError } from "@mistralai/mistralai/models/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { extractInvoice, extractInvoices, type ChatClient, type ExtractOptions } from "./extract";
import type { OcrResult } from "./ocr";

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

// ---------- Fixtures ----------

const ok = (value: string) => ({ value, reason: null });
const missing = (reason: string) => ({ value: null, reason });

const validInvoice = {
  supplierName: ok("Méca Précision"),
  invoiceNumber: ok("F-2024-001"),
  date: ok("2024-03-15"),
  totalHT: ok("1 234,56 €"),
  totalTTC: ok("1 481,47 €"),
  lineItems: [
    { description: ok("Joint hydraulique"), quantity: ok("2"), unitPrice: ok("617,28 €"), total: ok("1 234,56 €") },
  ],
};

const ocr: OcrResult = {
  status: "ok",
  file: "facture.pdf",
  markdown: "# FACTURE F-2024-001",
  pageCount: 1,
  model: "mistral-ocr-latest",
  textLayer: "ok",
};

// ---------- Fake Mistral client ----------

type Answer = string | Error | { content: string; finishReason: "stop" | "length" };

function chatResponse(content: string, finishReason: "stop" | "length" = "stop"): ChatCompletionResponse {
  return {
    id: "test",
    object: "chat.completion",
    model: "mistral-medium-latest",
    created: 0,
    usage: {},
    choices: [{ index: 0, finishReason, message: { role: "assistant", content } }],
  };
}

function httpError(status: number): MistralError {
  return new MistralError(`HTTP ${status}`, {
    response: new Response("{}", { status }),
    request: new Request("https://api.mistral.ai/v1/chat/completions"),
    body: "{}",
  });
}

// Each call returns the next answer: JSON text, a { content, finishReason }, or an error to throw.
function fakeOptions(...answers: Answer[]) {
  const complete = vi.fn<ChatClient["chat"]["complete"]>();
  for (const answer of answers) {
    if (answer instanceof Error) complete.mockRejectedValueOnce(answer);
    else if (typeof answer === "string") complete.mockResolvedValueOnce(chatResponse(answer));
    else complete.mockResolvedValueOnce(chatResponse(answer.content, answer.finishReason));
  }
  const options: Partial<ExtractOptions> = {
    client: { chat: { complete } },
    retry: { maxRetries: 3, baseDelayMs: 0, maxDelayMs: 0 },
  };
  return { options, complete };
}

const json = (value: unknown) => JSON.stringify(value);

// ---------- Tests ----------

describe("extractInvoice", () => {
  it("returns parsed data on the first try", async () => {
    const { options, complete } = fakeOptions(json(validInvoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", attempts: 1, model: "mistral-medium-latest" });
    if (result.status !== "ok") return;
    expect(result.data.totalHT).toEqual({ raw: "1 234,56 €", value: "1234.56", reason: null });
    expect(result.data.lineItems[0]?.unitPrice.value).toBe("617.28");

    const request = complete.mock.calls[0]?.[0];
    expect(request?.temperature).toBe(0);
    expect(request?.responseFormat).toMatchObject({ type: "json_schema", jsonSchema: { strict: true } });
    expect(request?.messages[1]?.content).toContain("<<<INVOICE\n# FACTURE F-2024-001\nINVOICE>>>");
  });

  it("accepts null fields with a reason, without retrying", async () => {
    const { options, complete } = fakeOptions(json({ ...validInvoice, date: missing("Date illegible") }));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", attempts: 1, data: { date: { value: null, reason: "Date illegible" } } });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("rejects null without a reason, sends the error back, and accepts the fix", async () => {
    const invalid = json({ ...validInvoice, totalTTC: { value: null, reason: null } });
    const { options, complete } = fakeOptions(invalid, json(validInvoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", attempts: 2 });
    expect(complete).toHaveBeenCalledTimes(2);
    const retryMessages = complete.mock.calls[1]?.[0].messages ?? [];
    expect(retryMessages).toHaveLength(4);
    expect(retryMessages[2]).toEqual({ role: "assistant", content: invalid });
    expect(retryMessages[3]?.content).toContain("totalTTC.reason: value is null, so reason must explain why");
  });

  it("fails after two invalid outputs, with exactly 2 calls", async () => {
    const invalid = json({ ...validInvoice, date: { value: null, reason: null } });
    const { options, complete } = fakeOptions(invalid, invalid);
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "failed", stage: "extraction", reason: "validation" });
    if (result.status === "failed") expect(result.errors.join()).toContain("date.reason");
    expect(complete).toHaveBeenCalledTimes(2);
  });

  it("parses the printed line total like the other amounts", async () => {
    const { options } = fakeOptions(json(validInvoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({
      status: "ok",
      data: { lineItems: [{ total: { raw: "1 234,56 €", value: "1234.56", reason: null } }] },
    });
  });

  it("parses the printed date day first, without asking the model to reformat it", async () => {
    const { options } = fakeOptions(json({ ...validInvoice, date: ok("03/06/26") }));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", data: { date: { value: "2026-06-03", reason: null } } });
  });

  it("leaves an unparseable printed date null, quoting it in the reason", async () => {
    const { options, complete } = fakeOptions(json({ ...validInvoice, date: ok("06/15/2026") }));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({
      status: "ok",
      attempts: 1, // a date we can't parse is not the model's error: no correction call
      data: { date: { value: null, reason: 'Printed date "06/15/2026": not a real date (day/month/year)' } },
    });
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it("treats non-JSON output as a validation failure", async () => {
    const { options, complete } = fakeOptions("Sure! Here is the invoice:", json(validInvoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", attempts: 2 });
    expect(complete.mock.calls[1]?.[0].messages[3]?.content).toContain("not valid JSON");
  });

  it("treats output cut off by the token limit as a validation failure", async () => {
    const { options } = fakeOptions({ content: '{"supplierName":', finishReason: "length" }, json(validInvoice));
    expect(await extractInvoice(ocr, options)).toMatchObject({ status: "ok", attempts: 2 });
  });

  it("keeps an ambiguous amount as raw with a null value", async () => {
    const invoice = { ...validInvoice, totalHT: ok("1,234"), totalTTC: ok("1,481"), lineItems: [] };
    const { options } = fakeOptions(json(invoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({
      status: "ok",
      data: { totalHT: { raw: "1,234", value: null, reason: expect.stringMatching(/ambiguous/i) } },
    });
  });

  it("resolves an ambiguous amount when another amount proves the separator", async () => {
    const invoice = { ...validInvoice, totalHT: ok("1.234"), totalTTC: ok("1.480,80") };
    const { options } = fakeOptions(json(invoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", data: { totalHT: { raw: "1.234", value: "1234" } } });
  });

  it("does not count a 429 as the validation retry", async () => {
    const invalid = json({ ...validInvoice, totalTTC: { value: null, reason: null } });
    const { options, complete } = fakeOptions(httpError(429), invalid, httpError(429), json(validInvoice));
    const result = await extractInvoice(ocr, options);

    expect(result).toMatchObject({ status: "ok", attempts: 2 });
    expect(complete).toHaveBeenCalledTimes(4);
  });

  it("returns api_error when the API keeps failing", async () => {
    const { options } = fakeOptions(httpError(500), httpError(500), httpError(500), httpError(500));
    expect(await extractInvoice(ocr, options)).toMatchObject({ status: "failed", reason: "api_error" });
  });

  it("carries an OCR failure through without calling the API", async () => {
    const { options, complete } = fakeOptions();
    const failedOcr: OcrResult = { status: "failed", file: "scan.pdf", reason: "protected", message: "Password" };
    const result = await extractInvoice(failedOcr, options);

    expect(result).toEqual({ status: "failed", file: "scan.pdf", stage: "ocr", reason: "protected", errors: ["Password"] });
    expect(complete).not.toHaveBeenCalled();
  });
});

describe("extractInvoices", () => {
  it("keeps going when one invoice fails, and keeps the input order", async () => {
    const { options } = fakeOptions(json(validInvoice), httpError(400), json(validInvoice));
    const inputs: OcrResult[] = [
      { ...ocr, file: "a.pdf" },
      { ...ocr, file: "b.pdf" },
      { status: "failed", file: "c.pdf", reason: "empty", message: "Empty" },
      { ...ocr, file: "d.pdf" },
    ];
    const results = await extractInvoices(inputs, { ...options, concurrency: 1 });

    expect(results.map((r) => [r.file, r.status])).toEqual([
      ["a.pdf", "ok"],
      ["b.pdf", "failed"],
      ["c.pdf", "failed"],
      ["d.pdf", "ok"],
    ]);
  });
});
