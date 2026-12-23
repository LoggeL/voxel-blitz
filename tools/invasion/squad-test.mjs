// The allied squad in Invasion as a player meets it: kits, answers to the comm rose, Y pings and
// orders, hand repairs, revives under cover, frags, rockets, shell rings, breaches, ammunition.
// The real engine and bots on a flat synthetic map; the player stands where the test puts him.
//   node tools/invasion/squad-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { attachBots } from '../../server/bots.js';
import { ALLY_RULES as R } from '../../server/modes/conquest/invasion/allies.js';
import { WEAPON_IDS, WEAPONS } from '../../shared/combatmath.js';
import { INVASION_RULES } from '../../shared/invasion/rules.js';
import { decodeCommField } from '../../shared/conquest-comms.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({ n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x - 10, z0: 20, x1: x + 70, z1: 100 }, spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [] });
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });

function match(count) {
  const mapMeta = { id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
    spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
    invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
    conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
      flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] } };
  const cells = new Uint8Array(SX * SY * SZ), index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  const inside = (x, y, z) => x >= 0 && z >= 0 && x < SX && z < SZ && y >= 0 && y < SY;
  const world = { dimensions: mapMeta.dimensions, findSpawns: () => [spot(20, 20)],
    getBlock: (x, y, z) => (inside(x, y, z) ? cells[index(x, y, z)] : y >= SY ? 0 : 1),
    setBlock(x, y, z, id) { if (!inside(x, y, z)) return false; cells[index(x, y, z)] = id; return true; } };
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast() {} });
  const policy = game.mode.policy, allies = policy.allies, log = [];
  const emit = policy._emit.bind(policy);
  policy._emit = (kind, fields) => { log.push({ kind, at: game.now, ...fields }); emit(kind, fields); };
  attachBots(game, count);
  game.addClient('h', 'h');
  game.step(TICK_MS);
  const human = game.entities.get('h');
  human.beforeDamage = () => 0;
  const m = { game, policy, allies, units: policy.units, human, log,
    bots: () => [...game.entities.values()].filter(e => e.bot),
    kit: k => m.bots().find(b => policy.roles.kitOf(b) === k),
    run(ms, each) { const end = game.now + ms; while (game.now < end) { each?.(); game.step(TICK_MS); if (m.until?.()) break; } },
    stand: (p, x, z) => Object.assign(p, { x, y: GROUND + 0.02, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive' }),
    /** Runs until `test` holds, at most `ms`. */
    wait(ms, test, each) { const end = game.now + ms; while (game.now < end) { if (test()) return true; each?.(); game.step(TICK_MS); } return !!test(); },
    spawn: (type, x, z, o = {}) => policy.units.spawn(type, x, GROUND, z, { force: true, ...o }),
    /** A machine that stands there and takes no harm. */
    dummy(type, x, z) { const u = m.spawn(type, x, z); u.hold = [x, z]; m.dummies.push(u); return u; }, dummies: [],
    clear() { for (const u of policy.units.list()) policy.units.kill(u, { silent: true }); policy.units.grid.clear(); m.dummies.length = 0; },
    look(at, y = GROUND + 0.6) {
      const dx = at.x - human.x, dz = at.z - human.z, dy = y - (human.y + 1.6);
      human.yaw = Math.atan2(-dx, -dz); human.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    fx: kind => log.filter(e => e.kind === 'inv_fx').flatMap(e => e.list.filter(row => row[0] === kind)) };
  // No waves of its own: the build phase lasts, and nobody but the test spawns.
  policy.waves.step = () => null;
  const pin = () => { for (const u of m.dummies) if (u.alive) { u.x = u.hold[0]; u.z = u.hold[1]; u.hp = u.maxHp; } };
  const tick = game.step.bind(game);
  game.step = dt => { policy.waves.phaseEndsAt = game.now + 60000; pin(); return tick(dt); };
  return m;
}

const wallAt = (m, kind, x, z, facing = 0) => {
  const placed = m.policy.structures.place(kind, { x, y: GROUND, z }, facing, null, { free: true, instant: true });
  assert.ok(placed.ok, `${kind}: ${placed.reason}`);
  return m.policy.structures.list().at(-1);
};

const m = match(4);
const { game, policy, allies, human } = m;
for (const z of [44, 52, 60, 68, 76]) wallAt(m, 'wall', 312, z);
m.stand(human, 300.5, 60.5);
{
  eq(m.bots().map(b => policy.roles.kitOf(b)).sort(), ['assault', 'engineer', 'medic', 'support'], 'four allies bring every trade');
  for (const [i, b] of m.bots().entries()) m.stand(b, 296.5, 50.5 + i * 5);
  m.run(6000);
  ok(m.bots().every(b => b.x > 296 && b.x < 316), 'they man the wall');
}

// --- calls ---------------------------------------------------------------------------------
{
  m.stand(human, 268.5, 40.5);
  human.hp = 30;
  ok(policy.conquestIntent(human, { type: 'comm', comm: 'medic' }), 'NEED MEDIC');
  m.run(400);
  const answer = m.log.find(e => e.kind === 'comm_answer');
  eq([answer?.by, answer?.responder], ['h', String(m.kit('medic').id)], 'the medic takes it, by name');
  eq(decodeCommField({ cqc: policy.comms.fieldOf('h') })?.responder, String(m.kit('medic').id), 'and the marker says who comes');
  ok(m.wait(24000, () => human.hp >= 95), `the player is healed (${human.hp})`);

  const slot = human.owned ? WEAPON_IDS.findIndex((w, i) => human.owned.includes(w) && human.reserve[i] > 2) : -1;
  human.reserve[slot] = 0;
  m.run(1300);
  ok(policy.conquestIntent(human, { type: 'comm', comm: 'ammo' }), 'NEED AMMO');
  ok(m.wait(15000, () => human.reserve[slot] > 0), 'support brings magazines');
  m.stand(human, 300.5, 60.5);
}

// --- hand repairs: free, slow, asked for or not -------------------------------------------------
{
  const s = policy.structures.list()[1], supply = policy.economy.supply;
  policy.structures.damage(s.id, s.maxHp * 0.5, null);
  const from = s.hp, engineer = m.kit('engineer');
  ok(m.wait(12000, () => s.hp > from), 'the engineer goes to a damaged wall unasked');
  const at = game.now, hp = s.hp;
  m.run(2000);
  const rate = (s.hp - hp) / (game.now - at) * 1000, worth = rate / s.maxHp * s.def.cost * INVASION_RULES.repairCostScale;
  ok(rate > 0 && rate <= s.maxHp * R.repairCap * 1.05 && worth <= R.repairBuild * 1.05, `slow (${worth.toFixed(2)} supply worth a second)`);
  eq(policy.economy.supply, supply, 'and free');
  ok(engineer.x < s.bounds.x0, 'from the cover of its own side');
  ok(m.fx('weld').length > 0, 'and it shows');
  ok(m.wait(30000, () => s.hp >= s.maxHp), 'until the wall is whole');

  policy.structures.damage(s.id, s.maxHp * 0.1, null);
  m.stand(human, s.x - 4, s.z);
  m.run(1300);
  ok(policy.conquestIntent(human, { type: 'comm', comm: 'repair' }), 'NEED REPAIR names the wall next to the player');
  ok(m.wait(20000, () => s.hp >= s.maxHp), 'which gets repaired');
  m.run(200);
  eq(policy.comms.fieldOf('h'), undefined, 'and the call is over');
}

// --- Y, ORDER, FOLLOW ME, NEGATIVE ------------------------------------------------------------
{
  m.stand(human, 300.5, 60.5);
  m.look({ x: 285.5, z: 85.5 }, GROUND);
  m.run(100);
  m.look({ x: 285.5, z: 85.5 }, GROUND);
  ok(policy.conquestIntent(human, { type: 'spot' }), 'Y on the ground');
  let orders = allies.snapshot().orders;
  eq([orders.length, orders[0][0], orders[0][1], orders[0][5]], [1, 'h', 'hold', 2], 'sends the nearest half');
  ok(Math.hypot(orders[0][2] - 285.5, orders[0][4] - 85.5) < 1.5, 'to that spot');
  ok(m.fx('ally').some(row => row[2] === 'order.hold' && row[3] === 'h') || policy.fx.some(row => row[2] === 'order.hold'), 'with a word to the player');
  ok(m.wait(14000, () => m.bots().filter(b => flat(b, { x: 285.5, z: 85.5 }) < 7).length === 2), 'and they get there');
  eq(m.bots().filter(b => b.x > 305).length >= 1, true, 'the others keep the wall');

  ok(policy.conquestIntent(human, { type: 'comm', comm: 'ride' }), 'FOLLOW ME');
  eq(allies.snapshot().orders[0].slice(1, 2).concat(allies.snapshot().orders[0][5]), ['follow', 4], 'takes everyone');
  m.stand(human, 262.5, 40.5);
  ok(m.wait(16000, () => m.bots().every(b => flat(b, human) < 11)), 'and they are with him');
  m.run(1300);
  policy.conquestIntent(human, { type: 'comm', comm: 'no' });
  eq(allies.snapshot(), null, 'NEGATIVE lets them go');
  m.stand(human, 300.5, 60.5);
  ok(m.wait(20000, () => m.bots().filter(b => b.x > 304).length >= 3), 'back to the wall');

  m.run(1300);
  m.look({ x: 270.5, z: 60.5 }, GROUND);
  policy.conquestIntent(human, { type: 'comm', comm: 'order' });
  eq(allies.snapshot().orders[0].slice(1, 2).concat(allies.snapshot().orders[0][5]), ['all', 4], 'ORDER sends all of them');
  m.run(1300);
  policy.conquestIntent(human, { type: 'comm', comm: 'no' });
}

// --- the focus mark ------------------------------------------------------------------------------
{
  m.wait(15000, () => m.bots().filter(b => b.x > 304).length === 4);
  for (let i = 0; i < 4; i++) m.dummy('acolyte', 345.5, 45.5 + i * 8);
  const far = m.dummy('scythe', 372.5, 60.5);
  m.stand(human, 300.5, 85.5);
  m.run(1500);
  m.look(far, GROUND + 1);
  ok(policy.conquestIntent(human, { type: 'spot' }), 'Y on a machine');
  eq(allies.snapshot().marks, [[far.n, 'h']], 'marks it for the squad');
  ok(m.log.some(e => e.kind === 'spot' && e.by === 'h' && e.ids[0] === far.id), 'with the usual ENEMY SPOTTED');
  let guns = 0;
  m.wait(3000, () => (guns = Math.max(guns, m.bots().filter(b => allies.squad.targeting.targetOf(b.id) === far).length)) >= 3);
  ok(guns >= 3, `the guns turn to it past nearer ones (${guns})`);
  m.run(R.focusMs);
  eq(allies.snapshot(), null, 'for a while');
  const max = Math.max(...m.dummies.map(u => allies.squad.targeting.gunsOn(u.id)));
  ok(max <= R.gunsPerLight + 1, `left alone they spread their fire (${max} on one)`);
  m.clear();
}

// --- frags: into the crowd, never into friends -----------------------------------------------------
{
  const p = m.kit('assault'), use = () => {
    // One pitch of the throw is tried per think.
    for (let k = 0; k < 4; k++) { const inp = {}; if (allies.grenade(p, inp, game.now)) return inp; }
    return null;
  };
  const crowd = () => { m.clear(); for (let i = 0; i < 5; i++) m.dummy('mite', p.x + 17 + (i % 3), p.z + i % 2); m.game.step(TICK_MS); for (const u of m.dummies) u.vx = u.vz = 0; allies.replan(); };
  m.stand(p, 330.5, 60.5);
  for (const b of m.bots()) if (b !== p) m.stand(b, 300.5, b.z);
  p.reloading = false; p.grenades[0] = 2;
  crowd();
  allies.squad.grenades.reset(); p.reloading = false;
  use();
  game.now += 5000;
  m.stand(human, p.x + 17, p.z + 3);
  eq(use(), null, 'no frag where a player stands');
  game.now += 700;
  m.stand(human, 300.5, 60.5);
  const inp = use();
  ok(inp?.throwGrenade && inp.grenadeType === 0, 'a frag into five of them');
  game.now += 700;
  eq(use(), null, 'one at a time');
  m.clear();
}

// --- rockets ------------------------------------------------------------------------------------------
{
  const p = m.kit('engineer'), tank = m.dummy('plowshare', 370.5, 60.5);
  m.stand(p, 311.5, 60.5);
  const owned = p.owned.map(w => WEAPON_IDS.indexOf(w)), launcher = owned.find(s => WEAPONS[WEAPON_IDS[s]].projectile === 'rocket');
  p.weapon = owned.find(s => s !== launcher);
  const choose = () => allies.weaponFor(p, owned, tank.body, { weak: false }, 59);
  eq(choose(), launcher, 'the launcher for fresh armour');
  tank.hp = 60;
  eq(choose(), null, 'none for a wreck in all but name');
  tank.hp = 250;
  const other = { ...p, id: 'other' };
  game.now += 5000;
  eq(allies.weaponFor(other, owned, tank.body, { weak: false }, 59), launcher, 'one carrier takes what is left');
  eq(choose(), null, 'and the next one keeps his rocket');
  allies.squad.targeting.forget('other');
  m.clear();
}

// --- out of the ring before it lands ------------------------------------------------------------------
{
  for (const b of m.bots()) m.stand(b, b.x, b.z);
  m.wait(12000, () => m.bots().every(b => b.x > 304));
  const p = m.bots()[0], at = { x: p.x, z: p.z };
  policy.fx.push(['telegraph', at.x, GROUND, at.z, 4, 2200, 'mortar']);
  m.run(2200);
  ok(flat(p, at) > 4, `off the shell ring in time (${flat(p, at).toFixed(1)} m)`);
  m.run(4000);
  ok(p.x > 303, 'and back to the wall after it');
}

// --- a hole in the wall ---------------------------------------------------------------------------------
{
  const s = policy.structures.list()[3];
  policy.structures.damage(s.id, 1e6, null);
  m.run(700);
  const guards = m.bots().filter(b => allies.squad.positions.slotOf(b.id)?.breach);
  eq(guards.length, R.breachGuards, 'two go behind it');
  ok(guards.every(b => policy.roles.kitOf(b) !== 'medic'), 'not the medic');
  ok(m.wait(10000, () => guards.every(b => Math.hypot(b.x - s.x, b.z - s.z) < 12)), 'and stand there');
}

// --- a fallen player ---------------------------------------------------------------------------------------
{
  const medic = m.kit('medic');
  for (const b of m.bots()) m.stand(b, 309.5, b.z);
  m.stand(human, 325.5, 60.5);
  for (let i = 0; i < 3; i++) m.dummy('acolyte', 352.5, 50.5 + i * 10);
  human.beforeDamage = null;
  for (const b of m.bots()) b.beforeDamage = () => 0;
  game.step(TICK_MS);
  game.killPlayer(human, m.dummies[0].body, 'rifle');
  ok(policy.roles.isDown(human), 'the player is down in front of the wall');
  let covers = 0;
  ok(m.wait(8000, () => human.state === 'alive', () => {
    covers = Math.max(covers, m.bots().filter(b => String(policy.botGoal(b).target?.id).startsWith('cover:')).length);
  }), 'the medic gets him up');
  eq(m.log.filter(e => e.kind === 'revive').at(-1)?.by, String(medic.id), 'this medic');
  eq(covers, 1, 'while a second one covers him');
  human.beforeDamage = () => 0;
  m.clear();
}

// --- nobody stands with an empty gun ---------------------------------------------------------------------------
{
  const p = m.kit('assault');
  const crate = wallAt(m, 'ammo', 300, 80);
  m.stand(p, 309.5, 60.5);
  m.stand(human, 300.5, 40.5);
  for (const b of m.bots()) if (b !== p) m.stand(b, 309.5, 44.5);
  p.mag.fill(0); p.reserve.fill(0);
  m.run(300);
  eq(policy.botGoal(p).kind, 'restock', 'a dry soldier goes for ammunition');
  ok(m.wait(12000, () => p.reserve[WEAPON_IDS.indexOf(p.owned[0])] > 2), 'and gets it');
  policy.structures.remove(crate.id);
  for (const b of m.bots()) if (b !== p) m.stand(b, 60.5, 60.5);
  p.mag.fill(0); p.reserve.fill(0);
  policy.supplyCrates.reset();
  const planned = allies.squad.jobs;
  for (let t = 0; t <= R.bareMs + 500; t += 250) { game.now += 250; planned.plan([p], game.now, policy.lines.frontLine()); }
  eq(p.reserve[WEAPON_IDS.indexOf(p.owned[0])], 1, 'with nothing around, one magazine turns up');
}

// --- the line falls: halves take turns ------------------------------------------------------------------------------
{
  const list = m.bots();
  list.forEach((b, i) => { m.stand(b, 306.5, 48.5 + i * 8); b.mag = b.mag.map(() => 30); b.reserve = b.reserve.map(() => 6); });
  for (let i = 0; i < 3; i++) m.dummy('acolyte', 340.5, 50.5 + i * 8);
  game.step(TICK_MS);
  policy.waves.phase = 'assault';
  m.stand(human, 290.5, 60.5);
  policy.lines.forceLoss();
  game.step(TICK_MS); allies.replan();
  const standing = () => list.filter(b => policy.botGoal(b).target?.id === 'bound').map(b => b.id);
  const first = standing();
  eq(first.length, 2, 'half of them cover');
  game.now += R.boundLegMs;
  const second = standing();
  eq(second.length, 2, 'then the others');
  ok(second.every(id => !first.includes(id)), 'in turns');
  m.clear();
  game.step(TICK_MS);
  eq(standing().length, 0, 'and with nobody after them all of them run');
}

const errors = policy.units.errors;
eq(errors, 0, 'no unit errors');
console.log(`invasion squad-test: ${checks} checks OK`);
process.exit(0);
