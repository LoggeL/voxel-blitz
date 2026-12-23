/** The browser's own work in a perf-bench scene: a Chrome trace, the DOM writes, the layers and the running animations. */

const WATCH = `(() => {
  const name = el => !el ? '?' : el.nodeType === 3 ? name(el.parentElement) + ' (text)' : (el.id ? '#' + el.id : el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\\s+/)[0] : ''));
  const D = window.__domWatch = { writes: new Map(), frames: 0 };
  const add = key => D.writes.set(key, (D.writes.get(key) || 0) + 1);
  D.observer = new MutationObserver(list => { for (const m of list) add(m.type === 'attributes' ? name(m.target) + ' @' + m.attributeName : name(m.target) + ' ' + m.type); });
  D.observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
  D.reads = new Map();
  const count = (proto, prop, label) => { const d = Object.getOwnPropertyDescriptor(proto, prop); if (!d) return; D.undo = D.undo || []; D.undo.push(() => Object.defineProperty(proto, prop, d));
    const note = () => { const at = (new Error().stack || '').split('\\n').slice(3, 5).map(l => l.trim().replace(/^at /, '').replace(/https?:\\/\\/[^/]+\\//, '')).join(' < '); const k = label + ' ' + at; D.reads.set(k, (D.reads.get(k) || 0) + 1); };
    Object.defineProperty(proto, prop, d.get ? { ...d, get() { note(); return d.get.call(this); } } : { ...d, value(...a) { note(); return d.value.apply(this, a); } }); };
  for (const p of ['clientWidth', 'clientHeight', 'scrollTop', 'getBoundingClientRect', 'querySelectorAll', 'getClientRects', 'scrollHeight']) count(Element.prototype, p, p);
  for (const p of ['offsetWidth', 'offsetHeight', 'offsetLeft', 'offsetTop']) count(HTMLElement.prototype, p, p);
  for (const p of ['querySelectorAll']) count(Document.prototype, p, 'document.' + p);
  for (const p of ['getComputedStyle', 'innerWidth', 'innerHeight']) count(window, p, p);
})()`;
const REPORT = `(() => {
  const D = window.__domWatch; D.observer.disconnect(); for (const f of D.undo || []) f();
  const top = map => [...map].sort((a, b) => b[1] - a[1]).slice(0, 70);
  const name = el => el ? (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className?.baseVal ?? el.className).trim().split(/\\s+/).join('.')) : '?';
  const animations = document.getAnimations().filter(a => a.playState === 'running').map(a => name(a.effect?.target) + (a.effect?.pseudoElement || '') + ' ' + (a.animationName || a.transitionProperty || '') + (a.effect?.getTiming().iterations === Infinity ? ' forever' : ''));
  const visible = el => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight; };
  const costly = [];
  for (const el of document.querySelectorAll('body *')) { if (!visible(el)) continue; const c = getComputedStyle(el), r = el.getBoundingClientRect(), f = [];
    if (c.backdropFilter && c.backdropFilter !== 'none') f.push('backdrop ' + c.backdropFilter); if (c.filter !== 'none') f.push('filter ' + c.filter); if (c.mixBlendMode !== 'normal') f.push('blend ' + c.mixBlendMode); if (c.willChange !== 'auto') f.push('will-change ' + c.willChange);
    if (c.maskImage && c.maskImage !== 'none') f.push('mask'); if (c.clipPath !== 'none') f.push('clip-path');
    if (f.length) costly.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' ' + f.join('; ')); }
  return { writes: top(D.writes), reads: top(D.reads), animations, costly, elements: document.querySelectorAll('*').length };
})()`;

export async function startDomTrace(page) {
  page.layers = [];
  await page.send('LayerTree.enable').catch(() => {});
  await page.send('Tracing.start', { transferMode: 'ReportEvents', categories: ['devtools.timeline', 'cc', 'viz', 'gpu', 'blink', 'toplevel', 'disabled-by-default-devtools.timeline.stack',
    // Why styles were recalculated; costs a lot itself, so only on request.
    ...(process.env.PERF_TRACE_INVALIDATION ? ['disabled-by-default-devtools.timeline.invalidationTracking'] : [])].join(',') });
}

export async function stopDomTrace(page, watchMs = 1200) {
  await page.send('Tracing.end', {}, 120_000); // A loaded machine takes its time to hand over 40 MB.
  for (const until = Date.now() + 30_000; Date.now() < until && !page.events.some(e => e.method === 'Tracing.tracingComplete');) await new Promise(r => setTimeout(r, 50));
  const events = page.events.filter(e => e.method === 'Tracing.dataCollected').flatMap(e => e.params.value);
  const layers = page.events.filter(e => e.method === 'LayerTree.layerTreeDidChange' && e.params.layers).at(-1)?.params.layers ?? [];
  page.events = page.events.filter(e => !/^(Tracing|LayerTree)\./.test(e.method));
  await page.send('LayerTree.disable').catch(() => {});
  // The write counter slows the page, so it watches after the trace.
  await page.evaluate(WATCH); await new Promise(r => setTimeout(r, watchMs));
  const dom = await page.evaluate(REPORT);
  dom.layers = layers.filter(l => l.drawsContent).map(l => `${Math.round(l.width)}x${Math.round(l.height)} paints ${l.paintCount}`);
  return { events, dom };
}

/** Self time per event name and thread, in ms per animation frame. */
export function summarizeTrace(events, frames) {
  const threads = new Map();
  for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args.name);
  const lanes = new Map();
  for (const e of events) if (e.ph === 'X' && e.dur > 0) { const k = `${e.pid}:${e.tid}`; if (!lanes.has(k)) lanes.set(k, []); lanes.get(k).push(e); }
  const out = {};
  for (const [key, list] of lanes) {
    list.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    const total = new Map(), self = new Map(), count = new Map(), stack = [];
    for (const e of list) {
      while (stack.length && stack.at(-1).ts + stack.at(-1).dur <= e.ts) stack.pop();
      if (!stack.some(s => s.name === e.name)) total.set(e.name, (total.get(e.name) ?? 0) + e.dur);
      self.set(e.name, (self.get(e.name) ?? 0) + e.dur); count.set(e.name, (count.get(e.name) ?? 0) + 1);
      if (stack.length) self.set(stack.at(-1).name, self.get(stack.at(-1).name) - e.dur);
      stack.push(e);
    }
    const busy = [...self.values()].reduce((a, b) => a + b, 0);
    if (busy / 1000 / frames < 0.05) continue;
    const name = `${threads.get(key) ?? key}`, id = out[name] ? `${name} ${key}` : name;
    out[id] = { busy: +(busy / 1000 / frames).toFixed(2), top: Object.fromEntries([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([n, v]) => [n, `self ${(v / 1000 / frames).toFixed(3)} total ${((total.get(n) ?? 0) / 1000 / frames).toFixed(3)} x${(count.get(n) / frames).toFixed(1)}`])) };
  }
  const main = out.CrRendererMain?.top ?? {};
  const pick = n => { const m = /total ([\d.]+) x([\d.]+)/.exec(main[n] ?? ''); return m ? [+m[1], +m[2]] : null; };
  return { main: Object.fromEntries(['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'Commit', 'FunctionCall'].map(n => [n, pick(n)]).filter(([, v]) => v)), threads: out };
}
