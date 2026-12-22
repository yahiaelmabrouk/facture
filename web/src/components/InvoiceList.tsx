import type { FileResult } from "@shared/schema";
import { REASON_LABELS } from "../lib/labels";
import { badgeOf, countBadges } from "../lib/status";
import { FieldValue } from "./FieldValue";
import { StatusBadge } from "./StatusBadge";

type Props = {
  results: FileResult[]; // already sorted
  selectedFile: string | null;
  currency: string | null;
  onSelect: (file: string) => void;
};

export function InvoiceList({ results, selectedFile, currency, onSelect }: Props) {
  const counts = countBadges(results);

  return (
    <nav className="list" aria-label="Invoices">
      <p className="counts">
        {plural(results.length, "invoice")} · {counts.failed} failed · {counts.needs_review}{" "}
        {counts.needs_review === 1 ? "needs" : "need"} review · {counts.ok} OK
      </p>
      <ul>
        {results.map((result) => (
          <li key={result.file}>
            <button
              type="button"
              className="row"
              aria-current={result.file === selectedFile ? "true" : undefined}
              onClick={() => onSelect(result.file)}
            >
              <span className="row-file" title={result.file}>
                {result.file}
              </span>
              <StatusBadge badge={badgeOf(result)} />
              {result.status === "ok" ? (
                <>
                  <span className="row-meta">
                    <FieldValue field={result.data.supplierName} compact />
                    <span aria-hidden="true"> · </span>
                    <FieldValue field={result.data.invoiceNumber} compact />
                  </span>
                  <span className="row-amount">
                    <FieldValue field={result.data.totalTTC} kind="amount" currency={currency} compact />
                  </span>
                </>
              ) : (
                <span className="row-meta" title={REASON_LABELS[result.error.reason]}>
                  {REASON_LABELS[result.error.reason]}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
