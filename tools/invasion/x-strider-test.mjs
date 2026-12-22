// Extra 'strider': the REFECTORY and the soldiers on its roof.
//   node tools/invasion/x-strider-test.mjs
import assert from 'node:assert/strict';
import { PlayerPhysics } from '../../public/js/player-physics.js';
import { BODY, BOILER, COURSES, DECK, HATCH, LADDER, LEGS, SERVE, STRIDER_DECK, STRIDER_WAVES, VALVE, trayAt } from '../../shared/invasion/extras/strider.js';
import { planWave } from '../../server/modes/conquest/invasion/director.js';
import { deckToWorld, stepNearDeck, worldToDeck } from '../../shared/moving-deck.js';
import { mulberry32 } from '../../shared/noise.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { decodeUnit, encodeUnit, UNIT_STATE as S } from '../../shared/invasion/wire.js';
import { createField, GROUND } from './units/_field.mjs';

let checks = 0;
const ok = (value, label) => { assert.ok(value, label); checks++; };
const eq = (a, b, label) => { assert.deepEqual(a, b, label); checks++; };
const near = (a, b, tol, label) => { assert.ok(Math.abs(a - b) <= tol, `${label}: ${a} != ${b}`); checks++; };

// --- the space ------------------------------------------------------------------------------------------
const tilted = { x: 40, y: 3, z: -7, yaw: 1.1, roll: 0.1, pitch: -0.035 }, w = {}, l = {};
for (const p of [[4, 12, -8], [-5, 5, 3], [0, 18, 0]]) {
  deckToWorld(STRIDER_DECK, tilted, ...p, w); worldToDeck(STRIDER_DECK, tilted, w.x, w.y, w.z, l);
  ok(Math.hypot(l.x - p[0], l.y - p[1], l.z - p[2]) < 1e-9, 'there and back again');
}

const F = createField(), { game, policy, units, api } = F, extra = policy.extras.module('strider'), wire = {};
F.assault();
/** A client at (x, y, z) that moves by its own keys. */
function player(id, x, y, z) {
  game.addClient(id, id);
  const p = game.entities.get(id);
  F.run(50);
  const base = { keys: {}, yaw: 0, pitch: 0, weapon: 0, seq: 1 };
  p.input = { ...(p.input ?? {}), ...base };
  p.state = 'alive'; p.hp = 100;
  Object.assign(p, { x, y, z, vx: 0, vy: 0, vz: 0 });
  p.press = (keys, yaw = p.input.yaw) => { p.input = { ...p.input, keys, yaw }; };
  p.takeDamage = () => false;
  return p;
}
const spawn = (x = 320, z = 60, opts = {}) => F.spawn('refectory', x, z, opts);
const onDeck = (u, lx, lz, ly = DECK.y) => deckToWorld(STRIDER_DECK, { ...u, ...u.lean }, lx, ly, lz, {});

// --- riding: it carries exactly, while it walks, turns, falls to its knees and gets up ---------------------
const u = spawn(330, 66, { yaw: Math.PI / 2 - 0.5 });
eq(units.countOf('acolyte'), 4, 'four guards stand on the roof');
for (const g of units.list()) if (g.type === 'acolyte') units.kill(g, { silent: true });
const at = onDeck(u, 2, -2, DECK.y + 0.4), rider = player('rider', at.x, at.y, at.z);
F.run(600);
ok(rider.deckRide && rider.grounded, 'a body that drops onto the roof is on the deck');
u.data.serveAt = Infinity;
F.run(3000);
let slipMax = 0;
const start = { ...rider.deckRide }, from = { x: rider.x, z: rider.z };
const watch = ms => F.runUntil(() => { const r = rider.deckRide; if (!r) return true; slipMax = Math.max(slipMax, Math.hypot(r.x - start.x, r.y - start.y, r.z - start.z)); return false; }, ms);
watch(4000);
ok(Math.hypot(rider.x - from.x, rider.z - from.z) > 3, 'it walks on with him');
ok(slipMax < 1e-6, `he does not slip by himself (${slipMax})`);

// The client sees the deck late and at its own frame rate; in the deck's space both say the same.
{
  const c = new PlayerPhysics(null), rows = [];
  c._solidAt = Object.assign(() => false, { shapeAt: () => null, hasShapes: () => false, groundField: () => null });
  const local = { x: 0, y: 0, z: 0 }, body = { pos: c.pos, vel: c.vel, ride: null, get grounded() { return c.grounded; }, set grounded(v) { c.grounded = v; } };
  Object.assign(c.pos, { x: rider.x, y: rider.y + 0.3, z: rider.z });
  const poseNow = () => { decodeUnit(encodeUnit(u), wire); return { x: wire.x, y: wire.y, z: wire.z, yaw: wire.yaw, roll: wire.roll, pitch: wire.pitch }; };
  let last = poseNow(), jitter = 0;
  for (let i = 0; i < 240; i++) {
    F.run(1000 / 60);
    if (i % 2) continue; // half the server's rate
    const pose = poseNow();
    stepNearDeck({ n: u.n, space: STRIDER_DECK, pose, last, ladders: 0 }, body, { up: false, worldSolid: c._solidAt, world: () => c.step(1 / 30, { x: 0, z: 0 }, 4, false),
      local: (space, meta) => { const keep = [c._solidAt, c.mapMeta]; c._solidAt = space.solidAt; c.mapMeta = meta; const r = c.step(1 / 30, { x: 0, z: 0 }, 4, false); [c._solidAt, c.mapMeta] = keep; return r; } }, 1 / 30);
    last = pose;
    if (i > 60) { rows.push([body.ride.x, body.ride.y, body.ride.z]); jitter = Math.max(jitter, Math.hypot(...rows[0].map((v, k) => v - rows.at(-1)[k]))); }
  }
  ok(body.ride && jitter < 2e-3, `prediction on the drawn deck stands still too (${jitter})`);
  void local;
}

api.hurtPart(u, 'legL1', Infinity);
eq([u.data.mode, u.state], ['kneel', S.SPECIAL2], 'a broken leg brings it down');
const high = rider.y;
watch(2500);
near(u.lean.drop, BODY.drop, 1e-6, 'all the way');
ok(high - rider.y > 3.8 && slipMax < 0.02 && rider.deckRide, `and him with it (${slipMax})`);
near(extra.snapshot().l, 3, 0, 'the ladders are down');
near(rider.y, onDeck(u, rider.deckRide.x, rider.deckRide.z).y, 0.01, 'his feet are on the tilted roof');

// --- boarding by the ladder, from the ground --------------------------------------------------------------
const foot = onDeck(u, 5.4, LADDER.z, 0), climber = player('climber', foot.x, GROUND, foot.z);
climber.press({ f: true }, u.yaw + Math.PI / 2); // toward the hall: the deck's -X
const t = F.runUntil(() => climber.deckRide && climber.deckRide.y >= DECK.y && Math.abs(climber.deckRide.x) < 3.5, 9000);
ok(t < 9000, 'the cable ladder leads from the ground onto the roof');
climber.press({});
eq(policy.movingDeck().ladders, 3, 'while it kneels');

// --- up again, then the boiler by the valve ---------------------------------------------------------------
F.runUntil(() => u.data.mode === 'walk', 16000);
eq([u.data.mode, u.lean.drop < 0.01], ['walk', true], 'two legs on each side carry it again');
ok(rider.deckRide && climber.deckRide, 'both are still aboard');
eq(extra.snapshot().r, 2, 'and counted');
const tricks = [];
policy.extras.module('overkill').api = { trick: (...a) => tricks.push(a) };
u.data.serveAt = Infinity;
Object.assign(climber, onDeck(u, VALVE.x, VALVE.z - 1.9, DECK.y + 0.02));
const turned = F.runUntil(() => u.data.mode === 'dying', 8000);
near(turned, VALVE.seconds * 1000, 400, 'four seconds at the valve');
eq(tricks, [['climber', 'boarding']], 'the trick is his');
eq(units.bossSnapshot().phase.id, 'boiler', 'the bar counts the boiler down');
// Off the roof in time: over the side, with the speed of the deck under him.
climber.press({ f: true, sprint: true }, u.yaw + Math.PI / 2);
F.run(2600);
climber.press({ f: true, sprint: true, jump: true });
F.run(400);
climber.press({ f: true, sprint: true });
F.run(1500);
ok(!climber.deckRide && climber.grounded && climber.y < GROUND + 0.1, 'a jump over the parapet ends on the ground');
F.runUntil(() => !u.alive, BOILER.burstMs);
ok(!u.alive && F.fx.some(([kind]) => kind === 'death'), 'it bursts');
eq(rider.deckRide, null, 'nobody rides a wreck');
eq(extra.snapshot().w?.length, 4, 'where it lies is remembered');
ok(policy.destruction.rubble.busy === 1 || policy.destruction.rubble.stats.heaps > 0, 'and leaves a landmark');
F.run(200);

// --- ovens, courses, tray --------------------------------------------------------------------------------
F.clear();
const o = spawn(330, 60);
F.run(1000);
o.data.course = 1; o.data.serveAt = 0;
for (const g of units.list()) if (g.type === 'acolyte') units.kill(g, { silent: true });
F.runUntil(() => o.state === S.SPECIAL, 500);
eq(extra.snapshot().h, 1, 'the hatch is open while it serves');
F.run(SERVE.trayMs + 100);
const load = units.list().filter(c => c.type === 'mite');
eq(load.length, COURSES[1].load.length, 'the tray carries the course');
ok(load.every(c => c.motion?.kind === 'tray' && c.y > GROUND + 4), 'high up at first');
const hp = o.hp;
game.killPlayer; units.damage(o, { amount: 1e6, zone: 'oven', cls: 'small', weapon: 'test', attacker: rider, point: null });
near(hp - o.hp, o.maxHp * SERVE.capShare, 1, 'one window takes its share and no more');
F.runUntil(() => !load.some(c => c.motion?.kind === 'tray'), SERVE.stepOffMs);
ok(load.every(c => c.motion?.kind !== 'tray' && c.y < GROUND + 2), 'and sets them down');
near(trayAt(SERVE.downMs, 0).y, 0.45, 1e-9, 'the tray comes to rest over the ground');

// --- the hatch ----------------------------------------------------------------------------------------------
F.runUntil(() => !o.data.serve, 8000);
const over = (y, id) => { const p = onDeck(o, HATCH.x, HATCH.z, y); game.projectiles.active.set(id, { id, type: 'frag', x: p.x, y: p.y, z: p.z, vx: o.vx, vy: -3, vz: o.vz, owner: rider, ownerId: 'rider', isSolid: () => false, explodeAt: game.now + 9000 }); };
over(14, 'g1');
F.run(700);
ok(o.data.mode !== 'dying', 'a grenade on the closed lid does nothing to the boiler');
game.projectiles.active.clear();
o.data.serveAt = 0;
F.run(1200);
over(14.5, 'g2');
F.run(1500);
eq([o.data.mode, o.data.how], ['dying', 1], 'one through the open hatch does');
F.run(BOILER.burstMs + 500);

// --- three legs gone on two sides: it stays down and cooks on -------------------------------------------------
F.clear();
const d = spawn(330, 60);
for (const id of ['legR1', 'legR2']) api.hurtPart(d, id, Infinity);
F.run(15000);
eq([d.data.mode, d.lean.drop > 4], ['down', true], 'one leg on a side does not carry it');
F.runUntil(() => d.state === S.SPECIAL, 8000);
eq(d.state, S.SPECIAL, 'and the kitchen stays open');
eq(extra.debug(['blow']).ok, true, 'debug');

// --- the wave ------------------------------------------------------------------------------------------------
const seen = new Set(), cost = plan => plan.pushes.flatMap(p => p.units).reduce((n, id) => n + (unitDef(id).boss ? 0 : unitDef(id).cost), 0);
for (let seed = 1; seed <= 24; seed++) {
  policy.waves.seed = seed;
  const waves = [];
  for (let wave = 1; wave <= 12; wave++) {
    const plan = policy.waves._plan(wave), bare = planWave(wave, policy.humanCount(), mulberry32(seed + wave * 7919), { allies: policy.allyCount(), budget: policy.difficultyRules?.budget ?? 1 });
    if (!plan.pushes.some(p => p.units.includes('refectory'))) { assert.deepEqual(plan, bare); continue; }
    waves.push(wave);
    const worth = cost(bare) - cost(plan);
    assert.ok(plan.fresh.includes('refectory') && worth > cost(bare) * 0.14 && worth < cost(bare) * 0.26, `wave ${wave}: takes the place of ${worth} of ${cost(bare)}`);
    assert.ok(bare.fresh.every(id => plan.pushes.some(p => p.units.includes(id))), 'what is new in that wave still comes');
  }
  eq(waves.length, 1, `seed ${seed}: once a match`);
  seen.add(waves[0]);
}
eq([...seen].sort((a, b) => a - b), [...STRIDER_WAVES], 'in one of its waves');
extra.reset();
eq(extra.snapshot(), null, 'nothing is left after a reset');
eq([units.errors, policy.extras.lastError], [0, null], 'and nothing threw');
ok(LEGS.length === 6, 'six legs');
console.log(`x-strider: ${checks} checks passed`);
process.exit(0);
