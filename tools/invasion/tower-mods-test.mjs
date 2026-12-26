// Field modules of the gun towers: catalog, buying one, what it changes, sale and rebuild, the card and the model parts.
//   node tools/invasion/tower-mods-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { BUILD_CATALOG } from '../../shared/invasion/build.js';
import { TOWER_MODS, structureWorth, towerSpecs } from '../../shared/invasion/tower-mods.js';
import { formatInvasionAction, parseInvasionAction } from '../../shared/invasion/actions.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { modulesOf, refundOf } from '../../public/js/invasion/build/placement.js';
import { disposeModGeometry, modGeometry } from '../../public/js/invasion/fx/defence-mods.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2, solid = new Uint8Array(SX * SY * SZ), at = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) solid[at(x, y, z)] = 1;
const inside = (x, y, z) => x >= 0 && z >= 0 && y >= 0 && x < SX && z < SZ && y < SY;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i) * 5), z + Math.round(Math.sin(i) * 5)), yaw: 0 }));
const line = (n, flag, x) => ({ n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 }, buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }], deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [] });
const world = { dimensions: { sx: SX, sy: SY, sz: SZ }, findSpawns: () => [spot(20, 20)],
  getBlock: (x, y, z) => (inside(x, y, z) ? solid[at(x, y, z)] : y >= SY ? 0 : 1),
  setBlock: (x, y, z, id) => { if (!inside(x, y, z)) return false; solid[at(x, y, z)] = id; return true; } };
const events = [], mapMeta = { id: 'longwatch', dimensions: world.dimensions, spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [line(1, 'E', 290), line(2, 'D', 180), line(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [['C', 70], ['D', 180], ['E', 290]].map(([id, x]) => ({ id, name: id, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) })) } };
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, { units, structures, economy } = policy;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
game.addClient('b1', 'b1');
const player = game.entities.get('b1');
const stand = (x, z) => Object.assign(player, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive' });
run(100);
policy.waves.step = () => null; // The build phase lasts as long as the test needs.

// --- catalog ----------------------------------------------------------------------------------------------------------
for (const [kind, mods] of Object.entries(TOWER_MODS)) {
  const base = Object.freeze({ range: -1, damage: -1 }), specs = towerSpecs(kind, base);
  ok(BUILD_CATALOG[kind] && mods.length === 2 && mods[0].id !== mods[1].id && mods.every(m => m.cost > 0 && m.cost < BUILD_CATALOG[kind].cost && m.name && m.text.length < 48), `${kind} has two modules`);
  ok(specs[0].range === -1 && specs.length === 3 && mods.every((m, i) => Object.entries(m.spec).every(([k, v]) => specs[i + 1][k] === v)), `${kind}: the module goes over the tower's own numbers`);
  for (const slot of [1, 2]) ok(Object.values(modGeometry(kind, slot)).some(g => g?.getAttribute?.('position')?.count > 0), `${kind} ${slot} is visible on the model`);
}
disposeModGeometry();
eq(parseInvasionAction(formatInvasionAction({ type: 'mod', id: 's7', slot: 2 })), { type: 'mod', id: 's7', slot: 2 }, 'the action survives the wire');
for (const bad of ['inv:mod:s7:0', 'inv:mod:s7:3', 'inv:mod:s7', 'inv:mod:s7:1:1']) eq(parseInvasionAction(bad), null, bad);

// --- buying one -------------------------------------------------------------------------------------------------------
const place = (kind, x, z) => { const r = structures.place(kind, { x, y: GROUND, z }, 0, player, { free: true, instant: true }); ok(r.ok, `${kind}: ${r.reason}`); return r.structure; };
const mod = (id, slot) => policy.invasionAction(player, { type: 'mod', id, slot }, game.now);
const row = s => structures.snapshot().find(r => r[0] === s.id);
const at1 = place('atturret', 310, 60), wall = place('wall', 310, 70), cost = TOWER_MODS.atturret.map(m => m.cost);
stand(313.5, 60.5);
economy.set(100);
eq(mod(at1.id, 1).reason, 'supply', 'costs supply');
economy.set(2000);
eq(mod(wall.id, 1).ok, false, 'a wall takes none');
ok(mod(at1.id, 1).ok && row(at1)[13] === 1, 'fitted and in the snapshot');
eq(economy.supply, 2000 - cost[0], 'paid once');
eq(mod(at1.id, 1).reason, 'fitted', 'not twice');
eq(modulesOf(row(at1), 2000, true).map(m => m.state), ['fitted', 'ready'], 'the card knows');
ok(mod(at1.id, 2).ok && row(at1)[13] === 2, 'the other one replaces it');
stand(380.5, 60.5);
policy.waves.phase = 'assault';
ok(!mod(at1.id, 1).ok, 'only within reach during assault');
policy.waves.phase = 'build';
ok(mod(at1.id, 1).ok, 'front-line strategic reach between waves');
ok(mod(at1.id, 2).ok, 'restore slot 2 for worth check');
eq(structureWorth('atturret', 2), BUILD_CATALOG.atturret.cost + cost[1], 'the module is part of what it is worth');
eq(structures.refundFor(at1), refundOf(row(at1)), 'server and card agree on the refund');

// --- what it changes --------------------------------------------------------------------------------------------------
const dummy = (type, x, z) => { const def = UNIT_DEFS.find(d => d.id === type), u = units.spawn(type, x, def.nav === 'air' ? GROUND + 6 : GROUND, z, { force: true, yaw: Math.PI / 2 }); u.behavior = { update() {} }; return u; };
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); for (const s of structures.list()) structures.remove(s.id); run(TICK_MS * 3); };
/** Seconds of fire at `rows` from a tower with module `slot`: damage dealt to each. */
const fire = (kind, slot, rows, ms) => {
  clear();
  const s = place(kind, 300, 60);
  if (slot) structures.mount(s, slot);
  const list = rows.map(([type, x, z]) => dummy(type, x + 0.5, z + 0.5));
  run(ms);
  return list.map(u => (u.alive ? u.maxHp - u.hp : u.maxHp));
};
economy.set(1e6);
eq(fire('atturret', 0, [['sexton', 380, 95]], 5000)[0], 0, 'a bare AT gun does not reach 87 m');
ok(fire('atturret', 1, [['sexton', 380, 95]], 5000)[0] > 0, 'SABOT does');
const crowd = [['acolyte', 330, 60], ['acolyte', 333, 61], ['acolyte', 330, 63], ['acolyte', 327, 58]], hurt = rows => rows.filter(d => d > 0).length;
ok(hurt(fire('atturret', 2, crowd, 1500)) > hurt(fire('atturret', 0, crowd, 1500)), 'HE SHELLS hit the crowd');
ok(hurt(fire('tesla', 1, [['acolyte', 339, 60]], 6000)) > hurt(fire('tesla', 0, [['acolyte', 339, 60]], 6000)), 'LONG COIL reaches further');
const flyer = [['acolyte', 330, 60], ['moth', 334, 62]];
{ const [ground, air] = fire('mgturret', 2, flyer, 2600); ok(air > ground, `FLAK FUSE takes the flyer first (${air | 0} to ${ground | 0})`); }

// --- rebuild ----------------------------------------------------------------------------------------------------------
clear();
economy.set(5000);
const lost = place('mgturret', 310, 60);
structures.mount(lost, 1);
structures.damage(lost.id, 1e6, null);
run(400);
policy.waves.phase = 'build';
stand(316.5, 66.5);
policy.invasionAction(player, { type: 'rebuild' }, game.now);
for (let i = 0; i < 60 && !structures.list().some(s => s.kind === 'mgturret'); i++) run(200);
eq(structures.list().find(s => s.kind === 'mgturret')?.data.mod, 1, 'a rebuilt tower gets its module back');
console.log(`invasion tower modules: ${checks} checks passed`);
