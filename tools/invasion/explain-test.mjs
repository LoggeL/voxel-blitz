// What the game says about itself, and the two things in the world that say it: every piece in the build strip has its line,
// a wave names its rule, LOW GRAVITY hangs on a machine that can be broken, and torn-up lanes bring a road crew.
//   node tools/invasion/explain-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { ROADCREW } from '../../server/modes/conquest/invasion/roadcrew.js';
import { ENGINE } from '../../server/modes/conquest/invasion/extras/litany/engine.js';
import { threatScore } from '../../server/modes/conquest/invasion/allies/targeting.js';
import { BUILD_NOTES } from '../../public/js/invasion/build/notes.js';
import { bannersFor } from '../../public/js/invasion/hud/model.js';
import { Voice } from '../../public/js/invasion/voice.js';
import { engineText } from '../../public/js/invasion/fx/fabricator/markers.js';
import { BUILD_CATALOG } from '../../shared/invasion/build.js';
import { LITANIES, LITANY_RULES, litanyDef } from '../../shared/invasion/extras/litany.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { AIR } from '../../shared/world/blocks.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { checks++; assert.ok(value, message); };
const eq = (a, b, message) => { checks++; assert.deepEqual(a, b, message); };

// --- words --------------------------------------------------------------------------------------
eq(Object.keys(BUILD_NOTES).sort(), Object.keys(BUILD_CATALOG).sort(), 'every piece has a note');
for (const [kind, note] of Object.entries(BUILD_NOTES)) ok(note.does.length >= 12 && note.does.length <= 62 && Array.isArray(note.good), `${kind}: one short line`);
LITANIES.forEach((def, i) => {
  const [item, ...more] = bannersFor(['x_litany_on', i, 5], {}, null);
  ok(!more.length && item.title === def.name && item.detail === def.rule && def.rule.length <= 62, `${def.id}: the wave says its rule`);
});
{
  // The radio talks into the start of the wave: the rule waits for it, the direction of the wave does not.
  const voice = new Voice(), [rule] = bannersFor(['x_litany_on', 0, 5], {}, null);
  voice.say({ key: 'wave:5', title: 'WAVE 5', ms: 3800, priority: 3 }, 0);
  voice.say(rule, 0);
  for (let t = 0; t < 9000; t += 500) voice.update(t, true);
  eq(voice.update(9000, false)?.title, LITANIES[0].name, 'the rule is said once the radio is quiet');
}

// --- a match ------------------------------------------------------------------------------------
const rows = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta: getMapMeta('longwatch'), world: createMapState('longwatch'),
  broadcast: snap => rows.push(...snap.events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list)) });
const policy = game.mode.policy, { units, waves, lines, outposts, roadcrew } = policy, litany = policy.extras.module('litany'), api = policy.extras.get('litany');
game.addClient('h1', 'h1');
const me = game.entities.get('h1');
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) { me.hp = 100; game.step(TICK_MS); } };
const banners = key => rows.filter(row => row[0] === 'banner' && row[1].startsWith(key));
const paid = () => rows.filter(row => row[0] === 'x_litany_done').length;
/** Wave `n` with nothing in it but one unit that waits. */
const wave = (n, id) => {
  for (const u of units.list()) if (!u.def.static) units.kill(u, { silent: true });
  run(100);
  api.force(id);
  waves.jump(n, game.now);
  Object.assign(waves, { queue: ['acolyte'], pods: [], pushLeft: 0, pushAt: Infinity, holdUntil: Infinity });
};
const hit = (u, amount, zone = 'core') => { u.body.markHit(zone, [u.x, u.y + 3, u.z], 'small'); const dead = u.body.takeDamage(amount, false, me, 'ar'); if (dead) game.killPlayer(u.body, me, 'ar', false); return dead; };
const breakDome = id => { for (const p of outposts.defence(id).pylons) units.kill(p, {}); run(200); };
run(500);
policy.extras.debug('encore_doctrine_none', me);

// --- the gravity engine -------------------------------------------------------------------------
{
  wave(4, 'helium');
  run(300);
  ok(!litany.engine.unit, 'other litanies need no engine');
  wave(4, 'gravity');
  // The jump skipped the build phase in which the pylons go up.
  run(7000);
  const u = litany.engine.unit, forge = outposts.list().find(r => r.alive && r.line === lines.front && r.side === 'center');
  ok(u?.type === 'gravitor' && Math.hypot(u.x - forge.x, u.z - forge.z) < 1 && Math.abs(u.y - forge.y - ENGINE.rise) < 0.1, 'it hangs over the middle fabricator');
  eq([units.mobileCount, litany.snapshot().e, litany.snapshot().o], [0, forge.id, 0], 'it is no unit of the wave, and the state says where it is');
  ok(engineText({ x: { litany: litany.snapshot() } }, forge.id).includes('SHIELD FIRST') && !engineText({ x: { litany: litany.snapshot() } }, 'other'), 'so does the marker');
  hit(u, 500);
  eq([u.hp, u.state, threatScore(u, 40, me)], [u.maxHp, UNIT_STATE.SPECIAL, 0], 'under the dome nothing gets through, and no bot tries');
  run(ENGINE.sayMs);
  ok(banners('litany:engine').length === 1 && banners('litany:engine')[0][6] === forge.x, 'the soldiers are told once, with an arrow');
  breakDome(forge.id);
  ok(u.state === UNIT_STATE.IDLE && litany.snapshot().o === 1 && banners('litany:open').length === 1 && threatScore(u, 40, me) > 0, 'without pylons its core is open');
  const at = lines.objective(), place = dz => units.spawn('acolyte', at.x + 60, units.api.groundY(at.x + 60, at.z + dz), at.z + dz, { force: true });
  const flyer = place(0), walker = place(6), hp = flyer.hp;
  units.api.leap(flyer, [at.x + 40, units.api.groundY(at.x + 40, at.z), at.z], { maxHeight: 9, durationMs: 4000, rise: 8, thrown: true });
  run(700);
  ok(flyer.motion?.kind === 'leap', 'one of them is in the air');
  const before = policy.economy.supply, done = paid();
  hit(u, 1e5);
  run(100);
  ok(!litany.engine.unit && !policy.bodyRules && units.gravityScale === 1, 'broken: the litany is over');
  ok(!flyer.motion && flyer.hp < hp && walker.state === UNIT_STATE.STAGGER, 'whoever was up comes down hard, the others reel');
  eq([paid() - done, banners('litany:down').length], [1, 1], 'the bonus is paid at once');
  ok(policy.economy.supply - before >= LITANY_RULES.bonus.base + LITANY_RULES.bonus.perWave * 4, 'in supply');
  waves.queue = []; for (const o of units.list()) if (!o.def.static) units.kill(o, { silent: true });
  run(1500);
  eq(paid() - done, 1, 'and not a second time when the wave ends');

  // The fabricator blown up under it counts as well; the end of the wave takes it down quietly.
  wave(5, 'gravity');
  run(300);
  const next = outposts.list().find(r => r.id === litany.snapshot().e), count = banners('litany:down').length;
  ok(next, 'the next one has its engine again');
  waves.queue = [];
  run(1500);
  ok(!litany.engine.unit && banners('litany:down').length === count, 'the wave is over, the engine is gone');
}

// --- the road crew ------------------------------------------------------------------------------
{
  eq(roadcrew.survey('center'), { cells: 0, bridge: false }, 'the lanes are whole at the start');
  const line = lines.frontLine().def, lane = line.lanes.find(l => l.id === 'center').points, x0 = Math.round(line.post.x + 45), z0 = Math.round(lane[0][1]);
  const top = Math.floor(units.api.groundY(x0, z0));
  wave(5, null);
  waves.plan.pushes[0].sides = ['center'];
  roadcrew.reset();
  roadcrew.called({ sides: ['center'] }, game.now);
  ok(!roadcrew.crew, 'no crew for a whole lane');
  // A crater, eight across and four deep.
  for (let x = x0 - 4; x < x0 + 4; x++) for (let z = z0 - 4; z < z0 + 4; z++) for (let y = top - 1; y > top - 5; y--) { game.world.setBlock(x, y, z, AIR); game.pushBlockDelta(x, y, z, AIR); }
  const broken = roadcrew.survey('center');
  ok(broken.cells >= ROADCREW.least && !broken.bridge, `a crater is work for them (${broken.cells} cells)`);
  roadcrew.called({ sides: ['center'] }, game.now);
  const wanted = roadcrew.crew.left;
  run(400);
  const crew = units.list().filter(u => u.type === 'mason');
  eq([crew.length, banners('roadcrew:5').length], [wanted, 1], 'the masons come, and the soldiers hear of it');
  roadcrew.called({ sides: ['center'] }, game.now);
  ok(!roadcrew.crew, 'one crew a wave');
  Object.assign(me, { x: line.post.x - 60, z: line.post.z, y: units.api.groundY(line.post.x - 60, line.post.z) });
  let seconds = 0;
  while (seconds < 60 && roadcrew.survey('center').cells >= ROADCREW.least) { run(1000); seconds++; }
  ok(seconds < 60, `and the lane is level again after ${seconds} s`);
}

eq(units.errors, 0, 'no behaviour threw');
console.log(`invasion explain: ${checks} checks ok`);
process.exit(0);
