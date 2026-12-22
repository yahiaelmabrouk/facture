import { useId, type ReactNode } from "react";
import type { FileResult, Provenance } from "@shared/schema";
import { FIELD_LABELS, REASON_LABELS, STAGE_LABELS, TEXT_LAYER_LABELS } from "../lib/labels";
import { badgeOf } from "../lib/status";
import { ChecksPanel } from "./ChecksPanel";
import { FieldValue } from "./FieldValue";
import { LineItemsTable } from "./LineItemsTable";
import { StatusBadge } from "./StatusBadge";
import { WarningsBanner } from "./WarningsBanner";

export function InvoiceDetail({ result, currency }: { result: FileResult; currency: string | null }) {
  const titleId = useId();

  return (
    <article className="detail" aria-labelledby={titleId}>
      <header className="detail-header">
        <h2 id={titleId} className="file-name">
          {result.file}
        </h2>
        <StatusBadge badge={badgeOf(result)} />
      </header>

      {result.status === "failed" ? (
        <FailureDetails error={result.error} />
      ) : (
        <>
          <SourceLine provenance={result.provenance} />
          <WarningsBanner data={result.data} checks={result.checks} warnings={result.warnings} />

          <section className="section" aria-label="Invoice fields">
            <dl className="fields">
              <Field label={FIELD_LABELS.supplierName}>
                <FieldValue field={result.data.supplierName} />
              </Field>
              <Field label={FIELD_LABELS.invoiceNumber}>
                <FieldValue field={result.data.invoiceNumber} />
              </Field>
              <Field label={FIELD_LABELS.date}>
                <FieldValue field={result.data.date} kind="date" />
              </Field>
              <Field label={FIELD_LABELS.totalHT}>
                <FieldValue field={result.data.totalHT} kind="amount" currency={currency} />
              </Field>
              <Field label={FIELD_LABELS.totalTTC}>
                <FieldValue field={result.data.totalTTC} kind="amount" currency={currency} />
              </Field>
            </dl>
          </section>

          <LineItemsTable lines={result.data.lineItems} currency={currency} />
          <ChecksPanel checks={result.checks} />
        </>
      )}
    </article>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

// Traceability: how this file was read. The model names are for whoever checks a disputed value.
function SourceLine({ provenance }: { provenance: Provenance }) {
  const howRead = TEXT_LAYER_LABELS[provenance.textLayer];
  const parts = [
    plural(provenance.pageCount, "page"),
    ...(howRead ? [howRead] : []),
    `read by ${provenance.ocrModel}, extracted by ${provenance.extractModel}`,
  ];
  return <p className="provenance">{parts.join(" · ")}</p>;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

// A failed invoice has no data: show where and why it failed, not empty fields.
function FailureDetails({ error }: { error: Extract<FileResult, { status: "failed" }>["error"] }) {
  return (
    <section className="failure" aria-label="Why this invoice failed">
      <p className="failure-title">This invoice could not be processed.</p>
      <dl className="fields">
        <Field label="Step">{STAGE_LABELS[error.stage]}</Field>
        <Field label="Reason">{REASON_LABELS[error.reason]}</Field>
      </dl>
      <p className="failure-details-label">Error details</p>
      <pre className="failure-message">{error.message}</pre>
    </section>
  );
}
