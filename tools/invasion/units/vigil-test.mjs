// VIGIL and the push back: field guns go up around a fallen post, telegraph, shoot and die, and the
// post is retaken while a wave runs and lost again.
//   node tools/invasion/units/vigil-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';
import { EMPLACEMENTS as E } from '../../../server/modes/conquest/invasion/emplacements.js';
import { RETAKE } from '../../../server/modes/conquest/invasion/lines.js';
import { VIGIL as V } from '../../../server/modes/conquest/invasion/units/behaviors/vigil.js';
import { INVASION_RULES } from '../../../shared/invasion/rules.js';
import { UNIT_STATE as S, encodeUnit } from '../../../shared/invasion/wire.js';
import { linesModel, retakeModel, stragglersModel } from '../../../public/js/invasion/hud/model.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 6 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i) * 5), z + Math.round(Math.sin(i) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 40, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 40, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
cells.fill(1, 0, SX * SZ * GROUND);
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[(y * SZ + z) * SX + x]),
  setBlock(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
    cells[(y * SZ + z) * SX + x] = id;
    return true;
  },
  findSpawns: () => [spot(20, 20)],
};
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: snap => events.push(...snap.events) });
const policy = game.mode.policy, { units, waves } = policy, L = policy.lines;
const run = (ms, each = () => {}) => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { each(); game.step(TICK_MS); } };
const runUntil = (test, ms, each = () => {}) => { let t = 0; while (t < ms && !test()) { each(); game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const guns = () => units.list().filter(u => u.type === 'vigil');
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };

game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
let at = spot(30, 10), hurt = 0;
soldier.beforeDamage = amount => { hurt += amount; return 0; };
const park = () => Object.assign(soldier, { ...at, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
park();
run(300, park);
waves.step = () => null;
waves.phase = 'assault';
waves.wave = 3;
units.stragglers.drive = () => false;

// --- they go up after a post has fallen ---------------------------------------------------
const post = lines[0].post;
ok(L.forceLoss(), 'line 1 falls');
run(E.delayMs - 1500, park);
eq(guns().length, 0, 'nothing while the column still holds the post');
ok(runUntil(() => guns().length === E.perPost, 8000, park) < 8000, `${E.perPost} field guns follow`);
const set = guns();
ok(set.every(u => Math.hypot(u.x - post.x, u.z - post.z) <= post.radius && u.x < post.x), 'on the western half of the post, inside its radius');
ok(set.every(u => Math.abs(u.yaw - Math.PI / 2) < 0.01 && !u.elite), 'facing west, none ascended');
eq([units.mobileCount, policy._conquestExtras().invasion.hostiles.alive], [0, 0], 'they are not hostiles of the wave');
units.spawn('vigil', 405.5, GROUND, 10.5, { force: true });
L.front = 3;
ok(L.region(world.dimensions).x1 < 340, 'and do not stretch the navigation region');
L.front = 2;
units.kill(guns().find(u => u.x > 400), { silent: true });
const stand = set.map(u => [u.x, u.z]);
const near = lines[1].deploy[0];
const stray = units.spawn('vigil', near.x + 35, GROUND, near.z, { force: true });
ok(!policy.hqPool(null).includes(near), 'a deploy point inside a gun\'s range is not offered');
units.kill(stray, { silent: true });

// --- the lock, the burst, cover -----------------------------------------------------------
const gun = set[0];
for (const u of set.slice(1)) units.kill(u, { silent: true });
run(V.deployMs + 100, park);
eq(gun.state, S.IDLE, 'unfolded and idle with nobody in range');
const fired = () => fx('shot').filter(row => row[1] === gun.n).length;
at = spot(Math.floor(gun.x - 30), Math.floor(gun.z));
park();
hurt = 0;
ok(runUntil(() => gun.state === S.WINDUP, 8000, park) < 8000, 'it takes aim at a soldier in the open');
run(TICK_MS * 3, park);
ok(fx('telegraph').some(row => row[7] === `vigil:${gun.n}` && row[5] === V.lockMs), 'with a ring at their feet');
ok(fx('custom').some(row => row[1] === gun.n && row[3] === 'lock'), 'and a sight line');
eq(hurt, 0, 'no shot before the lock is over');
ok(runUntil(() => gun.state === S.SPECIAL2, 4000, park) < 4000, 'then a burst, then it vents');
run(TICK_MS * 3, park);
ok(hurt > 0, `the burst hits somebody who stands still (${Math.round(hurt)} damage)`);
eq(fired(), V.rounds, `${V.rounds} rounds`);

ok(runUntil(() => gun.state === S.WINDUP, 6000, park) < 6000, 'it locks again');
const wallX = Math.floor(gun.x - 15);
for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 6; y++) world.setBlock(wallX, y, z, 1);
hurt = 0;
const shots = fired();
run(2500, park);
ok(gun.state === S.IDLE && hurt === 0, 'cover breaks the lock');
eq(fired(), shots, 'and nothing is fired at a wall');
ok(fx('tend').some(row => row[1] === `vigil:${gun.n}`), 'the ring is taken away');

// --- what it takes to kill one --------------------------------------------------------------
const hitsToKill = hit => {
  const u = units.spawn('vigil', 250.5, GROUND, 20.5, { force: true });
  let n = 0;
  while (n < 500 && u.alive) { n++; if (units.damage(u, { ...hit })) units.kill(u, { silent: true }); }
  return n;
};
const body = hitsToKill({ amount: 20, weapon: 'rifle', zone: 'head' });
const weak = hitsToKill({ amount: 20, weapon: 'rifle', zone: 'core' });
const rocket = hitsToKill({ amount: 230, weapon: 'rocket', cls: 'explosive', zone: 'head' });
ok(body > 45 && body < 70, `plating: ${body} rifle hits`);
ok(weak > 12 && weak < 25, `the lantern: ${weak} rifle hits`);
eq(rocket, 2, 'two rockets');

// --- the push back, while a wave runs --------------------------------------------------------
for (let z = 20; z < 100; z++) for (let y = GROUND; y < GROUND + 6; y++) world.setBlock(wallX, y, z, 0);
clear();
for (const [x, z] of stand) units.spawn('vigil', x, GROUND, z, { yaw: Math.PI / 2 });
units.step = () => {};
policy.emplacements.tick = () => {};
at = spot(292, 60);
park();
const state = () => policy._conquestExtras().invasion;
run(RETAKE.settleMs, park);
eq(L.front, 2, 'the line is still lost');
let view = state().reclaim;
ok(view.n === 1 && view.assault === true && view.blocked === true && view.progress === 0 && !view.holding, 'guns on the post block the retake');
const card = () => retakeModel({ ...state(), phase: 'assault' }, mapMeta, game.now, at);
eq([card().tone, card().detail], ['blocked', 'CLEAR THE CHOIR OFF THE POST'], 'the HUD says so');
const gunRows = guns().map(u => encodeUnit(u));
ok(gunRows.length === E.perPost && !stragglersModel({ phase: 'assault', stragglers: 2 }, gunRows, at).targets.length, 'and never points at a field gun as the last enemy of a wave');
clear();
run(5000, park);
view = state().reclaim;
ok(!view.blocked && !view.lockedUntil && view.holding && view.progress > 0.1 && view.progress < 0.3, 'cracked, the post comes back slowly');
eq([card().tone, card().title], ['open', 'COUNTER-ATTACK · LINE 1'], 'with a counter-attack card');
ok(/^RETAKING \d+%$/.test(linesModel({ ...state(), phase: 'assault' })[0].label), 'and progress on the line strip');
const supply = policy.economy.supply;
const took = runUntil(() => L.front === 1, 40000, park) + 5000;
ok(Math.abs(took - RETAKE.ms) < 1500, `retaken in ${(took / 1000).toFixed(1)} s by one soldier`);
ok(took > INVASION_RULES.capture.reclaimMs * 1.8, 'far slower than between waves');
eq(policy.economy.supply, supply + RETAKE.reward, 'the push pays');
eq([L.objective().line, units.api.objective().line], [1, 1], 'defenders and Choir are both back on line 1');
eq(policy.flags.find(f => f.id === 'E').owner, 'alpha', 'its flag is ours again');

// --- and lost again ----------------------------------------------------------------------------
at = spot(30, 10);
park();
for (let i = 0; i < 12; i++) units.spawn('mite', post.x + (i % 4) - 2, GROUND, post.z + Math.floor(i / 4) - 1);
run(RETAKE.holdMs - 3000, park);
eq(L.front, 1, 'a post just taken back does not fall straight away');
ok(L.get(1).capture <= INVASION_RULES.capture.lockCap + 1e-6 && L.get(1).capture > 0.3, 'though the Choir is on it');
ok(runUntil(() => L.front === 2, 40000, park) < 40000, 'after that it falls again');
eq(L.get(1).state, 'lost');

// Back and forth has a tempo: freshly lost and freshly retaken both lock the post.
clear();
at = spot(292, 60);
park();
run(10000, park);
view = state().reclaim;
ok(view.lockedUntil > game.now && view.progress === 0 && !view.holding, 'a post that just fell cannot be retaken at once');
ok(card().tone === 'locked' && /^OPENS IN 0:\d\d$/.test(card().detail), 'the HUD counts the lock down');
ok(units.errors === 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);

console.log(`invasion vigil: ${checks} checks passed (plating ${body} hits, lantern ${weak}, rockets ${rocket}, assault retake ${(took / 1000).toFixed(1)} s)`);
