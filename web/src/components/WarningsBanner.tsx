import type { CheckResult, DocumentWarning, ExtractedInvoice } from "@shared/schema";
import { CHECK_LABELS, WARNING_LABELS } from "../lib/labels";
import { missingFields } from "../lib/status";

type Props = { data: ExtractedInvoice; checks: CheckResult[]; warnings: DocumentWarning[] };

// What to check by hand on this invoice. Renders nothing when there is nothing to check.
export function WarningsBanner({ data, checks, warnings }: Props) {
  const missing = missingFields(data);
  const failedChecks = checks.filter((check) => !check.passed);
  if (missing.length === 0 && failedChecks.length === 0 && warnings.length === 0) return null;

  const counts = [
    plural(missing.length, "missing field"),
    plural(failedChecks.length, "failed check"),
    ...(warnings.length > 0 ? [plural(warnings.length, "document warning")] : []),
  ];

  return (
    <section className="banner" aria-label="Needs review">
      <p className="banner-title">Needs review: {counts.join(", ")}</p>
      <ul>
        {warnings.map((warning) => (
          <li key={warning.code}>
            <strong>{WARNING_LABELS[warning.code]}</strong>: {warning.message}
          </li>
        ))}
        {missing.map((field) => (
          <li key={field.label}>
            <strong>{field.label}</strong>: {field.reason}
          </li>
        ))}
        {failedChecks.map((check) => (
          <li key={check.name}>
            <strong>{CHECK_LABELS[check.name]}</strong>: {check.message}
          </li>
        ))}
      </ul>
    </section>
  );
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}
