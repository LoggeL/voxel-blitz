/** Replies slower than this count as lost. */
export const PROBE_TIMEOUT_MS = 4000;

/** One round trip to the server's ping route. The browser's own network timing wins over the clock around fetch(). */
export async function probe(url, id) {
  const target = new URL(`${url}?n=${id}`, globalThis.location?.href);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PROBE_TIMEOUT_MS);
  const from = performance.now();
  try {
    const response = await fetch(target, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
    const seenMs = performance.now() - from;
    // Too many checks at once, or a server from before this route: no statement about the line.
    if (!response.ok) return { ok: false, refused: true };
    const load = await response.json().catch(() => null);
    const entry = performance.getEntriesByName(target.href).at(-1);
    const wireMs = entry ? entry.responseStart - entry.requestStart : 0;
    return { ok: true, seenMs, wireMs: wireMs > 0 && wireMs <= seenMs + 1 ? wireMs : seenMs, load };
  } catch {
    return { ok: false };
  } finally { clearTimeout(timer); }
}
