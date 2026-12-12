#!/usr/bin/env node
/**
 * Muted CDP captures of the weapon wheel over the static Conquest HUD fixture
 * page (public/conquest-hud-capture.html, window.__cq.wheel): the real wheel
 * overlay fed by the session WeaponWheelController with each kit's
 * authoritative owned list and issued ammo. All Conquest classes, equipment
 * and the TDM category wheel are covered. No live match, no audio.
 *
 *   node tools/conquest-weapon-wheel-capture.mjs [--out <dir>] [--sizes desktop,portrait,landscape,laptop,tiny,short]
 *
 * Fails on browser errors, hidden or overlapping controls, a broken icon,
 * an unexpected kit, or a mismatch between the visible and selected item.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer } from './lib/server-process.mjs';
import { CAPTURE_SIZES } from './conquest-hud-capture.mjs';
import { WHEEL_SEGMENT_LIMIT } from '../public/js/ui/weapon-wheel.js';
import { FREE_WEAPON_IDS } from '../shared/combatmath.js';
import { KIT_IDS } from '../shared/conquest-contract.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const arg = (name, fallback = null) => {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const outDir = path.resolve(root, arg('--out', 'docs/design/conquest/weapon-wheel/captures'));
const viewports = {
  ...CAPTURE_SIZES,
  laptop: { width: 1280, height: 720, mobile: false, touch: false },
  tiny: { width: 320, height: 568, mobile: true, touch: true },
  short: { width: 568, height: 320, mobile: true, touch: true },
};
const sizes = arg('--sizes', 'desktop,portrait,landscape').split(',').map(s => s.trim());
for (const size of sizes) if (!Object.hasOwn(viewports, size)) throw new Error(`Unknown viewport: ${size}`);

/** Wheel cases: kit, variant, gadget choice, mode, equipped role and hovered segment. */
const CASES = Object.freeze([
  { id: 'engineer-at', kit: 'engineer', variant: 0, gadget: 0, current: 'primary', hover: 1 },
  { id: 'engineer-aa', kit: 'engineer', variant: 1, gadget: 1, current: 'gadget', hover: 1 },
  { id: 'engineer-fpv', kit: 'engineer', gadget: 2, hover: 1 },
  { id: 'assault', kit: 'assault', variant: 0, current: 'primary', hover: 2 },
  { id: 'medic', kit: 'medic', hover: 1 },
  { id: 'grenadier', kit: 'grenadier', hover: 0 },
  { id: 'pyro', kit: 'pyro', hover: 0 },
  { id: 'marksman', kit: 'marksman', hover: 0 },
  { id: 'raider', kit: 'raider', hover: 0 },
  { id: 'recon', kit: 'recon', variant: 1, hover: 0 },
  { id: 'support-minigun', kit: 'support', variant: 1, current: 'sidearm', hover: 0 },
  { id: 'support-mortar', kit: 'support', variant: 0, gadget: 1, current: 'primary', hover: 1 },
  { id: 'tdm-full', kit: 'assault', mode: 'tdm', current: 'primary', hover: 1 },
  { id: 'tdm-quarry', kit: 'grenadier', mode: 'tdm', equippedId: 'quarry', highlightId: 'quarry', hover: 4 },
]);
for (const kit of KIT_IDS) {
  if (!CASES.some(item => !item.mode && item.kit === kit)) throw new Error(`Missing wheel case for class ${kit}`);
}

/** Expected kit segments (role caption, kit-relative key badge) per Conquest case, clockwise from the top. */
const personal = [['PRIMARY', '1'], ['SIDEARM', '2'], ['MELEE', '4']];
const withGadget = name => [personal[0], [`GADGET · ${name}`, '3'], ...personal.slice(1)];
const EXPECTED = Object.freeze({
  'engineer-at': withGadget('AT'),
  'engineer-aa': withGadget('AA'),
  'engineer-fpv': withGadget('FPV'),
  medic: withGadget('MED'),
  assault: personal, grenadier: personal, pyro: personal, marksman: personal, raider: personal, recon: personal,
  'support-minigun': withGadget('AMMO'),
  'support-mortar': withGadget('MORTAR'),
});
/** What a flick to each segment equips with the melee drawn (melee itself is already current). */
const FLICK = Object.freeze({
  'engineer-at': ['smg', 'rocket', 'revolver', null],
  'engineer-aa': ['shotgun', 'stinger', 'revolver', null],
  'engineer-fpv': ['smg', 'fpv', 'revolver', null],
  assault: ['rifle', 'revolver', null],
  medic: ['smg', 'medcrate', 'revolver', null],
  grenadier: ['quarry', 'revolver', null],
  pyro: ['flamethrower', 'revolver', null],
  marksman: ['lance', 'revolver', null],
  raider: ['glaive', 'revolver', null],
  recon: ['longarc', 'revolver', null],
  'support-minigun': ['minigun', 'ammocrate', 'revolver', null],
  // The MORTAR segment places the mortar (onDeployable) instead of drawing a weapon.
  'support-mortar': ['lmg', 'mortar', 'revolver', null],
});

const server = startServer({ entry: 'tools/capture-server.mjs', failureContext: 'conquest weapon wheel capture' });
let browser = null;
const report = { generated: new Date().toISOString(), sizes: {}, problems: [], errors: [] };
try {
  await mkdir(outDir, { recursive: true });
  const port = await server.port;
  const renderer = process.platform === 'darwin'
    ? { softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] } : {};
  browser = await launchCdpSession(`http://127.0.0.1:${port}/conquest-hud-capture.html`, {
    width: 1440, height: 1037, ...renderer,
  });
  const page = browser.page;
  await page.waitFor('window.__cq?.ready === true', { label: 'capture page ready' });
  // Capture the settled design independently of the compositor's frame rate.
  await page.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  await page.evaluate('document.fonts.ready.then(() => true)');
  for (const sizeId of sizes) {
    const size = viewports[sizeId];
    await page.send('Emulation.setDeviceMetricsOverride', { width: size.width, height: size.height, deviceScaleFactor: 1, mobile: size.mobile });
    await page.send('Emulation.setTouchEmulationEnabled', size.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    report.sizes[sizeId] = [];
    for (const item of CASES) {
      const info = await page.evaluate(`window.__cq.wheel(${JSON.stringify({ ...item, touch: size.touch })}).then(({ flick, ...rest }) => rest)`);
      // Let the icon images decode before the screenshot.
      await page.evaluate(`Promise.all([...document.querySelectorAll('#weapon-wheel img')].map(img => img.decode().catch(() => {})))`);
      const { slots, cards, hub, missing, overflow } = await page.evaluate(`(() => {
        const root = document.getElementById('weapon-wheel');
        const boxes = selector => [...root.querySelectorAll(selector)].map(node => {
          const r = node.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom,
            hl: node.classList.contains('is-hl'), id: node.dataset.weaponId,
            selected: node.getAttribute('aria-selected') === 'true',
            keyVisible: !!node.querySelector('.vb-wheel-key')?.offsetWidth,
            ammo: node.querySelector('.vb-wheel-ammo')?.textContent,
            members: node.dataset.members?.split(' ') || [], text: node.innerText.replace(/\\s+/g, ' ').trim() };
        });
        const labels = root.querySelectorAll('.vb-wheel-card .vb-wheel-name, .vb-wheel-hub-name, .vb-wheel-hub-cls, .vb-wheel-hub-hint');
        const overflow = [...labels].filter(node => {
          if (!node.offsetWidth) return false;
          const r = node.getBoundingClientRect(), box = node.parentElement.getBoundingClientRect();
          return r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1;
        }).map(node => node.textContent);
        return { slots: boxes('.vb-wheel-slot'), cards: boxes('.vb-wheel-tray:not(.hidden) .vb-wheel-card'),
          hub: { id: root.querySelector('.vb-wheel-hub-icon')?.dataset.weaponId,
            ammo: root.querySelector('.vb-wheel-hub-ammo')?.textContent }, overflow,
          missing: [...root.querySelectorAll('img')].some(img => img.offsetWidth && !img.naturalWidth) };
      })()`);
      const problems = [];
      if (missing) problems.push('missing selector icon');
      if (overflow.length) problems.push(`clipped label: ${overflow.join(', ')}`);
      if (slots.filter(s => s.hl).length !== 1) problems.push('exactly one highlighted segment expected');
      const active = slots.find(s => s.hl);
      if (active?.id !== hub.id || active?.ammo !== hub.ammo) problems.push('hub differs from highlighted segment');
      if (slots[item.hover] !== active) problems.push('wrong highlighted segment');
      const expected = EXPECTED[item.id];
      if (expected) {
        if (!info.kit) problems.push('kit layout class missing');
        const got = info.dom.map(d => `${d.role}|${d.key}`).join(' ');
        const want = expected.map(([role, key]) => `${role}|${key}`).join(' ');
        if (got !== want) problems.push(`segments ${got} != ${want}`);
        if (slots.some(s => s.keyVisible === size.touch)) problems.push('kit keys should only be visible on keyboard');
        if (info.dom.some(d => d.locked)) problems.push('locked segment shown');
        if (info.dom.filter(d => d.current).length !== 1) problems.push('exactly one equipped segment expected');
      } else {
        if (info.kit || info.count !== WHEEL_SEGMENT_LIMIT) problems.push('category wheel expected outside Conquest');
        const members = slots.flatMap(s => s.members);
        if (members.sort().join() !== [...FREE_WEAPON_IDS].sort().join()) problems.push('free items missing or duplicated');
        if (active && cards.map(c => c.id).join() !== active.members.join()) problems.push('tray does not match category');
        if (cards.filter(c => c.hl).length !== 1) problems.push('exactly one highlighted card expected');
        if (cards.find(c => c.hl)?.id !== hub.id) problems.push('hub differs from highlighted card');
        if (item.highlightId && !cards.some(c => c.hl && c.id === item.highlightId)) problems.push('wrong highlighted card');
      }
      const targets = [...slots, ...cards];
      if (targets.some(t => t.selected !== t.hl)) problems.push('announced and visible selections differ');
      for (const [i, s] of targets.entries()) {
        if (s.right <= s.left || s.bottom <= s.top) problems.push(`slot ${i} hidden`);
        if (s.left < -0.5 || s.top < -0.5 || s.right > size.width + 0.5 || s.bottom > size.height + 0.5) problems.push(`slot ${i} outside viewport`);
      }
      for (let i = 0; i < targets.length; i++) {
        for (let j = i + 1; j < targets.length; j++) {
          const a = targets[i], b = targets[j];
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) problems.push(`slots ${i} × ${j} overlap`);
        }
      }
      const shot = await page.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
      const file = path.join(outDir, `${sizeId}-${item.id}.png`);
      await writeFile(file, Buffer.from(shot.data, 'base64'));
      if (problems.length) report.problems.push({ size: sizeId, id: item.id, problems });
      report.sizes[sizeId].push({ id: item.id, file: path.relative(root, file), ids: info.ids,
        slots: slots.map(s => s.text), tray: cards.map(c => c.id), problems });
      console.log(`${sizeId.padEnd(9)} ${item.id.padEnd(16)} ${info.ids.join(',')} ${problems.length ? `PROBLEM ${problems.join(', ')}` : 'ok'}`);
    }
  }
  // Flick selection through the real overlay geometry (desktop metrics).
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const item of CASES.filter(c => EXPECTED[c.id])) {
    const equipped = await page.evaluate(`window.__cq.wheelFlick(${JSON.stringify({ ...item, current: 'melee' })})`);
    const want = FLICK[item.id];
    const ok = equipped.join() === want.join();
    if (!ok) report.problems.push({ size: 'desktop', id: `${item.id}-flick`, problems: [`flick equipped ${equipped.join()} != ${want.join()}`] });
    console.log(`flick     ${item.id.padEnd(16)} ${equipped.map(id => id ?? 'none').join(',')} ${ok ? 'ok' : 'PROBLEM'}`);
  }
  report.errors = [...page.errors];
} finally {
  if (browser) await browser.close();
  await stopServer(server);
}
await writeFile(path.join(outDir, 'capture-report.json'), `${JSON.stringify(report, null, 2)}\n`);
if (report.errors.length) console.error(`Browser errors:\n  ${report.errors.join('\n  ')}`);
const failed = report.errors.length > 0 || report.problems.length > 0;
console.log(`${failed ? 'FAILED' : 'Captured'} weapon wheel states into ${path.relative(root, outDir)}`);
process.exitCode = failed ? 1 : 0;
