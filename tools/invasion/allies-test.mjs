// Invasion allied bots on a synthetic map: defensive slots, target choice and
// its ray budget, launchers against armour, giving ground, ring and fallback.
//   node tools/invasion/allies-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { attachBots } from '../../server/bots.js';
import { pickBotThreat } from '../../server/bot-vehicle-combat.js';
import { ALLY_RULES, YAW_EAST, allyProfile, threatScore } from '../../server/modes/conquest/invasion/allies.js';
import { BOT_DIFFICULTIES, botDifficulty } from '../../shared/bot-difficulty.js';
import { INVASION_DEFAULT_BOTS } from '../../public/js/ui/menu-constants.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';

let checks = 0;
assert.equal(INVASION_DEFAULT_BOTS, ALLY_RULES.defaultAllies, 'a new lobby opens with four allies');
assert.equal(ALLY_RULES.defaultAllies, 4);
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
  buildZone: { x0: x - 10, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const lines = [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)];
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
const cells = new Uint8Array(SX * SY * SZ);
const index = (x, y, z) => (y * SZ + z) * SX + x;
for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
const world = {
  dimensions: { sx: SX, sy: SY, sz: SZ },
  getBlock(x, y, z) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 1;
    return y >= SY ? 0 : cells[index(x, y, z)];
  },
  setBlock(x, y, z, id) {
    if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
    cells[index(x, y, z)] = id;
    return true;
  },
  findSpawns: () => [spot(20, 20)],
};

const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast() {} });
const policy = game.mode.policy, units = policy.units, allies = policy.allies;
policy.debugEnabled = true;
const manager = attachBots(game, 6);
game.step(TICK_MS);
ok(manager.invasionAllies() === allies, 'bots.js finds the allies module');
const bots = () => [...game.entities.values()].filter(e => e.bot);
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); units.grid.clear(); };
// The clock moves without running the simulation: units and bots stay where the test put them.
const wait = ms => { const t = game.now + ms; while (game.now < t) { policy.phase = 'live'; game.now += TICK_MS; } };
const stand = (p, x, z) => Object.assign(p, { x, y: GROUND, z, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive' });
const spawn = (type, x, z, opts = {}) => units.spawn(type, x, GROUND, z, { force: true, ...opts });

// --- build phase: firing positions behind the front line's walls, facing east -----------
for (const z of [36, 50, 64, 78]) {
  ok(policy.structures.place('sandbags', { x: 312, y: GROUND, z }, 0, null, { free: true, instant: true }).ok, `sandbags at z ${z}`);
}
for (const p of bots()) stand(p, 270.5, 60.5);
wait(2500);
allies.replan();
{
  ok(allies.slots().length >= 6, 'positions are surveyed');
  const goals = bots().map(p => policy.botGoal(p));
  ok(goals.every(g => g.kind === 'defend' && g.stance === 'defend' && g.lookYaw === YAW_EAST), 'everyone defends, looking east');
  eq(new Set(goals.map(g => `${g.point.x},${g.point.z}`)).size, goals.length, 'no two soldiers share a position');
  const behind = goals.filter(g => g.point.x > 309 && g.point.x < 312);
  ok(behind.length >= 4, `most stand behind the sandbags (${behind.length})`);
  ok(behind.some(g => g.crouch), 'sandbags are crouch cover');
  const zs = goals.map(g => g.point.z);
  ok(Math.max(...zs) - Math.min(...zs) > 20, 'the squad spreads along the line');
  eq(policy.director.deployFor(bots()[0]).spawn, 'hq', 'bots respawn at the front line');
}

// --- a position is held against units behind the wall, given up once they are over it ----
{
  const p = bots().find(b => { const g = policy.botGoal(b); return g.crouch && g.point.x > 309 && g.point.x < 312; });
  const before = policy.botGoal(p).point;
  for (let i = 0; i < 4; i++) spawn('acolyte', before.x + 2.2 + i * 0.3, before.z + i * 0.2);
  wait(300);
  allies.replan();
  eq(policy.botGoal(p).point, before, 'units on the far side of the sandbags do not move the soldier');
  clear();
  for (let i = 0; i < 4; i++) spawn('acolyte', before.x - 2 - i * 0.3, before.z + i * 0.2);
  wait(300);
  allies.replan();
  const after = policy.botGoal(p).point;
  ok(Math.hypot(after.x - before.x, after.z - before.z) > 2.5, 'units on the soldier\'s side do');
  clear();
}

// --- holding: off the position or hurt on it, the soldier does not duel or run for cover ----
{
  const b = bots()[1], g = policy.botGoal(b);
  stand(b, g.point.x, g.point.z);
  ok(!policy.botGoal(b).fallback, 'healthy on the position: a normal hold');
  b.hp = 20;
  ok(policy.botGoal(b).fallback === true, 'hurt on the position: no cover run off the line');
  stand(b, g.point.x - 9, g.point.z);
  ok(policy.botGoal(b).fallback === true, 'off the position: walks back with the gun up');
}

// --- target choice -----------------------------------------------------------------------
const p = bots()[0];
const pick = (opts = {}) => {
  const br = { enemyId: null, difficulty: 'normal' };
  allies.pickThreat(p, br, opts);
  wait(400);
  return allies.pickThreat(p, br, opts);
};
{
  stand(p, 340.5, 20.5);
  spawn('acolyte', 362.5, 20.5);
  const bell = spawn('bellringer', 370.5, 22.5);
  eq(pick()?.target.id, bell.id, 'a bellringer outranks a nearer rifle unit');
  eq(pickBotThreat(game, p, { enemyId: bell.id, noticeProgress: 1, difficulty: 'normal' }, { infantryEffect: 1 })?.target.id, bell.id, 'the shared threat picker uses the same sweep');
  clear();
  wait(1000);
  const away = spawn('sexton', 358.5, 20.5, { yaw: YAW_EAST });
  let found = pick();
  ok(found?.target.id === away.id && found.sighting.weak === true, 'a heavy unit showing its back is shot in the weak point');
  clear();
  wait(1000);
  const toward = spawn('sexton', 358.5, 20.5, { yaw: -YAW_EAST });
  found = pick();
  ok(found?.target.id === toward.id && found.sighting.weak === false, 'the same unit from the front shows no weak point');

  // --- launchers against armour ----------------------------------------------------------
  const rifle = WEAPON_IDS.indexOf('rifle'), rocket = WEAPON_IDS.indexOf('rocket');
  const gunner = { weapon: rifle, mag: [], reserve: [], x: p.x, z: p.z, id: p.id };
  for (const s of [rifle, rocket]) { gunner.mag[s] = 1; gunner.reserve[s] = 4; }
  for (const other of bots()) if (other !== p) stand(other, 100.5, 100.5);
  eq(allies.weaponFor(gunner, [rifle, rocket], toward.body, { weak: false }, 40), rocket, 'armour without a weak point gets the launcher');
  eq(allies.weaponFor(gunner, [rifle, rocket], toward.body, { weak: true }, 40), null, 'an exposed weak point stays a job for the rifle');
  eq(allies.weaponFor(gunner, [rifle, rocket], toward.body, { weak: false }, 8), null, 'no launcher at splash range');
  gunner.weapon = rocket;
  const light = spawn('acolyte', 366.5, 20.5);
  eq(allies.weaponFor(gunner, [rifle, rocket], light.body, { weak: false }, 40), rifle, 'light units get the rifle back');
  clear();
}

// --- line of sight and its budget --------------------------------------------------------
{
  for (let z = 0; z < SZ; z++) for (let y = GROUND; y < GROUND + 14; y++) world.setBlock(352, y, z, 1);
  wait(1500);
  for (let i = 0; i < 120; i++) spawn('acolyte', 360.5 + (i % 10) * 2, 6.5 + Math.floor(i / 10) * 3);
  eq(pick(), null, 'units behind a hill are not targets');
  wait(1500);
  for (const b of bots()) stand(b, 340.5, 20.5);
  const t0 = performance.now();
  let peak = 0;
  for (let frame = 0; frame < 60; frame++) {
    wait(TICK_MS);
    for (const b of bots()) allies.pickThreat(b, { enemyId: null, difficulty: 'normal' });
    peak = Math.max(peak, allies.raysUsed());
  }
  ok(peak > 0 && peak <= ALLY_RULES.raysPerTick, `sight rays stay inside the budget (${peak})`);
  ok(performance.now() - t0 < 500, 'a second of sweeps over 120 hidden units is cheap');
  clear();
  for (let z = 0; z < SZ; z++) for (let y = GROUND; y < GROUND + 14; y++) world.setBlock(352, y, z, 0);
}

// --- giving ground, on a leash -----------------------------------------------------------
{
  allies.replan();
  const slot = policy.botGoal(p).point;
  stand(p, slot.x, slot.z);
  wait(500);
  eq(allies.kite(p, game.now), null, 'nothing near: no retreat');
  spawn('scythe', slot.x - 0.5, slot.z + 5);
  wait(500);
  ok(allies.kite(p, game.now), 'a blade unit over the wall makes the soldier give ground');
  clear();
  stand(p, slot.x - ALLY_RULES.leash - 3, slot.z);
  spawn('scythe', p.x + 5, p.z);
  wait(500);
  const out = allies.kite(p, game.now);
  ok(!out || Math.hypot(p.x + out.x - slot.x, p.z + out.z - slot.z) < Math.hypot(p.x - slot.x, p.z - slot.z),
    'past the leash it only steps back towards its position');
  clear();
  wait(500);
  spawn('bellringer', p.x + 6, p.z);
  wait(500);
  ok(allies.kite(p, game.now)?.x < -0.5, 'a bellringer is run from all the same');
  clear();
  stand(p, 340.5, 20.5);
  spawn('acolyte', 345.5, 20.5);
  wait(500);
  eq(allies.kite(p, game.now), null, 'a rifle unit does not');
  clear();
  ok(policy.structures.place('wall', { x: 343, y: GROUND, z: 20 }, 0, null, { free: true, instant: true }).ok, 'wall for the melee check');
  spawn('scythe', 346.5, 20.5);
  wait(500);
  eq(allies.kite(p, game.now), null, 'nor a blade unit on the far side of a wall');
  clear();
}

// --- priorities: the unit on the post, the unit showing a weak point ----------------------
{
  const post = policy.lines.frontLine().def.post, eyeAt = { x: post.x - 30, z: post.z };
  const on = spawn('acolyte', post.x + 4, post.z), off = spawn('acolyte', post.x + 45, post.z + 30);
  ok(threatScore(on, 34, eyeAt, { post }) > 2.5 * threatScore(on, 34, eyeAt), 'a unit on the post is worth three times as much');
  eq(threatScore(off, 34, eyeAt, { post }), threatScore(off, 34, eyeAt), 'a unit far from it is not');
  clear();
  wait(1000);
  for (const b of bots()) stand(b, 100.5, 100.5);
  stand(p, 340.5, 110.5);
  spawn('sexton', 366.5, 100.5, { yaw: -YAW_EAST });
  const back = spawn('sexton', 368.5, 116.5, { yaw: YAW_EAST });
  eq(pick()?.target.id, back.id, 'of two equal units the one showing its weak point is shot first');
  clear();
  wait(1000);
}

// --- the post is being taken, the line falls, the counterattack ---------------------------
{
  policy.waves.phase = 'assault';
  const line = policy.lines.frontLine();
  line.state = 'contested'; line.capture = 0.3;
  for (const b of bots()) stand(b, 310.5, 60.5);
  wait(500);
  allies.replan();
  eq(allies.task(), 'ring', 'a contested post calls the squad in');
  const goal = policy.botGoal(p);
  ok(goal.kind === 'capture' && Math.hypot(goal.point.x - line.def.post.x, goal.point.z - line.def.post.z) < 9, 'soldiers go into the ring');
  {
    const post = line.def.post, inRing = bots().find(b => policy.botGoal(b).kind === 'capture');
    stand(inRing, post.x - (post.radius - 1.5), post.z);
    wait(500);
    spawn('scythe', inRing.x + 4, inRing.z);
    wait(500);
    const step = allies.kite(inRing, game.now);
    ok(!step || Math.hypot(inRing.x + step.x - post.x, inRing.z + step.z - post.z) < post.radius - 1.5, 'nobody is kited off the command post');
    clear();
  }

  policy.lines.setFront(2);
  wait(500);
  allies.replan();
  eq(allies.task(), 'hold', 'after the line fell the squad holds the next one');
  const back = bots().map(b => policy.botGoal(b));
  ok(back.every(g => g.kind === 'defend' && g.point.x < 240 && g.fallback === true), 'all of them pull back to it at once, without stopping for duels');

  policy.waves.phase = 'build';
  wait(500);
  allies.replan();
  eq(allies.task(), 'retake', 'with nobody else around the squad retakes the lost post in the build phase');
  const retake = policy.botGoal(p);
  ok(Math.hypot(retake.point.x - 290.5, retake.point.z - 60.5) < 9, 'the goal is the lost ring');
  game.addClient('h1', 'h1');
  stand(game.entities.get('h1'), 170.5, 60.5);
  wait(500);
  allies.replan();
  eq(allies.task(), 'hold', 'a human who stays home keeps the squad home');
  stand(game.entities.get('h1'), 270.5, 60.5);
  wait(500);
  allies.replan();
  eq(allies.task(), 'retake', 'and leads it east when going');
}

// --- at a player's side: pushing out, and back east while the wave runs -------------------
{
  const h = game.entities.get('h1'), line = policy.lines.frontLine();
  policy.waves.phase = 'assault';
  line.state = 'held'; line.capture = 0;
  wait(500);
  allies.replan();
  eq(allies.task(), 'hold', 'right after the fall a player on the lost post is one who has not left yet');
  wait(ALLY_RULES.boundMaxMs);
  allies.replan();
  eq(allies.task(), 'retake', 'mid-wave the squad goes along with a player who walks onto a lost post');
  const settle = (x, z) => { stand(h, x, z); for (const b of bots()) stand(b, 185.5, 60.5); wait(500); allies.replan(); };
  settle(185.5, 60.5);
  eq(allies.task(), 'hold', 'a player on the front post keeps it a defence');
  ok(bots().every(b => allies.escorting(b.id) === null), 'and needs no escort');
  settle(222.5, 28.5);
  const beside = bots().filter(b => allies.escorting(b.id) === 'h1');
  eq(beside.length, 3, 'half the squad follows a player who pushes out');
  const goal = policy.botGoal(beside[0]);
  ok(goal.escort && goal.kind === 'defend' && Math.hypot(goal.point.x - h.x, goal.point.z - h.z) < 8, 'they make for the player\'s side');
  ok(goal.fallback === true, 'walking up with the gun up');
  settle(140.5, 95.5);
  eq(bots().filter(b => allies.escorting(b.id) === 'h1').length, 3, 'they stay with it wherever it goes');
  line.state = 'contested'; line.capture = 0.8;
  settle(140.5, 95.5);
  eq(allies.task(), 'ring', 'a post about to fall comes first');
  ok(bots().every(b => allies.escorting(b.id) === null), 'and takes the escort too');
  line.state = 'held'; line.capture = 0;
  h.state = 'dead';
  wait(500);
  allies.replan();
  ok(bots().every(b => allies.escorting(b.id) === null), 'nobody escorts a body');
}

// --- a fallen player is fetched ----------------------------------------------------------
{
  allies.replan();
  const roles = policy.roles, saved = { kitOf: roles.kitOf, downedBodies: roles.downedBodies };
  const medic = bots()[0];
  roles.kitOf = e => (e === medic ? 'medic' : 'assault');
  stand(medic, 200.5, 60.5);
  wait(500);
  allies.replan();
  const home = policy.botGoal(medic).point;
  stand(medic, home.x, home.z);
  let body = { id: bots()[1].id, x: home.x + 40, y: GROUND, z: home.z, until: game.now + 8000 };
  roles.downedBodies = () => [body];
  ok(policy.botGoal(medic).kind !== 'revive', 'the medic does not cross the field for a bot');
  body = { ...body, id: 'h1' };
  eq(policy.botGoal(medic).support?.targetId, 'h1', 'but does for a player');
  Object.assign(roles, saved);
}

// --- rockets come back, and go to armour -------------------------------------------------
{
  const b = bots()[0], slot = WEAPON_IDS.indexOf('rocket');
  stand(b, 200.5, 60.5);
  b.owned = [...(b.owned ?? []).filter(id => id !== 'rocket'), 'rocket'];
  b.reserve[slot] = 4;
  b.lives += 1;
  wait(300);
  allies.replan();
  b.reserve[slot] = 1;
  wait(ALLY_RULES.rocketEveryMs + 300);
  allies.replan();
  eq(b.reserve[slot], 2, 'a carrier gets a rocket back');
  b.reserve[slot] = 4;
  wait(ALLY_RULES.rocketEveryMs + 300);
  allies.replan();
  eq(b.reserve[slot], 4, 'never more than it deployed with');
  clear();
  const eye = { x: 300, z: 20 };
  const armour = spawn('sexton', 345.5, 20.5, { yaw: -YAW_EAST }), dog = spawn('hound', 318.5, 20.5);
  ok(threatScore(armour, 45, eye, { explosive: true }) > threatScore(dog, 18, eye, { explosive: true }), 'with a rocket loaded, armour comes before the nearer pack');
  ok(threatScore(armour, 45, eye) < threatScore(dog, 18, eye), 'with a rifle it does not');
  clear();
}

// --- the squad's gun handling ------------------------------------------------------------
for (const id of Object.keys(BOT_DIFFICULTIES)) {
  const ally = allyProfile(id), pvp = botDifficulty(id);
  ok(ally.aimError < pvp.aimError && ally.reactionMs < pvp.reactionMs && ally.burstPauseMs < pvp.burstPauseMs && ally.burstScale > 1, `${id}: allies are not handicapped like PvP bots`);
  eq([ally.sightRange, ally.flareChance], [pvp.sightRange, pvp.flareChance], `${id}: everything else is the lobby's difficulty`);
}

// --- other modes are untouched -----------------------------------------------------------
{
  const plain = new GameEngine({ mode: 'conquest', mapMeta, world, broadcast() {} });
  const other = attachBots(plain, 1);
  eq(other.invasionAllies(), null, 'plain Conquest bots have no allies branch');
  other.dispose();
}

manager.dispose();
console.log(`invasion allies-test: ${checks} checks OK`);
