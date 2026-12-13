// GET with automatic retry for transient shared-hosting glitches.
//
// Under concurrent load (report cards, classement, PV ... fan out many requests) the remote MySQL
// account can refuse a new connection; the backend then answers HTTP 200 (or 5xx) with a plain-text /
// HTML PHP error body instead of JSON. Every *Reader swallows a JSON parse failure into an empty
// result, so such a glitch used to look exactly like "no data" and silently changed computed
// averages (e.g. a subject/competence list coming back empty). This helper re-sends the request a
// few times when the body is clearly not JSON, so the caller only ever sees a real answer.
const MAX_ATTEMPTS = 6;
const BASE_DELAY_MS = 500;

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const looksLikeServerGlitch = (status: number, body: string): boolean => {
  if (status >= 500) {
    return true;
  }
  const trimmed = body.trimStart();
  if (trimmed === "") {
    return status !== 204;
  }
  const first = trimmed[0];
  // Valid JSON payloads handled by the readers are objects, arrays, or bare scalars (true/null/numbers).
  return first === "<" || trimmed.startsWith("SQLSTATE");
};

export const fetchGetWithRetry = async (url: string, init?: RequestInit): Promise<Response> => {
  let lastError: unknown;
  let lastResponse: Response | null = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(url, init);
      const body = await response.clone().text();
      if (!looksLikeServerGlitch(response.status, body)) {
        return response;
      }
      lastResponse = response;
    } catch (error) {
      lastError = error;
    }
    if (attempt < MAX_ATTEMPTS) {
      await delay(BASE_DELAY_MS * attempt + Math.floor(Math.random() * 250));
    }
  }
  if (lastResponse) {
    return lastResponse;
  }
  throw lastError;
};
