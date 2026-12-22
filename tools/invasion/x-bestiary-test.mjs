// The extra `bestiary`: what TITHE, ROSARY and MIMIC do on level ground, the coins, the planted pieces, the snapshot and
// the client module.   node tools/invasion/x-bestiary-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { create as createClient } from '../../public/js/invasion/extras/bestiary/index.js';
import { placeMarker } from '../../public/js/invasion/extras/bestiary/thief.js';
import * as sounds from '../../public/js/invasion/audio/extras/bestiary.js';
import { createField, GROUND } from './units/_field.mjs';
import { ROSARY } from '../../server/modes/conquest/invasion/units/behaviors/rosary.js';
import { COIN_RULES, MARK_A, MARK_B, isPosed } from '../../shared/invasion/extras/bestiary.js';
import { LINK } from '../../shared/invasion/units/rosary.js';
import { POSED } from '../../shared/invasion/units/mimic.js';
import { INVASION_RULES, WAVE_PLANS } from '../../shared/invasion/rules.js';
import { UNIT_IDS, unitDef } from '../../shared/invasion/units/index.js';
import { UNIT_STATE as S } from '../../shared/invasion/wire.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const F = createField(), { policy, units, game, spawn, run, runUntil, soldier } = F;
const events = [], flush = policy._flushFx.bind(policy);
policy._flushFx = () => { events.push(...policy.fx); flush(); };
const seen = kind => [...events, ...policy.fx].filter(row => row[0] === kind);
const hit = (u, amount, zone, by) => {
  const lethal = u.body.markHit(zone, [u.x, u.y + 1, u.z], 'bullet').takeDamage(amount, false, by, 'rifle');
  if (lethal) game.killPlayer(u.body, by, 'rifle', false);
  return lethal;
};
const put = (kind, x, z, facing = 0) => {
  const out = policy.structures.place(kind, { x, y: GROUND, z }, facing, null, { free: true, instant: true });
  return out?.structure ?? out?.s ?? policy.structures.list().at(-1);
};
const clear = () => { F.clear(); for (const c of policy.pickups.list()) policy.pickups.steal(c.id); policy.extras.module('bestiary').coins.reset(); run(100); events.length = 0; };
const list = type => units.list().filter(u => u.type === type && u.alive);
const state = () => policy.extras.snapshot().x?.bestiary ?? {};

eq(UNIT_IDS.slice(27, 30), ['tithe', 'rosary', 'mimic'], 'appended in the agreed order');
F.assault();

// ---- TITHE ----------------------------------------------------------------------------------------------------------
const h = soldier('h1', 40, 20);
policy.economy.set(1000);
const crate = put('ammo', 300, 60);
let t = spawn('tithe', 345, 52);
let took = runUntil(() => seen('x_bestiary_rob').length > 0, 40000);
const loot = seen('x_bestiary_rob')[0]?.[2];
ok(loot > 40 && took < 30000, `it robs the ammo crate (${loot} supply after ${(took / 1000).toFixed(1)} s)`);
eq(policy.economy.supply, 1000 - loot, 'out of the purse of the team');
ok(crate.data.robbedUntil > policy.now, 'the crate stays empty for a while');
runUntil(() => t.data.phase === 'out', 30000);
run(200);
eq(state().t?.[0]?.[0], t.n, 'the thief is on everybody\'s map');
ok(t.data.mark & MARK_A, 'its belly shows');

const full = t.data.loot;
hit(t, 100, 'body', h);
ok(seen('x_bestiary_coin').length > 0 && t.data.loot < full, 'a hit knocks coins out');
ok(t.state === S.JUMP && seen('custom').some(row => row[3] === 'squeal'), 'it squeals and dodges');
const before = policy.economy.supply, coin = state().c[0];
Object.assign(h.at, { x: coin[1], z: coin[3] });
run(700);
ok(seen('x_bestiary_take').length > 0 && policy.economy.supply > before, 'a soldier picks them up by walking there');
Object.assign(h.at, { x: 40, z: 20 });

hit(t, 60, 'pipe', h);
const squeals = seen('custom').filter(row => row[3] === 'squeal').length;
run(1800);
hit(t, 20, 'body', h);
eq(seen('custom').filter(row => row[3] === 'squeal').length, squeals, 'without the pipe it does not dodge');
hit(t, 110, 'legs', h);
run(1500);
ok(Math.hypot(t.vx, t.vz) < 4.6, 'without its legs it is slow');
const left = Math.round(t.data.loot);
hit(t, 999, 'body', h);
ok(!t.alive && seen('x_bestiary_burst')[0]?.[4] === left + Math.min(COIN_RULES.interestMax, Math.round(left * COIN_RULES.interest)), 'killed it gives back everything and interest');
run(3000);
clear();

put('ammo', 300, 60);
t = spawn('tithe', 330, 56);
took = runUntil(() => !t.alive, 90000);
ok(seen('x_bestiary_away')[0]?.[2] > 0, `left alone it gets away with it (${(took / 1000).toFixed(1)} s)`);
eq(state().t, undefined, 'and is off the map');
clear();
const core = policy.pickups;
const donor = spawn('sexton', 320, 60);
units.kill(donor);
run(2500);
if (core.list().length) {
  t = spawn('tithe', 335, 60);
  runUntil(() => seen('x_bestiary_rob').length > 0, 15000);
  ok(seen('x_bestiary_rob').length > 0 && core.list().length === 0, 'it takes lying cores too');
}
clear();

// ---- ROSARY ---------------------------------------------------------------------------------------------------------
let lead = spawn('rosary', 380, 60);
const beads = () => list('rosary');
eq(beads().length, ROSARY.beads, 'one spawn, a chain of beads');
eq(beads().filter(b => b.def === LINK).length, ROSARY.beads - 1, 'towed beads never hold a wave open');
run(3000);
const gaps = lead.data.chain.beads.slice(1).map((b, i) => Math.hypot(b.x - lead.data.chain.beads[i].x, b.z - lead.data.chain.beads[i].z));
ok(gaps.every(g => g > 1.1 && g < 1.8), `one cable apart (${gaps.map(g => g.toFixed(2)).join(' ')})`);
eq(state().r?.[0]?.length, ROSARY.beads, 'the client knows the order');
Object.assign(h.at, { x: lead.x - 12, z: lead.z });
runUntil(() => h.taken > 0, 9000);
ok(h.taken > 0 && seen('x_bestiary_bowl').length > 0, `it bowls a soldier over (${Math.round(h.taken)} damage)`);
Object.assign(h.at, { x: 40, z: 20 });
units.kill(lead, { silent: true });
run(300);
ok(beads().length === ROSARY.beads - 1 && beads().filter(b => b.def !== LINK).length === 1 && !seen('x_bestiary_snap').length, 'a bead that is cleared away breaks nothing');
clear();

const gun = put('mgturret', 330, 60);
gun.data.ammo = 0;
lead = spawn('rosary', 345, 60);
runUntil(() => seen('x_bestiary_coil').length > 0, 15000);
ok(seen('x_bestiary_coil').length > 0, 'it coils up around a tower');
const hp = gun.hp;
run(2000);
ok(gun.hp < hp, `and squeezes it (${Math.round(hp - gun.hp)} in 2 s)`);

const victims = [spawn('sexton', 322, 60), spawn('acolyte', 334, 66), spawn('acolyte', 326, 54)];
hit(lead.data.chain.beads[2], 130, 'link', h);
eq(seen('x_bestiary_snap')[0]?.slice(4), [3, 3], 'a shot coupling parts it in two');
ok(beads().every(b => b.state === S.SPECIAL2), 'both halves run wild');
run(200);
ok(beads().every(b => b.data.mark & MARK_B), 'and glow');
runUntil(() => beads().some(b => b.state === S.STAGGER), 9000);
ok(beads().some(b => b.state === S.STAGGER), 'three beads come to rest, dazed');
ok(victims.some(v => !v.alive || v.hp < v.maxHp), 'their own are bowled over as well');
const half = beads()[0].data.chain;
hit(half.beads[1], 999, 'ball', h);
runUntil(() => half.beads.every(b => !b.alive), 9000);
ok(half.beads.every(b => !b.alive), 'single beads blow up');
clear();

// ---- MIMIC ----------------------------------------------------------------------------------------------------------
put('ammo', 300, 60);
let m = spawn('mimic', 320, 62);
runUntil(() => m.data.mode === 'posed', 30000);
ok(m.hidden && m.def === POSED && isPosed('mimic', m.data.mark), 'near the line and unseen it becomes a crate');
policy.waves.phase = 'build';
run(3000);
eq(m.data.mode, 'posed', 'it waits');
Object.assign(h.at, { x: m.x + 1.6, z: m.z });
const took0 = h.taken;
runUntil(() => h.taken > took0, 3000);
ok(h.taken > took0 && !m.hidden, `it bites who walks past (${Math.round(h.taken - took0)})`);
Object.assign(h.at, { x: 40, z: 20 });
clear();
m = spawn('mimic', 320, 62, { data: { posed: true, bags: true } });
run(300);
ok(m.data.mark & MARK_B, 'or a stretch of sandbags');
hit(m, 20, 'slit', h);
ok(m.state === S.STAGGER && m.maxHp - m.hp > 40 && seen('x_bestiary_caught').length >= 0, 'caught posing it lies there stunned');
run(100);
eq(seen('x_bestiary_caught')[0]?.[2], 'h1', 'and the one who saw it gets the credit');
hit(m, 130, 'legsL', h); hit(m, 130, 'legsR', h);
run(2500);
const spot = [m.x, m.z];
Object.assign(h.at, { x: m.x + 9, z: m.z });
run(2000);
ok(Math.hypot(m.x - spot[0], m.z - spot[1]) < 0.3, 'without legs it stays where it is');
Object.assign(h.at, { x: 40, z: 20 });
clear();

const extra = policy.extras.module('bestiary');
put('ammo', 300, 60); put('sandbags', 306, 66);
policy.waves.phase = 'build';
for (let i = 0; i < 12 && !list('mimic').length; i++) { extra.onWave(6, 'build'); run(9000); }
ok(list('mimic').length === 1 && seen('x_bestiary_planted').length === 1, 'one is planted between two waves, and the radio knows');
eq(units.mobileCount, 0, 'a planted one does not hold up anything');
clear();

// ---- the frame --------------------------------------------------------------------------------------------------------
eq(units.errors ?? 0, 0, 'no behaviour threw');
eq(policy.extras.lastError, null, 'no hook threw');
policy.extras.call('reset');
eq(state(), {}, 'nothing survives a reset');

for (const [id, from] of [['tithe', 3], ['mimic', 4], ['rosary', 5]]) {
  const waves = WAVE_PLANS.map((plan, i) => (JSON.stringify(plan).includes(`"${id}"`) ? i + 1 : 0)).filter(Boolean);
  eq(waves[0], from, `${id} comes from wave ${from} on`);
  eq(unitDef(id).unlockWave, from, `${id} unlocks there`);
  ok(waves.length <= INVASION_RULES.waves / 2 + 2, `${id} is used sparingly (${waves.join(' ')})`);
}

// ---- cost: 120 units, a chain, a thief and coins ---------------------------------------------------------------------
F.assault();
for (let i = 0; i < 110; i++) spawn('acolyte', 340 + (i % 20) * 2, 30 + Math.floor(i / 20) * 9);
spawn('rosary', 380, 95); spawn('tithe', 385, 24); spawn('mimic', 370, 30);
for (let i = 0; i < 30; i++) extra.coins.drop(200 + i, GROUND, 20, 10);
run(1500);
let ms = 0;
const tick = extra.tick, snapshot = extra.snapshot, timed = fn => (...a) => { const at = performance.now(), out = fn.apply(extra, a); ms += performance.now() - at; return out; };
extra.tick = timed(tick); extra.snapshot = timed(snapshot);
for (const u of units.list()) if (['tithe', 'rosary', 'mimic'].includes(u.type)) u.behavior = { ...u.behavior, update: timed(u.behavior.update) };
// One-second windows, each with every periodic job in it. Wall clock on a busy machine also counts the time other
// processes had the core, so the quietest window is judged; the mean is printed beside it.
const windows = [];
for (let i = 0; i < 10; i++) { const at = ms; run(1000); windows.push((ms - at) / 60); }
extra.tick = tick; extra.snapshot = snapshot;
const perTick = Math.min(...windows), mean = windows.reduce((a, b) => a + b, 0) / windows.length;
ok(perTick < 0.1, `the extra costs ${perTick.toFixed(4)} ms a tick with ${units.list().length} units, behaviours included`);
eq(policy.extras.lastError, null, 'still nothing threw');

// ---- the client ------------------------------------------------------------------------------------------------------
{
  const heard = [], told = [], labels = [], units_ = new Map(), root = new THREE.Group(), camera = new THREE.PerspectiveCamera(75, 390 / 844, 0.1, 500);
  const unit = (n, id, x, flags) => units_.set(n, { n, def: unitDef(id), present: true, hp: 1, x, y: 2, z: -20, yaw: Math.PI / 2, speed: 3, flags, state: S.MOVE, visible: true });
  unit(1, 'tithe', 0, MARK_A); unit(2, 'rosary', 0, MARK_A); unit(3, 'rosary', 1.6, 0); unit(4, 'mimic', 3, MARK_A); units_.get(4).z = -6;
  const ctx = { THREE, root, camera, selfId: 'h1', players: [{ id: 'h2', x: 0, y: 2, z: 0 }], units: { units: units_, get: n => units_.get(n) }, fx: new Proxy({}, { get: () => () => {} }),
    sound: name => { assert.equal(typeof sounds[name], 'function', `${name} has a recipe`); heard.push(name); }, announce: item => told.push(item.title), hud: { powerup: e => labels.push(e.label) }, state: null };
  const client = createClient(ctx), frame = { camera }, step = n => { while (n-- > 0) client.update(1 / 60, frame); };
  step(5);
  eq(root.children.length, 0, 'nothing is drawn while there is nothing');
  const x = { t: [[1, 120]], r: [[2, 3]], c: [[7, 1, 2, -3, 10]] };
  ctx.state = { phase: 'assault', x: { bestiary: x } };
  client.onState(ctx.state);
  for (const row of [['x_bestiary_rob', 1, 120, 0, 2, 0, 0], ['x_bestiary_coin', 8, 0, 3, 0, 2, 2, 1, 25], ['x_bestiary_bowl', 0, 2, 0], ['x_bestiary_knock', 0, 2, 0],
    ['x_bestiary_coil', 0, 2, 0], ['x_bestiary_snap', 0, 2, 0, 3, 3], ['x_bestiary_unfold', 4, 0, 2, 0], ['x_bestiary_caught', 4, 'h1', 0, 2, 0], ['x_bestiary_burst', 0, 2, 0, 150], ['x_bestiary_away', 1, 60, 0, 2, 0]]) client.onEvent(row);
  step(50);
  eq([client.coins.size, client.cables.draws, client.thieves.draws], [2, 1, 1], 'coins, cable and light are there');
  client.onEvent(['x_bestiary_take', 8, 'h1', 25]); client.onEvent(['x_bestiary_take', 7, 'h1', 10]);
  step(60);
  ok(client.coins.size === 0 && labels.includes('+35 SUPPLY RECOVERED'), 'the taker reads the sum');
  ok(told.length === 3 && heard.includes('bestiaryBreath') && heard.includes('bestiaryRattle'), 'banners and small noises');
  for (const [w, h] of [[390, 844], [844, 390], [1440, 900]]) {
    camera.aspect = w / h; camera.updateProjectionMatrix();
    for (const v of [[0, 0, -30], [90, 4, -30], [0, 0, 30], [-3, 60, -10], [-40, 0, 12]]) {
      const at = placeMarker(new THREE.Vector3(...v), camera.projectionMatrix, w, h);
      ok(at.x >= 30 && at.x <= w - 30 && at.y >= 80 && at.y <= h - 90 && (at.off || v[0] === 0), `the marker stays readable at ${w}x${h} (${v})`);
    }
  }
  client.dispose();
  eq(root.children.length, 0, 'and cleans up');
  // Every recipe only asks the kit for sane values.
  const node = { frequency: {} };
  const sane = o => { for (const [key, v] of Object.entries(o)) if (!['type', 'dest'].includes(key)) assert.ok(Number.isFinite(v) && v >= 0, `${key} ${v}`); assert.ok((o.peak ?? 0.3) <= 0.7); return node; };
  const kit = { rnd: (a, b) => (a + b) / 2, tone: sane, noise: sane, filter: () => node, lfo: (param, o) => { assert.ok(param === node.frequency); sane(o); } };
  for (const recipe of Object.values(sounds)) recipe()(kit);
  ok(Object.keys(sounds).every(name => name.startsWith('bestiary')), `${Object.keys(sounds).length} sounds`);
}

console.log(`bestiary: ${checks} checks passed (${perTick.toFixed(3)} ms per tick, mean ${mean.toFixed(3)})`);
process.exit(0);
