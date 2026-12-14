// Single-RTT startup hydration: consumes the inline `<head>` bootstrap fetch
// (`window.__VB_BOOTSTRAP__`) if present, or issues `GET /api/bootstrap` once,
// falling back transparently to parallel `/api/account` + `/api/career` on
// servers that predate `/api/bootstrap`.

let bootstrapPromise = null;

async function fetchJson(url, timeoutMs) {
  try {
    const res = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      signal: typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

async function loadBootstrap() {
  const inline = typeof globalThis !== 'undefined' ? globalThis.__VB_BOOTSTRAP__ : null;
  if (inline && typeof inline.then === 'function') {
    try {
      const payload = await inline;
      if (payload && typeof payload === 'object') return payload;
    } catch { /* fall through */ }
  }
  const direct = await fetchJson('/api/bootstrap', 8000);
  if (direct && typeof direct === 'object') return direct;
  // Backward-compatible fallback for servers/mocks without /api/bootstrap.
  const [account, career] = await Promise.all([
    fetchJson('/api/account', 8000),
    fetchJson('/api/career', 5000),
  ]);
  if (!account && !career) return null;
  return { version: null, account, career, keybindings: null };
}

/** One shared bootstrap promise per page; never rejects (resolves null on transport failure). */
export function getBootstrap() {
  bootstrapPromise ??= loadBootstrap().catch(() => null);
  return bootstrapPromise;
}

/** Read build metadata synchronously from `<meta name="vb-build">` if injected by static.js. */
export function readInlineBuildInfo() {
  try {
    const raw = typeof document !== 'undefined'
      ? document.querySelector('meta[name="vb-build"]')?.getAttribute('content')
      : null;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}
