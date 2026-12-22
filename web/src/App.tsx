import { useCallback, useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { InvoiceDetail } from "./components/InvoiceDetail";
import { InvoiceList } from "./components/InvoiceList";
import { LoadErrorMessage } from "./components/LoadErrorMessage";
import { formatDateTime, INVOICE_CURRENCY } from "./lib/format";
import { loadResults, parseResults, type LoadedResults, type LoadError } from "./lib/loadResults";
import { sortResults } from "./lib/status";

type State = { kind: "loading" } | { kind: "error"; error: LoadError } | ({ kind: "loaded" } & LoadedResults);

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [selectedFile, setSelectedFile] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    const result = await loadResults();
    setState(result.ok ? { kind: "loaded", ...result.value } : { kind: "error", error: result.error });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // "Open results.json": parsed locally, through the same validation as the fetched file.
  async function openFile(file: File) {
    const parsed = parseResults(await file.text());
    setSelectedFile(null);
    setState(
      parsed.ok
        ? { kind: "loaded", output: parsed.output, source: file.name, isSample: false }
        : { kind: "error", error: parsed.error },
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <div>
          <h1>Invoice review</h1>
          {state.kind === "loaded" && (
            <p className="source">
              {state.isSample && <span className="sample-label">Sample data</span>}
              <span className="file-name">{state.source}</span> · run of {formatDateTime(state.output.generatedAt)}
            </p>
          )}
        </div>
        <label className="button file-picker">
          Open results.json
          <input
            type="file"
            accept=".json,application/json"
            className="visually-hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void openFile(file);
              event.target.value = ""; // allow re-opening the same file
            }}
          />
        </label>
      </header>

      <main>
        {state.kind === "loading" && (
          <p className="state" role="status">
            Loading results…
          </p>
        )}
        {state.kind === "error" && <LoadErrorMessage error={state.error} onRetry={() => void load()} />}
        {state.kind === "loaded" && (
          <Review results={state.output.results} selectedFile={selectedFile} onSelect={setSelectedFile} />
        )}
      </main>
    </div>
  );
}

type ReviewProps = {
  results: LoadedResults["output"]["results"];
  selectedFile: string | null;
  onSelect: (file: string) => void;
};

function Review({ results, selectedFile, onSelect }: ReviewProps) {
  if (results.length === 0) return <p className="state">No invoices in this file.</p>;

  const sorted = sortResults(results);
  const current = sorted.find((r) => r.file === selectedFile) ?? sorted[0];
  if (!current) return null;

  return (
    <div className="layout">
      <InvoiceList results={sorted} selectedFile={current.file} currency={INVOICE_CURRENCY} onSelect={onSelect} />
      <ErrorBoundary
        key={current.file}
        fallback={(error) => (
          <section className="detail state-error" role="alert">
            <h2 className="file-name">{current.file}</h2>
            <p>This invoice can't be displayed: {error.message}</p>
          </section>
        )}
      >
        <InvoiceDetail result={current} currency={INVOICE_CURRENCY} />
      </ErrorBoundary>
    </div>
  );
}
