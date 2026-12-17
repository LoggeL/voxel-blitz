// ASCENDED ARK: BACKDRAFT. A furnace under fire marks its attacker, vents flame there after the tell,
// and can be dodged, blocked by cover or cancelled by taking the furnace / staggering the ARK.
//   node tools/invasion/units/elite-ark-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { BACKDRAFT } from '../../../server/modes/conquest/invasion/units/elite/ark.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };

const SX = 200, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(180, 60) } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(70, 60), radius: 12 }, buildZone: { x0: 70, z0: 20, x1: 130, z1: 100 },
    spawns: [{ side: 'center', x: 160, z: 52, w: 16, d: 14 }], deploy: ring(45, 60), airEntry: [{ x: 180, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(70, 60), radius: 12, home: 'alpha', spawns: ring(45, 60) }] },
};
const cells = new Map(), key = (x, y, z) => `${x},${y},${z}`;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < GROUND ? 1 : cells.get(key(x, y, z)) ?? 0),
  setBlock: (x, y, z, id) => { cells.set(key(x, y, z), id); return true; },
  findSpawns: () => [spot(20, 20)],
};
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
const units = game.mode.policy.units, api = units.api;
let fx = [];
const emit = api.fx;
api.fx = (...row) => { fx.push(row); emit(...row); };
const rings = () => fx.filter(r => r[0] === 'telegraph' && r[6] === 'flame');
const booms = () => fx.filter(r => r[0] === 'boom' && r[5] === 'flame');

game.addClient('s1', 's1');
const p = game.entities.get('s1');
let at = [112.5, GROUND, 60.5];
const stand = () => Object.assign(p, { x: at[0], y: at[1], z: at[2], vx: 0, vy: 0, vz: 0, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
const run = ms => { for (let t = 0; t < ms; t += TICK_MS) { stand(); game.step(TICK_MS); } };
const hit = (u, zone, amount) => units.damage(u, { amount, zone, cls: 'small', weapon: 'test', attacker: p, point: null });
function ark(opts = { elite: true }) {
  for (const u of units.list()) units.kill(u, { silent: true });
  run(100);
  at = [112.5, GROUND, 60.5];
  p.hp = 100;
  const u = units.spawn('ark', 130.5, 16, 60.5, { force: true, ...opts });
  u.behavior = { ...u.behavior, update() {} };
  fx = [];
  return u;
}
/** Enough on one furnace to make it vent, far from destroying it (weak points double it). */
const provoke = u => hit(u, 'engineL', BACKDRAFT.heat * 900 * u.hpScale * 0.55);

// an ordinary ark never vents
let u = ark({});
hit(u, 'engineL', 200);
run(600);
ok(!rings().length, 'no backdraft on an ordinary ark');

// a scratch is not enough
u = ark();
hit(u, 'engineL', 20);
run(400);
ok(!rings().length, 'a scratch does not provoke it');

// the tell, then the jet
provoke(u);
run(300);
ok(rings().length === 1, 'a provoked furnace marks a flame ring');
ok(Math.hypot(rings()[0][1] - 112.5, rings()[0][3] - 60.5) < 0.6 && rings()[0][5] === BACKDRAFT.tellMs, 'the ring is on the attacker and fills for the tell');
ok(fx.some(r => r[0] === 'shot' && r[1] === u.n && r[8] === 'flame'), 'embers run from the furnace into the ring');
p.hp = 100;
run(800);
ok(!booms().length && p.hp === 100, 'nothing explodes before the ring is full');
run(900);
ok(booms().length === 1, 'the jet lands once the ring is full');
ok(p.hp < 100 || p.state !== 'alive', `standing in the ring hurts (hp ${p.hp})`);

// cooldown
provoke(u);
run(1500);
ok(rings().length === 1, 'it needs to cool down before the next vent');
run(3600);
ok(rings().length === 2, 'and vents again afterwards');

// dodge
u = ark();
provoke(u);
run(300);
ok(rings().length === 1, 'second ark marks too');
at = [96.5, GROUND, 85.5];
p.hp = 100;
run(1700);
ok(booms().length === 1 && p.hp === 100, 'stepping out of the ring avoids the jet');

// counter: take the furnace during the tell
u = ark();
provoke(u);
run(300);
hit(u, 'engineL', 460 * u.hpScale);
ok(api.partLost(u, 'engineL') && !u.motion, 'the furnace is gone, the ark still flies');
run(2500);
ok(!booms().length && !u.data.backdraft.vent, 'a destroyed furnace does not vent');

// counter: stagger
u = ark();
provoke(u);
run(300);
api.stagger(u, 2500);
run(2200);
ok(rings().length === 1 && !booms().length, 'a staggered ark drops its charge');

// cover: a slab between nozzle and ring catches the jet
u = ark();
provoke(u);
run(300);
for (let x = 106; x <= 120; x++) for (let z = 50; z <= 72; z++) world.setBlock(x, 8, z, 1);
run(1700);
ok(booms().length === 1 && booms()[0][2] > 8, `cover takes the jet (burst at y ${booms()[0]?.[2]})`);

assert.equal(units.errors, 0, String(units.lastError?.stack ?? units.lastError));
console.log(`elite-ark-test: ${checks} checks ok`);
