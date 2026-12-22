import type { LoadError } from "../lib/loadResults";

const TITLES: Record<LoadError["kind"], string> = {
  not_loaded: "The results file could not be loaded",
  invalid_json: "The results file is not valid JSON",
  schema: "The results file doesn't match the expected format",
};

export function LoadErrorMessage({ error, onRetry }: { error: LoadError; onRetry: () => void }) {
  return (
    <section className="state state-error" role="alert">
      <h2>{TITLES[error.kind]}</h2>
      {error.kind === "not_loaded" && (
        <p>
          {error.message} Run the pipeline, then <code>npm run results</code> in <code>web/</code>.
        </p>
      )}
      {error.kind === "invalid_json" && <p>{error.message}</p>}
      {error.kind === "schema" && (
        <>
          <p>First problems found:</p>
          <ul>
            {error.issues.map((issue) => (
              <li key={issue}>
                <code>{issue}</code>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="button" onClick={onRetry}>
        Retry
      </button>
    </section>
  );
}
