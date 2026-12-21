// Invasion fabricators on a synthetic map: they go up behind the enemy entries,
// only explosives and support calls wear them down, a destroyed one leaves a
// crater, pays supply and shuts its side for two more waves, and comes back later.
//   node tools/invasion/outposts-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { OUTPOST_RULES, fabricatorCells } from '../../server/modes/conquest/invasion/outposts.js';
import { createStateApi } from '../../shared/world/state.js';
import { AIR, GRASS, MC_GLOWSTONE, MOLTEN, SCORCHED_EARTH } from '../../shared/world/blocks.js';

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
run(4000);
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

// --- what hurts them ------------------------------------------------------------
let north = at('north');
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
ok(fx('outpost_down').some(row => row[1] === center.id && row.length === 5), 'its end is announced');
ok(policy.economy.supply >= supply + OUTPOST_RULES.reward, 'the team earns supply');
ok(!op.sideOpen(1, 'center') && op.sideOpen(1, 'north') && op.sideOpen(1, 'south'), 'only its side is closed');
eq(op.closedSnapshot(1), [{ side: 'center', through: 1 + OUTPOST_RULES.closeWaves }], 'for the rest of the wave and two more');
ok(fx('closure').some(row => row[1] === 1 && row[2] === 'center' && row[3] === OUTPOST_RULES.closeWaves && row[4] === 3), 'the closure is announced');
run(4500);
{
  const cx = Math.floor(center.x), cz = Math.floor(center.z);
  let glow = 0, top = SY - 1, scorched = 0;
  for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
    for (let y = GROUND; y < GROUND + 12; y++) if (world.getBlock(cx + dx, y, cz + dz) === MC_GLOWSTONE) glow++;
    for (let y = GROUND - 4; y < GROUND; y++) if (world.getBlock(cx + dx, y, cz + dz) === SCORCHED_EARTH) scorched++;
  }
  while (top > 0 && world.getBlock(cx, top, cz) === AIR) top--;
  ok(glow === 0, 'nothing of the kiln is left standing');
  ok(top < GROUND + 2, `it ends low (top ${top})`);
  ok(scorched > 30, `in a scorched crater (${scorched})`);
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

// --- never all sides --------------------------------------------------------------
op.damage(at('north').id, 1e6);
op.damage(at('south').id, 1e6);
run(400);
eq(standing().length, 0, 'all three are down');
eq(['north', 'center', 'south'].filter(s => op.sideOpen(1, s)), ['south'], 'the last entry of a line stays open');

// --- rebuild once the closure is over ---------------------------------------------
run(3000);
eq(standing().length, 0, 'nothing is rebuilt during the wave');
const wrecks = op.list();
phase('build', 1);
run(4000);
eq(standing().map(r => r.side), ['south'], 'the next build phase puts up the one that kept its entry open');
phase('assault', 2);
phase('build', 2);
run(4000);
eq(standing().map(r => r.side), ['south'], 'the shut sides stay empty through the second wave after');
phase('assault', 3);
phase('build', 3);
run(4000);
eq(standing().map(r => r.side).sort(), ['center', 'north', 'south'], 'and are rebuilt in the build phase after that');
ok(standing().every(r => !wrecks.some(w => w.id === r.id || Math.hypot(w.x - r.x, w.z - r.z) < 10)), 'on fresh ground beside the wrecks');
ok(['north', 'center', 'south'].every(s => op.sideOpen(1, s)), 'every side is open again');
eq(op.closedSnapshot(1), [], 'nothing is listed as closed');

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
