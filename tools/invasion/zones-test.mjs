// Unit hit zones that come and go: `states` on plain zones, `dropOnBreak` on parts.
//   node tools/invasion/zones-test.mjs
import assert from 'node:assert/strict';
import { UnitBody } from '../../server/modes/conquest/invasion/units/body.js';
import { combatHitboxes, rayPlayerHitboxes } from '../../shared/player-hitboxes.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';

let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const zone = (id, y, opts = {}) => ({ id, min: [-0.5, y, -0.5], max: [0.5, y + 0.8, 0.5], ...opts });
const def = { id: 'dummy', name: 'DUMMY', height: 5, radius: 1, zones: [
  zone('torso', 0),
  zone('arm', 1, { hp: 100, dropOnBreak: true }),
  zone('blade', 2, { states: [UNIT_STATE.ATTACK] }),
  zone('plate', 3, { hp: 100 }),
  zone('core', 4, { weak: 3, states: [UNIT_STATE.ATTACK] }),
  zone('heart', 5, { weak: 3, closed: 0.5, states: [UNIT_STATE.ATTACK] }),
  { id: 'cover', min: [-0.5, 5, -0.6], max: [0.5, 5.8, -0.5] },
] };
const unit = { id: 'choir:1', def, x: 0, y: 0, z: 0, yaw: 0, state: UNIT_STATE.IDLE, parts: 0,
  hpZones: def.zones.filter(z => z.hp), alive: true, team: 'bravo' };
const body = new UnitBody(null, unit);
const at = (pose, y, scale = 1) => rayPlayerHitboxes([0, y * scale, -5], { x: 0, y: 0, z: 1 }, pose, 20)?.zone ?? null;

eq(at(body, 0.4), 'torso', 'an ungated zone always blocks');
eq(at(body, 2.4), null, 'a plain zone outside its states is not there');
eq(at(body, 4.4), null, 'nor is a weak one: it never shadows what is really there');
eq(at(body, 5.4), 'cover', 'a weak zone with a closed factor is plating that wins no rays');
eq(at(body, 1.4), 'arm', 'a dropOnBreak zone blocks while intact');

body.record(1);
unit.state = UNIT_STATE.ATTACK;
eq(at(body, 2.4), 'blade', 'and is there inside its states');
eq([at(body, 4.4), at(body, 5.4)], ['core', 'heart'], 'and so are the weak ones, ahead of a plate just before them');
eq(at(body.hist[0], 2.4), null, 'a history sample keeps the state it was recorded in');

unit.parts = 0b11;
eq(at(body, 1.4), null, 'a destroyed dropOnBreak zone stops blocking');
eq(at(body, 3.4), 'plate', 'a destroyed zone without dropOnBreak stays plating');
eq(at(body.hist[0], 1.4), 'arm', 'a history sample keeps the parts it was recorded with');

for (let t = 2; t <= 61; t++) body.record(t);
const reused = body.hist.at(-1);
eq(at(reused, 2.4), 'blade', 'a reused sample carries the current state');
eq(at(reused, 1.4), null, 'and the current parts');
body.unitDef = { ...def, zones: [zone('fallen', 0)] };
body.record(62);
eq(at(body.hist.at(-1), 0.4), 'fallen', 'and the current pose def');
eq(at(body.hist.at(-2), 0.4), 'torso', 'while older samples keep theirs');
body.unitDef = def;

eq(at({ x: 0, y: 0, z: 0, yaw: 0, unitDef: def }, 2.4), 'blade', 'a pose without state has every zone');
eq(at({ x: 0, y: 0, z: 0, yaw: 0, unitDef: def, unitScale: 2, unitState: UNIT_STATE.IDLE }, 2.4, 2), null, 'scaled units gate the same');
eq(at({ x: 0, y: 0, z: 0, yaw: 0, unitDef: def, unitScale: 2, unitState: UNIT_STATE.ATTACK }, 2.4, 2), 'blade', 'scaled units open the same');

const gone = { ...def, zones: [zone('only', 0, { states: [UNIT_STATE.ATTACK] })] };
eq(combatHitboxes({ x: 0, y: 0, z: 0, unitDef: gone, unitState: UNIT_STATE.IDLE }).length, 1, 'a unit is never left without boxes');

console.log(`invasion zones: ${checks} checks passed`);
