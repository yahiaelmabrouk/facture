# Invoice extraction pipeline

Reads supplier invoices (PDF) and turns them into structured, checked JSON:

```
PDF → Mistral OCR → Mistral LLM (strict JSON schema) → Zod validation → amount parsing → business checks → out/results.json
```

Guiding rule: **an empty field is better than a wrong value.** When a value is missing, unreadable or
ambiguous, it is `null` with a reason, never guessed.

## Setup (under 5 minutes)

Requirements: Node.js 20.11+ and a Mistral API key ([console.mistral.ai](https://console.mistral.ai), an
activated plan such as the free "Experiment" tier).

```bash
cp .env.example .env          # then put your key in MISTRAL_API_KEY
cd pipeline
npm install
```

The key is only read from the environment (or `.env`, which is git-ignored). It is never logged or written to
the output.

## Usage

```bash
cd pipeline
npm run pipeline                      # processes ../invoices/*.pdf
npm run pipeline -- /path/to/folder   # or any folder
npm test                              # unit tests, no network and no key needed
npm run typecheck
```

Optional environment variables: `INVOICES_DIR`, `OUTPUT_FILE` (default `out/results.json`), `CONCURRENCY`
(default 3).

The run prints one line per step and file, then a table (file, status, failed checks, error).
Exit code: `0` when the run completed, even if some invoices failed; `1` if it could not run (missing key,
missing folder, no PDFs) or stopped early because the API key was refused.

## Review UI (`web/`)

A read-only page for the accountant: invoice list on the left (Failed, Needs review, OK), detail on the right.
Missing fields, unparsed amounts and failed checks are shown in the page as text, not only by colour.

```bash
cd web
npm install
npm run dev          # copies ../out/results.json to web/public/, then opens http://localhost:5173
npm run results      # copy the latest pipeline output again (refresh the page afterwards)
npm test             # badge, field and checks rendering tests
npm run typecheck
npm run build        # type-check + production build in web/dist/
```

- Without `out/results.json`, the app loads `web/public/results.sample.json` (invented data covering every
  state) and shows a **Sample data** label.
- **Open results.json** loads any results file from disk, validated the same way.
- Types come straight from the pipeline's Zod schemas (`pipeline/src/schema.ts`, imported as `@shared/schema`);
  the loaded file is validated with `RunOutputSchema` before anything is rendered.

## Output: `out/results.json`

```jsonc
{
  "generatedAt": "2026-12-22T21:00:00.000Z",
  "summary": { "total": 4, "ok": 3, "failed": 1, "withFailedChecks": 1 },
  "results": [
    {
      "file": "facture_1.pdf",
      "status": "ok",
      "data": {
        "supplierName": { "value": "Méca Précision", "reason": null },
        "date": { "value": null, "reason": "Date illegible on the scan" },
        "totalHT": { "raw": "1 234,56 €", "value": "1234.56", "reason": null },
        "lineItems": [ /* description, quantity, unitPrice: same shapes */ ]
        // invoiceNumber, totalTTC...
      },
      "checks": [{ "name": "vat_rate_plausible", "passed": true, "expected": "20%, 10% or 5.5%", "actual": "20.00%", "message": "..." }],
      "durationMs": 4210
    },
    { "file": "scan.pdf", "status": "failed", "error": { "stage": "ocr", "reason": "protected", "message": "..." }, "checks": [], "durationMs": 12 }
  ]
}
```

- One entry per input PDF, in input order. The full schema is `RunOutputSchema` in `pipeline/src/schema.ts`.
- Amounts keep what was printed (`raw`) and a normalized decimal string (`value`).
- A failed check is a warning for human review: the invoice stays `ok` and its values are not changed.
- The file is written to a temp file, then renamed, so it is never left half-written.

## How it works

| File | Role |
|---|---|
| `ocr.ts` | Local checks first (empty, not a PDF, corrupted, password-protected, too large), then Mistral OCR. |
| `extract.ts` | Mistral chat with a strict JSON schema derived from the Zod schema, temperature 0. Invalid output (bad JSON, schema error, cut off) gets **one** correction retry with the errors. |
| `parseAmount.ts` | Our own amount parser (`"1 234,56 €"` → `"1234.56"`). Refuses ambiguous formats like `"1,234"` unless another amount on the invoice proves the decimal separator. |
| `checks.ts` | Exact decimal checks (decimal.js): lines sum vs HT, HT ≤ TTC, plausible VAT rate. A check with a null input is left out. |
| `pipeline.ts` | Runs each file (OCR → extract → checks) in its own try/catch, with a concurrency limit (p-limit). |
| `retry.ts` | One retry helper around each API call: 429, 5xx, timeouts and network errors, 3 retries, exponential backoff with jitter, `Retry-After` respected. SDK retries are off. A 401/403 stops new files from starting. |
| `run.ts`, `config.ts` | CLI: arguments, `.env`, output file, final table. |

## Design choices

- **The LLM copies, our code parses.** The model returns amounts exactly as printed; parsing is deterministic
  and tested, so a misread separator can't silently become a wrong number.
- **Every field is `{ value, reason }`.** Zod enforces that a null value has a reason and a value has none.
- **Null is never 0.** A check whose input is null is skipped, not computed with a fake value.
- **Retries per API call, not per file**, so a rate limit during extraction doesn't pay for OCR again.

## Known limits

- **Fields:** supplier, invoice number, date, HT, TTC and line items only (no VAT amount, due date, currency
  or supplier ID).
- **VAT rates:** only 20%, 10% and 5.5% are accepted. A 2.1%, VAT-exempt or mixed-rate invoice is flagged for
  review (a safe false alarm).
- **Line items sum:** discounts, shipping fees or deposits that aren't returned as lines make it fail.
- **Ambiguous amounts** such as `"1,234"` are left `null` unless another amount proves the separator.
- **OCR quality:** a degraded scan can still be misread by the OCR in ways the checks don't catch (e.g. a wrong
  supplier name). There is no confidence score per field.
- **"Document rejected" detection** for API 400/422 errors relies on keywords in the error message.
- **Billing errors (HTTP 402)** are reported per invoice and don't stop the run.
- Not tested yet against the live API on the sample invoices.
- **UI currency:** the pipeline doesn't extract the currency, so amounts are shown without a symbol (never
  assumed to be EUR). Numbers and dates use French formatting; the interface text is in English.
- **UI check values:** a check's expected/actual values are shown as the pipeline wrote them (`1250.00`), not
  reformatted.
