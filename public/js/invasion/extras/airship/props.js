// The loose pieces of the EVENSONG, one instanced draw call a kind: bells (hanging, falling, stuck in the ground), the
// cables of the singers and what is left of the ship on the field. Built with the kit of the units.
import * as THREE from '../../../vendor/three.module.js';
import { Poser, UnitType } from '../../units/view.js';
import { AIRSHIP, PARTS, hullRadius, wreckFeet, wreckRib } from '../../../../../shared/invasion/extras/airship.js';

const PI = Math.PI, HALF = PI / 2, W = AIRSHIP.wreck;

function bell(geo) {
  return [
    geo.lathe([[0.16, 1.3], [0.5, 1.24], [0.68, 1], [0.76, 0.4], [0.86, -0.3], [1.08, -0.9], [1.32, -1.24], [1.34, -1.36], [1.18, -1.36], [0.92, -0.8], [0.7, -0.1], [0.6, 0.9], [0.02, 1.02]], { seg: 22, mat: 'brass' }),
    geo.torus(0.79, 0.06, { seg: 22, tubeSeg: 4, at: [0, 0.5, 0] }), geo.torus(1.02, 0.07, { seg: 22, tubeSeg: 4, at: [0, -0.7, 0] }),
    geo.lathe([[0.83, 0.1], [0.89, 0.1], [0.96, -0.34], [0.9, -0.34]], { seg: 22, mat: 'ceramic' }),
    geo.box(0.9, 0.24, 0.24, { mat: 'steel', bevel: 0, at: [0, 1.36, 0] }), geo.torus(0.24, 0.07, { axis: 'z', seg: 12, tubeSeg: 4, at: [0, 1.56, 0] }),
    geo.tube([0, 1, 0], [0, -1.2, 0], 0.06, { mat: 'dark', seg: 5 }), geo.sphere(0.34, { seg: [12, 8], mat: 'core', at: [0, -1.25, 0] }),
    geo.torus(0.74, 0.05, { seg: 18, tubeSeg: 4, mat: 'core', at: [0, -0.62, 0] }),
  ];
}

/** Half a hoop of the hull on its foot at the origin, bent inward to -x; `top` 0..1 is how much of it still stands. */
function halfRib(geo, top) {
  const out = [], line = [[0, -0.7], [0.75, 1.6], [1.35, 3.6], [1.15, 5.6], [0.2, 7.5], [-1.3, 9.1], [-3.2, 10.2], [-5.25, 10.7]];
  const n = Math.max(3, Math.round((line.length - 1) * top));
  for (let i = 0; i < n; i++) {
    const [x0, y0] = line[i], [x1, y1] = line[i + 1], a = Math.atan2(y1 - y0, x1 - x0), nx = Math.sin(a), ny = -Math.cos(a), len = Math.hypot(x1 - x0, y1 - y0);
    out.push(geo.limb([x0, y0, 0], [x1, y1, 0], 0.2, { mat: 'dark', seg: 8 }),
      geo.box(0.12, len + 0.1, 0.62, { mat: 'steel', bevel: 0.03, rot: [0, 0, a - HALF], at: [(x0 + x1) / 2 + nx * 0.24, (y0 + y1) / 2 + ny * 0.24, 0] }));
    if (i % 2) out.push(geo.torus(0.27, 0.06, { axis: 'y', seg: 10, tubeSeg: 4, rot: [0, 0, a - HALF], at: [x1, y1, 0] }));
    // Longerons that tore off with the next hoop, and the skin that is left between them.
    if (i > 0 && i < n) for (const s of [-1, 1]) out.push(geo.tube([x1, y1, 0], [x1 + nx * 0.1 - 0.12 * i * (s > 0 ? 1 : 0.4), y1 - 0.25 * (i % 3), s * (1.1 + ((i * 7) % 4) * 0.42)], 0.07, { mat: 'dark', seg: 5 }));
    if (i > 1 && (i + n) % 3 === 0) out.push(geo.box(0.07, len * 0.8, 1.35, { mat: 'ceramic', bevel: 0.02, rot: [0.1, 0, a - HALF], at: [(x0 + x1) / 2 + nx * 0.36, (y0 + y1) / 2 + ny * 0.36, i % 2 ? 0.5 : -0.55] }));
  }
  if (top < 0.9) { const [x, y] = line[n]; out.push(geo.limb([x, y, 0], [x - 0.9, y + 0.15, 0.5], 0.17, { mat: 'dark', seg: 6 }), geo.limb([x - 0.9, y + 0.15, 0.5], [x - 1.3, y - 0.7, 0.8], 0.12, { mat: 'dark', seg: 6 })); }
  return out;
}

/** Riveted footing round the steel blocks that carry a rib: h blocks high, cover that is as solid as it looks. */
function footing(geo, h, seed) {
  const s = 1.56, out = [geo.box(s, h + 0.3, s, { mat: 'steel', bevel: 0.16, at: [0, h / 2 - 0.12, 0] }), geo.box(s + 0.14, 0.24, s + 0.14, { mat: 'brass', bevel: 0.06, at: [0, h - 0.2, 0] })];
  for (const a of [0, 1, 2, 3]) {
    const g = geo.box(1.2, h * (0.72 + 0.1 * ((a + seed) % 3)), 0.12, { mat: a % 2 ? 'ceramic' : 'shade', bevel: 0.04, rot: [0.07, 0, ((a * 5 + seed) % 3 - 1) * 0.06], at: [((a + seed) % 2 - 0.5) * 0.16, h * 0.4, s / 2 + 0.05] });
    g.rotateY(a * HALF);
    out.push(g);
  }
  if (h < 1.5) for (let i = 0; i < 4; i++) out.push(geo.cyl(0.13 + 0.03 * i, 1.5 + 0.3 * i, { axis: 'z', mat: 'brass', seg: 8, rot: [0.1 * i, 0.5 - 0.35 * i, 0], at: [-0.5 + i * 0.34, h + 0.05, 0.1 * i] }));
  return out;
}

/** What lies between the feet: burnt keel, spilled organ pipes, coals. Flat enough to walk over. */
function litter(geo) {
  const out = [geo.box(1.5, 0.2, 6.2, { mat: 'dark', bevel: 0.05, rot: [0.02, 0.05, 0.03], at: [0.1, 0.06, 0] }), geo.box(0.3, 0.16, 5.6, { mat: 'brass', bevel: 0, rot: [0, -0.08, 0], at: [-0.7, 0.2, 0.1] })];
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4, r = 1.1 + (i * 37 % 10) * 0.22, x = Math.cos(a) * r, z = Math.sin(a) * r * 1.4;
    out.push(geo.cyl(0.13 + (i % 3) * 0.05, 1.5 + (i % 4) * 0.5, { axis: 'z', mat: 'brass', seg: 8, rot: [0, a * 1.7, 0], at: [x, 0.12, z] }));
    out.push(geo.box(0.9, 0.08, 1.2, { mat: i % 2 ? 'ceramic' : 'shade', bevel: 0.02, rot: [0.08, a, 0.05], at: [-x * 1.2, 0.05, z * 0.9] }));
    out.push(geo.sphere(0.13 + (i % 3) * 0.05, { seg: [6, 4], mat: 'core', at: [x * 0.6, 0.12, -z * 0.7] }));
  }
  return out;
}

const NAMES = ['bell', 'cable', 'ribTall', 'ribShort', 'postHigh', 'postLow', 'litter'];
const MODEL = {
  id: 'airship-props',
  build: ({ geo }) => ({ parts: [bell(geo), geo.cyl(0.05, 1, { mat: 'dark', seg: 5 }), halfRib(geo, 1), halfRib(geo, 0.55), footing(geo, 2, 0), footing(geo, 1, 1), litter(geo)]
    .map((geometry, i) => ({ name: NAMES[i], parent: -1, pivot: [0, 0, 0], geometry, shadow: i !== 1 })) }),
  pose() {},
};
const [BELL, CABLE, TALL, SHORT, HIGH, LOW, LITTER] = NAMES.map((_, i) => i);

const Y = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(), _d = new THREE.Vector3();
const smooth = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

export function createProps(ctx, group) {
  let type = null, wreck = null, clock = 0;
  const falling = [], cables = [];

  const at = (x, y, z, rx, ry, rz, k = 1) => _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.setScalar(k));

  /** Matrix of a bell in its place under the rack, from the matrix of the rack. */
  function hanging(slot, rack, out, swing = 0) {
    const [x, z] = PARTS.bells[slot];
    return out.copy(rack).multiply(at(x, PARTS.bellY + 1.56, z, 0, 0, swing)).multiply(at2(0, -1.56, 0));
  }
  const _o = new THREE.Matrix4(), at2 = (x, y, z) => _o.makeTranslation(x, y, z);
  const _h = new THREE.Matrix4();

  function drawBells(dt, rack, left, open) {
    if (rack) for (let slot = PARTS.bells.length - left; slot < PARTS.bells.length; slot++) {
      hanging(slot, rack, _h, Math.sin(clock * 2.1 + slot) * (0.03 + 0.09 * open));
      type.push(BELL, _h, 0, 0.35 + 1.3 * open, 0, 0);
    }
    for (let i = falling.length - 1; i >= 0; i--) {
      const b = falling[i];
      b.t += dt;
      const k = b.t / b.life;
      if (k < 1) {
        const d = k * k, sway = Math.sin(b.t * 7 + b.slot) * 0.16 * (1 - k * 0.5);
        type.push(BELL, at(b.from[0] + (b.x - b.from[0]) * smooth(k * 1.1), b.from[1] + (b.y + 1.36 - b.from[1]) * d, b.from[2] + (b.z - b.from[2]) * smooth(k * 1.1), sway, b.t * 1.4, sway * 0.6), 0, 1.6 + 1.6 * k, 0, 0);
        continue;
      }
      // It stands for a moment, cracked and still ringing, and goes.
      const age = b.t - b.life, stay = b.inside ? 2.6 : 5;
      if (age > stay + 0.8) { falling.splice(i, 1); continue; }
      const ring = Math.sin(age * 46) * 0.05 * Math.exp(-age * 2.2), lean = b.inside ? 0 : b.lean;
      type.push(BELL, at(b.x, b.y + (b.inside ? 1.3 : 0.75), b.z, lean + ring, b.yaw, lean * 0.6 - ring), 0, Math.max(0.15, 1.4 - age), smooth((age - stay) / 0.8), 0.5);
    }
  }

  function drawCables(dt, hooks) {
    for (let i = cables.length - 1; i >= 0; i--) {
      const c = cables[i], u = ctx.units?.get(c.n), hook = hooks?.[c.hook];
      if (hook) c.top = [...hook];
      if (c.loose) {
        c.t += dt;
        if (c.t > 0.9) { cables.splice(i, 1); continue; }
        c.top[1] -= 22 * c.t * dt;
      } else if (u && u.present !== false && u.hp > 0) {
        c.end = [u.x, u.y + 1.7, u.z];
        c.seen = true;
        if (u.y - ctx.groundAt(u.x, u.y, u.z) < 0.25 && c.age > 0.6) c.loose = true;
      } else if (c.seen || c.age > 2) c.loose = true;
      c.age += dt;
      if (!c.top || !c.end) continue;
      _d.set(c.top[0] - c.end[0], c.top[1] - c.end[1], c.top[2] - c.end[2]);
      const length = _d.length();
      if (length < 0.4) continue;
      _q.setFromUnitVectors(Y, _d.multiplyScalar(1 / length));
      type.push(CABLE, _m.compose(_p.set((c.top[0] + c.end[0]) / 2, (c.top[1] + c.end[1]) / 2, (c.top[2] + c.end[2]) / 2), _q, _s.set(1, length, 1)), 0, 1, c.loose ? c.t : 0, 0);
    }
  }

  function drawWreck(dt) {
    if (!wreck) return;
    wreck.t += dt;
    if (wreck.going) { wreck.going += dt; if (wreck.going > 1.7) { wreck = null; return; } }
    const grow = smooth(wreck.t / 0.8), gone = wreck.going ? smooth((wreck.going - 0.9) / 0.8) : 0, sink = wreck.going ? smooth(wreck.going / 1.5) * 3.4 : 0;
    const heat = 0.3 + 1.5 * Math.exp(-wreck.t / 14);
    for (const row of wreck.rows) {
      const flick = heat * (0.7 + 0.3 * Math.sin(clock * 9 + row.seed));
      type.push(row.part, at(row.x, row.y - (1 - grow) * 1.5 - sink * row.fall, row.z, (row.lean ?? 0) + (wreck.going ? row.fall * wreck.going * 0.16 : 0), row.yaw, row.roll ?? 0, row.k ?? 1), 0, flick, Math.max(gone, 1 - grow), 0.72);
    }
  }

  return {
    falling, cables,
    get wreck() { return wreck; },
    drop(slot, from, x, y, z, ms) { falling.push({ slot, from, x, y, z, t: 0, life: Math.max(0.2, ms / 1000), yaw: slot * 1.9, lean: 0.22 + (slot % 3) * 0.08, inside: false }); },
    /** The bell nearest to a point that is about to land there goes over him. */
    over(x, z) {
      let best = null, d = 4;
      for (const b of falling) { const e = Math.hypot(b.x - x, b.z - z); if (e < d && b.t > b.life - 0.4) { best = b; d = e; } }
      if (best) best.inside = true;
      return best;
    },
    ropes(list) { list.forEach((n, i) => cables.push({ n, hook: i % PARTS.hooks.length, top: null, end: null, age: 0, t: 0, loose: false, seen: false })); },
    snap() { for (const c of cables) c.loose = true; },
    /** The rows of the wreck from match state: w = [x, y, z, yaw256, joint, ribs]. */
    setWreck(w, baseAt, fresh) {
      const key = w ? w.join() : '';
      if (!w) { if (wreck && !wreck.going) wreck.going = 1e-3; return; }
      if (wreck?.key === key) return;
      const [x, , z, y256, joint, ribs] = w, yaw = y256 / 128 * PI, rows = [], old = wreck?.t ?? (fresh ? 0 : 9);
      if (!ribs) { wreck = { key, rows, t: 0, going: 0, spots: [], x, y: w[1], z, yaw }; return; }
      const feet = wreckFeet(x, z, yaw, joint), spots = [];
      feet.forEach((foot, bit) => {
        if (!((ribs >> bit) & 1)) return;
        const rib = wreckRib(x, z, yaw, joint, foot.i), k = Math.min(1, hullRadius((foot.i - (W.ribs - 1) / 2) * W.spacing) / 6.6);
        const cx = Math.floor(foot.x) + 0.5, cz = Math.floor(foot.z) + 0.5, y = baseAt(cx, w[1], cz);
        const pair = (ribs >> (bit ^ 1)) & 1, tall = pair && foot.i % 3 !== 1, turn = rib.yaw + (foot.side < 0 ? PI : 0);
        rows.push({ part: tall ? TALL : SHORT, x: cx, y, z: cz, yaw: turn, k: 0.78 + 0.22 * k, fall: 1, seed: bit, lean: tall ? 0 : ((bit * 5) % 7 - 3) * 0.05 });
        rows.push({ part: HIGH, x: cx, y, z: cz, yaw: rib.yaw, fall: 0.8, seed: bit });
        const s = Math.sin(yaw), c = Math.cos(yaw), ex = Math.floor(foot.x + s * 1.02) + 0.5, ez = Math.floor(foot.z + c * 1.02) + 0.5;
        if ((ex !== cx || ez !== cz) && baseAt(ex, w[1], ez) === y) rows.push({ part: LOW, x: ex, y, z: ez, yaw: rib.yaw + 0.3, fall: 0.8, seed: bit + 40 });
        spots.push([cx, y + 1.6, cz]);
      });
      for (let i = 0; i < W.ribs; i++) {
        const rib = wreckRib(x, z, yaw, joint, i), y = baseAt(rib.x, w[1], rib.z);
        rows.push({ part: LITTER, x: rib.x, y, z: rib.z, yaw: rib.yaw + ((i * 7) % 5 - 2) * 0.12, fall: 0.3, seed: i * 3 });
        spots.push([rib.x, y + 0.3, rib.z]);
      }
      wreck = { key, rows, t: old, going: 0, spots, x, y: w[1], z, yaw };
    },
    clear() { falling.length = cables.length = 0; wreck = null; },
    /** rack: world matrix of the rack or null, left: bells in it, open 0..1, hooks: world points of the winches. */
    draw(dt, { rack = null, left = 0, open = 0, hooks = null } = {}) {
      clock = (clock + dt) % 3600;
      const busy = rack || falling.length || cables.length || wreck;
      if (!busy) { if (type?.busy) { type.begin(); type.end(); type.busy = false; } return; }
      if (!type) { if (!ctx.units?.material) return; type = new UnitType({ id: 'airship-props', height: 4, radius: 1.4, zones: [] }, MODEL, ctx.units.material, group); }
      type.busy = true;
      type.begin();
      drawBells(dt, rack, left, open);
      drawCables(dt, hooks);
      drawWreck(dt);
      type.end();
    },
    dispose() { type?.dispose(); },
  };
}

/** The ship itself on the ground: it goes on being drawn for the two seconds it needs to fall in on itself. */
export function createHulk(ctx) {
  const poser = new Poser();
  let hulk = null;
  return {
    get on() { return !!hulk; },
    take(unit) { hulk = unit.type ? { unit, t: 0, y: unit.y } : null; },
    clear() { hulk = null; },
    draw(dt, seconds) {
      if (!hulk) return;
      const { unit } = hulk, { type } = unit;
      hulk.t += dt;
      const k = hulk.t / seconds;
      if (k < 1.25) {
        const y = hulk.y - 5.4 * smooth(k * 0.9), u = ctx.units._input(unit, ctx.units.now, 0), { field } = ctx.units, eye = ctx.camera?.position;
        type.evaluate(poser, u, (ctx.units.now / 1000) % 3600, unit.x, y, unit.z, unit.yaw, 1);
        const at = field.open(type.parts.length);
        if (at >= 0) {
          type.parts.forEach((part, i) => {
            // The skins burn away from one end to the other, the frame goes last.
            const cell = /^cell(\d)/.exec(part.name), from = cell ? 0.08 + 0.1 * cell[1] : 0.55;
            const gone = smooth((k - from) / 0.6);
            if (type.hidden[i] || unit.broken?.has(i) || gone >= 0.99) field.none(at + i);
            else field.part(at + i, type.world[i].elements, 0, 0.6 * poser.g[i] * (1 - gone), gone, 0.35 + 0.6 * smooth(k));
          });
          field.show(type, at, unit.x, y, unit.z, type.cullRadius, eye ? Math.hypot(unit.x - eye.x, y - eye.y, unit.z - eye.z) : 0);
        }
        field.end();
      }
      if (k >= 1.25) hulk = null;
    },
  };
}
