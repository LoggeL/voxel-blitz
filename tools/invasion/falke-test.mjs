// Run with node tools/invasion/falke-test.mjs. Use Longwatch itself: a flat
// fixture would miss both the hangar ridge and Staustufe's narrow towers.
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { getMapMeta, createMapState } from '../../shared/world/templates.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { deployModel, readConquest } from '../../public/js/ui/conquest-hud-state.js';
import { UNIT_FLAG } from '../../shared/invasion/wire.js';
import { isFalke } from '../../shared/invasion/flight.js';

const mapMeta = getMapMeta('longwatch');
function flight(id = 'falke-1') {
  const events = [];
  let snap;
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: createMapState('longwatch'),
    broadcast(s) { snap = s; events.push(...s.events); } });
  const policy = game.mode.policy, units = policy.units, jet = game.vehicles.vehicles.get(id);
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  run(300);
  game.addClient('pilot', 'pilot');
  const p = game.entities.get('pilot');
  policy.beginLive?.();
  Object.assign(policy.waves, { wave: 0, phase: 'build', phaseEndsAt: 1e15 });
  run(200);
  if (p.state !== 'dead') {
    policy.onPlayerDeath(p, null, {});
    Object.assign(p, { state: 'dead', hp: 0, respawnAt: policy.now });
  }
  const screen = deployModel({ cq: readConquest(snap.match, mapMeta), self: p, players: snap.players, vehicles: snap.vehicles, nowMs: game.now });
  const jets = screen.options.filter(isFalke);
  assert.deepEqual(jets.map(v => v.label), ['FALKE 1', 'FALKE 2']);
  assert.ok(jets.every(v => v.ok && v.seats.includes('driver')));
  assert.ok(game.mode.conquestIntent(p, { type: 'deploy', spawn: 'vehicle:' + id, kit: 'assault', variant: 0, gadget: 0 }));
  for (let i = 0; i < 400 && p.state !== 'alive'; i++) game.step(TICK_MS);
  assert.equal(p.vehicleId, id);
  const input = data => game.applyInput(p.id, { keys: {}, yaw: jet.yaw, pitch: 0, ...data });
  const fly = (ms, data = {}) => {
    for (let t = 0; t < ms - .01; t += 100) {
      input(data);
      run(Math.min(ms - t, 100));
    }
  };
  const pick = index => input({ vehicleAction: { type: 'weapon', index } });
  return { game, units, p, jet, input, fly, run, pick, events };
}

assert.equal(isFalke({ type: 'plane', id: 'alpha-plane' }), false);
for (const [id, sense] of [['falke-1', 1], ['falke-2', -1]]) {
  const { game, jet, fly, p, units } = flight(id);
  // The northerly course turns inside the enemy runway's flak envelope.
  // Isolate map clearance and steering from actual combat damage here.
  const strip = units.list().find(u => u.type === 'aerodrome');
  units.api.hurtPart(strip, 'flak', 9999);
  assert.ok(units.api.partLost(strip, 'flak'));
  assert.equal(game.mode.policy.extras.get('sortie').airstrip.snapshot()[10], 0, 'disabled flak cannot raise an alarm');
  const hp = jet.hp;
  fly(12500, { vehicleThrottle: 1, vehicleBoost: true });
  assert.equal(jet.hp, hp);
  assert.ok(!jet.grounded && p.vehicleId === id && jet.x > 790, 'clears the Keep, towers and front');
  fly(1600, { vehicleThrottle: -1 });
  const { yaw, z } = jet;
  let ms = 0, delta = 0;
  while (Math.abs(delta) < Math.PI && ms < 2300) {
    const before = jet.yaw;
    fly(TICK_MS, { vehicleThrottle: -1, vehicleSteer: sense });
    delta += Math.atan2(Math.sin(jet.yaw - before), Math.cos(jet.yaw - before));
    ms += TICK_MS;
  }
  const radius = Math.abs(jet.z - z) / 2;
  console.log(id, '180° in', Math.round(ms), 'ms, radius', radius.toFixed(1), 'm');
  assert.ok(delta * sense < -3.1 && ms < 1700 && ms > 1300 && radius >= 10 && radius < 16);
  fly(1000, { yaw: yaw + Math.PI });
  assert.ok(Math.abs(jet.roll) < .05 && Math.abs(jet.yawRate) < .1, 'returns to wings level');
  assert.equal(jet.hp, hp);
}

// A tap on UP sends neutral stick axes once the finger lifts. Keep
// cruising at a useful height instead of climbing out of missile range.
{
  const { jet, fly } = flight();
  const stick = { vehicleRollControl: 0, vehiclePitchControl: 0, vehicleYawControl: 0 };
  fly(450, { ...stick, vehicleLift: 1 });
  fly(5250, stick);
  assert.ok(!jet.grounded && jet.x > 185 && jet.y < 90);
  assert.ok(Math.abs(jet.pitch) < .02 && Math.abs(jet.vy) < 1);
  fly(500, { ...stick, vehiclePitchControl: -.5 });
  assert.ok(jet.pitch < -.35);
  fly(900, stick);
  assert.ok(Math.abs(jet.pitch) < .02 && jet.hp > 0);
}

// Normal early route. No debug spawn or injected target id. FALKE 1
// meets the scramble head-on, FALKE 2 has to turn north to get tone.
for (const id of ['falke-1', 'falke-2']) {
  const { game, jet, p, units, pick, fly, run, events } = flight(id);
  const alarm = () => game.mode.policy.extras.get('sortie').airstrip.snapshot()[10];
  assert.equal(alarm(), 310);
  assert.equal(units.countOf('vesper'), 0);
  pick(1);
  run(TICK_MS);
  for (let i = 0; i < 95 && jet.x < 475; ++i) fly(100, { vehicleThrottle: 1, vehicleBoost: true });
  assert.equal(units.countOf('vesper'), 0);
  let contact;
  for (let i = 0; i < 100; ++i) {
    const aim = contact && id === 'falke-2' ? {
      yaw: Math.atan2(jet.x - contact.x, jet.z - contact.z),
      pitch: Math.atan2(contact.y - jet.y, Math.hypot(jet.x - contact.x, jet.z - contact.z)),
    } : {};
    fly(100, { ...aim, wantFire: true });
    if (!contact) contact = units.list().find(u => u.type === 'vesper');
    if (contact?.hp === 0) break;
  }
  assert.equal(contact?.data.scramble, id);
  assert.ok(contact.data.mark & UNIT_FLAG.markA, 'interceptor marked for radio');
  assert.ok(events.some(e => e.kind === 'hit' && e.attacker === p.id && e.victim === contact.id));
  assert.equal(contact.hp, 0, 'interceptor brought down in live fire');
  assert.equal(jet.mounts[1].ammo, 0);
  assert.ok(jet.hp > 0);
  fly(1500, { vehicleThrottle: -1 });
  assert.equal(units.countOf('vesper'), 0, 'one scramble per round');
  assert.equal(alarm(), 0, 'no more approach cue after the dogfight');
}

{
  const { game, jet, units, fly, input, run } = flight();
  const hp = jet.hp;
  fly(8000, { vehicleThrottle: 1, vehicleBoost: true });
  for (let i = 0; i < 50 && !units.countOf('vesper'); ++i) fly(100);
  const hostile = units.list().find(u => u.type === 'vesper');
  assert.equal(hostile.data.phase, 'chase');
  // Only the pursuer can damage the pilot on this pass.
  units.api.hurtPart(units.list().find(u => u.type === 'aerodrome'), 'flak', 9999);
  for (let i = 0; i < 34 && jet.hp === hp; ++i) fly(100);
  assert.ok(jet.hp < hp && jet.hp > 0, 'the interceptor can hit a human aircraft');
  const before = jet.hp;
  input({ vehicleAction: { type: 'cm' } });
  run(120);
  assert.ok(jet.flaresUntil > game.now);
  assert.equal(hostile.data.phase, 'exit', 'countermeasures shake the pursuit');
  fly(1900);
  assert.equal(jet.hp, before);
}

// Reach and damage the live Forge installation using normal controls and
// the pilot's own weapons, without moving the target or staging a spawn.
for (const slot of [0, 2]) {
  const { jet, units, input, pick, run, fly } = flight();
  const target = units.list().find(u => u.type === 'aerodrome'), hp = target.hp;
  pick(1);
  run(TICK_MS);
  fly(7800, { vehicleThrottle: 1, vehicleBoost: true });
  fly(5560, { wantFire: true });
  input({ vehicleAction: { type: 'cm' } });
  run(100);
  pick(slot);
  run(100);
  for (let i = 0; i < 80 && target.hp && jet.hp; i++) {
    const d = Math.hypot(jet.x - target.x, jet.z - target.z);
    const ty = target.y + (units.api.partLost(target, 'flak') ? 1.5 : 6.5);
    fly(100, {
      yaw: Math.atan2(jet.x - target.x, jet.z - target.z),
      pitch: slot === 0 ? Math.atan2(ty - jet.y, d) : 0,
      vehicleThrottle: -1, wantFire: slot === 0 || (d < 68 && jet.mounts[2].ammo === 2),
    });
  }
  assert.ok(jet.hp > 0);
  if (!slot) assert.ok(units.api.partLost(target, 'flak'), 'the cannon silences the flak');
  else {
    assert.equal(jet.mounts[2].ammo, 1);
    assert.ok(target.hp < hp - 350, 'a single bomb hits the station');
  }
}

for (const slot of [0, 1]) {
  const { jet, units, p, pick, fly, run, events } = flight();
  fly(4000, { vehicleThrottle: 1 });
  const target = units.spawn('vesper', jet.x + 145, jet.y, jet.z, { force: true });
  const hp = target.hp;
  pick(slot);
  run(TICK_MS);
  for (let i = 0; i < 55; i++) {
    fly(100, { yaw: Math.atan2(jet.x - target.x, jet.z - target.z),
      pitch: Math.atan2(target.y - jet.y, Math.hypot(jet.x - target.x, jet.z - target.z)),
      vehicleThrottle: -1, wantFire: i >= 8 });
    if (slot === 1 && i === 6) {
      assert.equal(p.lockTargetId, target.id);
      assert.equal(p.lockProgress, 1);
    }
  }
  assert.ok(events.some(e => e.kind === 'hit' && e.attacker === p.id && e.victim === target.id), 'real weapon hits');
  if (slot === 0) assert.ok(target.hp < hp - 180, 'nose cannon through hit zones');
  else {
    assert.equal(target.hp, 0, 'paired missiles bring down a VESPER');
    assert.equal(jet.mounts[1].ammo, 0);
    fly(15500, { vehicleThrottle: -1, vehicleSteer: 1 });
    assert.equal(jet.mounts[1].ammo, 0, 'missiles still require a landing');
  }
}

// Drop a pair outside the Keep. Each bomb has its own ten-second timer,
// including while the pilot is using the gun.
for (const id of ['falke-1', 'falke-2']) {
  const { game, jet, p, pick, fly, run } = flight(id);
  const bombs = jet.mounts[2];
  const orbit = { vehicleThrottle: -1, vehicleSteer: 1 };
  fly(4300, { vehicleThrottle: 1 });
  pick(2);
  run(100);
  fly(100, { ...orbit, wantFire: true });
  assert.equal(bombs.ammo, 1);
  fly(1400, orbit);
  fly(100, { ...orbit, wantFire: true });
  assert.equal(bombs.ammo, 0);
  pick(0);
  run(100);
  assert.equal(jet.sel.driver, 0);
  fly(3300, orbit);
  const remaining = game.vehicles.mounts.rows(jet)[2][4];
  assert.ok(remaining >= 49 && remaining <= 51, 'HUD shows halfway to the first bomb');
  fly(4700, orbit);
  assert.equal(bombs.ammo, 0);
  fly(500, orbit);
  assert.equal(bombs.ammo, 1);
  fly(1500, orbit);
  assert.equal(bombs.ammo, 2);
  assert.ok(!jet.grounded && jet.x > 152 && p.vehicleId === id);
  pick(2);
  run(100);
  fly(100, { ...orbit, wantFire: true });
  assert.equal(bombs.ammo, 1, 'a replenished bomb fires on the same sortie');
}

{
  const { jet, units, events, pick, fly, run } = flight();
  fly(3500, { vehicleThrottle: 1 });
  const target = units.spawn('stilt', 242, 46.5, 130.7, { force: true }), hp = target.hp;
  pick(2);
  run(100);
  fly(100, { wantFire: true });
  fly(3000);
  assert.ok(events.some(e => e.kind === 'projectileExplode' && e.vehicleWeapon === 'jetBomb'));
  assert.ok(target.hp < hp - 100, 'free-fall bomb damages ground unit');
  assert.equal(jet.mounts[2].ammo, 1);
  fly(5200, { yaw: Math.PI / 2, vehicleThrottle: 1 });
  assert.ok(jet.x < 152 && !jet.grounded);
  // Spend the second bomb on approach so the ordinary timer cannot
  // finish before we measure the faster ground service.
  const land = { vehicleThrottle: -1, vehicleBrake: 1 };
  fly(100, { ...land, wantFire: true });
  assert.equal(jet.mounts[2].ammo, 0);
  for (let i = 0; i < 90 && !jet.grounded; i++) fly(100, land);
  assert.ok(jet.grounded && Math.hypot(jet.x - jet.spawn.x, jet.z - jet.spawn.z) < 1);
  assert.equal(jet.mounts[2].ammo, 1, 'first bomb reloaded on approach');
  fly(500, land);
  assert.equal(jet.mounts[2].ammo, 2, 'ground crew refits stores');
  fly(2400, { vehicleLift: 1 });
  assert.ok(!jet.grounded && jet.hp > 0, 'pull up also launches');
}
console.log('FALKE: both pads, controls, combat, landing and rearm OK');
