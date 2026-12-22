import type { ExtractedInvoice, FileResult } from "@shared/schema";
import { FIELD_LABELS, LINE_LABELS } from "./labels";

export type Badge = "failed" | "needs_review" | "ok";

export const BADGE_LABELS: Record<Badge, string> = {
  failed: "Failed",
  needs_review: "Needs review",
  ok: "OK",
};

export type MissingField = { label: string; reason: string };

// Every field without a value (missing, or printed but not parsed), with its reason.
// No line items at all also counts: the lines and their sum can't be reviewed.
export function missingFields(data: ExtractedInvoice): MissingField[] {
  const missing: MissingField[] = [];
  const add = (label: string, field: { value: string | null; reason: string | null }) => {
    if (field.value === null) missing.push({ label, reason: field.reason ?? "No reason given." });
  };

  add(FIELD_LABELS.supplierName, data.supplierName);
  add(FIELD_LABELS.invoiceNumber, data.invoiceNumber);
  add(FIELD_LABELS.date, data.date);
  add(FIELD_LABELS.totalHT, data.totalHT);
  add(FIELD_LABELS.totalTTC, data.totalTTC);
  if (data.lineItems.length === 0) missing.push({ label: "Line items", reason: "No line items were found." });
  data.lineItems.forEach((line, i) => {
    add(`Line ${i + 1}: ${LINE_LABELS.description}`, line.description);
    add(`Line ${i + 1}: ${LINE_LABELS.quantity}`, line.quantity);
    add(`Line ${i + 1}: ${LINE_LABELS.unitPrice}`, line.unitPrice);
  });
  return missing;
}

// The ONE place that decides an invoice's badge.
export function badgeOf(result: FileResult): Badge {
  if (result.status === "failed") return "failed";
  const hasFailedCheck = result.checks.some((check) => !check.passed);
  if (hasFailedCheck || result.warnings.length > 0 || missingFields(result.data).length > 0) return "needs_review";
  return "ok";
}

const BADGE_ORDER: Record<Badge, number> = { failed: 0, needs_review: 1, ok: 2 };

// Failed first, then Needs review, then OK; by file name within each group.
export function sortResults(results: readonly FileResult[]): FileResult[] {
  return [...results].sort(
    (a, b) => BADGE_ORDER[badgeOf(a)] - BADGE_ORDER[badgeOf(b)] || a.file.localeCompare(b.file),
  );
}

export function countBadges(results: readonly FileResult[]): Record<Badge, number> {
  const counts: Record<Badge, number> = { failed: 0, needs_review: 0, ok: 0 };
  for (const result of results) counts[badgeOf(result)]++;
  return counts;
}
