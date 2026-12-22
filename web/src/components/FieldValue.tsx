import type { AmountField, TextField } from "@shared/schema";
import { formatAmount, formatDate } from "../lib/format";

type Props = {
  field: TextField | AmountField;
  kind?: "text" | "date" | "amount" | "quantity";
  currency?: string | null;
  compact?: boolean; // list rows: chip only, the reason is shown in the detail
};

// The only component that renders an extracted value. A null value is never shown as
// "", "-", 0 or "N/A": it gets a visible chip and its reason.
export function FieldValue({ field, kind = "text", currency = null, compact = false }: Props) {
  const isNumber = kind === "amount" || kind === "quantity";

  if (field.value !== null) {
    return <span className={isNumber ? "value amount" : "value"}>{display(field.value, kind, currency)}</span>;
  }

  const reason = field.reason ?? "No reason given.";
  const unparsedRaw = "raw" in field ? field.raw : null;

  return (
    <span className="value value-uncertain" title={compact ? reason : undefined}>
      {unparsedRaw !== null && <span className="raw">{unparsedRaw}</span>}
      <span className="chip chip-warning">{unparsedRaw !== null ? "Not parsed" : "Missing"}</span>
      {!compact && <span className="reason">{reason}</span>}
    </span>
  );
}

function display(value: string, kind: NonNullable<Props["kind"]>, currency: string | null): string {
  switch (kind) {
    case "date":
      return formatDate(value);
    case "amount":
      return formatAmount(value, currency);
    case "quantity":
      return formatAmount(value, null, 0);
    case "text":
      return value;
  }
}
