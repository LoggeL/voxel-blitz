#!/usr/bin/env node
// The Iron Choir on the minimap (public/js/invasion/hud/radar.js), Node only: ranks, who is left out, painting.
//   node tools/invasion/radar-test.mjs
import assert from 'node:assert/strict';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { unitDef } from '../../shared/invasion/units/index.js';
import { paintContacts, radarContacts, radarRank } from '../../public/js/invasion/hud/radar.js';
import { Minimap } from '../../public/js/ui/conquest/minimap.js';

const unit = (type, x, z, extra = {}) => ({ def: unitDef(type), x, z, present: true, state: UNIT_STATE.MOVE, scale: 1, ...extra });
assert.deepEqual(['acolyte', 'warden', 'templar', 'ark', 'abbot', 'cathedral'].map(id => radarRank(unitDef(id))),
  ['light', 'medium', 'heavy', 'heavy', 'boss', 'boss']);

const list = radarContacts([unit('cathedral', 5, 5), unit('acolyte', 1, 2, { scale: 1.1 }), unit('moth', 3, 4),
  unit('acolyte', 0, 0, { state: UNIT_STATE.DYING }), unit('warden', 0, 0, { present: false })]);
assert.deepEqual(list.map(c => [c.rank, c.air, c.elite]), [['light', false, true], ['light', true, false], ['boss', false, false]], 'the dead and the unseen are left out, the boss lies on top');

// A canvas that counts: a full field stays a handful of fills.
const calls = { fill: 0 };
const ctx = new Proxy({}, { get: (_, key) => (key === 'canvas' ? null : (...args) => { calls[key] = (calls[key] ?? 0) + 1; return args; }), set: () => true });
const crowd = Array.from({ length: 120 }, (_, i) => unit(i % 3 ? 'acolyte' : 'moth', i, i));
assert.equal(paintContacts(ctx, radarContacts(crowd), c => (c.x < 100 ? { x: c.x, y: c.z } : null)), 100, 'off the map is not drawn');
assert.equal(calls.fill, 2, 'one path per look');
assert.equal(paintContacts(ctx, null, () => null), 0);

// On the minimap: inside the range at its place, a far boss on the rim, a far soldier not at all.
const arcs = [], moves = [];
const mini = Object.create(Minimap.prototype);
mini.context = new Proxy({}, { get: (_, key) => (...args) => { if (key === 'arc') arcs.push(args); if (key === 'moveTo') moves.push(args); return key === 'measureText' ? { width: 0 } : undefined; }, set: () => true });
mini.canvas = {}; mini._css = 200; mini._sizeObserver = {}; mini._px = 0; mini._transforms = {};
mini.compass = Object.fromEntries(['N', 'E', 'S', 'W'].map(d => [d, { style: {}, dataset: {} }]));
const paint = units => { arcs.length = moves.length = 0; mini.draw({ center: { x: 100, z: 100 }, yaw: 0, contacts: radarContacts(units) }); return arcs.length; };
const empty = paint([]);
assert.equal(paint([unit('acolyte', 100, 60)]), empty + 1, 'a soldier in range is a dot');
const dot = arcs.at(-1);
assert.ok(Math.abs(dot[0] - 100) < 1 && dot[1] < 80, 'north of the player is up');
assert.equal(paint([unit('acolyte', 100, 600)]), empty, 'out of range');
assert.equal(paint([unit('cathedral', 100, 600)]), empty + 1, 'the boss is ringed on the rim');
assert.ok(arcs.at(-1)[1] > 185 && arcs.at(-1)[1] < 200, `south, on the rim (${arcs.at(-1)[1]})`);
// Fabricators and wrecks keep their bearing, too, and a band's leader wears a ring.
const sites = radarContacts([unit('acolyte', 0, 0, { flags: 1 })], [], [{ x: 9, z: 9, wreck: false }, { x: 8, z: 8, wreck: true }]);
assert.deepEqual(sites.map(c => [c.rank, c.pinned, c.leader]), [['wreck', true, false], ['forge', true, false], ['light', false, true]]);
console.log('invasion radar: ok');
