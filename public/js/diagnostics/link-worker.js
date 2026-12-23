// Latency samples to the game server from a worker, so a busy page cannot delay them.
//   in:  { type: 'start', pingUrl, streamUrl, pings, everyMs, streamMs }
//   out: { type: 'ping', index, ...sample } (link-probe.js) per sample, then { type: 'done', downMbit }
import { probe } from './link-probe.js';

async function stream(url, limitMs) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), limitMs);
  let bytes = 0, first = 0, headAt = 0, from = null, last = null;
  try {
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: stop.signal });
    if (!response.ok || !response.body) return null;
    headAt = performance.now();
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      last = performance.now();
      if (from === null) { from = last; first = value.byteLength; } // the first block only starts the clock
      else bytes += value.byteLength;
    }
  } catch { /* the time is up, or the line broke: what arrived counts */ } finally { clearTimeout(timer); }
  if (from === null) return null;
  // Everything in one block: count from the reply's head instead.
  return bytes ? bytes * 8 / 1000 / Math.max(1, last - from) : first * 8 / 1000 / Math.max(1, last - headAt);
}

self.onmessage = async ({ data }) => {
  if (data?.type !== 'start') return;
  const { pingUrl, streamUrl, pings, everyMs, streamMs } = data;
  const running = [];
  for (let i = 0; i < pings; i++) {
    running.push(probe(pingUrl, `w${i}`).then((sample) => {
      self.postMessage({ type: 'ping', index: i, ...sample });
    }));
    await new Promise(resolve => setTimeout(resolve, everyMs));
  }
  const downMbit = streamUrl ? await stream(streamUrl, streamMs) : null;
  // Late replies get the rest of the download's time; what is still open then is lost.
  await Promise.race([Promise.allSettled(running), new Promise(resolve => setTimeout(resolve, 1500))]);
  self.postMessage({ type: 'done', downMbit });
};
