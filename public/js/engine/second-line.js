// The second socket of a game (server/protocol/tick-lines.js says why). It only ever helps:
// the game runs on the first one alone until this one is up, and again whenever it is lost.

const RETRY_MS = [1000, 3000, 10_000, 30_000];
/** A line that held this long starts over with the short retries. */
const STEADY_MS = 30_000;
/** Unsent messages: this line is stuck. It may not skip any, so it is replaced. */
const MAX_UNSENT_BYTES = 48 * 1024;

export class SecondLine {
  /** `onChange(up)`: a new socket is up, or it is gone; `onText(text)`: a frame for the game. */
  constructor({ url, key, onChange, onText }) {
    Object.assign(this, { url, key, onChange, onText });
    this.ws = null;
    this.up = false;
    this.tries = 0;
    this.timer = null;
    this.closed = false;
    this._open();
  }

  _open() {
    this.timer = null;
    let ws;
    try { ws = new globalThis.WebSocket(this.url); } catch { return; }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      try { ws.send(JSON.stringify({ t: 'line', key: this.key })); } catch { return; }
      // From here on it carries every message, in order, like the first line.
      this.up = true;
      this.upAt = performance.now();
      this.onChange(true);
    };
    ws.onmessage = ({ data }) => { if (this.ws === ws && typeof data === 'string') this.onText(data); };
    // 4011: the server does not know the game (any more).
    ws.onclose = (event) => { if (this.ws === ws) this._lost(event?.code !== 4011); };
  }

  _lost(again) {
    if (this.up && performance.now() - this.upAt > STEADY_MS) this.tries = 0;
    this._drop();
    if (this.closed || !again) return;
    this.timer = setTimeout(() => this._open(), RETRY_MS[Math.min(this.tries++, RETRY_MS.length - 1)]);
    this.timer?.unref?.();
  }

  _drop() {
    const ws = this.ws;
    this.ws = null;
    if (this.up) this.onChange(this.up = false);
    if (!ws) return;
    ws.onopen = ws.onmessage = null;
    try { ws.close(1000, 'bye'); } catch { /* already down */ }
  }

  send(text) {
    if (!this.up || this.ws.readyState !== 1) return;
    try { this.ws.send(text); } catch { /* onclose follows */ }
    if (this.ws.bufferedAmount > MAX_UNSENT_BYTES) this._lost(true);
  }

  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this._drop();
  }
}
