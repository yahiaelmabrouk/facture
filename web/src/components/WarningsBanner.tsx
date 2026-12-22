import type { CheckResult, ExtractedInvoice } from "@shared/schema";
import { CHECK_LABELS } from "../lib/labels";
import { missingFields } from "../lib/status";

// What to check by hand on this invoice. Renders nothing when there is nothing to check.
export function WarningsBanner({ data, checks }: { data: ExtractedInvoice; checks: CheckResult[] }) {
  const missing = missingFields(data);
  const failedChecks = checks.filter((check) => !check.passed);
  if (missing.length === 0 && failedChecks.length === 0) return null;

  return (
    <section className="banner" aria-label="Needs review">
      <p className="banner-title">
        Needs review: {plural(missing.length, "missing field")}, {plural(failedChecks.length, "failed check")}
      </p>
      <ul>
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
