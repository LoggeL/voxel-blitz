// Warbands on a synthetic map: forming, the flank and its signal, pinning fire, the fallen leader,
// breaking off, gaps, marksmen, spreading out, whom a unit turns on, and that nobody is left standing.
//   node tools/invasion/units/squad-test.mjs
import assert from 'node:assert/strict';
import { INVASION_RULES } from '../../../shared/invasion/rules.js';
import { UNIT_STATE as S, decodeUnit, encodeUnit } from '../../../shared/invasion/wire.js';
import { SQUAD, SQUAD_FLAG } from '../../../server/modes/conquest/invasion/units/squads/index.js';
import { PATH } from '../../../server/modes/conquest/invasion/units/squads/path.js';
import { createField, GROUND } from './_field.mjs';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const f = createField(), { units, policy, api } = f;
f.assault();
policy.lines.step = () => {};
const post = policy.lines.objective();
const away = u => Math.hypot(u.x - post.x, u.z - post.z);
const said = what => f.fx.filter(row => row[0] === 'band' && row[1] === what);
const BAND = ['warden', 'acolyte', 'acolyte', 'acolyte', 'cantor', 'scythe', 'scythe', 'zealot'];
const band = (types, x = 375, z = 60) => types.map((type, i) => f.spawn(type, x + (i >> 2) * 2, z + (i % 4) * 2 - 3));
const guard = f.soldier('h1', post.x, post.z);

// Fields for every way of walking, before anything is timed.
band(['acolyte', 'hound']); f.run(600); f.clear();

// --- one band, one leader, a flag on the wire ---------------------------------------------------
{
  const all = band(BAND);
  const far = f.spawn('acolyte', 330, 20);
  f.run(SQUAD.form.ms + 800);
  const squad = all[0].squad.band;
  ok(all.every(u => u.squad.band === squad), 'what spawns together is one band');
  ok(far.squad.band !== squad, 'somebody far off is not in it');
  eq(squad.leader.type, 'cantor', 'the highest rank leads');
  eq(said('lead').length, 1);
  units.snapshotRows();
  eq(decodeUnit(encodeUnit(squad.leader)).flags, SQUAD_FLAG.leader, 'the row shows who leads');
  eq(encodeUnit(all[1]).length, 11, 'a row without flags stays as it was');
  units.kill(far, { silent: true });

  // Runners do not outrun the line on the march.
  f.runUntil(() => squad.phase === 'stage', 20000);
  eq(squad.phase, 'stage', 'near the post it goes for the flank');
  const runners = all.filter(u => u.squad.role === 'flank'), line = all.filter(u => u.squad.role !== 'flank');
  const mean = list => list.reduce((n, u) => n + away(u), 0) / list.length;
  ok(mean(runners) > mean(line) - 6, 'the runners walked with the line');

  // The rifles stay out and pin the defender down, the runners go around, then the signal.
  let pinned = 0;
  const hitscan = api.hitscan;
  api.hitscan = (u, q) => { if (u.type === 'acolyte' && q.suppress) pinned++; return hitscan(u, q); };
  f.runUntil(() => squad.phase === 'assault', 25000);
  api.hitscan = hitscan;
  eq(said('assault').length, 1, 'the leader gives the signal');
  const from = Math.atan2(squad.z - post.z, squad.x - post.x);
  const turned = runners.filter(u => u.alive).map(u => Math.abs(Math.atan2(Math.sin(Math.atan2(u.z - post.z, u.x - post.x) - from), Math.cos(Math.atan2(u.z - post.z, u.x - post.x) - from))));
  ok(turned.filter(a => a > 1.2).length >= 2, `the runners stand on the flank (${turned.map(a => a.toFixed(1))})`);
  ok(line.filter(u => away(u) > 20).length >= line.length - 1, 'the line waited out in front');
  ok(pinned > 8, `and kept firing (${pinned})`);
  f.runUntil(() => runners.every(u => away(u) < 8), 12000);
  ok(runners.every(u => away(u) < 8), 'the runners fall upon the post');
  f.clear();
}

// --- WARDENs lead, the rifles walk in files behind them ------------------------------------------------
{
  const all = band(['acolyte', 'warden', 'acolyte', 'acolyte', 'warden', 'acolyte', 'acolyte', 'cantor'], 385);
  const squad = all[0].squad.band;
  f.runUntil(() => squad.r < 52, 25000);
  const doors = all.filter(u => u.type === 'warden'), rifles = all.filter(u => u.type === 'acolyte');
  ok(rifles.every(u => away(u) > Math.min(...doors.map(away))), `no rifle is ahead of the doors (${rifles.map(u => away(u).toFixed())} / ${doors.map(u => away(u).toFixed())})`);
  ok(Math.abs(doors[0].z - doors[1].z) > 2.5, 'the doors walk side by side');
  const covered = rifles.filter(u => doors.some(w => Math.abs(w.z - u.z) < 1.9)).length;
  ok(covered >= rifles.length - 1, `the rifles walk behind them (${covered} of ${rifles.length})`);
  f.clear();
}

// --- the leader falls ------------------------------------------------------------------------------
{
  const all = band(BAND);
  f.run(5000);
  const squad = all[0].squad.band, leader = squad.leader;
  units.kill(leader);
  eq(said('disorder').map(row => row[2]), [leader.n], 'the band is told');
  ok(all.filter(u => u.alive && u.state === S.STAGGER).length >= 5, 'it reels');
  units.snapshotRows();
  ok(all.filter(u => u.alive).every(u => u.flags & SQUAD_FLAG.disorder), 'and shows it');
  f.fx.length = 0;
  f.run(SQUAD.disorder.ms - 500);
  ok(squad.leader === null && !said('flank').length && all.every(u => !u.squad.path), 'no orders for a while');
  f.run(2500);
  ok(squad.leader?.alive, 'somebody takes over');
  units.kill(squad.leader);
  f.run(SQUAD.disorder.ms + 4000);
  ok(squad.leader === null, 'but only once');
  f.clear();
}

// --- shot to pieces: back once, together, and on again ------------------------------------------------
{
  const all = band(['warden', 'acolyte', 'acolyte', 'acolyte', 'acolyte', 'acolyte', 'cantor']);
  const squad = all[0].squad.band;
  f.runUntil(() => squad.r < 48, 20000);
  for (const u of all.slice(1, 4)) units.kill(u);
  const rest = all.filter(u => u.alive), at = rest.map(away);
  f.run(1000);
  eq(squad.phase, 'retreat', 'it breaks off');
  ok(f.fx.some(row => row[0] === 'lob' && row.at(-1) === 'smoke'), 'under smoke');
  f.runUntil(() => squad.phase !== 'retreat', 16000);
  // The CANTOR trails the line, so it is not far off the meeting point already.
  ok(rest.every((u, i) => away(u) > at[i] + (u.type === 'cantor' ? 0 : 12)), 'it went back along its way');
  ok(rest.every(u => Math.hypot(u.x - squad.x, u.z - squad.z) < 10), 'and stands together');
  units.kill(rest.find(u => u.type === 'acolyte'));
  eq(squad.retreats, 1);
  // Into range again: the door up to the post, the rifles to where they shoot from (a CANTOR shells from afar).
  const back = () => rest.filter(u => u.alive && u.type !== 'cantor').every(u => away(u) < (u.type === 'warden' ? 14 : 46));
  const t = f.runUntil(back, 40000);
  ok(t < 40000, `then it comes again (${rest.filter(u => u.alive).map(u => `${u.type} ${away(u).toFixed()}`)})`);
  f.clear();
}
{
  // Without a leader nobody calls them back.
  const all = band(['warden', 'acolyte', 'acolyte', 'acolyte', 'acolyte', 'acolyte', 'cantor']);
  const squad = all[0].squad.band;
  f.runUntil(() => squad.r < 48, 20000);
  units.kill(squad.leader);
  for (const u of all.filter(u => u.type === 'acolyte').slice(0, 3)) units.kill(u);
  f.run(4000);
  eq(said('retreat').length, 0, 'a band that has lost its leader does not break off in order');
  f.clear();
}

// --- a gap in the wall -----------------------------------------------------------------------------------
{
  const walls = [];
  for (let z = 30; z <= 90; z += 5) {
    const placed = policy.structures.place('wall', { x: 318, y: GROUND, z }, 0, null, { free: true, instant: true });
    if (placed.ok) walls.push(placed.structure);
  }
  ok(walls.length >= 8, `a wall of ${walls.length} pieces stands`);
  guard.at.z = post.z;
  const all = band(['acolyte', 'acolyte', 'acolyte', 'scythe', 'scythe', 'zealot'], 365);
  f.run(3500);
  const squad = all[0].squad.band;
  squad.flanks = SQUAD.flank.times;
  const gap = walls.find(s => Math.abs(s.z - 40) < 3);
  policy.structures.damage(gap.id, 1e6);
  f.run(1200);
  eq(said('breach').length, 1, 'the band goes for a fresh gap');
  const runners = all.filter(u => u.squad.role === 'flank');
  const t = f.runUntil(() => runners.filter(u => u.x < 316).length >= 2, 14000);
  ok(t < 14000 && runners.every(u => Math.abs(u.z - 40) < 14), 'through the gap, not through the wall');
  const sold = walls.find(s => policy.structures.get(s.id));
  policy.structures.remove(sold.id);
  f.run(800);
  eq(units.squads.breaches.length, 1, 'a wall that was sold is no gap');
  f.clear();
}

// --- a marksman nobody sees, a blast, whom a unit turns on ---------------------------------------------------
{
  guard.at = { x: 60, y: GROUND, z: 20 };
  for (let y = GROUND; y < 12; y++) for (let z = 82; z < 96; z++) f.world.setBlock(338, y, z, 1);
  const sniper = f.soldier('h2', 334, 89);
  const all = band(['acolyte', 'acolyte', 'acolyte', 'scythe', 'scythe', 'zealot'], 372);
  const squad = all[0].squad.band;
  squad.flanks = SQUAD.flank.times;
  f.run(2500);
  for (let i = 0; i < SQUAD.hunt.hits; i++) { all[i % 3].body.markHit('torso', [all[0].x, 1, all[0].z], 'bullet'); all[i % 3].body.takeDamage(4, false, sniper, 'dmr'); }
  ok(!all.some(u => u.data._enemy?.target), 'nobody sees him');
  f.run(900);
  eq(said('hunt').length, 1, 'the runners go looking');
  const runners = all.filter(u => u.squad.role === 'flank');
  sniper.at = { x: 60, y: GROUND, z: 30 };
  const t = f.runUntil(() => runners.filter(u => Math.hypot(u.x - 334, u.z - 89) < 9).length >= 2, 14000);
  ok(t < 14000, 'where the shots came from, not where he is now');
  f.clear();

  const line = band(['acolyte', 'acolyte', 'acolyte', 'acolyte', 'acolyte', 'warden'], 380);
  const crowd = line[0].squad.band;
  f.run(4000);
  const width = () => Math.max(...line.filter(u => u.alive).map(u => u.z)) - Math.min(...line.filter(u => u.alive).map(u => u.z));
  const before = width();
  for (const u of line.slice(0, 2)) { u.lastHit = { explosive: true }; units.kill(u); }
  ok(crowd.spreadUntil > f.game.now, 'two gone to one blast: they spread out');
  f.run(4000);
  ok(width() > before + 1, `wider than before (${before.toFixed(1)} -> ${width().toFixed(1)})`);
  f.clear();
}
{
  const near = f.soldier('h1', 300, 60), far = f.soldier('h2', 296, 66);
  const u = f.spawn('acolyte', 322, 62, { hp: 1e6 });
  f.run(400);
  eq(api.findEnemy(u, { range: 55 }).id, 'h1', 'the nearest one, as long as nobody hurts it');
  u.body.markHit('torso', [u.x, 1, u.z], 'bullet'); u.body.takeDamage(3, false, far, 'ar');
  u.data._enemy = null;
  eq(api.findEnemy(u, { range: 55 }).id, 'h2', 'then the one who shot it');
  far.at = { x: 60, y: GROUND, z: 20 };
  f.run(400);
  eq(api.findEnemy(u, { range: 55 }).id, 'h1', 'but only while it sees him');
  const s = policy.structures.place('mgturret', { x: 306, y: GROUND, z: 58 }, 0, null, { free: true, instant: true }).structure;
  near.at = { x: 60, y: GROUND, z: 24 };
  f.runUntil(() => u.data._enemy?.target?.kind === 'structure', 6000);
  eq(u.data._enemy?.target?.id, String(s.id), 'and the turret that fires at it');
  f.clear();
}

// --- aimed fire makes light units step aside; an EMP or a lost line takes the orders away -------------------
{
  guard.at = { x: 60, y: GROUND, z: 20 };
  const u = f.spawn('acolyte', 350, 60, { hp: 1e6 }), rand = units.rand;
  const far = f.soldier('h2', 300, 60);
  f.run(400);
  units.rand = () => 0.2;
  const drift = () => { u.state = S.MOVE; const z = u.z; u.body.markHit('torso', [u.x, 1, u.z], 'bullet').takeDamage(3, false, far, 'ar'); f.run(SQUAD.dodge.ms); return Math.abs(u.z - z); };
  const first = drift(), second = drift();
  ok(first > 1.2, `it steps out of the line of fire (${first.toFixed(1)} m)`);
  ok(second < first / 2, 'not at every bullet');
  units.rand = rand;
  far.at = { x: 60, y: GROUND, z: 24 };
  f.clear();

  guard.at = { x: post.x, y: GROUND, z: post.z };
  const all = band(BAND), squad = all[0].squad.band;
  f.runUntil(() => all.some(u => u.squad.path), 20000);
  const runner = all.find(u => u.squad.path);
  // What support/calls/emp.js does to it.
  runner.data._emp = {};
  runner.behavior = { update() {} };
  const x = runner.x, z = runner.z;
  f.run(1500);
  ok(Math.hypot(runner.x - x, runner.z - z) < 0.1, 'a runner under an EMP stands still');
  policy.lines.setFront(2);
  f.run(100);
  ok(all.every(u => !u.squad.path && !u.squad.hold) && squad.phase !== 'stage', 'a lost line ends every order');
  policy.lines.setFront(1);
  f.clear();
}

// --- nobody is left standing about --------------------------------------------------------------------------
{
  guard.at = { x: 60, y: GROUND, z: 20 }; f.soldier('h2', 60, 24);
  const all = [...band(BAND), ...band(['mite', 'mite', 'acolyte', 'hound', 'hound', 'deacon', 'bellringer'], 385, 40)];
  const t = f.runUntil(() => all.every(u => away(u) < post.radius), 70000);
  ok(t < 70000, `everybody gets to an undefended post (${all.filter(u => away(u) >= post.radius).map(u => u.type)})`);
  ok(all.every(u => !u.squad.path), 'and has no order left');
  f.assault(false);
  for (const u of all.slice(3)) units.kill(u, { silent: true });
  f.run(700);
  ok(units.stragglers.active && all.slice(0, 3).every(u => u.squad.pace === 1 && !u.squad.hold), 'the last few are stragglers, not a band');
  f.clear();
}

ok(PATH.budget <= 200 && SQUAD.perStep <= 2 && INVASION_RULES.maxAlive <= 140, 'planning stays bounded');
eq(units.errors, 0, 'no behavior threw');
console.log(`invasion squads: ${checks} checks passed`);
process.exit(0);
