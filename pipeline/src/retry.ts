import { ConnectionError, MistralError, RequestTimeoutError } from "@mistralai/mistralai/models/errors";

export type RetryOptions = {
  maxRetries: number; // retries after the first attempt
  baseDelayMs: number; // first backoff delay, doubled at each retry
  maxDelayMs: number; // cap on any single wait, Retry-After included
};

export const DEFAULT_RETRY: RetryOptions = { maxRetries: 3, baseDelayMs: 1_000, maxDelayMs: 60_000 };

// The API key was refused (401/403): every call would fail the same way, so the run stops.
export class AuthError extends Error {}

// Worth retrying: rate limit, server errors, timeouts, network failures.
// Any other 4xx means the request itself is wrong: retrying won't help.
export function isRetryable(error: unknown): boolean {
  if (error instanceof MistralError) return error.statusCode === 429 || error.statusCode >= 500;
  return error instanceof RequestTimeoutError || error instanceof ConnectionError;
}

// Retry-After is either a number of seconds ("5") or an HTTP date.
export function retryAfterMs(error: unknown): number | null {
  if (!(error instanceof MistralError)) return null;
  const header = error.headers.get("retry-after");
  if (header === null) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds * 1_000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

// Wraps ONE API call (not a whole file, which would pay for OCR again).
// Throws AuthError on 401/403; any other error is rethrown once retries are used up.
export async function withRetry<T>(fn: () => Promise<T>, options: RetryOptions = DEFAULT_RETRY): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof MistralError && (error.statusCode === 401 || error.statusCode === 403)) {
        throw new AuthError(`Mistral refused the API key (HTTP ${error.statusCode}). Check MISTRAL_API_KEY.`);
      }
      if (attempt >= options.maxRetries || !isRetryable(error)) throw error;
      // Exponential backoff + random jitter, so parallel calls don't retry in sync.
      const backoff = options.baseDelayMs * 2 ** attempt + Math.random() * options.baseDelayMs;
      await sleep(Math.min(retryAfterMs(error) ?? backoff, options.maxDelayMs));
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
