/**
 * The burning country round the fight: fields on fire beside the lanes, blazes in ruins and among the Forge's
 * wrecks, their smoke leaning in the wind. How much of it burns follows the match: little in wave 1, half of it by
 * the middle, everything behind a line that has fallen. Presentation only; which places there are is the same for
 * everyone (seeded by the map), and none of them is within LANE_CLEAR of a lane, so the ground the fight
 * is about stays open to see.
 *
 * Three draw calls with the programs of fx/wardamage.js: all of it is animated in the vertex shader, and the
 * instance data, burning places only, is written when a place catches fire or goes out.
 */
import * as THREE from '../../vendor/three.module.js';
import { byLoad, load } from '../../engine/load-level.js';
import { displaySettings } from '../../ui/display-settings.js';
import { FLUID_BLOCKS } from '../../../../shared/world/blocks.js';
import { WAR_FX_SHADERS, quads } from './wardamage.js';

/** Places per graphics tier. */
export const BATTLE_FIRES = Object.freeze({ low: 40, medium: 78, high: 126, ultra: 140 });
export const LANE_CLEAR = 15;
/** Instances per place: the last flame is the glow on the ground. */
const FLAMES = 13, PUFFS = 11, EMBERS = 12;
const NEVER = 1e7, CHECK_S = 1.5;
const WIND = [-0.96, 0, 0.28];
const SPRITE = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
const CARD = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function mulberry(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segmentDistance(px, pz, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], k = clamp(((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
  return Math.hypot(px - a[0] - dx * k, pz - a[1] - dz * k);
}

/**
 * The places [{ x, z, line, kind: 'field' | 'blaze', at, seed }] of a map, most important first. `at` 0..1: it
 * burns once the danger there (dangerAt) is higher. Line 0 is the Forge.
 */
export function firePlaces(invasion, cap) {
  const lines = invasion?.lines ?? [], rand = mulberry(0x51f7), places = [];
  const lanes = [];
  for (const line of lines) for (const lane of line.lanes ?? []) {
    for (let i = 1; i < (lane.points?.length ?? 0); i++) lanes.push([lane.points[i - 1], lane.points[i]]);
  }
  const free = (x, z, kind) => {
    if (z < 18 || z > 302 || x < 24) return false;
    if (lanes.some(([a, b]) => segmentDistance(x, z, a, b) < LANE_CLEAR + (kind === 'field' ? 4 : 0))) return false;
    for (const line of lines) {
      if (Math.hypot(line.post.x - x, line.post.z - z) < 34) return false;
      for (const p of [...(line.deploy ?? []), ...(line.vehiclePads ?? [])]) if (Math.hypot(p.x - x, p.z - z) < 14) return false;
    }
    return !places.some(p => Math.hypot(p.x - x, p.z - z) < 14);
  };
  const per = Math.max(3, Math.floor(cap / (lines.length + 1)));
  const fill = (count, line, x0, x1, along) => {
    for (let n = 0, tries = 0; n < count && tries < count * 60; tries++) {
      const kind = rand() < 0.55 ? 'field' : 'blaze';
      let x = x0 + rand() * (x1 - x0), z = 18 + rand() * 284;
      // Two in three line the lanes, just outside the ground that has to stay clear.
      if (along.length && rand() < 0.66) {
        const [a, b] = along[Math.floor(rand() * along.length)], k = rand(), side = rand() < 0.5 ? -1 : 1, off = LANE_CLEAR + 5 + rand() * 22;
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
        x = a[0] + dx * k - dz / len * off * side; z = a[1] + dz * k + dx / len * off * side;
        if (x < x0 || x > x1) continue;
      }
      if (!free(x, z, kind)) continue;
      // The first of every line burns from the start.
      places.push({ x, z, line, kind, at: line ? 0.1 + 0.72 * (n / count) : 0.08 + 0.5 * (n / count), seed: rand() });
      n++;
    }
  };
  for (const line of lines) {
    const x0 = line.post.x + 8, x1 = line.post.x + 165;
    fill(per, line.n, x0, x1, lanes.filter(([a, b]) => Math.max(a[0], b[0]) > x0 && Math.min(a[0], b[0]) < x1));
  }
  if (lines.length) fill(per, 0, 884, 1004, []);
  return places.slice(0, cap);
}

/** How dangerous the ground at a line is, 0..1, from the match state: waves, the push of the moment, lost lines. */
export function dangerAt(line, state) {
  if (!state) return 0;
  if (state.phase === 'victory') return 0.12;
  const w = clamp((state.wave || 0) / (state.waves || 12), 0, 1), push = state.phase === 'assault' ? 0.12 : 0;
  if (line === 0) return 0.3 + 0.7 * w + push;
  if (line < state.front) return 1;
  return line === state.front ? 0.16 + 0.72 * w + push : 0.05 + 0.3 * w;
}

export function create(ctx) {
  const tier = ctx.worldview?.graphics?.tier, cap = BATTLE_FIRES[tier] ?? BATTLE_FIRES.medium;
  const group = new THREE.Group();
  group.name = 'invasion-battlefires';
  ctx.root?.add(group);
  const time = { value: 0 }, light = { value: 1 }, flicker = { value: 1 };
  const fog = { value: new THREE.Color(ctx.worldview?.palette?.fog ?? '#8a7466') };
  const wind = { value: new THREE.Vector3(...WIND) };
  const smoke = quads('smoke', cap * PUFFS, [['iBase', 4], ['iShape', 4], ['iLife', 4]], WAR_FX_SHADERS.smoke,
    { uTime: time, uFog: fog, uLight: light, uWind: wind }, 4, SPRITE);
  const flames = quads('flames', cap * FLAMES, [['iPos', 3], ['iSize', 4], ['iLife', 3]], WAR_FX_SHADERS.flames,
    { uTime: time, uFlicker: flicker }, 6, CARD);
  const embers = quads('embers', cap * EMBERS, [['iBase', 4], ['iShape', 3], ['iLife', 2]], WAR_FX_SHADERS.embers,
    { uTime: time, uWind: wind }, 7, SPRITE);
  const layers = [smoke, flames, embers];
  for (const layer of layers) group.add(layer.mesh);

  let places = null, clock = 0, checkAt = 0;

  /** Ground of a place, or null over water or in a hole in the map. */
  function floor(x, z) {
    const y = ctx.groundAt(x, 94, z);
    return y > 1 && y < 94 && !FLUID_BLOCKS.has(ctx.getBlock(Math.floor(x), y - 1, Math.floor(z))) ? y : null;
  }

  /** As floor(), and null too on a roof, a wall or a ledge: what burns lies on open ground. */
  function openFloor({ x, z, kind }) {
    const y = floor(x, z);
    if (y === null) return null;
    const step = kind === 'field' ? 2.5 : 4.5;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, r = k % 2 ? 6 : 11, at = floor(x + Math.cos(a) * r, z + Math.sin(a) * r);
      if (at !== null && y - at > step) return null;
    }
    return y;
  }

  /** The instances of a place; its spots are looked up when it first burns and kept. */
  function lay(place) {
    const rand = mulberry(place.seed * 1e9), field = place.kind === 'field', { x, z } = place, big = 0.75 + 0.6 * rand();
    const along = rand() * Math.PI, ax = Math.cos(along), az = Math.sin(along), spots = [];
    const count = FLAMES - 1, rows = place.rows = { flames: [], puffs: [], embers: [], smoke: field ? 6 : PUFFS };
    for (let k = 0; k < count; k++) {
      // A field burns in a ragged line, a wreck in one heap.
      const s = field ? (k - (count - 1) / 2) * 1.8 : (rand() - 0.5) * 4.2 * big, t = (rand() - 0.5) * (field ? 2.4 : 4.2 * big);
      const px = x + ax * s - az * t, pz = z + az * s + ax * t, py = floor(px, pz);
      const y = py !== null && Math.abs(py - place.y) < 5 ? py : place.y;
      const h = field ? 1.3 + rand() * 1.7 : (2.2 + 4.2 * rand() * rand() + 1.2 * rand()) * big;
      spots.push([px, y, pz]);
      rows.flames.push([px, y, pz, h * (field ? 1.35 : 0.8), h, rand(), 0, k * 0.5, 0, 1]);
    }
    rows.flames.push([x, place.y, z, (field ? 9 : 10) * big, 5 * big, rand(), 1, 0, 0, field ? 0.6 : 0.9]);
    const height = field ? 22 + 12 * rand() : 52 + 34 * rand(), width = field ? 6.5 : 10 + 4 * big, seed = rand();
    for (let k = 0; k < rows.smoke; k++) {
      rows.puffs.push([x, place.y + (field ? 0.6 : 1.6), z, seed, height, width, (k * 0.618034) % 1, field ? 0.42 : 0.72, 0, 0, field ? 0.42 : 0.88, field ? 0.35 : 0.8]);
    }
    for (let k = 0; k < EMBERS; k++) {
      const [ex, ey, ez] = spots[k % count];
      rows.embers.push([ex, ey, ez, rand(), field ? 2.2 : 1.4, field ? 5 : 11 * big, rand(), 0, 0]);
    }
  }

  /** One instance into a layer. `row[at]` is how long after the place it starts, `row[at + 1]` when it stops. */
  function put(layer, index, row, at, ignite, out) {
    const delay = row[at];
    row[at] = delay + ignite;
    row[at + 1] = out;
    layer.set(index, row);
    row[at] = delay;
  }

  let drawnLevel = 0;
  /** Everything that burns or is still going out, packed. */
  function pack() {
    drawnLevel = load.level;
    const tongues = byLoad(FLAMES - 1, FLAMES - 1, 9, 6), sparks = byLoad(EMBERS, EMBERS, 6, 0), thin = byLoad(1, 1, 0.65, 0.45);
    let nf = 0, np = 0, ne = 0;
    for (const place of places) {
      // The last puffs outlive the fire by up to 12 s.
      if (!place.rows || clock > place.out + 12) continue;
      const { rows, ignite, out } = place, puffs = Math.ceil(rows.smoke * thin);
      for (let k = 0; k < tongues; k++) put(flames, nf++, rows.flames[k], 7, ignite, out);
      put(flames, nf++, rows.flames[FLAMES - 1], 7, ignite, out);
      for (let k = 0; k < puffs; k++) {
        const row = rows.puffs[k], opacity = row[7];
        // Fewer puffs, each denser: the column stays a column.
        row[7] = Math.min(1, opacity * Math.sqrt(rows.smoke / puffs));
        put(smoke, np++, row, 8, ignite, out);
        row[7] = opacity;
      }
      for (let k = 0; k < sparks; k++) put(embers, ne++, rows.embers[k], 7, ignite, out);
    }
    smoke.commit(np);
    flames.commit(nf);
    embers.commit(ne);
  }

  function check(state) {
    let changed = drawnLevel !== load.level;
    for (const place of places) {
      const burning = dangerAt(place.line, state) > place.at;
      if (burning === place.burning) continue;
      place.burning = burning;
      if (!burning) place.out = clock + 3 + place.seed * 8;
      else {
        if (!place.rows) {
          place.y = openFloor(place);
          if (place.y === null) { place.at = Infinity; place.burning = false; continue; }
          lay(place);
        }
        // Late joiners find it burning; what catches fire during the match takes a moment.
        place.ignite = clock < 6 ? -20 : clock + place.seed * 12;
        place.out = NEVER;
      }
      changed = true;
    }
    if (changed) pack();
  }

  return {
    get places() { return places ?? []; },
    update(dt, frame) {
      clock += Math.min(0.1, Math.max(0, Number(dt) || 0));
      time.value = clock;
      flicker.value = displaySettings().reducedMotion === true ? 0.25 : 1;
      const c = ctx.scene?.fog?.color;
      if (c) { fog.value.copy(c); light.value = clamp((c.r * 0.3 + c.g * 0.55 + c.b * 0.15) * 3.2, 0.3, 1); }
      if (clock < checkAt) return;
      checkAt = clock + CHECK_S;
      const state = frame?.state ?? ctx.state;
      if (!state || !ctx.mapMeta?.invasion) return;
      if (!places) {
        places = firePlaces(ctx.mapMeta.invasion, cap);
        for (const place of places) { place.burning = false; place.ignite = place.out = place.y = 0; place.rows = null; }
      }
      check(state);
    },
    dispose() {
      for (const layer of layers) layer.dispose();
      group.parent?.remove(group);
    },
  };
}
