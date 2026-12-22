import { useId } from "react";
import { CheckNameSchema, type CheckResult } from "@shared/schema";
import { CHECK_LABELS } from "../lib/labels";

// Every check the pipeline can run. A check absent from `checks` was skipped because
// its data was missing: it is shown as "Not run", in grey, never as passed.
export function ChecksPanel({ checks }: { checks: CheckResult[] }) {
  const titleId = useId();

  return (
    <section className="section" aria-labelledby={titleId}>
      <h3 id={titleId}>Checks</h3>
      {checks.length === 0 && <p className="muted">No check could run: the data they need is missing.</p>}
      <ul className="checks">
        {CheckNameSchema.options.map((name) => {
          const check = checks.find((c) => c.name === name);
          if (!check) {
            return (
              <li key={name} className="check check-skipped">
                <span className="check-status">Not run</span>
                <span className="check-name">{CHECK_LABELS[name]}</span>
                <p className="check-message">Not run: missing data.</p>
              </li>
            );
          }
          return (
            <li key={name} className={check.passed ? "check check-passed" : "check check-failed"}>
              <span className="check-status">
                <span aria-hidden="true">{check.passed ? "✓" : "✗"} </span>
                {check.passed ? "Passed" : "Failed"}
              </span>
              <span className="check-name">{CHECK_LABELS[name]}</span>
              <p className="check-message">{check.message}</p>
              <dl className="check-values">
                <div>
                  <dt>Expected</dt>
                  <dd>{check.expected}</dd>
                </div>
                <div>
                  <dt>Actual</dt>
                  <dd>{check.actual}</dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
