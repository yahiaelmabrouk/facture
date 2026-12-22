import { useId } from "react";
import type { ExtractedInvoice } from "@shared/schema";
import { LINE_LABELS } from "../lib/labels";
import { FieldValue } from "./FieldValue";

type Props = { lines: ExtractedInvoice["lineItems"]; currency: string | null };

export function LineItemsTable({ lines, currency }: Props) {
  const titleId = useId();

  return (
    <section className="section" aria-labelledby={titleId}>
      <h3 id={titleId}>Line items</h3>
      {lines.length === 0 ? (
        <p className="muted">No line items were found.</p>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col" className="num">
                  #
                </th>
                <th scope="col">{LINE_LABELS.description}</th>
                <th scope="col" className="num">
                  {LINE_LABELS.quantity}
                </th>
                <th scope="col" className="num">
                  {LINE_LABELS.unitPrice}
                </th>
                <th scope="col" className="num">
                  {LINE_LABELS.total}
                </th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={i}>
                  <td className="num muted">{i + 1}</td>
                  <td>
                    <FieldValue field={line.description} />
                  </td>
                  <td className="num">
                    <FieldValue field={line.quantity} kind="quantity" />
                  </td>
                  <td className="num">
                    <FieldValue field={line.unitPrice} kind="amount" currency={currency} />
                  </td>
                  <td className="num">
                    <FieldValue field={line.total} kind="amount" currency={currency} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
