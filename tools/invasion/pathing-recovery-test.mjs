#!/usr/bin/env node
// Invasion enemy pathing, spawn-routing, fallback prebuilding, and stuck recovery on Long Watch:
// - Stragglers navigating past Point 1 (Dornfeld) & Kalkbruch cliffs when defenders are further back
// - Enemies spawning at the beginning (Forge / bossEntry / backEntry / Point 1) when front is Line 2/3/4
//   with Point 1 craters, rubble, player walls, and abandoned fallen-line fieldworks
// - Mid-wave front fallback (Line 1 -> 2 with Dornfeld charges, Line 3 -> 4 with bridge demolition)
//   prebuilding upcoming nav fields with zero blind NO_FIELD gap and preserving bossEntry coverage
// - Large/wide units climbing legal 1:1 slopes while still blocked by sheer 2-block walls
// - Wedged units scrambling out of craters/pits under overhead roofs/bridges/canopies without wall-phasing
//   node tools/invasion/pathing-recovery-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { STRAGGLERS } from '../../server/modes/conquest/invasion/units/stragglers.js';
import { createMapState, getMapMeta } from '../../shared/worlddata.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const mapMeta = getMapMeta('longwatch');

function makeMatch({ fieldworks = false, allowCapture = false, humanPos = [40.5, 160.5] } = {}) {
  const world = createMapState('longwatch');
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
  const policy = game.mode.policy, units = policy.units;
  policy.allies.tick = () => {};
  policy.outposts.tick = () => {};
  policy.wardamage.tick = () => {};
  policy.barrage.tick = () => {};
  policy.strayfire.tick = () => {};
  if (!fieldworks) policy.fieldworks.tick = () => {};
  policy.waves.step = () => null;
  if (!allowCapture) policy.lines.step = () => {};

  game.addClient('h1', 'h1');
  const human = game.entities.get('h1');
  const hy = units.api.groundY(humanPos[0], humanPos[1]);
  Object.assign(human, { x: humanPos[0], y: hy, z: humanPos[1], vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
  human.beforeDamage = () => 0;

  Object.assign(policy.waves, { started: true, phase: 'assault', wave: 6, queue: ['acolyte'], pushLeft: 1 });
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
  const gY = (x, z) => units.api.groundY(x, z);
  run(TICK_MS * 2);
  return { world, game, policy, units, human, run, runUntil, gY };
}

// --- 1. Stragglers when human defender is further back (Front 1 -> Line 2/3, Front 2 -> Line 3) -------------
{
  const cases = [
    { front: 1, human: [645.5, 160.5], start: [920, 60], type: 'acolyte', maxS: 100 },
    { front: 1, human: [645.5, 160.5], start: [955, 160], type: 'acolyte', maxS: 100 },
    { front: 1, human: [645.5, 160.5], start: [810, 160], type: 'warden', maxS: 75 },
    { front: 1, human: [645.5, 160.5], start: [795, 250], type: 'plowshare', maxS: 90 },
    { front: 1, human: [472.5, 160.5], start: [810, 160], type: 'acolyte', maxS: 110 },
    { front: 2, human: [472.5, 160.5], start: [790, 248], type: 'acolyte', maxS: 110 },
  ];
  for (const c of cases) {
    const m = makeMatch({ humanPos: c.human });
    m.policy.lines.setFront(c.front);
    m.policy.waves.queue = [];
    m.policy.waves.pushLeft = 0;
    const u = m.units.spawn(c.type, c.start[0], m.gY(c.start[0], c.start[1]), c.start[1], { force: true });
    ok(u, `spawned straggler ${c.type}`);
    const reach = (STRAGGLERS.engageByType[c.type] ?? STRAGGLERS.engage) + STRAGGLERS.leash;
    let closest = Infinity;
    const t = m.runUntil(() => {
      const d = Math.hypot(u.x - m.human.x, u.z - m.human.z);
      if (d < closest) closest = d;
      return closest <= reach;
    }, c.maxS * 1000);
    ok(t < c.maxS * 1000, `straggler ${c.type} (Front=${c.front}, start=${c.start}) navigates past Point 1 to human at (${c.human}) (closest=${closest.toFixed(1)}m, t=${(t / 1000).toFixed(1)}s)`);
    eq(m.units.errors, 0, `no behavior errors for straggler ${c.type}`);
  }
  // Straggler encountering a blocking player wall on a closed approach hands off to its behavior to break/climb it.
  {
    const m = makeMatch({ humanPos: [645.5, 160.5] });
    m.policy.lines.setFront(1);
    m.policy.waves.queue = [];
    m.policy.waves.pushLeft = 0;
    const walls = [];
    for (let z = 148; z <= 172; z += 4) {
      const r = m.policy.structures.place('wall', { x: 814, y: Math.round(m.gY(814.5, z + 0.5)), z }, 0, null, { free: true, instant: true });
      if (r.ok) walls.push(r.structure);
    }
    const u = m.units.spawn('acolyte', 822.5, m.gY(822.5, 160.5), 160.5, { force: true });
    const reach = STRAGGLERS.engage + STRAGGLERS.leash;
    const t = m.runUntil(() => Math.hypot(u.x - m.human.x, u.z - m.human.z) <= reach, 90000);
    ok(t < 90000, `straggler navigates around/through Point 1 player walls to human at Line 2 in ${(t / 1000).toFixed(1)}s`);
    eq(m.units.errors, 0, 'no behavior errors for walled straggler');
  }
  // Straggler knocked into a 2m crater near Point 1 escapes via hunt-field scramble and reaches human at Line 2.
  {
    const m = makeMatch({ humanPos: [645.5, 160.5] });
    m.policy.lines.setFront(1);
    m.policy.waves.queue = [];
    m.policy.waves.pushLeft = 0;
    const baseY = Math.floor(m.gY(823.5, 160.5));
    for (let x = 822; x <= 824; x++) for (let z = 159; z <= 161; z++) {
      m.world.setBlock(x, baseY - 1, z, 0);
      m.world.setBlock(x, baseY - 2, z, 0);
    }
    const u = m.units.spawn('acolyte', 823.5, baseY - 2, 160.5, { force: true });
    const reach = STRAGGLERS.engage + STRAGGLERS.leash;
    const t = m.runUntil(() => Math.hypot(u.x - m.human.x, u.z - m.human.z) <= reach, 90000);
    ok(t < 90000, `cratered straggler at Point 1 escapes and reaches human at Line 2 in ${(t / 1000).toFixed(1)}s`);
    eq(m.units.errors, 0, 'no behavior errors for cratered straggler');
  }
  // Stragglers vs defender perched on an elevated Brueckenau rooftop (+8 m above street): must fall back to street
  // seeding and pathfind past Point 1 & Kalkbruch right to the building base instead of wedging on Kalkbruch's cliff.
  {
    const m = makeMatch({ humanPos: [445.5, 170.5] });
    m.policy.lines.setFront(1);
    m.policy.waves.queue = [];
    m.policy.waves.pushLeft = 0;
    const roofY = m.gY(445.5, 170.5);
    ok(roofY >= 38, `Brueckenau roof perch is elevated above street (y=${roofY})`);
    Object.assign(m.human, { x: 445.5, y: roofY, z: 170.5 });
    const a = m.units.spawn('acolyte', 820.5, m.gY(820.5, 160.5), 160.5, { force: true });
    const a2 = m.units.spawn('acolyte', 895.5, m.gY(895.5, 160.5), 160.5, { force: true });
    const w = m.units.spawn('warden', 910.5, m.gY(910.5, 65.5), 65.5, { force: true });
    const reach = STRAGGLERS.engage + STRAGGLERS.leash;
    let bestA = Infinity, bestA2 = Infinity, bestW = Infinity;
    const t = m.runUntil(() => {
      bestA = Math.min(bestA, Math.hypot(a.x - m.human.x, a.z - m.human.z));
      bestA2 = Math.min(bestA2, Math.hypot(a2.x - m.human.x, a2.z - m.human.z));
      bestW = Math.min(bestW, Math.hypot(w.x - m.human.x, w.z - m.human.z));
      return bestA <= reach && bestA2 <= reach && bestW <= reach;
    }, 125000);
    ok(t < 125000, `rooftop-defender stragglers reached building base past Point 1 & Kalkbruch (bestA=${bestA.toFixed(1)}m, bestA2=${bestA2.toFixed(1)}m, bestW=${bestW.toFixed(1)}m, t=${(t / 1000).toFixed(1)}s)`);
    // Defender drops down to open street further west -> hunt field resets fallback and tracks the new position.
    Object.assign(m.human, { x: 410.5, y: m.gY(410.5, 160.5), z: 160.5 });
    const tDrop = m.runUntil(() => Math.hypot(a.x - m.human.x, a.z - m.human.z) <= reach, 45000);
    ok(tDrop < 45000, `straggler re-tracks defender cleanly after dropping from roof to street in ${(tDrop / 1000).toFixed(1)}s`);
    eq(m.units.errors, 0, 'no behavior errors for rooftop-perch stragglers');
  }
  // Stragglers vs defender perched on Keep tower/wall (far west) or standing in Brueckenau river (water):
  // non-wading stragglers must pathfind to the dry riverbank/base without wedging at Point 1 / Kalkbruch.
  {
    const m = makeMatch({ humanPos: [524.5, 185.5] });
    m.policy.lines.setFront(1);
    m.policy.waves.queue = [];
    m.policy.waves.pushLeft = 0;
    // Standing in Brueckenau river channel beside bridge (water surface around y=29..30).
    const riverY = m.gY(524.5, 185.5);
    Object.assign(m.human, { x: 524.5, y: riverY, z: 185.5 });
    const a = m.units.spawn('acolyte', 820.5, m.gY(820.5, 160.5), 160.5, { force: true });
    let bestD = Infinity;
    const t = m.runUntil(() => {
      bestD = Math.min(bestD, Math.hypot(a.x - m.human.x, a.z - m.human.z));
      return bestD <= 32;
    }, 105000);
    ok(t < 105000, `straggler vs river-perched defender reached riverbank past Point 1 & Kalkbruch (bestD=${bestD.toFixed(1)}m, t=${(t / 1000).toFixed(1)}s)`);
    eq(m.units.errors, 0, 'no behavior errors for river-perch straggler');
  }
}

// --- 2. Abandoned Point 1 fieldworks & walls must not stall Line 2 units; live turrets still engaged ---------
{
  const m = makeMatch({ fieldworks: true, humanPos: [580.5, 160.5] });
  m.policy.lines.setFront(1);
  m.run(4500); // Let Line 1 belt build completely at Point 1
  for (let z = 152; z <= 168; z += 4) {
    m.policy.structures.place('wall', { x: 806, y: Math.round(m.gY(806.5, z + 0.5)), z }, 0, null, { free: true, instant: true });
  }
  const l1Count = m.policy.structures.list().length;
  ok(l1Count >= 20, `Line 1 Point 1 defences standing (${l1Count})`);

  // Front falls to Line 2; spawn enemies at Line 2 spawns (inside Dornfeld) and east of Point 1.
  m.policy.lines.setFront(2);
  m.run(2500);
  // Remove Line 2's redoubt MG turrets so they don't kill our probe units before reaching Line 2.
  for (const s of m.policy.structures.list()) if (s.kind === 'mgturret') m.policy.structures.remove(s.id);

  const l2Center = mapMeta.invasion.lines[1].spawns[1];
  const probe = [
    m.units.spawn('acolyte', l2Center.x + 6, m.gY(l2Center.x + 6, l2Center.z + 8), l2Center.z + 8, { force: true }),
    m.units.spawn('warden', l2Center.x + 10, m.gY(l2Center.x + 10, l2Center.z + 8), l2Center.z + 8, { force: true }),
    m.units.spawn('cantor', l2Center.x + 8, m.gY(l2Center.x + 8, l2Center.z + 12), l2Center.z + 12, { force: true }),
    m.units.spawn('cantor', 855.5, m.gY(855.5, 160.5), 160.5, { force: true }),
    m.units.spawn('censer', l2Center.x + 8, m.gY(l2Center.x + 8, l2Center.z + 4), l2Center.z + 4, { force: true }),
    m.units.spawn('bellringer', 868.5, m.gY(868.5, 160.5), 160.5, { force: true }),
    m.units.spawn('candle', 868.5, m.gY(868.5, 160.5) + 6, 160.5, { force: true }),
    m.units.spawn('sexton', 855.5, m.gY(855.5, 166.5), 166.5, { force: true }),
    m.units.spawn('plowshare', 855.5, m.gY(855.5, 160.5), 160.5, { force: true }),
  ];

  let wreckedOld = 0, shelledOld = 0, bellDetonatedAtPoint1 = false, candleDetonatedAtPoint1 = false;
  for (let sec = 0; sec < 90; sec++) {
    m.run(1000);
    for (const u of probe) {
      if (u.type === 'bellringer' && (u.data.fuseAt || (u.data.blown && !u.data.cooked)) && u.x > 740) bellDetonatedAtPoint1 = true;
      if (u.type === 'candle' && !u.alive && u.x > 740) candleDetonatedAtPoint1 = true;
      if (!u.alive) continue;
      if (u.data.wreck) {
        const s = m.policy.structures.get(u.data.wreck.id);
        if (s && s.standard && s.line === 1) wreckedOld++;
      }
      if (u.data.tgt?.kind === 'structure' && u.data.tgt.x > 750) shelledOld++;
      if (u.data.salvo?.aim && u.data.salvo.aim.x > 750) shelledOld++;
    }
  }
  eq(wreckedOld, 0, 'wreckers ignore fallen Line 1 fieldworks at Point 1');
  eq(shelledOld, 0, 'cantors, censers, and candles do not target abandoned Point 1 barriers');
  eq(bellDetonatedAtPoint1, false, 'bellringer does not suicide on abandoned Point 1 fieldworks/walls');
  eq(candleDetonatedAtPoint1, false, 'candle drone does not suicide on abandoned Point 1 fieldworks/walls');
  const post2 = mapMeta.invasion.lines[1].post;
  for (const u of probe) {
    const d = Math.hypot(u.x - post2.x, u.z - post2.z);
    if (u.type === 'bellringer' || u.type === 'candle') {
      // Suicide units either reached Line 2 defences/defender/post and blew there, or are arriving at Line 2.
      ok(d <= 70, `${u.type} traversed past fallen Point 1 to Line 2 (d=${d.toFixed(1)}m, alive=${u.alive})`);
      continue;
    }
    const maxD = u.type === 'censer' ? 96 : u.type === 'cantor' ? 75 : 25;
    ok(u.alive && d <= maxD, `${u.type} traverses past Point 1 to Line 2 (d=${d.toFixed(1)}m <= ${maxD}m)`);
  }

  // Live player turret left behind at Point 1 IS still engaged by a passing cantor.
  const turretRes = m.policy.structures.place('mgturret', { x: 800, y: Math.round(m.gY(800.5, 160.5)), z: 160 }, 0, null, { free: true, instant: true });
  ok(turretRes.ok, 'placed live turret at Point 1');
  const turret = turretRes.structure;
  const c2 = m.units.spawn('cantor', 842.5, m.gY(842.5, 160.5), 160.5, { force: true });
  m.run(1200);
  ok(c2.data.tgt?.kind === 'structure' && c2.data.tgt.ref === turret, 'live turret at Point 1 remains a valid target');
  eq(m.units.errors, 0, 'no behavior errors in abandoned Point 1 test');
}

// --- 3. Mid-wave fallback prebuilds upcoming nav fields (zero blind NO_FIELD gap) & preserves bossEntry -----
{
  const m = makeMatch({ fieldworks: true, humanPos: [200.5, 160.5] });
  m.policy.lines.setFront(3);
  const back = mapMeta.invasion.bossEntry;
  m.policy.waves._coverNav(back);
  // Warm active nav classes on Line 3.
  for (const cls of ['infantry', 'heavy', 'giant']) m.units.nav.field(cls);
  m.run(8000);

  const l3Center = mapMeta.invasion.lines[2].spawns[1];
  const squad = [
    m.units.spawn('basilica', l3Center.x + 8, m.gY(l3Center.x + 8, l3Center.z + 8), l3Center.z + 8, { force: true }),
    m.units.spawn('cathedral', back.x + 8, m.gY(back.x + 8, back.z + 8), back.z + 8, { force: true }),
    m.units.spawn('templar', l3Center.x + 4, m.gY(l3Center.x + 4, l3Center.z + 4), l3Center.z + 4, { force: true }),
    m.units.spawn('acolyte', back.x + 4, m.gY(back.x + 4, back.z + 4), back.z + 4, { force: true }),
  ];

  // Trigger Line 3 loss (15 s fallback window + Brueckenau main bridge demolition).
  ok(m.policy.lines.forceLoss(), 'Line 3 falls to Line 4');
  m.run(15500); // Just past the 15 s fallback hold -> choirObjective switches to Line 4
  eq(m.policy.lines.choirObjective().line, 4, 'Choir now targets Line 4');
  ok(m.units.nav.region.x1 >= back.x + back.w, `bossEntry preserved across fallback (region.x1=${m.units.nav.region.x1})`);
  for (const cls of ['infantry', 'heavy', 'giant']) {
    const f = m.units.nav.field(cls);
    ok(!!f, `class ${cls} has an immediate ready field right after fallback (no NO_FIELD blind gap)`);
  }
  for (const u of squad) {
    const f = m.units.nav.field(u.def.nav);
    const id = f.index(u.x, u.z);
    ok(id >= 0 && f.cost[id] < 1e9, `${u.type} immediately covered on Line 4 field (cost=${id >= 0 ? Math.round(f.cost[id]) : -1})`);
  }
  eq(m.units.errors, 0, 'no behavior errors in fallback prebuild test');
}

// --- 4. bossEntry/backEntry + OOB rescue + Line 1 fall with craters & player walls --------------------------
{
  const m = makeMatch({ humanPos: [440.5, 160.5] });
  m.policy.lines.setFront(3);
  for (const cls of ['infantry', 'climber', 'leaper', 'heavy', 'giant']) m.units.nav.field(cls);
  m.run(5000);

  // Unit spawned outside initial Front-3 region.x1 (~815) widens region & reaches Line 3.
  const initialX1 = m.units.nav.region.x1;
  ok(initialX1 < 850, `initial Front-3 region stops east of Line 2 spawns (${initialX1})`);
  const oob = m.units.spawn('acolyte', 865.5, m.gY(865.5, 160.5), 160.5, { force: true });
  m.run(2000);
  ok(m.units.nav.region.x1 >= 865, `OOB unit widened nav region (${initialX1} -> ${m.units.nav.region.x1})`);

  // _coverNav(bossEntry) rapidly gives heavy & giant full Forge coverage (not starved behind other classes).
  const back = mapMeta.invasion.bossEntry;
  m.policy.waves._coverNav(back);
  m.run(5000);
  for (const cls of ['heavy', 'giant']) {
    const f = m.units.nav.field(cls);
    const id = f ? f.index(back.x + 8, back.z + 8) : -1;
    ok(id >= 0 && f.cost[id] < 1e9, `${cls} covers bossEntry within 5 s (cost=${id >= 0 ? Math.round(f.cost[id]) : -1})`);
  }

  // Minions spawned at Point 1 while Front is Line 3 get covered via ensureCovers() and reach Line 3.
  const minions = [
    m.units.spawn('acolyte', 805.5, m.gY(805.5, 160.5), 160.5, { force: true }),
    m.units.spawn('hound', 805.5, m.gY(805.5, 164.5), 164.5, { force: true }),
    m.units.spawn('mite', 805.5, m.gY(805.5, 156.5), 156.5, { force: true }),
  ];
  const post3 = mapMeta.invasion.lines[2].post;
  const t = m.runUntil(() => [oob, ...minions].every(u => !u.alive || Math.hypot(u.x - post3.x, u.z - post3.z) <= 22), 140000);
  const left = [oob, ...minions].filter(u => u.alive && Math.hypot(u.x - post3.x, u.z - post3.z) > 22)
    .map(u => `${u.type}@(${u.x.toFixed(1)},${u.y.toFixed(1)},${u.z.toFixed(1)},d=${Math.hypot(u.x - post3.x, u.z - post3.z).toFixed(0)}m)`);
  ok(t < 140000, `OOB unit and Point 1 minions all reached Line 3 in ${(t / 1000).toFixed(1)}s (left: ${left.join(', ')})`);
  eq(m.units.errors, 0, 'no behavior errors in OOB/bossEntry test');

  // Shut-fabricator backEntry covers ALL nav classes (infantry/climber/leaper/heavy) east of Point 1 on Front 2.
  const m2 = makeMatch({ humanPos: [440.5, 160.5] });
  m2.policy.lines.setFront(2);
  for (const cls of ['infantry', 'climber', 'leaper', 'heavy']) m2.units.nav.field(cls);
  m2.run(3000);
  const rect = m2.policy.waves.backEntry(mapMeta.invasion.lines[1]);
  ok(m2.units.nav.entryAll === true && rect.x > 800, `Line 2 backEntry enables full-class coverage east of Point 1 (x=${rect.x})`);
  m2.run(6000);
  for (const cls of ['infantry', 'climber', 'leaper', 'heavy']) {
    const f = m2.units.nav.field(cls);
    const id = f ? f.index(rect.x + 8, rect.z + 10) : -1;
    ok(id >= 0 && f.cost[id] < 1e9, `backEntry covers ${cls} east of Point 1 (cost=${id >= 0 ? Math.round(f.cost[id]) : -1})`);
  }
  const backCrew = ['acolyte', 'hound', 'mite', 'plowshare'].map((type, i) =>
    m2.units.spawn(type, rect.x + 8, m2.gY(rect.x + 8, rect.z + 4 + i * 3), rect.z + 4 + i * 3, { force: true })
  );
  const post2 = mapMeta.invasion.lines[1].post;
  const t2 = m2.runUntil(() => backCrew.every(u => !u.alive || Math.hypot(u.x - post2.x, u.z - post2.z) <= 22), 110000);
  ok(t2 < 110000, `all backEntry units traversed past Point 1 to Line 2 in ${(t2 / 1000).toFixed(1)}s`);
  eq(m2.units.errors, 0, 'no behavior errors in backEntry test');
}

// --- 5. Line 1 falls WITH Dornfeld demolition craters + road craters + player walls -> Line 2 ---------------
{
  const m = makeMatch({ humanPos: [560.5, 160.5] });
  m.policy.lines.setFront(1);
  // Player walls blocking Point 1 main road + craters west of Point 1.
  for (const z of [152, 156, 160, 164, 168]) {
    m.policy.structures.place('wall', { x: 814, y: Math.round(m.gY(814.5, z + 0.5)), z }, 0, null, { free: true, instant: true });
  }
  for (const [cx, cz] of [[785, 160], [770, 160], [755, 160]]) {
    m.units.api.explode(cx, m.gY(cx, cz) + 0.5, cz, { radius: 7, damage: 0, terrain: 3, style: 'shell' });
  }
  m.run(2000);
  const runners = [
    m.units.spawn('acolyte', 945, m.gY(945, 160), 160, { force: true }),
    m.units.spawn('warden', 915, m.gY(915, 58), 58, { force: true }),
    m.units.spawn('plowshare', 925, m.gY(925, 255), 255, { force: true }),
    m.units.spawn('sexton', 835, m.gY(835, 160), 160, { force: true }),
    m.units.spawn('abbot', 958, m.gY(958, 160), 160, { force: true }),
  ];
  m.policy.lines.forceLoss();
  const post2 = mapMeta.invasion.lines[1].post;
  const t = m.runUntil(() => runners.every(u => !u.alive || Math.hypot(u.x - post2.x, u.z - post2.z) <= 22), 170000);
  ok(t < 170000, `all surviving units traversed cratered/walled Point 1 to Line 2 in ${(t / 1000).toFixed(1)}s`);
  ok(runners.filter(u => u.alive).length >= 3, 'majority of column survived Dornfeld demolition and arrived at Line 2');
  eq(m.units.errors, 0, 'no behavior errors in cratered Point 1 test');
}

// --- 6. LARGE_RADIUS units climb legal 1:1 ascending slopes; sheer 2-block walls still block ----------------
{
  const m = makeMatch({ humanPos: [440.5, 160.5] });
  const baseY = Math.floor(m.gY(832.5, 160.5));
  for (let z = 154; z <= 166; z++) {
    for (let x = 815; x <= 835; x++) {
      const h = x >= 830 ? baseY : x <= 824 ? baseY + 6 : baseY + (830 - x);
      for (let y = baseY - 2; y < h; y++) m.world.setBlock(x, y, z, 1);
      for (let y = h; y < baseY + 14; y++) m.world.setBlock(x, y, z, 0);
    }
  }
  for (const type of ['acolyte', 'sexton', 'plowshare', 'abbot', 'organist', 'carillon']) {
    const u = m.units.spawn(type, 832.5, baseY, 160.5, { force: true });
    u.behavior = { update(b, api, dt) { api.moveToward(b, dt, 816.5, 160.5); } };
    m.run(10000);
    ok(u.x < 824 && u.y >= baseY + 5.5, `${type} (r=${u.def.radius}) climbed 1:1 ascending ramp (x=${u.x.toFixed(1)}, y=${u.y.toFixed(1)})`);
    m.units.kill(u, { silent: true });
  }
  // Sheer 2-block step at x=829 must still stop a stepUp=1 unit.
  for (let z = 154; z <= 166; z++) {
    for (let x = 824; x <= 829; x++) for (let y = baseY; y < baseY + 2; y++) m.world.setBlock(x, y, z, 1);
    for (let x = 830; x <= 834; x++) for (let y = baseY; y < baseY + 8; y++) m.world.setBlock(x, y, z, 0);
  }
  const blocked = m.units.spawn('plowshare', 832.5, baseY, 160.5, { force: true });
  blocked.behavior = { update(b, api, dt) { api.moveToward(b, dt, 816.5, 160.5); } };
  m.run(4000);
  ok(blocked.x >= 829.5, `sheer 2-block ledge still stops stepUp=1 plowshare (x=${blocked.x.toFixed(1)})`);
}

// --- 7. Wedged unit escapes 2m pit under overhead roof/canopy, but never scrambles through a solid wall -----
{
  const m = makeMatch({ humanPos: [440.5, 160.5] });
  const baseY = Math.floor(m.gY(823.5, 160.5));
  for (let x = 818; x <= 828; x++) for (let z = 156; z <= 165; z++) {
    for (let y = baseY - 3; y < baseY; y++) m.world.setBlock(x, y, z, 1);
    for (let y = baseY; y < baseY + 10; y++) m.world.setBlock(x, y, z, 0);
    m.world.setBlock(x, baseY + 3, z, 1); // 3m roof / conveyor / bridge deck overhead
  }
  for (let x = 822; x <= 824; x++) for (let z = 159; z <= 161; z++) {
    m.world.setBlock(x, baseY - 1, z, 0);
    m.world.setBlock(x, baseY - 2, z, 0);
  }
  m.units.nav.configure(m.policy.lines.region(m.world.dimensions), m.policy.lines.objective());
  m.run(6000);
  const trapped = m.units.spawn('acolyte', 823.5, baseY - 2, 160.5, { force: true });
  const t = m.runUntil(() => trapped.x < 819, 12000);
  ok(t < 12000 && trapped.y >= baseY - 0.5, `wedged acolyte scrambled out of 2m pit under 3m roof in ${(t / 1000).toFixed(1)}s`);
  m.units.kill(trapped, { silent: true });

  // Sealed tall solid stone enclosure must NOT allow scrambling through solid walls.
  for (let x = 821; x <= 825; x++) for (let z = 158; z <= 162; z++) {
    if (x === 821 || x === 825 || z === 158 || z === 162) {
      for (let y = baseY - 2; y <= baseY + 6; y++) m.world.setBlock(x, y, z, 1);
    }
  }
  const walled = m.units.spawn('acolyte', 823.5, baseY - 2, 160.5, { force: true });
  m.run(8000);
  ok(walled.x > 821 && walled.x < 825 && walled.z > 158 && walled.z < 162, `scramble never phases through tall solid walls (${walled.x.toFixed(1)},${walled.z.toFixed(1)})`);
  eq(m.units.errors, 0, 'no behavior errors in scramble test');
}

console.log(`invasion pathing recovery: ${checks} checks passed`);
process.exit(0);
