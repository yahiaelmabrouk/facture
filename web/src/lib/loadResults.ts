import { RunOutputSchema, type RunOutput } from "@shared/schema";

export type LoadError =
  | { kind: "not_loaded"; message: string }
  | { kind: "invalid_json"; message: string }
  | { kind: "schema"; issues: string[] };

export type LoadedResults = { output: RunOutput; source: string; isSample: boolean };

type Parsed = { ok: true; output: RunOutput } | { ok: false; error: LoadError };

// Same validation for fetched and opened files: JSON first, then the pipeline's Zod schema.
export function parseResults(text: string): Parsed {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: { kind: "invalid_json", message: error instanceof Error ? error.message : String(error) } };
  }

  const parsed = RunOutputSchema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`);
    return { ok: false, error: { kind: "schema", issues } };
  }
  return { ok: true, output: parsed.data };
}

// Loads results.json, or the committed sample when there is no real file yet.
export async function loadResults(
  fetchFn: typeof fetch = fetch,
): Promise<{ ok: true; value: LoadedResults } | { ok: false; error: LoadError }> {
  const base = import.meta.env.BASE_URL;
  const realText = await fetchJsonText(fetchFn, `${base}results.json`);
  const text = realText ?? (await fetchJsonText(fetchFn, `${base}results.sample.json`));
  if (text === null) {
    return {
      ok: false,
      error: { kind: "not_loaded", message: "results.json could not be loaded, and no sample data was found." },
    };
  }

  const parsed = parseResults(text);
  if (!parsed.ok) return parsed;
  const isSample = realText === null;
  return { ok: true, value: { output: parsed.output, source: isSample ? "results.sample.json" : "results.json", isSample } };
}

// null when the file is missing. Vite's dev server can answer a missing file with
// index.html (status 200), so the content type must be JSON too.
async function fetchJsonText(fetchFn: typeof fetch, url: string): Promise<string | null> {
  try {
    const response = await fetchFn(url, { cache: "no-store" });
    const isJson = (response.headers.get("content-type") ?? "").includes("json");
    return response.ok && isJson ? await response.text() : null;
  } catch {
    return null;
  }
}
