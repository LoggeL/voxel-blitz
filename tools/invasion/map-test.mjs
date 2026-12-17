#!/usr/bin/env node
// The Long Watch map contract (docs/pve-invasion-contract.md): invasion and
// Conquest layout schema, standing room at every authored point, walkability
// from every spawn rectangle to its post (infantry and radius-6 units), the
// three 12 m lanes of every sector, and deterministic generation. Seconds.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as B from '../../shared/world/blocks.js';
import { MAP_IDS, createMapState, getMapMeta } from '../../shared/world/templates.js';
import { MAP_MODE_COMPATIBILITY } from '../../shared/modes.js';
import { isBattlefieldMap } from '../../shared/world/battlefields.js';
import { conquestPlanFor } from '../../shared/world/battlefield-plans.js';
import { groundRegions } from '../../shared/world/ground-field.js';
import { battlefieldDamageProtection } from '../../shared/world/shape-pass.js';
import { getMapDimensions } from '../../shared/world/dimensions.js';
import { generateLongwatchInto } from '../../shared/world/longwatch/generate.js';
import { LONGWATCH_SECTORS, LONGWATCH_SIGNS } from '../../shared/world/longwatch/plan.js';
import { FlowField } from '../../server/modes/conquest/invasion/units/nav.js';
import { loadLongwatch, printWalkability, walkabilityReport } from './map-preview.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const map = loadLongwatch();
const { world, meta, get } = map;
console.log(`generation: ${map.generateMs} ms (cold template build)`);
const bytes = world.serializeWorld();
console.log(`serialized: ${(bytes.length / 1024).toFixed(0)} KiB (${bytes.length} bytes, VB v${bytes[2]})`);

// Registration.
ok(MAP_IDS.includes('longwatch') && isBattlefieldMap('longwatch'), 'longwatch is a registered battlefield');
eq(MAP_MODE_COMPATIBILITY.longwatch, ['conquest'], 'longwatch plays Conquest only');
eq(meta.dimensions, { sx: 1024, sy: 96, sz: 320 }, 'dimensions');
eq(getMapDimensions('longwatch'), meta.dimensions, 'dimensions table');
eq(meta.navigation.mode, 'surface', 'surface navigation');
ok(groundRegions('longwatch').length > 0, 'smooth ground region');
ok(typeof battlefieldDamageProtection('longwatch') === 'function', 'damage protection');
ok(conquestPlanFor('longwatch').dimensions.sz === 320, 'own Conquest plan, not Frontier');

// Invasion layout.
const inv = meta.invasion;
eq(inv.lines.map(l => l.n), [1, 2, 3, 4, 5], 'five lines, front to home');
eq(inv.lines.map(l => l.flag), ['E', 'D', 'C', 'B', 'A'], 'flags E..A');
eq(inv.lines.map(l => l.name), ['DORNFELD', 'KALKBRUCH', 'BRÜCKENAU', 'STAUSTUFE', 'LONGWATCH KEEP'], 'line names');
const postX = [800, 645, 480, 310, 135];
const finite = p => [p.x, p.y, p.z].every(Number.isFinite);
const standing = (p, what) => {
  const x = Math.floor(p.x), z = Math.floor(p.z), y = Math.floor(p.y);
  ok(B.isSolidBlock(get(x, y - 1, z)) && !B.isSolidBlock(get(x, y, z)) && !B.isSolidBlock(get(x, y + 1, z)),
    `${what}: stands on ground with headroom at ${p.x},${p.y},${p.z}`);
};
for (const [k, l] of inv.lines.entries()) {
  const tag = `line ${l.n}`;
  ok(Math.abs(l.post.x - postX[k]) < 20 && l.post.radius === 12, `${tag}: post near x ${postX[k]}, radius 12`);
  standing(l.post, `${tag} post`);
  const b = l.buildZone;
  ok([b.x0, b.z0, b.x1, b.z1].every(Number.isInteger) && b.x0 < b.x1 && b.z0 < b.z1, `${tag}: build zone`);
  ok(l.post.x > b.x0 && l.post.x < b.x1 && l.post.z > b.z0 && l.post.z < b.z1, `${tag}: post inside its build zone`);
  eq(l.spawns.map(s => s.side), ['north', 'center', 'south'], `${tag}: north, center and south spawns`);
  for (const s of l.spawns) {
    ok([s.x, s.z, s.w, s.d].every(Number.isInteger) && s.w > 0 && s.d > 0, `${tag} ${s.side}: rectangle`);
    const out = Math.hypot(s.x + s.w / 2 - l.post.x, s.z + s.d / 2 - l.post.z), least = s.side === 'center' ? 130 : 150;
    ok(s.x > l.post.x + 30 && out >= least, `${tag} ${s.side}: enemies march in from the east, ${Math.round(out)} m out`);
  }
  ok(l.deploy.length >= 4, `${tag}: deploy points`);
  for (const d of l.deploy) {
    ok(finite(d) && Number.isFinite(d.yaw) && d.x < l.post.x, `${tag}: deploy point west of the post`);
    standing(d, `${tag} deploy`);
  }
  ok(l.airEntry.length >= 1 && l.airEntry.every(p => finite(p) && p.y > l.post.y + 10 && p.y < 96), `${tag}: air entries over the ground`);
  eq(l.vehiclePads.map(p => p.type), ['tank', 'jeep', 'jeep_at', 'helicopter'], `${tag}: vehicle pads`);
  for (const p of l.vehiclePads) {
    ok(typeof p.id === 'string' && finite(p) && Number.isFinite(p.yaw), `${tag}: pad ${p.type}`);
    standing(p, `${tag} pad ${p.type}`);
  }
}
const ids = inv.lines.flatMap(l => l.vehiclePads.map(p => p.id));
eq(new Set(ids).size, ids.length, 'vehicle pad ids are unique');
ok(inv.forge.x0 >= 880 && inv.forge.x1 <= 1023 && inv.forge.z0 < inv.forge.z1, 'forge rectangle');
{
  // Bosses and the miniboss enter at the back of the Forge, whichever line is the front.
  const b = inv.bossEntry;
  ok(b.x >= 950 && b.x + b.w <= 985 && b.z >= 140 && b.z + b.d <= 180, 'boss entry at the back centre of the Forge, 150 m from the first post');
  for (const cls of ['heavy', 'giant']) {
    const f = new FlowField({ solid: (x, y, z) => B.isSolidBlock(get(x, y, z)), blockAt: get, structures: () => null },
      cls, { x0: 740, z0: 0, x1: b.x + b.w + 16, z1: 320 }, inv.lines[0].post);
    while (!f.step(100000));
    let free = true;
    for (let z = b.z + 0.5; z < b.z + b.d; z += 2) for (let x = b.x + 0.5; x < b.x + b.w; x += 2) free &&= f.cost[f.index(x, z)] < 1e8;
    ok(free, `boss entry: every spot has a ${cls} way out`);
  }
}

// Conquest layout.
const cq = meta.conquest;
eq(cq.flags.map(f => f.id), ['A', 'B', 'C', 'D', 'E'], 'Conquest flags A..E');
for (const f of cq.flags) {
  standing(f, `flag ${f.id}`);
  f.spawns.forEach(s => standing(s, `flag ${f.id} spawn`));
  const line = inv.lines.find(l => l.flag === f.id);
  ok(f.x === line.post.x && f.z === line.post.z, `flag ${f.id} is its line's command post`);
}
ok(cq.flags.find(f => f.id === 'A').x < cq.flags.find(f => f.id === 'E').x, 'A is home (west), E is the front (east)');
for (const team of ['alpha', 'bravo']) {
  const base = cq.bases[team];
  eq(base.spawns.length, 8, `${team}: 8 HQ spawns`);
  base.spawns.forEach(s => standing(s, `${team} spawn`));
  eq(meta.spawns.conquest[team], base.spawns, `${team}: Conquest spawn table`);
}
ok(cq.bases.alpha.x < 100 && cq.bases.bravo.x > 900, 'HQs at the two ends');
for (const v of cq.vehicleSpawns) standing(v, `vehicle ${v.id}`);
ok(cq.roads.length >= 6 && cq.roads.every(r => r.points.length >= 2 && r.points.every(p => p.length === 3)), 'roads');
eq(cq.crossings.map(c => c.kind), ['bridge', 'bridge', 'bridge'], 'three bridges in Brückenau');
eq(cq.weather, 'dusk', 'dusk war mood');
ok(Object.isFrozen(meta) && Object.isFrozen(inv.lines[0].post), 'metadata is frozen');

// Sector files tile the map.
eq(LONGWATCH_SECTORS.map(s => s.id), ['keep', 'staustufe', 'brueckenau', 'kalkbruch', 'dornfeld', 'forge'], 'sectors west to east');
let edge = 0;
for (const s of LONGWATCH_SECTORS) {
  eq(s.bounds.x0, edge, `${s.id}: bounds are contiguous`);
  eq(s.lanes.length, 3, `${s.id}: three lanes`);
  edge = s.bounds.x1;
}
eq(edge, 1024, 'sectors cover the map');

// Wall signs (public/js/engine/map-signs.js drops one that is not fully backed).
for (const [title, , x, y, z, width, height, face] of LONGWATCH_SIGNS) {
  const out = face === '+z' ? 1 : -1, bz = Math.floor(z - out * 0.01), bad = [];
  for (let dx = -width / 2 + 0.01; dx <= width / 2; dx += 0.25) {
    for (let dy = -height / 2 + 0.01; dy <= height / 2; dy += 0.25) {
      const bx = Math.floor(x + dx), by = Math.floor(y + dy), back = get(bx, by, bz);
      if (back === B.AIR || back === B.GLASS || get(bx, by, bz + out) !== B.AIR) bad.push(`${bx},${by},${bz}`);
    }
  }
  ok(!bad.length, `sign "${title}": solid wall behind and air in front (first bad cell ${bad[0]})`);
}

// Walkability.
const t0 = performance.now();
const report = walkabilityReport(map);
printWalkability(report);
for (const s of report.spawns) {
  ok(s.infantry, `line ${s.line} ${s.side}: infantry reach the post (${Math.round(s.reached * 100)}% of the rectangle)`);
  ok(s.heavy, `line ${s.line} ${s.side}: radius-6 units reach the post`);
}
for (const l of report.lanes) ok(l.ok, `${l.sector} ${l.id} lane: 12 m open and 1 m steps (clearance ${l.clearance} m at ${l.at}, step ${l.maxStep})`);
console.log(`walkability: ${Math.round(performance.now() - t0)} ms`);

// Determinism: a second generation gives the same voxels.
const hash = a => createHash('sha1').update(a).digest('hex');
const again = new Uint8Array(1024 * 96 * 320);
generateLongwatchInto({ dimensions: meta.dimensions }, again, null);
again.fill(B.BEDROCK, 0, 1024 * 320);
const template = new Uint8Array(again.length);
for (let y = 0, i = 0; y < 96; y++) for (let z = 0; z < 320; z++) for (let x = 0; x < 1024; x++, i++) template[i] = world.getBlock(x, y, z);
eq(hash(again), hash(template), 'generation is deterministic');
ok(createMapState('longwatch').apron?.limit > 0, 'airspace apron for the helicopters');

console.log(`longwatch map-test: ${checks} checks OK`);
