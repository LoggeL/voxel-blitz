// WARDEN on a synthetic map: the door eats bullets but not explosives, the back core is weak, the
// scatter gun is telegraphed and dodgeable, and a broken door means stagger, then a charge.
//   node tools/invasion/units/warden-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { TUNING } from '../../../server/modes/conquest/invasion/units/behaviors/warden.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { ARMOR_FACTOR, UNIT_STATE } from '../../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const near = (actual, expected, message, eps = 0.5) => ok(Math.abs(actual - expected) <= eps, `${message}: ${actual} vs ${expected}`);

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 30, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 76, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};

function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
      return y >= SY ? 0 : cells[index(x, y, z)];
    },
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

function fixture() {
  const events = [], frames = [];
  const world = makeWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
    broadcast: snap => { events.push(...snap.events); if (snap.units) frames.push(snap.units); game.lastSnapshot = snap; } });
  const policy = game.mode.policy;
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const soldier = (id, x, z) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0, lastDamage: null });
    return p;
  };
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  return { game, world, policy, units: policy.units, events, frames, run, runUntil, soldier, fx };
}

const f = fixture();
const { units } = f;
const api = units.api;
f.run(100);
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
// Facing west (-X), as a unit walking in from the east does.
const spawn = (x = 340.5, z = 60.5) => units.spawn('warden', x, GROUND, z, { force: true, yaw: Math.PI / 2 });
const hit = (u, zone, cls, amount = 50, attacker = null) => {
  const hp = u.hp, door = u.partHp.shield;
  u.body.markHit(zone, null, cls).takeDamage(amount, false, attacker, 'test');
  return { hp: hp - u.hp, door: door - u.partHp.shield };
};
const ray = (u, from, to) => {
  const d = to.map((v, i) => v - from[i]), l = Math.hypot(...d);
  return rayPlayerHitboxes(from, { x: d[0] / l, y: d[1] / l, z: d[2] / l }, u.body, 40, { preferCore: true })?.zone ?? null;
};

// --- zones: door in front, weak core behind ------------------------------------------------------
let u = spawn();
eq(ray(u, [330.5, GROUND + 1.3, 60.5], [340.5, GROUND + 1.3, 60.5]), 'shield', 'a shot from the front meets the door');
eq(ray(u, [330.5, GROUND + 1.95, 60.5], [340.5, GROUND + 1.95, 60.5]), 'shield', 'the door covers the head');
eq(ray(u, [350.5, GROUND + 1.37, 60.5], [340.5, GROUND + 1.37, 60.5]), 'core', 'a shot from behind meets the core');
eq(ray(u, [350.5, GROUND + 0.5, 60.5], [340.5, GROUND + 0.5, 60.5]), 'legs', 'low from behind is legs');
eq(ray(u, [330.5, GROUND + 2.05, 61.0], [340.5, GROUND + 2.05, 61.0]), null, 'the air beside the arch of the door is not door');

// --- the door eats bullets, not explosives; the core is weak ---------------------------------------
let r = hit(u, 'shield', 'small', 50);
near(r.door, 50 * 0.5 * ARMOR_FACTOR.medium, 'a bullet wears the door down', 0.01);
ok(r.hp < 1, `and barely reaches the body (${r.hp.toFixed(2)})`);
r = hit(u, 'shield', 'explosive', 60);
near(r.hp, 60, 'an explosive goes through at full strength', 0.01);
near(r.door, 60, 'and tears at the door too', 0.01);
near(hit(u, 'core', 'small', 20).hp, 60, 'the back core takes triple and no armour', 0.01);
clear();

// --- scatter gun: windup, lock, shot; a sidestep after the lock dodges it ----------------------------
const p = f.soldier('w1', 332.5, 60.5);
const hold = (x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0 });
const pin = (test, ms, x, z) => f.runUntil(() => { hold(x, z); return test(); }, ms);
u = spawn(340.5);
u.data.fireAt = 0;
ok(pin(() => u.state === UNIT_STATE.WINDUP, 4000, 332.5, 60.5) < 4000, 'a soldier in range starts the windup');
p.hp = 100;
let t0 = f.game.now;
pin(() => u.body.unitDef !== u.def, 800, 332.5, 60.5);
ok(!u.body.unitDef.zones.find(z => z.id === 'shield') === false && u.body.unitDef.zones[0].max[1] < 2, 'the door drops while it aims');
eq(ray(u, [332.5, GROUND + 2.05, 60.5], [u.x, GROUND + 2.05, 60.5]), 'head', 'which shows the head');
ok(pin(() => u.state === UNIT_STATE.ATTACK, 3000, 332.5, 60.5) < 3000, 'the windup ends in ATTACK');
ok(f.game.now - t0 >= TUNING.gun.windupMs - TICK_MS * 2, `the windup is long enough to react (${Math.round(f.game.now - t0)} ms)`);
ok(f.fx('telegraph').length > 0 || (f.run(100), f.fx('telegraph').length > 0), 'the locked aim is marked on the ground');
ok(p.hp < 100, `standing in it hurts (${Math.round(100 - p.hp)})`);
ok(p.hp > 30, 'but one volley does not kill');

p.hp = 100;
pin(() => u.state !== UNIT_STATE.ATTACK, 3000, 332.5, 60.5);
u.data.fireAt = 0;
ok(pin(() => u.data.act === 'gun' && u.data.locked, 8000, u.x - 8, 60.5) < 8000, 'the next volley locks');
const dodgeX = u.x - 8;
p.hp = 100;
pin(() => u.state === UNIT_STATE.ATTACK, 2000, dodgeX, 66.5);
eq(u.state, UNIT_STATE.ATTACK, 'it fires at the locked spot');
eq(Math.round(p.hp), 100, 'a sidestep after the lock dodges the volley');
clear();

// --- it turns slowly and late, so it can be flanked ---------------------------------------------------
u = spawn(340.5);
u.data.fireAt = u.data.bashAt = Infinity;
u.hp = u.maxHp = 1e6;
p.hp = 100;
hit(u, 'body', 'small', 1, p);
pin(() => false, 450, 348.5, 60.5);
ok(Math.abs(u.yaw - Math.PI / 2) < 0.2, `someone behind it is not noticed at once (yaw ${u.yaw.toFixed(2)})`);
hit(u, 'body', 'small', 1, p);
ok(pin(() => Math.abs(Math.atan2(Math.sin(u.yaw + Math.PI / 2), Math.cos(u.yaw + Math.PI / 2))) < 0.3, 6000, u.x + 8, 60.5) < 6000, 'then the door comes round to the shooter');
clear();

// --- up close: shield shove ----------------------------------------------------------------------------
u = spawn(340.5);
u.data.fireAt = Infinity;
p.hp = 100;
ok(pin(() => u.state === UNIT_STATE.SPECIAL2, 3000, u.x - 1.6, 60.5) < 3000, 'hugging the door draws a shove');
eq(Math.round(p.hp), 100, 'which hits only after its pull-back');
ok(pin(() => p.hp < 100, 900, u.x - 1.6, 60.5) < 900, 'and then lands');
clear();

// --- the signature: door breaks -> STAGGER -> charge (WINDUP, SPECIAL) -> winded ---------------------------
f.run(1500);
u = spawn(345.5);
u.data.fireAt = u.data.bashAt = Infinity;
let shots = 0;
while (!api.partLost(u, 'shield') && shots < 200) { hit(u, 'shield', 'small', 20); shots++; }
ok(api.partLost(u, 'shield'), 'rifle fire breaks the door');
ok(shots >= 30 && shots <= 55, `after about a magazine and a bit (${shots} hits)`);
ok(u.alive && u.hp > u.maxHp * 0.8, `with the body nearly whole (${Math.round(u.hp)})`);
eq(u.state, UNIT_STATE.STAGGER, 'the break staggers it');
f.run(100);
ok(f.fx('custom').some(row => row[1] === u.n && row[3] === 'shieldBreak'), 'the client is told the door broke');
ok(!u.body.unitDef.zones.some(z => z.id === 'shield'), 'the door hitbox is gone');
ok(ray(u, [u.x - 10, GROUND + 1.95, u.z], [u.x, GROUND + 1.95, u.z]) === 'head', 'the front is open to headshots');
u.hp = u.maxHp = 1e6;
const seen = [u.state];
const watch = () => { if (seen.at(-1) !== u.state) seen.push(u.state); };
p.hp = 100;
const tx = u.x - 12;
t0 = f.game.now;
const before = f.fx('telegraph').length;
ok(pin(() => (watch(), u.motion?.kind === 'charge'), 4000, tx, 60.5) < 4000, 'after the stagger it starts a charge');
ok(f.game.now - t0 >= 1400, 'the stagger is a real punish window');
eq(u.state, UNIT_STATE.WINDUP, 'the charge winds up first');
f.run(150);
ok(f.fx('telegraph').length - before >= 3, 'its lane is marked on the ground');
ok(pin(() => (watch(), u.state === UNIT_STATE.SPECIAL), 2500, tx, 60.5) < 2500, 'then it charges in SPECIAL');
pin(() => false, 120, tx, 60.5);
ok(u.body.unitDef.zones.find(z => z.id === 'head').min[2] < -0.55, 'the hit zones bend forward with the charge');
ok(f.runUntil(() => { if (p.hp >= 100) hold(tx, 60.5); watch(); return !u.motion; }, 6000) < 6000, 'and the charge ends');
ok(p.hp < 100, `a soldier who stays in the lane is run down (${Math.round(100 - p.hp)})`);
eq(u.data.act, 'winded', 'afterwards it stands winded');
const stop = u.x;
p.state = 'dead';
p.respawnAt = Infinity;
f.runUntil(() => (watch(), false), 1200);
near(u.x, stop, 'rooted while winded', 0.6);
eq(seen.filter(s => s === UNIT_STATE.STAGGER).length, 1, 'STAGGER is shown once: for the door only');
eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);

console.log(`invasion warden: ${checks} checks passed`);
