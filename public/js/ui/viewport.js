/**
 * The window size and a cheap moment to measure the page. Reading a size or a rect after a DOM write makes the
 * browser lay the page out on the spot, and the frame's later writes make it do that again.
 */
const browser = typeof globalThis.addEventListener === 'function';
let width = 0, height = 0, known = false;

function measure() {
  width = globalThis.innerWidth || 0;
  height = globalThis.innerHeight || 0;
  known = browser;
}

/** `innerWidth` and `innerHeight` as the window has them, read once per resize. */
export const viewport = {
  get innerWidth() { if (!known) measure(); return width; },
  get innerHeight() { if (!known) measure(); return height; },
};
// Capture: every other resize listener already sees the new size.
if (browser) for (const type of ['resize', 'orientationchange']) globalThis.addEventListener(type, () => { known = false; }, true);

const waiting = [];
let channel = null;

/** Run `fn` once the current frame is laid out and drawn, when sizes and rects are known. At once outside a browser. */
export function afterLayout(fn) {
  if (!browser || typeof MessageChannel !== 'function') { fn(); return; }
  if (!channel) {
    channel = new MessageChannel();
    channel.port1.onmessage = () => { for (const run of waiting.splice(0)) run(); };
  }
  if (waiting.push(fn) === 1) channel.port2.postMessage(0);
}
