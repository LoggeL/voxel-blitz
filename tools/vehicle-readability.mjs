// Vehicle readability A/B (less-blocky vehicles, plan row V2): real GPU, headless and muted.
// For every type it loads vehicle-capture.html?angle=range (WEST and EAST hull at 150 m) from
// two checkouts and measures, per team:
//   hull px     opaque hull pixels (hull-only mask render; crew, glass, rotor blur, FX excluded)
//   team share  hull pixels whose colour reads as the own team (camo or roundel hue, see below)
//   luminance   mean Rec.709 luma of the hull pixels in the lit, fogged frame
//   hue         mean saturation-weighted hue of the hull pixels (as the capture page's own check)
// and, from orthographic top and left-side renders of the same hulls (unlit vertex colour),
// the masks of the badges and recognition plates (roundel / recog colour) and the silhouette;
// B's masks are compared with A's by IoU.
//
//   node tools/vehicle-readability.mjs <rootA[?query]> <rootB[?query]> [--types jeep,tank]
//        [--size 1440x900] [--out <dir>] [--json]
//
// A checkout may carry a query for its pages: `veh?vehgeo=0`. rootA == rootB is the A/A run
// (noise rule, plan section 5). The page hooks are injected from here (three's render and
// VehicleView.sync), so the tool works on trees without the V0 capture options (veh-base).
// Budget (plan V2): team share >= 90 %, hull px >= 95 %, luminance >= 95 % of A; badge IoU >= 0.95.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ALL_TYPES = ['jeep', 'jeep_at', 'tank', 'aa', 'artillery', 'helicopter', 'transport', 'plane', 'boat', 'mortar', 'fpv'];
export const GPU_ARGS = ['--use-angle=metal', '--enable-gpu'];
const BUDGET = { teamShare: 0.9, hullPixels: 0.95, luminance: 0.95, badgeIoU: 0.95 };
const MIN_PIXELS = 100;

/** Split `dir?query` into an absolute root and its query string. */
export function parseRootArg(arg) {
  const at = arg.indexOf('?');
  const dir = at < 0 ? arg : arg.slice(0, at);
  return { root: path.resolve(dir), query: at < 0 ? '' : arg.slice(at + 1), label: arg };
}

/** Start `tools/capture-server.mjs` of `root` on a free port: { port, stop }. */
export async function startCaptureServer(root) {
  const child = spawn(process.execPath, ['tools/capture-server.mjs'], { cwd: root, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  const port = await new Promise((resolve, reject) => {
    let buffer = '';
    child.stdout.on('data', data => { buffer += data; const m = /listening on :(\d+)/.exec(buffer); if (m) resolve(Number(m[1])); });
    child.once('exit', code => reject(new Error(`capture server of ${root} exited (${code})`)));
  });
  return { port, stop: () => { try { child.kill('SIGTERM'); } catch {} } };
}

/**
 * Page hook, injected before any page script: patches three's WebGLRenderer.render (remembers the
 * renderer, the scene with the vehicles and its camera) and VehicleView.sync (bench mode: one hull
 * row becomes six). Both modules are imported by URL, so the page shares the patched classes.
 */
export const PAGE_HOOK = `(() => {
  if (window.__vbHook) return;
  const hook = window.__vbHook = { ready: false, renderer: null, scene: null, camera: null, view: null, syncs: 0, bench: false, error: null };
  const benchRows = new WeakMap();
  const SPOTS = [[-7, -8], [0, -10], [7, -8], [-9, -22], [0, -26], [9, -22]];
  const clone = rows => {
    let out = benchRows.get(rows);
    if (out) return out;
    const base = rows[0];
    out = SPOTS.map(([dx, dz], i) => {
      const row = i === 0 ? base : structuredClone(base);
      if (i > 0) { row.id = 'bench-' + i; row.team = i % 2 ? 'bravo' : 'alpha'; }
      const yaw = 0.6 + i;
      if (Array.isArray(row.mounts)) row.mounts = row.mounts.map(m => Array.isArray(m) ? [m[0] - base.yaw + yaw, ...m.slice(1)] : m);
      row.turretYaw = (row.turretYaw ?? row.yaw) - base.yaw + yaw;
      row.yaw = yaw; row.x = base.x + dx; row.z = base.z + dz;
      for (const key of Object.keys(row.seatOccupants || {})) row.seatOccupants[key] = null;
      row.occupantId = null;
      return row;
    });
    hook.benchY = base.y;
    benchRows.set(rows, out);
    return out;
  };
  Promise.all([import(location.origin + '/js/vendor/three.module.js'), import(location.origin + '/js/engine/vehicle-view.js')]).then(([THREE, vv]) => {
    hook.THREE = THREE;
    // WebGLRenderer.render is an own property of each renderer; it calls scene.onBeforeRender
    // (renderer, scene, camera) once per frame, which lives on the prototype.
    const before = THREE.Scene.prototype.onBeforeRender;
    THREE.Scene.prototype.onBeforeRender = function (renderer, scene, camera, ...rest) {
      if (!hook.lock && renderer && camera && this.getObjectByName('conquest-vehicles')) { hook.renderer = renderer; hook.scene = this; hook.camera = camera; }
      return before.call(this, renderer, scene, camera, ...rest);
    };
    const sync = vv.VehicleView.prototype.sync;
    vv.VehicleView.prototype.sync = function (rows, ...rest) {
      hook.view = this; hook.syncs++;
      if (hook.bench && Array.isArray(rows) && rows.length === 1) rows = clone(rows);
      if (Array.isArray(rows) && rows.length) hook.lastSync = [rows, ...rest];
      return sync.call(this, rows, ...rest);
    };
    hook.ready = true;
  }).catch(error => { hook.error = String(error && error.stack || error); });
  hook.bench = new URLSearchParams(location.search).get('vbbench') === '1';
})();`;

/** Launch one muted headless real-GPU browser on about:blank with the hook installed. */
export async function openHookedBrowser(root, { width, height }) {
  const { launchCdpSession } = await import(pathToFileURL(path.join(HERE, 'tools/lib/cdp-session.mjs')).href);
  const session = await launchCdpSession('about:blank', { width, height, softwareRendering: false, extraArgs: GPU_ARGS });
  await session.page.send('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_HOOK });
  void root;
  return session;
}

/** Navigate and wait for the capture page; throws with the page errors if it fails. */
export async function loadCapture(session, url, { timeoutMs = 90_000 } = {}) {
  session.page.errors.length = 0;
  await session.page.send('Page.navigate', { url });
  await session.page.waitFor('document.documentElement.dataset.captureReady === "true" || !!(window.__vbHook && window.__vbHook.error)', { timeoutMs, label: `capture ready ${url}` });
  const state = await session.page.evaluate('({ error: window.__vbHook?.error ?? null, ready: !!window.__vbHook?.ready, scene: !!window.__vbHook?.scene, syncs: window.__vbHook?.syncs ?? 0 })');
  if (state.error || !state.ready || !state.scene) throw new Error(`page hook not active on ${url}: ${JSON.stringify(state)} ${session.page.errors.join(' | ')}`);
  return state;
}

// In-page measurement (evaluated after captureReady). Returns per hull root: range metrics and
// orthographic masks (bit-packed, base64).
const MEASURE = ({ ortho, orthoSize }) => {
  const hook = window.__vbHook;
  const { THREE, renderer, scene, camera } = hook;
  hook.lock = true;
  const gl = renderer.getContext();
  const canvas = renderer.domElement;
  const W = canvas.width, H = canvas.height;
  const vehicles = scene.getObjectByName('conquest-vehicles');
  const roots = vehicles.children.filter(o => /^conquest-/.test(o.name) && o.visible);
  const hsl = {}, color = new THREE.Color();
  const hueDelta = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
  const hueOfHex = hex => { new THREE.Color(hex).getHSL(hsl, THREE.SRGBColorSpace); return hsl.h * 360; };
  // Reference hues: camo ground and roundel of each team (TEAM_SCHEMES, sRGB).
  const REF = { alpha: { camo: hueOfHex(0x687341), roundel: hueOfHex(0x2d5ad8) }, bravo: { camo: hueOfHex(0xc9a066), roundel: hueOfHex(0xec6a22) } };
  const skyHue = hueOfHex(0xa9c4dc);
  const isHull = object => !!object.geometry?.userData?.vehicleVoxel && !object.material?.transparent;
  const toggled = [];
  const only = keep => {
    scene.traverse(object => {
      if (!(object.isMesh || object.isPoints || object.isSprite || object.isLine)) return;
      toggled.push([object, object.visible]);
      object.visible = object.visible && keep(object);
    });
  };
  const restore = () => { for (const [object, visible] of toggled.splice(0)) object.visible = visible; };
  const under = (object, root) => { for (let o = object; o; o = o.parent) if (o === root) return true; return false; };
  const read = () => { const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const teamOf = root => {
    const item = hook.view?.items ? [...hook.view.items.values()].find(entry => entry.root === root) : null;
    return item?.team ?? root.userData?.team ?? null;
  };
  const shown = object => { for (let o = object; o; o = o.parent) if (!o.visible) return false; return true; };
  const pack = bits => { let s = ''; for (let i = 0; i < bits.length; i += 8192) s += String.fromCharCode.apply(null, bits.subarray(i, i + 8192)); return btoa(s); };

  // 1. The lit frame as the page shows it.
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  const frame = read();
  const background = scene.background, fog = scene.fog, override = scene.overrideMaterial;
  const results = [];
  for (const root of roots) {
    // 2. Hull mask of this root.
    only(object => isHull(object) && under(object, root));
    scene.background = new THREE.Color(0x000000); scene.fog = null;
    scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    renderer.render(scene, camera);
    const mask = read();
    scene.overrideMaterial.dispose();
    scene.background = background; scene.fog = fog; scene.overrideMaterial = override;
    restore();
    const team = teamOf(root) || (root.position.x < 0 ? 'alpha' : 'bravo');
    const other = team === 'alpha' ? 'bravo' : 'alpha';
    let hullPixels = 0, teamPixels = 0, luma = 0, sx = 0, sy = 0, huePixels = 0;
    let x0 = W, y0 = H, x1 = 0, y1 = 0;
    for (let i = 0, p = 0; i < mask.length; i += 4, p++) {
      if (mask[i] < 128) continue;
      hullPixels++;
      const x = p % W, y = (p / W) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      const r = frame[i] / 255, g = frame[i + 1] / 255, b = frame[i + 2] / 255;
      luma += 0.2126 * r + 0.7152 * g + 0.0722 * b;
      color.setRGB(r, g, b, THREE.SRGBColorSpace).getHSL(hsl, THREE.SRGBColorSpace);
      const h = hsl.h * 360;
      if (hsl.s < 0.08 || hueDelta(h, skyHue) < 11) continue;
      huePixels++;
      sx += Math.cos(hsl.h * Math.PI * 2) * hsl.s; sy += Math.sin(hsl.h * Math.PI * 2) * hsl.s;
      const own = Math.min(hueDelta(h, REF[team].camo), hueDelta(h, REF[team].roundel));
      const foreign = Math.min(hueDelta(h, REF[other].camo), hueDelta(h, REF[other].roundel));
      if (own < foreign && own <= 40) teamPixels++;
    }
    const entry = {
      team, hullPixels, teamPixels, teamShare: hullPixels ? teamPixels / hullPixels : 0, luminance: hullPixels ? luma / hullPixels : 0,
      hue: Math.round((((Math.atan2(sy, sx) / (Math.PI * 2)) + 1) % 1) * 360), huePixels, box: [x0, H - 1 - y1, x1, H - 1 - y0],
    };
    // 3. Orthographic top and left side in the hull's own frame, unlit vertex colour.
    if (ortho) {
      root.updateMatrixWorld(true);
      const position = new THREE.Vector3(), quaternion = new THREE.Quaternion(), scale = new THREE.Vector3();
      root.matrixWorld.decompose(position, quaternion, scale);
      const centre = new THREE.Vector3(0, ortho.height / 2, 0).applyQuaternion(quaternion).add(position);
      const half = ortho.half;
      const target = new THREE.WebGLRenderTarget(orthoSize, orthoSize);
      const flat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
      const badgeRefs = [ortho.roundel, ortho.recog].map(hex => { new THREE.Color(hex).getHSL(hsl); return { h: hsl.h * 360, s: hsl.s }; });
      entry.ortho = {};
      for (const view of ['top', 'side']) {
        const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 400);
        const offset = view === 'top' ? new THREE.Vector3(0, 100, 0) : new THREE.Vector3(-100, 0, 0);
        cam.position.copy(centre).add(offset.applyQuaternion(quaternion));
        cam.up.copy(view === 'top' ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0)).applyQuaternion(quaternion);
        cam.lookAt(centre);
        cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
        only(object => isHull(object) && under(object, root) && shown(object));
        // Transparent clear: the silhouette is the alpha channel, so black voxels still count.
        const clearColor = renderer.getClearColor(new THREE.Color()), clearAlpha = renderer.getClearAlpha();
        scene.background = null; scene.fog = null; scene.overrideMaterial = flat;
        renderer.setClearColor(0x000000, 0);
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.render(scene, cam);
        const px = new Uint8Array(orthoSize * orthoSize * 4);
        renderer.readRenderTargetPixels(target, 0, 0, orthoSize, orthoSize, px);
        renderer.setRenderTarget(null);
        renderer.setClearColor(clearColor, clearAlpha);
        scene.background = background; scene.fog = fog; scene.overrideMaterial = override;
        restore();
        // Silhouette: anything drawn; badge: saturated pixels of the roundel / recognition hue.
        const n = orthoSize * orthoSize;
        const sil = new Uint8Array(Math.ceil(n / 8)), badge = new Uint8Array(Math.ceil(n / 8));
        let silCount = 0, badgeCount = 0, edge = 0;
        for (let p = 0; p < n; p++) {
          const i = p * 4;
          if (px[i + 3] === 0) continue;
          sil[p >> 3] |= 1 << (p & 7); silCount++;
          const x = p % orthoSize, y = (p / orthoSize) | 0;
          if (x === 0 || y === 0 || x === orthoSize - 1 || y === orthoSize - 1) edge++;
          color.setRGB(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255).getHSL(hsl);
          if (badgeRefs.some(ref => hueDelta(hsl.h * 360, ref.h) <= 15 && hsl.s >= ref.s * 0.5)) { badge[p >> 3] |= 1 << (p & 7); badgeCount++; }
        }
        entry.ortho[view] = { silCount, badgeCount, clipped: edge, sil: pack(sil), badge: pack(badge) };
      }
      target.dispose(); flat.dispose();
    }
    results.push(entry);
  }
  hook.lock = false;
  renderer.render(scene, camera);
  return { width: W, height: H, results };
};

/** Run the range + ortho measurement of every type in one checkout. */
async function measureRoot({ root, query }, types, { width, height, out, label }) {
  const server = await startCaptureServer(root);
  const { vehicleDef } = await import(pathToFileURL(path.join(root, 'shared/vehicle-defs.js')).href);
  const { TEAM_SCHEMES } = await import(pathToFileURL(path.join(root, 'public/js/vehicles/voxel-model/material.js')).href).catch(() => ({ TEAM_SCHEMES: null }));
  const session = await openHookedBrowser(root, { width, height });
  const byType = {};
  try {
    for (const type of types) {
      const def = vehicleDef(type);
      const aircraft = ['rotor', 'fixedwing'].includes(def.handling);
      const url = new URL(`http://127.0.0.1:${server.port}/vehicle-capture.html`);
      for (const [k, v] of Object.entries({ type, angle: 'range', fx: '0', crew: '0', rotor: '1' })) url.searchParams.set(k, v);
      for (const [k, v] of new URLSearchParams(query)) url.searchParams.set(k, v);
      try {
        await loadCapture(session, url.href);
        const perTeam = {};
        const scheme = team => TEAM_SCHEMES?.[team] ?? { roundel: team === 'alpha' ? 0x2d5ad8 : 0xec6a22, recog: team === 'alpha' ? 0x2a5ce6 : 0xf0661c };
        // One evaluation per team (each ortho uses that team's badge colours).
        const raw = await session.page.evaluate(`(${MEASURE.toString()})(${JSON.stringify({ ortho: null, orthoSize: 512 })})`);
        for (const entry of raw.results) perTeam[entry.team] = entry;
        for (const team of ['alpha', 'bravo']) {
          const ortho = { half: Math.max(def.collider.halfLength, def.collider.halfWidth, def.height) * 1.25 + (aircraft ? 2.5 : 1.0), height: def.height, roundel: scheme(team).roundel, recog: scheme(team).recog };
          const res = await session.page.evaluate(`(${MEASURE.toString()})(${JSON.stringify({ ortho, orthoSize: 512 })})`);
          const mine = res.results.find(entry => entry.team === team);
          if (mine && perTeam[team]) perTeam[team].ortho = mine.ortho;
        }
        if (out) {
          for (const team of ['alpha', 'bravo']) for (const view of ['top', 'side']) {
            const o = perTeam[team]?.ortho?.[view];
            if (o) writeFileSync(path.join(out, `${type}-${team}-${view}-${label}-mask.png`), maskPng(o.sil, o.badge, 512));
          }
          const png = await session.page.send('Page.captureScreenshot', { format: 'png' });
          writeFileSync(path.join(out, `${type}-range-${label}.png`), Buffer.from(png.data, 'base64'));
        }
        byType[type] = { teams: perTeam, errors: [...session.page.errors] };
        console.error(`  ${label} ${type}: ${['alpha', 'bravo'].map(t => `${t} ${perTeam[t]?.hullPixels ?? '-'} px`).join(', ')}${session.page.errors.length ? ` (${session.page.errors.length} page errors)` : ''}`);
      } catch (error) {
        byType[type] = { failed: error.message };
        console.error(`  ${label} ${type}: FAILED ${error.message}`);
      }
    }
  } finally {
    await session.close();
    server.stop();
  }
  return byType;
}

/** Grey PNG of an ortho mask pair: black background, grey silhouette, white badge pixels (rows flipped to image order). */
function maskPng(silB64, badgeB64, size) {
  const sil = unpack(silB64), badge = unpack(badgeB64);
  const raw = Buffer.alloc((size + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const p = (size - 1 - y) * size + x, bit = 1 << (p & 7);
      raw[y * (size + 1) + 1 + x] = badge[p >> 3] & bit ? 255 : sil[p >> 3] & bit ? 110 : 0;
    }
  }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = buf => { let c = 0xffffffff; for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (kind, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(kind), data]);
    const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0); header.writeUInt32BE(size, 4); header[8] = 8; header[9] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const unpack = b64 => Uint8Array.from(Buffer.from(b64, 'base64'));
function iou(a, b) {
  if (!a || !b) return null;
  const x = unpack(a), y = unpack(b);
  let inter = 0, union = 0;
  for (let i = 0; i < x.length; i++) {
    let and = x[i] & y[i], or = x[i] | y[i];
    while (and) { inter += and & 1; and >>= 1; }
    while (or) { union += or & 1; or >>= 1; }
  }
  return union ? inter / union : 1;
}

/** Compare A and B per type and team: ratios, IoUs and pass / fail per budget. */
export function compare(a, b, types) {
  const rows = [];
  for (const type of types) {
    for (const team of ['alpha', 'bravo']) {
      const ra = a[type]?.teams?.[team], rb = b[type]?.teams?.[team];
      if (!ra || !rb) { rows.push({ type, team, verdict: `missing (${a[type]?.failed || b[type]?.failed || 'no hull'})` }); continue; }
      const ratio = (x, y) => (x ? y / x : null);
      const row = {
        type, team,
        hullA: ra.hullPixels, hullB: rb.hullPixels, hullRatio: ratio(ra.hullPixels, rb.hullPixels),
        shareA: ra.teamShare, shareB: rb.teamShare, shareRatio: ratio(ra.teamShare, rb.teamShare),
        lumA: ra.luminance, lumB: rb.luminance, lumRatio: ratio(ra.luminance, rb.luminance),
        hueA: ra.hue, hueB: rb.hue,
        badgeTopIoU: iou(ra.ortho?.top?.badge, rb.ortho?.top?.badge), badgeSideIoU: iou(ra.ortho?.side?.badge, rb.ortho?.side?.badge),
        badgeTopPx: `${ra.ortho?.top?.badgeCount ?? '-'}/${rb.ortho?.top?.badgeCount ?? '-'}`, badgeSidePx: `${ra.ortho?.side?.badgeCount ?? '-'}/${rb.ortho?.side?.badgeCount ?? '-'}`,
        silTopIoU: iou(ra.ortho?.top?.sil, rb.ortho?.top?.sil), silSideIoU: iou(ra.ortho?.side?.sil, rb.ortho?.side?.sil),
        clipped: (rb.ortho?.top?.clipped || 0) + (rb.ortho?.side?.clipped || 0),
      };
      // Under MIN_PIXELS hull pixels at 150 m (mortar, FPV) the ratios are noise: reported, not judged.
      if (ra.hullPixels < MIN_PIXELS) { row.verdict = `n/a (${ra.hullPixels} px at 150 m)`; rows.push(row); continue; }
      const fails = [];
      if (row.shareRatio != null && row.shareRatio < BUDGET.teamShare) fails.push('team share');
      if (row.hullRatio != null && row.hullRatio < BUDGET.hullPixels) fails.push('hull px');
      if (row.lumRatio != null && row.lumRatio < BUDGET.luminance) fails.push('luminance');
      // A view without badge pixels in A has nothing to keep (IoU of two empty masks is 1).
      for (const key of ['badgeTopIoU', 'badgeSideIoU']) if (row[key] != null && row[key] < BUDGET.badgeIoU) fails.push(key);
      row.verdict = fails.length ? `fail: ${fails.join(', ')}` : 'pass';
      rows.push(row);
    }
  }
  return rows;
}

async function main() {
  const args = process.argv.slice(2);
  const positional = args.filter((arg, i) => !arg.startsWith('--') && !(i > 0 && ['--types', '--size', '--out'].includes(args[i - 1])));
  const option = name => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : null; };
  if (positional.length < 2 || args.includes('--help')) {
    console.log('node tools/vehicle-readability.mjs <rootA[?query]> <rootB[?query]> [--types a,b] [--size 1440x900] [--out <dir>] [--json]');
    process.exit(positional.length < 2 ? 1 : 0);
  }
  const A = parseRootArg(positional[0]), B = parseRootArg(positional[1]);
  const types = (option('types') || ALL_TYPES.join(',')).split(',').filter(Boolean);
  const [width, height] = (option('size') || '1440x900').split('x').map(Number);
  const out = option('out');
  if (out) mkdirSync(out, { recursive: true });
  console.error(`vehicle-readability: A ${A.label}  B ${B.label}  ${width}x${height}  types ${types.join(',')}`);
  const a = await measureRoot(A, types, { width, height, out, label: 'A' });
  const b = await measureRoot(B, types, { width, height, out, label: 'B' });
  const rows = compare(a, b, types);
  const fmt = value => (typeof value === 'number' ? +value.toFixed(3) : value);
  if (!args.includes('--json')) console.table(rows.map(row => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, fmt(v)]))));
  const errors = Object.fromEntries(types.map(type => [type, [...(a[type]?.errors || []), ...(b[type]?.errors || [])]]).filter(([, list]) => list.length));
  const result = { A: A.label, B: B.label, size: `${width}x${height}`, budget: BUDGET, rows, errors };
  if (out) writeFileSync(path.join(out, 'readability.json'), JSON.stringify(result, null, 1));
  console.log(JSON.stringify(result));
  const failed = rows.filter(row => row.verdict !== 'pass' && !row.verdict.startsWith('n/a'));
  if (failed.length) console.error(`${failed.length} row(s) outside the budget: ${failed.map(r => `${r.type}/${r.team} ${r.verdict}`).join('; ')}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main();
