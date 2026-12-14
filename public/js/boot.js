import { loadingScreen, formatBytes } from './ui/loading-screen.js';
import { startMenuBoot } from './boot/menu-boot.js';

// Ultra-lean startup: boot.js loads only the minimal main menu shell (~11
// modules; 1 tiny chunk when bundled). Account/career hydration consumes the
// parallel /api/bootstrap fetch without blocking first paint, Play actions are
// enabled immediately, and match systems / Three.js / Blender models / audio
// warm concurrently in the background.
const startedAt = performance.now();
const moduleCount = Number(document.querySelector('meta[name="vb-module-count"]')?.content) || 0;
const boot = { startedAt, readyMs: 0, menuReadyMs: 0, phases: {}, modules: { done: 0, total: moduleCount, bytes: 0 } };
window.__vbBoot = boot;

loadingScreen?.show('boot', { status: 'Loading menu…' });

let observer = null;
const countModules = (entries) => {
  for (const entry of entries) {
    if (!/\.js(\?|$)/.test(entry.name)) continue;
    boot.modules.done++;
    boot.modules.bytes += entry.transferSize || entry.encodedBodySize || 0;
  }
  const { done, total, bytes } = boot.modules;
  const size = formatBytes(bytes);
  loadingScreen?.step('modules', {
    done,
    total: total || Math.max(done, 1),
    detail: `${done}${total ? ` / ${total}` : ''} MODULES${size ? ` · ${size}` : ''}`,
  });
};
try {
  countModules(performance.getEntriesByType('resource'));
  observer = new PerformanceObserver((list) => countModules(list.getEntries()));
  observer.observe({ type: 'resource', buffered: false });
} catch { /* progress detail is optional */ }

try {
  boot.phases.modules = Math.round(performance.now() - startedAt);
  startMenuBoot();
  observer?.disconnect();
} catch (error) {
  observer?.disconnect();
  console.error('[vb] startup failed:', error);
  loadingScreen?.fail('The game could not start. Check your connection and reload.');
}
