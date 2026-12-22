# Invoice extraction pipeline

Reads supplier invoices (PDF) and turns them into structured, checked JSON:

```
PDF → Mistral OCR → encoding repair → Mistral LLM (strict JSON schema) → Zod validation → amount parsing → business checks → out/results.json
```

Guiding rule: **an empty field is better than a wrong value.** When a value is missing, unreadable or
ambiguous, it is `null` with a reason, never guessed.

## Setup (under 5 minutes)

Requirements: Node.js 22.12+ and a Mistral API key ([console.mistral.ai](https://console.mistral.ai), an
organization with pay-as-you-go enabled: Admin Panel → Billing, add credits. Mistral's free mode no longer
covers the API and answers HTTP 402. A run of the 4 sample invoices costs a few cents).

```bash
cp .env.example .env          # then put your key in MISTRAL_API_KEY
cd pipeline
npm install
```

The key is only read from the environment (or `.env`, which is git-ignored). It is never logged or written to
the output.

## Usage

Put the PDFs to process in `invoices/` at the repo root. The folder is committed empty; the PDFs in it are
git-ignored, so invoices are never pushed.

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
Missing fields, unparsed amounts, failed checks and document warnings are shown in the page as text, not only by
colour. Under each invoice title, a source line says how it was read (pages, scan or corrupted text, models).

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

## Pipeline + UI in one command (Docker)

With Docker installed, a `.env` holding the key and the PDFs in `invoices/`:

```bash
docker compose up --build
```

The container runs the pipeline on `invoices/`, writes `out/results.json` (on your disk too), then serves the
review page on http://localhost:4173. If the pipeline can't run (missing key, no PDFs), the page still starts
with the last results available, or the sample data. Every start runs the pipeline again (and calls the API
again). The key is passed as an environment variable and never copied into the image.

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
        "lineItems": [ /* description, quantity, unitPrice, total (printed line total): same shapes */ ]
        // invoiceNumber, totalTTC...
      },
      "checks": [{ "name": "vat_rate_plausible", "passed": true, "expected": "20%, 10% or 5.5% (rates on 2026-06-12)", "actual": "20.00%", "message": "..." }],
      "warnings": [{ "code": "encoding_repaired", "message": "The document text had 12 broken character(s)..." }],
      "provenance": {
        "pageCount": 1,
        "textLayer": "garbled",             // the PDF's own text: none (scan), ok, garbled or unknown
        "ocrModel": "mistral-ocr-latest",
        "extractModel": "mistral-medium-latest",
        "extractAttempts": 1                // 2 = the first LLM output was invalid
      },
      "durationMs": 4210
    },
    { "file": "scan.pdf", "status": "failed", "error": { "stage": "ocr", "reason": "protected", "message": "..." }, "checks": [], "durationMs": 12 }
  ]
}
```

- One entry per input PDF, in input order. The full schema is `RunOutputSchema` in `pipeline/src/schema.ts`.
- Amounts keep what was printed (`raw`) and a normalized decimal string (`value`).
- A failed check or a document warning is for human review: the invoice stays `ok` and its values are not
  changed. The UI shows it as **Needs review**.
- The file is written to a temp file, then renamed, so it is never left half-written.

## How it works

| File | Role |
|---|---|
| `ocr.ts` | Local checks first (empty, not a PDF, corrupted, password-protected, too large, garbled text layer), then Mistral OCR. |
| `encoding.ts` | Repairs mojibake in the OCR text (`"Ã©"` → `"é"`, `"â‚¬"` → `"€"`) and counts what it cannot repair. Clean text is returned unchanged. |
| `extract.ts` | Mistral chat with a strict JSON schema derived from the Zod schema, temperature 0. Invalid output (bad JSON, schema error, cut off) gets **one** correction retry with the errors. |
| `parseAmount.ts` | Our own amount parser (`"1 234,56 €"` → `"1234.56"`). Refuses ambiguous formats like `"1,234"` unless another amount on the invoice proves the decimal separator. |
| `parseDate.ts` | Our own date parser (`"03/06/26"`, `"3 juin 2026"` → `"2026-06-03"`). Numeric dates are always read day first (French invoices). A date that isn't real, such as `"06/15/2026"`, is left `null` with the printed text in the reason. |
| `checks.ts` | Exact decimal checks (decimal.js): each printed line total = quantity × unit price, lines sum vs HT, HT ≤ TTC, plausible VAT rate for the invoice's date. A check with a null input is left out. When the sum is off and a printed line total is wrong, the message names that line and compares the printed line totals with HT (a misread quantity or price, or a wrong HT too) instead of suggesting a discount. |
| `pipeline.ts` | Runs each file (OCR → encoding repair → extract → checks) in its own try/catch, with a concurrency limit (p-limit). Adds warnings and provenance. |
| `retry.ts` | One retry helper around each API call: 429, 5xx, timeouts and network errors, 3 retries, exponential backoff with jitter, `Retry-After` respected. SDK retries are off. A 401/403 stops new files from starting. |
| `run.ts`, `config.ts` | CLI: arguments, `.env`, output file, final table. |

## Design choices

- **The LLM copies, our code parses.** The model returns amounts and the date exactly as printed; parsing is
  deterministic and tested, so a misread separator can't silently become a wrong number, and `03/06/26` is
  always 3 June, never 6 March.
- **Every field is `{ value, reason }`.** Zod enforces that a null value has a reason and a value has none.
- **Null is never 0.** A check whose input is null is skipped, not computed with a fake value.
- **Retries per API call, not per file**, so a rate limit during extraction doesn't pay for OCR again.
- **Broken encoding is repaired, never hidden.** One sample invoice has a hidden text layer in mojibake (UTF-8
  read as Windows-1252) over a clean page image. We never extract from that layer: OCR reads the document, and
  the layer is only checked to say it is corrupted. If mojibake still reaches the OCR text, it is reversed
  before the LLM sees it (otherwise every amount like `187,40 â‚¬` is unparseable), and the invoice gets a
  warning so a person compares names and descriptions with the PDF.

## From 4 to 4,000 invoices a month

4,000 a month is about 200 per working day: a few minutes of processing with the current concurrency, so
speed is not the problem. Running it every day for a real accounting team is, and that is what I would change:

- **Queue instead of a folder.** Invoices arrive by email or upload, go to object storage, and each becomes a
  job (BullMQ on Redis, or a Postgres table). Keyed by file hash, so a file sent twice is never paid for twice.
  The OCR text is stored, so a prompt change re-runs extraction without paying for OCR again.
- **One rate limiter for all workers.** Today the limit is per process. Work that can wait goes through
  Mistral's batch API, which is cheaper. Track cost per invoice.
- **Database and a review queue.** Postgres instead of one JSON file. The page lists what needs review, with
  filters and pages. A value corrected by the accountant is saved with who changed it and when, then exported
  to the accounting software.
- **Measure accuracy.** Those corrections become a labelled set: accuracy per field and per supplier, checked
  again before any prompt or model change. Pin model versions instead of `-latest`, so results don't change
  without notice.
- **Supplier data.** Match the SIRET or VAT number to known suppliers (name, usual VAT rates) and flag a
  duplicate invoice (same supplier and number).
- **Operations.** Monitoring of failure rate, review rate, latency and cost, with an alert when one jumps. A
  retention policy for the invoices (GDPR) and the API key in a secrets manager.

## Known limits

- **Fields:** supplier, invoice number, date, HT, TTC and line items only (no VAT amount, due date, currency
  or supplier ID).
- **VAT rates:** the French rates in force on the invoice date are accepted: 20%, 10% and 5.5% since 2014;
  19.6%, 7% and 5.5% in 2012–2013; 19.6% and 5.5% from April 2000; 20.6% and 5.5% from August 1995. With no
  date, today's rates are used; before August 1995 the check is skipped. A 2.1%, VAT-exempt or mixed-rate
  invoice is flagged for review (a safe false alarm).
- **Dates:** numeric dates are read day/month/year. A two-digit year is 20xx up to 69 and 19xx from 70. A
  US-order date like `06/05/2026` (June 5) would be read as 6 May; one like `06/15/2026` is refused.
- **Line items sum:** discounts, shipping fees or deposits that aren't returned as lines make it fail.
- **Line totals:** checked only on lines that print a total. A line without one is shown as missing in the
  table but does not put the invoice in review.
- **Ambiguous amounts** such as `"1,234"` are left `null` unless another amount proves the separator.
- **OCR quality:** a degraded scan can still be misread by the OCR in ways the checks don't catch (e.g. a wrong
  supplier name). There is no confidence score per field.
- **Encoding repair** only reverses UTF-8 read as Windows-1252 / Latin-1, the most common case. A byte lost
  on the way (e.g. drawn as a box, as in invoice 4's text layer) can't be restored: it is reported as
  `encoding_damaged`, and an amount containing it stays `null`. Only the first 3 pages of the text layer are
  checked.
- **"Document rejected" detection** for API 400/422 errors relies on keywords in the error message.
- **Billing errors (HTTP 402)** are reported per invoice and don't stop the run.
- Not tested yet against the live API on the sample invoices.
- **UI currency:** the pipeline doesn't extract the currency, so amounts are shown without a symbol (never
  assumed to be EUR). Numbers and dates use French formatting; the interface text is in English.
- **UI check values:** a check's expected/actual values are shown as the pipeline wrote them (`1250.00`), not
  reformatted.
