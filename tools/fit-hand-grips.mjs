#!/usr/bin/env node
// Generate public/js/guns/hand-fits.js: seat the first-person support glove on every weapon.
//
//   node tools/fit-hand-grips.mjs              all weapons, rewrite the table
//   node tools/fit-hand-grips.mjs rifle smg    only these (other entries are kept)
//
// Rerun after changing a gun model, a glove pose (tools/blender/hands) or a seed below.
// A headless, muted browser builds each gun, voxelises its solid parts into a distance
// field, slides the palm up to the surface from the seeded side, then curls every finger
// joint until it touches. The trigger hand is not fitted: the glove the gun builder places
// already wraps its pistol grip, and no distance score did better.
// Judge the result in a render; the numbers only know about distance.
import { writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer } from './lib/server-process.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TABLE = fileURLToPath(new URL('../public/js/guns/hand-fits.js', import.meta.url));

// Hand frames in gun space (-z muzzle, +x the player's right): where the back of the glove
// faces and which way the wrist-to-knuckle axis runs.
const STYLES = {
  // Support hand under the fore-end from the near side: thumb up the left wall, fingers across the belly.
  cradle: { pose: 'cradle', back: [-0.72, -0.68, 0.12], fingers: [0.46, -0.04, -0.89], palm: [0, -0.018, -0.014], rest: [35, 55], hold: 3 },
  // Fist around a vertical foregrip or the handle under a launch tube.
  handle: { pose: 'grip', back: [-0.92, 0.16, 0.34], fingers: [-0.06, 0.34, -0.94], palm: [0, -0.022, -0.024], rest: [70, 85], hold: 3.5 },
};

// Per weapon: `at` is a point inside the part the support hand holds (gun-local).
// A style name can carry its own frame.
export const SEEDS = {
  rifle: { at: [0, 0.035, -0.385] },
  smg: { at: [0, 0.018, -0.275] },
  shotgun: { at: [0, 0.012, -0.31] },
  sniper: { at: [0, 0.0, -0.45] },
  lmg: { at: [0, 0.022, -0.40] },
  revolver: { support: false },
  longarc: { at: [0, 0.015, -0.39] },
  lance: { style: 'handle', at: [0, -0.050, -0.41] },
  // The heel must clear the sight block behind the launcher's handle.
  rocket: { style: 'handle', at: [-0.032, -0.062, -0.41], frame: { handle: { fingers: [0.30, 0.32, -0.90] } } },
  minigun: { at: [0, -0.01, -0.45] },
  flamethrower: { style: 'handle', at: [0, -0.050, -0.383] },
  glaive: { style: 'handle', at: [0, -0.082, -0.307] },
  bubble: { at: [0, -0.035, -0.345] },
  // The QUARRY's carry loop runs front to back. Fingers come up on its
  // right, while the thumb braces against the ceramic cheek by the hinge.
  quarry: { at: [0, -0.034, -0.36], frame: { cradle: {
    back: [-0.38, -0.88, 0.18], fingers: [0.84, -0.25, -0.46], rest: [60, 80],
    brace: [[-0.28, 0.84, -0.51], [-0.08, 0.8, -0.69], [0.16, 0.65, -0.72]],
  } } },
  stinger: { style: 'handle', at: [-0.004, -0.082, -0.36] },
  chargerifle: { at: [0, 0.005, -0.43] },
  archer: { style: 'handle', at: [-0.004, -0.036, -0.376] },
  // The cell drum stands left of the receiver: fingers point up, so the wrist and forearm pass under it.
  thunderbolt: { at: [0, -0.052, -0.432], frame: { cradle: { fingers: [0.30, 0.52, -0.80], back: [-0.72, -0.38, -0.52] } } },
  kraber: { at: [0, 0.0, -0.48] },
  doppler: { at: [0, 0.0, -0.40] },
};

/** Runs in the page: fit one weapon and return its table entry. */
async function fitInPage(id, seed, styles) {
  const T = await import('/js/vendor/three.module.js');
  const { buildGun } = await import('/js/guns/assemble.js');
  const { MaterialCache } = await import('/js/guns/kit.js');
  const { applyAttachmentModel } = await import('/js/guns/attachment-model.js');
  const { normalizeAttachments } = await import('/shared/weapon-attachments.js');
  const { PUMP_REST } = await import('/js/guns/models/common.js');
  const { HANDS } = await import('/shared/avatar-hands.js');
  const hf = await import('/js/guns/hand-fit.js');
  await (await import('/js/engine/blender-assets.js')).loadBlenderAssets();
  const SCALE = 1.08, H = 0.0025, HALF = [0.11, 0.12, 0.14], INF = 1e12;
  const V = (a) => new T.Vector3().fromArray(a);

  // --- distance field of the gun around one point --------------------------------
  function distanceField(model, centre) {
    const origin = [centre.x - HALF[0], centre.y - HALF[1], centre.z - HALF[2]];
    const [nx, ny, nz] = HALF.map(h => Math.ceil(2 * h / H));
    const solid = new Uint8Array(nx * ny * nz);
    const at = (i, j, k) => (i * ny + j) * nz + k;
    const skip = (object) => {
      for (let node = object; node && node !== model.root; node = node.parent) {
        if (!node.visible || /^hand_/.test(node.name) || node.name === 'attachment-optic' || node === model.flash?.grp) return true;
      }
      return false;
    };
    const a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), p = new T.Vector3();
    model.root.updateMatrixWorld(true);
    const inverse = model.root.matrixWorld.clone().invert();
    model.root.traverse((object) => {
      if (!object.isMesh || skip(object) || [].concat(object.material).some(m => m.transparent)) return;
      const matrix = new T.Matrix4().multiplyMatrices(inverse, object.matrixWorld);
      const position = object.geometry.attributes.position, index = object.geometry.index;
      const count = index ? index.count : position.count;
      const columns = new Map();
      for (let t = 0; t < count; t += 3) {
        [a, b, c].forEach((v, n) => v.fromBufferAttribute(position, index ? index.getX(t + n) : t + n).applyMatrix4(matrix));
        // Surface voxels keep parts thinner than a cell.
        const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
        const steps = Math.min(160, Math.ceil(longest / (H * 0.8)));
        for (let u = 0; u <= steps; u++) {
          for (let w = 0; w <= steps - u; w++) {
            p.copy(a).addScaledVector(_edge1.subVectors(b, a), u / steps).addScaledVector(_edge2.subVectors(c, a), w / steps);
            const i = Math.floor((p.x - origin[0]) / H), j = Math.floor((p.y - origin[1]) / H), k = Math.floor((p.z - origin[2]) / H);
            if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) solid[at(i, j, k)] = 1;
          }
        }
        // Parity along x fills the interior of each closed mesh.
        const d = (b.y - c.y) * (a.z - c.z) + (c.z - b.z) * (a.y - c.y);
        if (Math.abs(d) < 1e-12) continue;
        const j0 = Math.max(0, Math.floor((Math.min(a.y, b.y, c.y) - origin[1]) / H) - 1);
        const j1 = Math.min(ny - 1, Math.ceil((Math.max(a.y, b.y, c.y) - origin[1]) / H) + 1);
        const k0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - origin[2]) / H) - 1);
        const k1 = Math.min(nz - 1, Math.ceil((Math.max(a.z, b.z, c.z) - origin[2]) / H) + 1);
        for (let j = j0; j <= j1; j++) {
          for (let k = k0; k <= k1; k++) {
            const y = origin[1] + (j + 0.5) * H + 0.000013, z = origin[2] + (k + 0.5) * H + 0.000017;
            const w0 = ((b.y - c.y) * (z - c.z) + (c.z - b.z) * (y - c.y)) / d;
            const w1 = ((c.y - a.y) * (z - c.z) + (a.z - c.z) * (y - c.y)) / d;
            if (w0 < 0 || w1 < 0 || w0 + w1 > 1) continue;
            const key = j * nz + k;
            if (!columns.has(key)) columns.set(key, []);
            columns.get(key).push(w0 * a.x + w1 * b.x + (1 - w0 - w1) * c.x);
          }
        }
      }
      for (const [key, xs] of columns) {
        if (xs.length % 2) continue;
        xs.sort((m, n) => m - n);
        const j = Math.floor(key / nz), k = key % nz;
        for (let n = 0; n < xs.length; n += 2) {
          const first = Math.max(0, Math.ceil((xs[n] - origin[0]) / H - 0.5));
          const last = Math.min(nx - 1, Math.floor((xs[n + 1] - origin[0]) / H - 0.5));
          for (let i = first; i <= last; i++) solid[at(i, j, k)] = 1;
        }
      }
    });
    const transform = (seeds) => {
      const grid = new Float64Array(nx * ny * nz);
      for (let n = 0; n < grid.length; n++) grid[n] = solid[n] === seeds ? 0 : INF;
      const size = Math.max(nx, ny, nz);
      const f = new Float64Array(size), d = new Float64Array(size), z = new Float64Array(size + 1);
      const v = new Int32Array(size);
      const line = (start, stride, n) => {
        for (let q = 0; q < n; q++) f[q] = grid[start + q * stride];
        let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
        for (let q = 1; q < n; q++) {
          let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
          while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
          k++; v[k] = q; z[k] = s; z[k + 1] = INF;
        }
        k = 0;
        for (let q = 0; q < n; q++) {
          while (z[k + 1] < q) k++;
          d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
        }
        for (let q = 0; q < n; q++) grid[start + q * stride] = d[q];
      };
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) line(at(i, j, 0), 1, nz);
      for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) line(at(i, 0, k), nz, ny);
      for (let j = 0; j < ny; j++) for (let k = 0; k < nz; k++) line(at(0, j, k), ny * nz, nx);
      return grid;
    };
    const toSolid = transform(1), toFree = transform(0);
    const field = new Float32Array(nx * ny * nz);
    for (let n = 0; n < field.length; n++) {
      field[n] = solid[n] ? -(Math.sqrt(toFree[n]) - 0.5) * H : (Math.sqrt(toSolid[n]) - 0.5) * H;
    }
    return (point) => {
      const x = (point.x - origin[0]) / H - 0.5, y = (point.y - origin[1]) / H - 0.5, z = (point.z - origin[2]) / H - 0.5;
      const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
      if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return 0.05;
      const u = x - i, v = y - j, w = z - k;
      let sum = 0;
      for (let n = 0; n < 8; n++) {
        const di = n & 1, dj = (n >> 1) & 1, dk = (n >> 2) & 1;
        sum += field[at(i + di, j + dj, k + dk)] * (di ? u : 1 - u) * (dj ? v : 1 - v) * (dk ? w : 1 - w);
      }
      return sum;
    };
  }
  const _edge1 = new T.Vector3(), _edge2 = new T.Vector3();

  // --- one hand -----------------------------------------------------------------
  function solve(sdf, style, mirror, target) {
    // Every fit skins the half-open cradle glove: its stalls stand clear of the palm, so
    // re-curling never drags palm skin along. The style pose only lends the thumb its start.
    const pose = hf.glovePose('cradle');
    const chains = hf.restChains(pose.skeleton);
    const thumbStart = hf.restChains(hf.glovePose(style.pose).skeleton)[4].dirs;
    const z = V(style.fingers).normalize().negate();
    const y = V(style.back);
    y.addScaledVector(z, -y.dot(z)).normalize();
    const rotation = new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(y, z), y, z));
    const scale = new T.Vector3(mirror * SCALE, SCALE, SCALE);
    const position = new T.Vector3();
    const world = (local, out = new T.Vector3()) => out.copy(local).multiply(scale).applyQuaternion(rotation).add(position);
    const offset = (local) => local.clone().multiply(scale).applyQuaternion(rotation);
    const probe = new T.Vector3();

    // Palm skin that can rest on the weapon.
    const skin = pose.geometries.get('glove leather');
    const sp = skin.attributes.position, sn = skin.attributes.normal;
    const palm = [];
    for (let i = 0; i < sp.count; i++) {
      // Curled stalls also face down: only skin close to the palm plane counts.
      if (sn.getY(i) < -0.55 && sp.getY(i) > -0.027 && sp.getZ(i) > -0.045 && sp.getZ(i) < 0.045) palm.push(new T.Vector3().fromBufferAttribute(sp, i));
    }
    // A fist closes with its pinky half and heel; the index side may ride past a wider receiver.
    const closing = style.pose === 'cradle' ? palm : palm.filter(v => v.x > -0.006);
    const sampled = closing.filter((_, i) => i % Math.max(1, Math.floor(closing.length / 260)) === 0);
    const touching = () => {
      let near = 0, deep = 0;
      for (const point of sampled) {
        const d = sdf(world(point, probe));
        if (d < 0.001) near++;
        if (d < -0.004) deep++;
      }
      return near >= sampled.length * 0.05 || deep >= sampled.length * 0.012;
    };

    // Slide the palm from outside onto the surface.
    const direction = new T.Vector3(0, -1, 0).applyQuaternion(rotation);
    const start = target.clone().sub(offset(V(style.palm))).addScaledVector(direction, -0.10);
    const limit = 0.17;
    const slide = (shift) => {
      let travel = 0;
      for (; travel < limit; travel += 0.0006) {
        position.copy(start).add(shift).addScaledVector(direction, travel);
        if (touching()) break;
      }
      const touched = travel < limit;
      if (!touched) position.copy(start).add(shift).addScaledVector(direction, 0.10);
      return { travel, touched };
    };

    // --- fingers ------------------------------------------------------------------
    const samples = (chain, posed, from) => {
      const list = [];
      for (let k = from; k < 3; k++) {
        for (const t of k === 0 ? [0.5, 0.75, 1] : [0.25, 0.5, 0.75, 1]) {
          const radius = (chain.radii[k] + (chain.radii[k + 1] - chain.radii[k]) * t) * 0.86;
          list.push([posed.joints[k].clone().lerp(posed.joints[k + 1], t), radius]);
        }
      }
      return list;
    };
    // How deep a posed stall sinks into the gun, and how much of it lies on the surface.
    const judge = (chain, goal, from) => {
      const posed = hf.poseChain(chain, goal);
      let depth = -1, contact = 0, air = 0;
      for (const [point, radius] of samples(chain, posed, from)) {
        const gap = sdf(world(point, probe)) - radius * SCALE;
        depth = Math.max(depth, -gap);
        contact += Math.max(0, 1 - Math.abs(gap - 0.0005) / 0.004);
      }
      // A tip held out into the open reads as a splayed hand.
      air = Math.max(0, sdf(world(posed.joints[3], probe)) - 0.012);
      return { depth, contact, air };
    };
    // The curl that lays the most of the given stalls on the surface without sinking in,
    // near `rest`. A hand curls as one: fingers first agree, then each adjusts a little.
    function wrap(list, rest, span, hold) {
      let best = null;
      const from = (v, low) => Math.max(low, v);
      for (let b0 = from(rest[0] - span[0], -5); b0 <= Math.min(90, rest[0] + span[0]); b0 += 5) {
        for (let b1 = from(rest[1] - span[1], 0); b1 <= Math.min(105, rest[1] + span[1]); b1 += 5) {
          const goal = [b0, b1, Math.round(Math.min(78, 6 + b1 * 0.58))];
          let score = -(Math.abs(b0 - rest[0]) + Math.abs(b1 - rest[1])) / 100 * hold;
          for (const chain of list) {
            const { depth, contact, air } = judge(chain, goal, 0);
            score += (contact - Math.max(0, depth - 0.0022) * 1500 - air * 200) / list.length;
          }
          if (!best || score > best.score) best = { score, goal };
        }
      }
      return best;
    }

    // Try neighbouring seats: the palm alone cannot tell whether the stalls get around the part.
    const holding = chains.slice(0, 4);
    let seat = null;
    for (const dy of [-0.012, -0.006, 0, 0.006, 0.012]) {
      for (const dz of [-0.018, -0.009, 0, 0.009, 0.018]) {
        const shift = new T.Vector3(0, dy, dz);
        slide(shift);
        const curled = wrap(holding, style.rest, [90, 105], style.hold);
        const score = curled.score - (Math.abs(dy) + Math.abs(dz)) * 40;
        if (!seat || score > seat.score) seat = { score, shift, goal: curled.goal };
      }
    }
    const { travel, touched } = slide(seat.shift);
    const curl = chains.slice(0, 4).map(chain => wrap([chain], seat.goal, [15, 20], 3).goal);

    // --- thumb: swing toward the palm side until it lies on the weapon ----------------
    const thumb = chains[4];
    const down = new T.Vector3(0, -1, 0);
    const swung = (angle, extra) => thumbStart.map((d, k) => {
      const axis = new T.Vector3().crossVectors(d, down).normalize();
      return d.clone().applyAxisAngle(axis, (angle + extra * k) * Math.PI / 180).toArray();
    });
    let bestThumb = null;
    for (let angle = -45; angle <= 42; angle += 3) {
      for (let extra = -8; extra <= 20; extra += 4) {
        const { depth, contact } = judge(thumb, swung(angle, extra), 1);
        const score = contact - (Math.abs(angle) + Math.abs(extra)) / 60 - Math.max(0, depth - 0.0022) * 900;
        if (!bestThumb || score > bestThumb.score) bestThumb = { score, angle, extra };
      }
    }
    // A thumb resting on a distinct pad follows the authored direction of
    // each segment in gun space. Transform back through the mirrored glove.
    const brace = style.brace?.map(d => V(d).normalize().applyQuaternion(rotation.clone().invert())
      .multiply(new T.Vector3(mirror, 1, 1)).toArray());
    const { angle, extra } = bestThumb;

    const round = (v) => Math.round(v * 10000) / 10000;
    return {
      entry: {
        pose: 'cradle', s: SCALE,
        p: position.toArray().map(round), q: rotation.toArray().map(round),
        curl: curl.map(goal => goal.map(v => Math.round(v))),
        thumb: (brace || swung(angle, extra)).map(d => d.map(round)),
      },
      report: { travel: round(travel), touched },
    };
  }

  const cache = new MaterialCache();
  const model = buildGun(id, cache);
  if (model.pump) model.pump.position.copy(PUMP_REST);
  model.flash.grp.visible = false;
  const entry = {}, report = {};
  const frame = (name) => ({ ...styles[name], ...(seed.frame?.[name] || {}) });

  const holder = (target) => model.pump && seed.on !== 'body' ? model.pump : model.body;
  // Support transforms are stored in the frame of the hand's parent (body or the shotgun pump).
  const relative = (result, parent) => {
    result.p = result.p.map((v, i) => Math.round((v - parent.position.toArray()[i]) * 10000) / 10000);
    return result;
  };
  if (seed.support !== false) {
    const at = V(seed.at);
    const style = seed.style || 'cradle';
    const support = solve(distanceField(model, at), frame(style), -1, at);
    entry.support = relative(support.entry, holder());
    report.support = support.report;
    if (normalizeAttachments(id, { grip: 'vertical' }).grip === 'vertical') {
      applyAttachmentModel(model, id, { grip: 'vertical' });
      if (model.pump) model.pump.position.copy(PUMP_REST);
      const y = id === 'lmg' ? -0.1 : id === 'doppler' ? -0.0245 : -0.045;
      const handle = new T.Vector3(0, y - 0.07, HANDS[id]?.support?.z || -0.35);
      const fore = solve(distanceField(model, handle), frame('handle'), -1, handle);
      entry.foregrip = relative(fore.entry, holder());
      report.foregrip = fore.report;
    }
  }
  cache.dispose?.();
  return { entry, report };
}

async function main() {
  const only = process.argv.slice(2);
  const existing = existsSync(TABLE) ? (await import(pathToFileURL(TABLE).href + `?${Date.now()}`)).HAND_FITS : {};
  const table = only.length ? { ...existing } : {};
  const server = startServer({ cwd: ROOT, entry: 'tools/capture-server.mjs' });
  let browser;
  try {
    browser = await launchCdpSession(`http://127.0.0.1:${await server.port}/weapon-capture.html?weapon=rifle&state=held`,
      { softwareRendering: false, extraArgs: ['--use-angle=metal', '--enable-gpu'] });
    const { page } = browser;
    await page.waitFor(`document.documentElement.dataset.captureReady === 'true'`, { timeoutMs: 90_000 });
    for (const id of only.length ? only : Object.keys(SEEDS)) {
      const response = await page.send('Runtime.evaluate', { awaitPromise: true, returnByValue: true,
        expression: `(${fitInPage.toString()})(${JSON.stringify(id)}, ${JSON.stringify(SEEDS[id])}, ${JSON.stringify(STYLES)})` }, 180_000);
      if (response.exceptionDetails) throw new Error(`${id}: ${response.exceptionDetails.exception?.description}`);
      const { entry } = response.result.value;
      if (Object.keys(entry).length) table[id] = entry;
      else delete table[id];
      console.log(id, JSON.stringify(response.result.value.report));
    }
  } finally {
    await browser?.close();
    await stopServer(server);
  }
  const body = Object.keys(SEEDS).filter(id => table[id])
    .map(id => `  ${id}: {\n${Object.entries(table[id]).map(([role, e]) => `    ${role}: ${JSON.stringify(e)},`).join('\n')}\n  },`)
    .join('\n');
  writeFileSync(TABLE, `// Generated by tools/fit-hand-grips.mjs from the built gun meshes; rerun the tool, do not edit.\n`
    + `// Per weapon: glove pose, transform in the parent frame, finger joint bends (deg) and thumb directions.\n`
    + `export const HAND_FITS = Object.freeze({\n${body}\n});\n`);
  console.log('wrote', TABLE);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
