#!/usr/bin/env node
// Unit motion, Node only: leg and arm solvers, springs, feet that stay on their spot, cross-fades between states,
// hits and deaths that go the way of the blow, footfall dust, no garbage per frame.
import assert from 'node:assert/strict';
import * as THREE from '../../../public/js/vendor/three.module.js';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import { unitDef } from '../../../shared/invasion/units/index.js';
import { UNIT_MODELS } from '../../../public/js/invasion/units/models/index.js';
import { createUnitMaterial } from '../../../public/js/invasion/units/kit.js';
import { UnitType, Poser } from '../../../public/js/invasion/units/view.js';
import { Spring, bendLeg, legOut, radialLeg, sagittalLeg, spreadLeg, walkFoot, wrapAngle } from '../../../public/js/invasion/units/rig.js';
import { createPlayer } from '../../../public/js/capture/invasion-strip.js';

const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} vs ${b}`);
const { material } = createUnitMaterial();
const types = new Map();
const typeOf = id => {
  if (!types.has(id)) types.set(id, new UnitType(unitDef(id), UNIT_MODELS[id], material, new THREE.Group()));
  return types.get(id);
};
const play = (id, sequence, options = {}) => createPlayer({ type: typeOf(id), poser: new Poser(), sequence, ...options });
const v = new THREE.Vector3();

// ---- solvers: the end of the chain lands on the target
{
  const L = sagittalLeg([0.2, 1, 0], [0.2, 0.55, -0.05], [0.2, 0.1, 0.02], 1);
  for (const [dy, dz] of [[-0.8, 0], [-0.7, -0.35], [-0.75, 0.3], [-0.55, -0.1]]) {
    bendLeg(L, dy, dz);
    // +rx turns the hanging direction (sin toward -Z, -cos) further forward.
    const a = L.r1 + legOut.upper, b = L.r2 + legOut.sum;
    near(-Math.cos(a) * L.l1 - Math.cos(b) * L.l2, dy, 1e-6, 'leg height');
    near(-Math.sin(a) * L.l1 - Math.sin(b) * L.l2, dz, 1e-6, 'leg reach');
    assert.ok(a > Math.atan2(-dz, -dy) - 1e-9, 'the knee stays in front');
  }
  const R = radialLeg([0.3, 0.6, 0.1], [0.7, 0.9, 0.2], [1.1, 0, 0.3]);
  const o = spreadLeg(R, 0.8, -0.6, 0.2);
  near(o.yaw, 0, 1e-9, 'a leg at rest does not yaw');
  near(o.upper, 0, 1e-6, 'nor bend');
  near(o.lower, 0, 1e-6, 'nor bend below the knee');
  const spring = new Spring();
  spring.kick(1, 10);
  let peak = 0, low = 0;
  for (let i = 0; i < 120; i++) { spring.step(0, 10, 1 / 60); peak = Math.max(peak, spring.x); low = Math.min(low, spring.x); }
  near(peak, 1, 0.02, 'a kick peaks where it says');
  assert.ok(low > -1e-6 && spring.x < 1e-3, 'and comes back without swinging through');
  // Over a stance the foot goes back exactly as far as the body goes forward.
  const start = walkFoot(0, 2, 0.6, 0.1).z, end = walkFoot(0.5999, 2, 0.6, 0.1).z;
  near(end - start, 0.6 * 2, 0.002, 'a planted foot does not slide');
}

// ---- planted feet, measured on the drawn part: every model with legs, at its real speed
{
  /** Mean speed (m/s) of feet that are on the ground, over the ground. */
  const slide = (id, speed, options) => {
    const type = typeOf(id), legs = type.model.motion.legs.map(leg => {
      const part = type.index.get(leg.foot ?? leg.lower);
      return { part, at: leg.ankle ?? type.parts[part].pivot, x: 0, z: 0, down: false };
    });
    const scale = options.scale ?? 1, size = type.def.height;
    const player = play(id, [{ state: speed ? S.MOVE : S.IDLE, seconds: 99, speed: type.def.speed * speed }], options);
    let sum = 0, count = 0, steps = 0;
    const frames = size > 6 ? 600 : 200;
    for (let i = 0; i < frames; i++) {
      player.step();
      legs.forEach((leg, n) => {
        v.set(...leg.at).applyMatrix4(type.world[leg.part]);
        const down = (v.y - player.u.y) / scale < leg.at[1] + 0.015 + 0.004 * size && player.unit.mot.feet[n * 10] === 1;
        if (i > 60 && down && leg.down) { sum += Math.hypot(v.x - leg.x, v.z - leg.z) * 60; count++; }
        if (player.unit.mot.plants >> n & 1) steps++;
        leg.x = v.x; leg.z = v.z; leg.down = down;
      });
    }
    return { mean: sum / Math.max(1, count), steps };
  };
  for (const id of Object.keys(UNIT_MODELS).filter(name => UNIT_MODELS[name].motion?.legs && unitDef(name).speed > 0)) {
    const spin = Math.min(1.2, (unitDef(id).turnRate ?? 4) * 0.6);
    for (const [name, speed, options] of [['walking', 1, {}], ['slowed', 0.3, {}], ['ascended', 1, { scale: 1.3 }], ['turning', 0.8, { turn: spin }]]) {
      const got = slide(id, speed, options);
      assert.ok(got.mean < 0.12, `${id} ${name}: planted feet slide at ${got.mean.toFixed(2)} m/s`);
      if (speed === 1) assert.ok(got.steps > 2, `${id} ${name}: its feet come down`);
    }
    assert.ok(slide(id, 0, { turn: spin }).steps > 1, `${id} takes steps to turn on the spot`);
  }
}

// ---- state changes: faded, except into the blow
{
  const poser = new Poser(), type = typeOf('warden');
  const jump = (from, to) => {
    const player = createPlayer({ type, poser, sequence: [{ state: from, seconds: 0.5, speed: 0 }, { state: to, seconds: 1, speed: 0 }] });
    let before = null, most = 0;
    for (let i = 0; i < 34; i++) {
      player.step();
      const now = Array.from(poser.r.subarray(0, type.parts.length * 3));
      if (before && i >= 28) most = Math.max(most, ...now.map((x, n) => Math.abs(wrapAngle(x - before[n]))));
      before = now;
    }
    return { most, fade: player.unit.mot.fadeS };
  };
  assert.ok(jump(S.WINDUP, S.IDLE).most < 0.45, 'no part snaps when a state ends');
  assert.equal(jump(S.WINDUP, S.ATTACK).fade, 0, 'a blow is never faded: the server times it');
}

// ---- hits and deaths go the way of the shot
{
  const lean = (id, dir) => {
    const player = play(id, [{ state: S.IDLE, seconds: 9, speed: 0 }], { hits: [{ at: 0.5, dir }] });
    let p = 0, r = 0;
    for (let i = 0; i < 50; i++) { player.step(); const m = player.unit.mot; if (Math.abs(m.hitP.x) > Math.abs(p)) p = m.hitP.x; if (Math.abs(m.hitR.x) > Math.abs(r)) r = m.hitR.x; }
    return [p, r];
  };
  const back = lean('acolyte', Math.PI)[0], ahead = lean('acolyte', 0)[0], left = lean('acolyte', Math.PI / 2)[1], right = lean('acolyte', -Math.PI / 2)[1];
  assert.ok(back * ahead < 0 && left * right < 0, 'shot from the other side it leans the other way');
  assert.ok(Math.abs(back) > 6 * Math.abs(lean('abbot', Math.PI)[0]), 'a siege unit only shudders');

  /** World offset of a part at the end of the death, blown toward heading `dir`. */
  const fall = (id, part, dir) => {
    const type = typeOf(id), player = play(id, [{ state: S.IDLE, seconds: 0.3, speed: 0 }, { state: S.DYING, seconds: 2, speed: 0 }], { impact: { dir, cause: 'blast', over: 3 } });
    for (let i = 0; i < 75; i++) player.step();
    v.set(...type.parts[type.index.get(part)].pivot).applyMatrix4(type.world[type.index.get(part)]);
    return [v.x, v.z];
  };
  for (const id of ['acolyte', 'zealot', 'scythe']) {
    const a = fall(id, 'head', 0), b = fall(id, 'head', Math.PI);
    assert.ok(a[1] < -0.25 && b[1] > 0.25, `${id} falls the way it was blown (${a[1].toFixed(2)}, ${b[1].toFixed(2)})`);
  }
}

// ---- dust: on the frame a foot of a runner lands, near the camera, at the foot
{
  const puffs = [], ctx = { fx: { emit: (kind, at) => puffs.push([kind, ...at]), shakeAt() {} } };
  const run = dist => {
    const player = play('hound', [{ state: S.MOVE, seconds: 9, speed: 8 }]);
    puffs.length = 0;
    for (let i = 0; i < 60; i++) {
      player.step();
      player.u.dist = dist;
      const before = puffs.length;
      typeOf('hound').model.frame(player.u, 1 / 60, ctx);
      if (puffs.length > before) assert.ok(player.unit.mot.plants, 'only when a foot came down');
    }
    return puffs.filter(p => p[0] === 'dust');
  };
  const got = run(8);
  assert.ok(got.length > 4 && got.every(p => p.every((x, i) => !i || Number.isFinite(x))), `a run raises dust (${got.length})`);
  assert.equal(run(45).length, 0, 'not in the distance');
}

// ---- a frame of 100 units makes no garbage to speak of
{
  const poser = new Poser(), ids = ['acolyte', 'hound', 'warden', 'zealot', 'sexton'];
  const players = Array.from({ length: 100 }, (_, i) => createPlayer({ type: typeOf(ids[i % ids.length]), poser, seed: i / 100, sequence: [{ state: S.MOVE, seconds: 999, speed: 3 }] }));
  const frame = () => { for (const player of players) player.step(); };
  for (let i = 0; i < 200; i++) frame();
  const heap = process.memoryUsage().heapUsed, at = performance.now();
  for (let i = 0; i < 100; i++) frame();
  const ms = (performance.now() - at) / 100, kb = (process.memoryUsage().heapUsed - heap) / 100 / 1024;
  assert.ok(kb < 64, `${kb.toFixed(1)} KB per frame`);
  assert.ok(ms < 8, `${ms.toFixed(2)} ms per frame`);
  console.log(`invasion unit motion ok (100 units: ${ms.toFixed(2)} ms, ${Math.max(0, kb).toFixed(1)} KB per frame)`);
}
