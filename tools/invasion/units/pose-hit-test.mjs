// What a shot meets is the pose the shooter saw: heads in every stance, weak points that close, rewound states.
//   node tools/invasion/units/pose-hit-test.mjs
import assert from 'node:assert/strict';
import { UNIT_STATE as S } from '../../../shared/invasion/wire.js';
import { UNIT_DEFS } from '../../../shared/invasion/units/index.js';
import { rayPlayerHitboxes } from '../../../shared/player-hitboxes.js';
import { nearestVictim } from '../../../server/sim/combat.js';
import { createField, GROUND } from './_field.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// --- every pose of the light units has a head one can hit from the front --------------------------
const POSES = [S.IDLE, S.MOVE, S.WINDUP, S.ATTACK, S.SPECIAL, S.STAGGER, S.JUMP, S.CLIMB];
for (const def of UNIT_DEFS.filter(d => ['acolyte', 'hound', 'mite', 'zealot', 'warden', 'deacon', 'cantor'].includes(d.id))) {
  const blind = POSES.filter(unitState => {
    if (def.id === 'mite' && unitState === S.CLIMB) return false; // up a wall it shows its back

    const pose = { x: 0, y: 0, z: 0, yaw: 0, unitDef: def, unitState, unitParts: 0 };
    for (let y = 0.02; y < def.height + 0.5; y += 0.04) for (let x = -0.3; x <= 0.3; x += 0.06) {
      if (rayPlayerHitboxes([x, y, -6], { x: 0, y: 0, z: 1 }, pose, 20)?.zone === 'head') return false;
    }
    return true;
  });
  eq(blind, [], `${def.id}: a head in every state`);
}

// --- the shot counts for the pose it was aimed at ----------------------------------------------------
const f = createField(), { units, game } = f;
f.assault();
const shooter = f.soldier('h1', 300, 60);
const u = f.spawn('acolyte', 315, 60, { hp: 1e5 });
u.behavior = {};
u.yaw = Math.PI / 2;
const VIEW = 150;
const shoot = y => {
  const hit = nearestVictim(shooter, [300.5, GROUND + y, u.z], { x: 1, y: 0, z: 0 }, 40, game.contexts.combat, 0, 0, null, VIEW);
  if (!hit) return null;
  const before = u.hp;
  u.body.markHit(hit.zone, [u.x, GROUND + y, u.z], 'bullet', hit.pose).takeDamage(10, hit.zone === 'head', shooter, 'ar');
  return { zone: hit.zone, dealt: Math.round((before - u.hp) * 10) / 10 };
};
ok(game.contexts.combat?.targets, 'the combat context is there');
u.x = 315; u.z = 60.5;
u.state = S.IDLE; f.run(600);
eq(shoot(1.32), { zone: 'core', dealt: 25 }, 'standing: the chest core');
u.state = S.SPECIAL; f.run(50);
eq(shoot(1.75)?.zone, 'head', 'it has just knelt: the shooter still sees it stand');
eq(shoot(1.32), { zone: 'core', dealt: 25 }, 'and the core he sees still counts');
f.run(400);
eq(shoot(1.75), null, 'then the shot goes over it');
eq(shoot(1.32)?.zone, 'head', 'and the head is lower');
u.state = S.IDLE; f.run(50);
eq(shoot(0.85), { zone: 'coreKneel', dealt: 25 }, 'just up again: the low core still counts');
f.run(400);
ok(shoot(0.85).dealt < 11, 'and then it is a leg');

// A door that has just gone up does not reach back in time (WARDEN swaps whole zone sets).
units.kill(u, { silent: true });
const w = f.spawn('warden', 315, 60, { hp: 1e5 });
f.run(500);
const older = w.body.hist.at(-10).unitDef;
w.body.unitDef = { ...w.def, zones: w.def.zones.slice(0, 2) };
f.run(50);
ok(w.body.hist.some(sample => sample.unitDef === older), 'history keeps the shape of its time');

eq(units.errors, 0);
console.log(`invasion pose hits: ${checks} checks passed`);
process.exit(0);
