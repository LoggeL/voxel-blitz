// Invasion fabricators on a synthetic map: they go up behind the enemy entries, a shield
// dome (fed by pylons) and point defence protect them, only explosives and support calls
// wear them down, a destroyed one leaves a burning ruin, pays supply and shuts its side
// for two more waves, and comes back later.
//   node tools/invasion/outposts-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { OUTPOST_RULES, fabricatorCells } from '../../server/modes/conquest/invasion/outposts.js';
import { createStateApi } from '../../shared/world/state.js';
import { DEFENCE } from '../../server/modes/conquest/invasion/fabricator/defence.js';
import { BULWARK } from '../../server/modes/conquest/invasion/units/behaviors/bulwark.js';
import { DOME, SHIELD_STATE, insideDome } from '../../shared/invasion/fabricator.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { AIR, GRASS, MOLTEN, SCORCHED_EARTH, SOOT_BRICK } from '../../shared/world/blocks.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 260, SY = 48, SZ = 200, GROUND = 9; // feet level; top terrain voxel is GROUND - 1
const dims = { sx: SX, sy: SY, sz: SZ };
const pristine = new Uint8Array(SX * SY * SZ);
for (let y = 0; y < GROUND; y++) for (let z = 0; z < SZ; z++) for (let x = 0; x < SX; x++) pristine[(y * SZ + z) * SX + x] = GRASS;

const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const sideZ = { north: 30, center: 92, south: 154 };
const lines = [{
  n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(40, 100), radius: 12 },
  buildZone: { x0: 40, z0: 40, x1: 100, z1: 160 },
  spawns: Object.entries(sideZ).map(([side, z]) => ({ side, x: 210, z, w: 16, d: 16 })),
  lanes: [{ id: 'mid', points: [[256, 100], [40, 100]] }],
  deploy: [{ ...spot(12, 100), yaw: 0 }], airEntry: [{ x: 240, y: 30, z: 100 }], vehiclePads: [],
}];
const mapMeta = {
  id: 'longwatch', dimensions: dims,
  spawns: { conquest: { alpha: [{ ...spot(12, 100), yaw: 0 }], bravo: [{ ...spot(240, 100), yaw: 0 }] } },
  invasion: { lines, forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(40, 100), radius: 12, home: 'alpha', spawns: [{ ...spot(12, 100), yaw: 0 }] }] },
};

const world = createStateApi(pristine.slice(), new Int16Array(SX * SZ).fill(GROUND - 1), [spot(12, 100)], 'longwatch', mapMeta, dims, pristine);
const events = [];
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); } });
const policy = game.mode.policy, units = policy.units, op = policy.outposts, waves = policy.waves;
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
game.addClient('h1', 'h1');
const soldier = game.entities.get('h1');
const park = () => Object.assign(soldier, { x: 20.5, y: GROUND, z: 180.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
park();

// The test drives the wave state itself.
const step = waves.step.bind(waves);
waves.step = () => null;
Object.assign(waves, { started: true, phase: 'build', wave: 0, phaseEndsAt: Infinity });
const phase = (name, wave) => { Object.assign(waves, { phase: name, wave }); run(100); };

const standing = () => op.list().filter(r => r.alive);
const at = side => standing().find(r => r.side === side);
const voxels = r => fabricatorCells().filter(([dx, dy, dz, id]) => dy > 0 && world.getBlock(Math.floor(r.x) + dx, r.y + dy, Math.floor(r.z) + dz) === id).length;
const blast = (r, key, radius, extra = {}) => game.mode.onBlast([r.x - 4.6, r.y + 2, r.z], { key, radius, ownerId: 'h1', ...extra });

// --- placement ----------------------------------------------------------------
run(7000);
ok(policy.phase === 'live', 'the match is live');
eq(standing().map(r => r.side).sort(), ['center', 'north', 'south'], 'one fabricator per enemy entry');
for (const r of standing()) {
  const own = lines[0].spawns.find(s => s.side === r.side);
  ok(r.line === 1 && r.y === GROUND && r.x - 4 > own.x + own.w, `${r.side}: on the ground, behind its entry`);
  ok(Math.abs(r.z - (own.z + own.d / 2)) < 45, `${r.side}: toward its own entry`);
  ok(Math.hypot(r.x - lines[0].post.x, r.z - lines[0].post.z) >= OUTPOST_RULES.postClear, `${r.side}: far out from the flag`);
  ok(lines[0].spawns.every(s => r.x + 4 < s.x || r.x - 4 > s.x + s.w || r.z + 4 < s.z || r.z - 4 > s.z + s.d), `${r.side}: outside the spawn rectangles`);
  ok(Math.abs(r.z - 100.5) > 9, `${r.side}: off the lane`);
  eq(world.getBlock(Math.floor(r.x), r.y + 2, Math.floor(r.z)), MOLTEN, `${r.side}: its furnace is built`);
}
const rows = fx('outpost');
ok(rows.length >= 3 && rows.every(row => row.length === 8 && row[4] === 1), 'standing fabricators are announced at full hp');
let seen = fx('outpost').length;
run(4300);
ok(fx('outpost').length - seen >= 6, 'and repeated every 2 s');

// --- the defence goes up ----------------------------------------------------------
{
  const c = at('center'), def = op.defence(c.id);
  eq([def.pylons.length, def.guns.length], [2, 0], 'wave 1: two pylons and no point defence');
  eq(def.state, SHIELD_STATE.UP, 'the dome is up');
  ok(def.pylons.every(u => !insideDome(c, u.x, u.y + 2, u.z)), 'the pylons stand outside it');
  ok(def.pylons.every(u => u.x < c.x), 'on the side the defenders come from');
  eq(units.mobileCount, 0, 'none of it counts for a wave');
  ok(fx('op_shield').some(row => row[1] === c.id && row.length === 7 && row[2] === 1 && row[3] === 2 && row[4] === 2 && row[5] === SHIELD_STATE.UP), 'its state is announced');
  // Bullets end on it: a round from outside, seen by its shooter as blocked. From inside it hits.
  events.length = 0;
  const shield = op.shieldRay(soldier, [c.x - 40, c.y + 2, c.z], { x: 1, y: 0, z: 0 }, 300);
  ok(shield && Math.abs(shield.t - (40 - Math.sqrt(DOME.radius ** 2 - 1))) < 0.01, 'a round from outside meets the dome');
  op.shootShield(shield.gadget, 20, soldier);
  eq(op.shieldRay(soldier, [c.x - 8, c.y + 2, c.z], { x: 1, y: 0, z: 0 }, 300), null, 'one from inside does not');
  eq(op.shieldRay(def.pylons[0].body, [c.x - 40, c.y + 2, c.z], { x: 1, y: 0, z: 0 }, 300), null, 'and the Choir shoots through it');
  run(50);
  ok(events.some(e => e.kind === 'hit' && e.attacker === 'h1' && e.uf === 'block' && e.dmg === 0 && e.victim === def.pylons[0].id), 'the shooter reads BLOCKED');
  // A real rocket goes off on it, and the hull behind it is whole.
  Object.assign(soldier, { x: c.x - 24, y: GROUND, z: c.z + 0.5, vx: 0, vy: 0, vz: 0 });
  game.projectiles.launchRocket(soldier, game.contexts.projectiles, { x: 1, y: 0.02, z: 0 });
  events.length = 0;
  run(1500);
  const boom = events.find(e => e.kind === 'projectileExplode');
  ok(boom && Math.abs(Math.hypot(boom.x - c.x, boom.y - c.y - DOME.rise, boom.z - c.z) - DOME.radius) < 0.4, 'a rocket goes off on the dome');
  eq(at('center').hp, OUTPOST_RULES.hp, 'the hull is untouched');
  ok(op.defence(c.id).charge < def.capacity - 500, 'the dome paid for it');
  ok(op.rocketWasted([c.x - 40, c.y + 2, c.z], [c.x, c.y + 3, c.z]) && !op.rocketWasted([c.x - 40, c.y + 2, c.z], [c.x - 20, c.y, c.z]), 'bots can ask');
  // Two more and it is down for a while: now the hull takes it. It comes back weaker.
  const hit = () => game.mode.onBlast([c.x - DOME.radius - 0.2, c.y + 2, c.z], { key: 'rocket', radius: 5, ownerId: 'h1' });
  hit(); hit();
  eq(op.defence(c.id).state, SHIELD_STATE.BROKEN, 'a volley overloads it');
  blast(c, 'rocket', 5);
  ok(at('center').hp < OUTPOST_RULES.hp, 'and the hull is open');
  park();
  run(DEFENCE.brokenMs + 200);
  ok(op.defence(c.id).state === SHIELD_STATE.UP && op.defence(c.id).charge < 0.6 * def.capacity, 'after a while it is back with part of its charge');
  // The lance burns it away for longer, and spends itself on it.
  const hull = at('center').hp;
  policy.fx.push(['boom', c.x, GROUND, c.z, 12, 'lance']);
  run(100);
  ok(op.defence(c.id).state === SHIELD_STATE.BROKEN && op.defence(c.id).downUntil > game.now + DEFENCE.brokenMs && at('center').hp === hull, 'a lance opens the dome, not the hull');
  // Its pylons are the plan: one gone, less dome; all gone, none.
  units.kill(op.defence(c.id).pylons[0]);
  run(200);
  eq(op.defence(c.id).capacity, DEFENCE.chargePerPylon, 'a broken pylon halves what it can take');
  units.kill(op.defence(c.id).pylons[0]);
  run(200);
  eq(op.defence(c.id).state, SHIELD_STATE.OFF, 'without pylons there is no dome');
  eq(op.shieldRay(soldier, [c.x - 40, c.y + 2, c.z], { x: 1, y: 0, z: 0 }, 300), null, 'nothing stops a shot any more');
  op.damage(at('center').id, 0);
}
// Point defence, with nothing else in the way: a gun beside the north forge.
{
  const c = at('north');
  for (const u of op.defence(c.id).pylons) units.kill(u);
  const gun = units.spawn('bulwark', c.x - 9, GROUND, c.z + 9, { force: true, yaw: Math.PI / 2 });
  run(BULWARK.deployMs + 200);
  const fire = (n, gap = 0) => {
    Object.assign(soldier, { x: c.x - 48, y: GROUND, z: c.z, vx: 0, vy: 0, vz: 0, yaw: -Math.PI / 2 });
    for (let i = 0; i < n; i++) { game.projectiles.launchRocket(soldier, game.contexts.projectiles, { x: 1, y: 0.03 + i * 0.012, z: 0 }); if (gap) run(gap); }
    events.length = 0;
    run(2200);
    const ends = events.filter(e => e.kind === 'projectileExplode');
    return { shot: ends.filter(e => e.shotDown).length, through: ends.filter(e => !e.shotDown).length };
  };
  eq(fire(1), { shot: 1, through: 0 }, 'one rocket is shot out of the air');
  ok(fx('op_pd').some(row => row[1] === gun.n && row.length === 6), 'and the shot is announced');
  run(BULWARK.reloadMs);
  const volley = fire(4);
  ok(volley.through >= 2, `a volley of four gets through (${JSON.stringify(volley)})`);
  // The magazine: once it is empty the next one is free.
  gun.data.rounds = 1; gun.data.nextAt = 0;
  fire(1);
  eq(gun.state, UNIT_STATE.SPECIAL2, 'the empty gun reloads');
  gun.stateUntil = game.now + 4000;
  eq(fire(1).through, 1, 'and stops nothing meanwhile');
  run(4000);
  // A burst into it, and it has lost its track.
  gun.body.markHit('core', [gun.x, gun.y + 3.4, gun.z], 'small');
  gun.body.takeDamage(60, false, soldier, 'rifle');
  eq(gun.state, UNIT_STATE.STAGGER, 'a burst into the lens jams it');
  eq(fire(1).through, 1, 'a jammed gun stops nothing');
  units.kill(gun);
  park();
  // Repaired for the checks below.
  op.reset();
  run(6000);
}

// --- what hurts them ------------------------------------------------------------
let north = at('north');
for (const r of standing()) for (const u of op.defence(r.id).pylons) units.kill(u);
run(200);
blast(north, 'rifle', 0, { bullet: true });
blast(north, 'rocket', 5, { ownerId: 'choir:7' });
blast(north, 'molotov', 5);
game.mode.onBlast([north.x, north.y + 2, north.z + 40], { key: 'rocket', radius: 5, ownerId: 'h1' });
run(400);
eq(at('north').hp, OUTPOST_RULES.hp, 'bullets, fire, Choir fire and far blasts do nothing');
const whole = voxels(north);
seen = fx('outpost').length;
blast(north, 'rocket', 5);
run(400);
north = at('north');
ok(north.hp < OUTPOST_RULES.hp - 500 && north.hp > OUTPOST_RULES.hp - 800, `a rocket at the wall takes a bite (${north.hp})`);
ok(fx('outpost').slice(seen).some(row => row[1] === north.id && row[4] < 0.9), 'the new hp goes out at once');
// The engine's own explosion path reaches them.
let hp = north.hp;
units.api.explode(north.x - 5, north.y + 2, north.z, { radius: 5, damage: 10, owner: soldier, weapon: 'frag' });
run(400);
ok(at('north').hp < hp, 'a real explosion of a soldier damages it');
park();
op.damage(north.id, at('north').hp - 400);
run(1500);
ok(voxels(north) < whole * 0.75, `a battered fabricator has lost voxels (${voxels(north)} of ${whole})`);

// --- a support call finishes one; the wreck -------------------------------------
phase('assault', 1);
const center = at('center');
policy.economy.set(5000);
Object.assign(soldier, { x: center.x - 120, z: center.z });
ok(policy.invasionAction(soldier, { type: 'call', id: 'lance', x: Math.floor(center.x), y: GROUND, z: Math.floor(center.z), yaw: 0 }).ok, 'the lance is called');
park();
const supply = policy.economy.supply;
run(4500);
ok(!op.list().find(r => r.id === center.id).alive, 'the orbital lance destroys it');
ok(fx('outpost_down').some(row => row[1] === center.id && row.length === 6), 'its end is announced');
ok(policy.economy.supply >= supply + OUTPOST_RULES.reward, 'the team earns supply');
{
  const w = op.list().find(r => r.id === center.id);
  ok(fx('outpost_wreck').length === 0 || fx('outpost_wreck').every(row => row[1] !== center.id), 'its wreck waits for the main blast');
  ok(!op.defence(w.id), 'its defence goes with it');
}
ok(!op.sideOpen(1, 'center') && op.sideOpen(1, 'north') && op.sideOpen(1, 'south'), 'only its side is closed');
eq(op.closedSnapshot(1), [{ side: 'center', through: 1 + OUTPOST_RULES.closeWaves }], 'for the rest of the wave and two more');
ok(fx('closure').some(row => row[1] === 1 && row[2] === 'center' && row[3] === OUTPOST_RULES.closeWaves && row[4] === 3), 'the closure is announced');
run(4500);
{
  const cx = Math.floor(center.x), cz = Math.floor(center.z);
  let tall = 0, melt = 0, soot = 0, scorched = 0, high = 0;
  for (let dx = -6; dx <= 6; dx++) for (let dz = -6; dz <= 6; dz++) for (let y = GROUND - 3; y < GROUND + 12; y++) {
    const id = world.getBlock(cx + dx, y, cz + dz);
    if (id === SCORCHED_EARTH) scorched++;
    if (id === MOLTEN) melt++;
    if (y < GROUND || id === AIR) continue;
    if (id === SOOT_BRICK) soot++;
    tall = Math.max(tall, y - GROUND);
    if (y >= GROUND + 4) high++;
  }
  ok(tall >= 5 && tall <= 8 && high > 3 && high < 40, `a ruin with one corner still high (${tall} m, ${high} voxels above 4 m)`);
  ok(soot > 40 && melt > 8, `burnt, with melt glowing in it (${soot}, ${melt})`);
  ok(scorched > 30, `in scorched ground (${scorched})`);
  ok(fx('outpost_wreck').some(row => row[1] === center.id && row.length === 8), 'the wreck is announced');
  ok(fx('war').some(row => row[1] === `outpost:${center.id}` && row[3] === 3), 'and burns');
  events.length = 0;
  run(5200);
  ok(fx('outpost_wreck').some(row => row[1] === center.id), 'again and again, for whoever joins late');
}

// --- the director keeps off the closed side --------------------------------------
{
  const used = [], real = waves.spawnOne, line = policy.lines.frontLine().def;
  waves.spawnOne = (type, def, rect) => { used.push(rect?.side); return { n: 1 }; };
  waves.plan = { pushes: [{ sides: ['center', 'north'], units: [] }, { sides: ['center'], units: [] }], fresh: [] };
  for (const push of [0, 1]) for (let i = 0; i < 6; i++) {
    Object.assign(waves, { pushIndex: push, queue: ['acolyte'], pushLeft: 1, blockedSince: null });
    waves._releaseGroup(game.now);
  }
  waves.spawnOne = real;
  Object.assign(waves, { queue: [], pushLeft: 0 });
  eq(used.length, 12, 'groups still enter');
  ok(!used.includes('center'), 'nobody enters from the closed side');
  ok(used.includes('back') && used.includes('north'), 'its units come from the back centre, the open side stays in use');
}

// --- all sides can go --------------------------------------------------------------
op.damage(at('north').id, 1e6);
op.damage(at('south').id, 1e6);
run(400);
eq(standing().length, 0, 'all three are down');
eq(op.closedSides(1).sort(), ['center', 'north', 'south'], 'and every side of the line is shut');

// --- rebuild once the closure is over ---------------------------------------------
run(3000);
eq(standing().length, 0, 'nothing is rebuilt during the wave');
const wrecks = op.list();
phase('build', 1);
run(4000);
phase('assault', 2);
phase('build', 2);
run(4000);
eq(standing().length, 0, 'the shut sides stay empty through the second wave after');
phase('assault', 3);
phase('build', 3);
run(4000);
eq(standing().map(r => r.side).sort(), ['center', 'north', 'south'], 'and are rebuilt in the build phase after that');
ok(standing().every(r => !wrecks.some(w => w.id === r.id || Math.hypot(w.x - r.x, w.z - r.z) < 10)), 'on fresh ground beside the wrecks');
ok(['north', 'center', 'south'].every(s => op.sideOpen(1, s)), 'every side is open again');
eq(op.closedSnapshot(1), [], 'nothing is listed as closed');
// Wave 4 brings the third pylon and a gun; a broken one is back only after a whole wave without it.
{
  run(8000);
  const c = at('center'), def = () => op.defence(c.id);
  eq([def().pylons.length, def().guns.length], [3, 1], 'three pylons and a BULWARK from wave 4');
  units.kill(def().pylons[1]);
  phase('assault', 4); run(3000);
  phase('build', 4); run(6000);
  eq(def().pylons.length, 2, 'still missing in the next build phase');
  phase('assault', 5); run(1000);
  phase('build', 5); run(6000);
  eq(def().pylons.length, 3, 'replaced in the one after it');
  Object.assign(waves, { phase: 'build', wave: 3 });
  run(100);
}

// --- destroyed while building: shut for the coming wave and one more -------------
op.damage(at('south').id, 1e6);
ok(!op.sideOpen(1, 'south'), 'closed before the wave starts');
eq(op.closedSnapshot(1), [{ side: 'south', through: 3 + OUTPOST_RULES.closeWaves }], 'for the coming wave and the one after it');
phase('assault', 4);
ok(!op.sideOpen(1, 'south'), 'and through it');
phase('build', 4);
ok(!op.sideOpen(1, 'south'), 'and the next');
phase('build', 5);
ok(op.sideOpen(1, 'south'), 'open again after that');

op.reset();
eq(op.list(), [], 'reset clears the match');
waves.step = step;
console.log(`outposts-test: ${checks} checks passed`);
process.exit(0);
