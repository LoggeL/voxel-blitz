#!/usr/bin/env node
// Smart connecting/merging walls, wall corners ("Eckpunkte"), wall chaining, and
// wall-mounted defensive turrets (validation, elevated LOS, support-loss collapse,
// upkeep rebuild, and client ghost/FX geometry).
//   node tools/invasion/walls-turrets-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import {
  BUILD_CATALOG, buildShape, checkPlacement, computeWallJoints, evaluateWallMount,
  isWallKind, isWallMountSupport, isWallMountable, snapBuildCell, snapTurretToWall, snapWallPlacement,
} from '../../shared/invasion/build.js';
import { parseInvasionAction } from '../../shared/invasion/actions.js';
import {
  anchorFromAim, buttressAt, cellMap, dependentMountsOf, extendDrag, planDrag, planRow, planWallChain,
  refundOf, snapAnchor, solidForKind, startDrag, wallSupportAt,
} from '../../public/js/invasion/build/placement.js';
import { createGhost } from '../../public/js/invasion/build/ghost.js';
import { create as createStructuresFx } from '../../public/js/invasion/fx/structures.js';
import { create as createDefencesFx, wallMountParts } from '../../public/js/invasion/fx/defences.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const SX = 420, SY = 40, SZ = 120, GROUND = 8;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const line = {
  n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(290, 60), radius: 12 },
  buildZone: { x0: 290, z0: 10, x1: 380, z1: 110 }, spawns: [{ side: 'center', x: 390, z: 52, w: 16, d: 14 }],
  deploy: ring(265, 60), airEntry: [{ x: 400, y: 26, z: 60 }], vehiclePads: [],
};
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
  spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [line], forge: null },
  conquest: {
    version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(290, 60), radius: 12, home: 'alpha', spawns: ring(265, 60) }],
  },
};
function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ);
  const index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 3;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock(x, y, z) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0) return 3;
      return y >= SY ? 0 : cells[index(x, y, z)];
    },
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

const events = [];
const world = makeWorld();
const game = new GameEngine({
  mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
  broadcast: snap => { events.push(...snap.events); },
});
const policy = game.mode.policy, units = policy.units, S = policy.structures;
policy.waves.step = () => null;
policy.lines.step = () => {};
const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
const runUntil = (test, ms) => { let t = 0; while (t < ms && !test()) { game.step(TICK_MS); t += TICK_MS; } return t; };
const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
const solid = (x, y, z) => world.getBlock(x, y, z) !== 0;
const clear = () => {
  for (const u of units.list()) units.kill(u, { silent: true });
  for (const s of S.list()) S.remove(s.id);
  for (let x = 290; x <= 385; x++) for (let z = 10; z <= 110; z++) for (let y = GROUND; y < GROUND + 12; y++) world.setBlock(x, y, z, 0);
  S.upkeep.reset();
  events.length = 0;
};
const put = (kind, x, z, { y = GROUND, facing = 0, by = null, free = true, instant = true } = {}) => {
  const placed = S.place(kind, { x, y, z }, facing, by, { free, instant });
  ok(placed.ok, `${kind} at (${x},${y},${z}) f=${facing}: ${placed.reason}`);
  return placed.structure;
};
const makeEnv = (rows) => {
  const cells = cellMap(rows);
  return {
    cells,
    env: {
      block: (x, y, z) => world.getBlock(x, y, z),
      solid,
      zones: [line.buildZone],
      occupied: (x, y, z) => cells.owned.has(`${x},${y},${z}`),
      wallSupport: wallSupportAt(cells, solid),
      buttress: buttressAt(cells),
      entries: line.spawns,
    },
  };
};

run(100);
policy.economy.set(50000);

// --- 1. Smart wall snapping: straight, symmetric vertex, L-corners, T-junctions ---
{
  ok(isWallKind('wall') && isWallKind('steelwall') && isWallKind('sandbags') && isWallKind('gate'), 'wall kinds classified');
  ok(isWallMountSupport('wall') && isWallMountSupport('steelwall') && !isWallMountSupport('sandbags') && !isWallMountSupport('gate'), 'load-bearing walls classified');
  ok(['mgturret', 'atturret', 'tesla', 'flame', 'mortar', 'railgun'].every(isWallMountable) && !isWallMountable('wall') && !isWallMountable('ammo'), 'mountable turrets classified');

  const rows = [['s1', 'wall', 1, 330, GROUND, 40, 0, 2400, 2400, 0, 0]];
  // Wall s1 occupies x=330, z=38..41. Right vertex is (330, 42), left vertex is (330, 37).
  const straight = snapWallPlacement('wall', { x: 330, y: GROUND, z: 42 }, 0, rows);
  eq([straight.x, straight.z, straight.facing, straight.snapped], [330, 44, 0, 'straight'], 'aiming directly past end snaps straight symmetrically');

  // Reversed facing auto-aligns to match existing run.
  const aligned = snapWallPlacement('wall', { x: 330, y: GROUND, z: 45 }, 2, rows);
  eq([aligned.x, aligned.z, aligned.facing, aligned.snapped], [330, 44, 0, 'straight'], 'opposite facing aligns slits & buttresses along the run');

  // Pulling 1 block west off right vertex (330, 42) auto-turns an outward L-corner!
  const cornerW = snapWallPlacement('wall', { x: 329, y: GROUND, z: 42 }, 0, rows);
  eq([cornerW.x, cornerW.z, cornerW.facing, cornerW.snapped, cornerW.vertex], [328, 42, 1, 'corner', [330, 42]], 'pulling west off +Z end snaps flush L-corner facing outward (+Z)');

  // Pulling 1 block east off right vertex (330, 42) auto-turns east L-corner!
  const cornerE = snapWallPlacement('wall', { x: 331, y: GROUND, z: 42 }, 0, rows);
  eq([cornerE.x, cornerE.z, cornerE.facing, cornerE.snapped, cornerE.vertex], [331, 42, 1, 'corner', [330, 42]], 'pulling east off +Z end snaps flush L-corner going east');

  // Verify ZERO overlap & exact face-to-face adjacency at corner vertex (330, 42).
  const w1Cols = buildShape('wall', { x: 330, y: GROUND, z: 40 }, 0).filter(c => c.b === 0 && c.level === 0).map(c => `${c.x},${c.z}`);
  const w2Cols = buildShape('wall', { x: cornerW.x, y: GROUND, z: cornerW.z }, cornerW.facing).filter(c => c.b === 0 && c.level === 0).map(c => `${c.x},${c.z}`);
  ok(!w1Cols.some(k => w2Cols.includes(k)), 'L-corner walls have zero overlapping columns');
  ok(w2Cols.includes('330,42') && w1Cols.includes('330,41'), 'L-corner meets flush face-to-face at corner vertex (330,42)');

  // Manual locked perpendicular facing snaps via snapBuildCell too.
  eq(snapBuildCell('wall', { x: 328, y: GROUND, z: 43 }, 1, rows), { x: 328, y: GROUND, z: 42 }, 'snapBuildCell snaps perpendicular facing onto corner');

  // Occupied neighbor slots are skipped, cleanly exposing a T-junction at the seam!
  const twoWalls = [
    ['s1', 'wall', 1, 330, GROUND, 40, 0, 2400, 2400, 0, 0],
    ['s2', 'wall', 1, 330, GROUND, 44, 0, 2400, 2400, 0, 0],
  ];
  const tee = snapWallPlacement('wall', { x: 328, y: GROUND, z: 42 }, 0, twoWalls);
  eq([tee.snapped, tee.z, tee.vertex], ['tee', 42, [330, 42]], 'snapping beside merged wall seam offers clean T-junction instead of overlapping');
  const teeCols = buildShape('wall', { x: tee.x, y: GROUND, z: tee.z }, tee.facing).filter(c => c.b === 0 && c.level === 0).map(c => `${c.x},${c.z}`);
  ok(!teeCols.includes('330,42') && teeCols.includes('329,42'), 'T-junction sits flush at x=329 beside (330,42)');
}

// --- 2. Wall topology (computeWallJoints) & server buttress trimming on T-junction ---
{
  const wA = put('wall', 330, 40, { facing: 0 }); // x=330, z=38..41, buttress at (329, 38)
  const wStraight = put('wall', 330, 36, { facing: 0 }); // x=330, z=34..37 (straight seam)
  const wCorner = put('wall', 328, 42, { facing: 1 }); // z=42, x=327..330 (L-corner at 330,42)
  ok(S.atCell(329, GROUND, 38) === wA, 'wall A starts with its rear buttress at (329,38)');

  // Now place a perpendicular T-wall directly into (329, 38) where wall A's buttress sits!
  const wTee = put('wall', 327, 38, { facing: 1 }); // z=38, x=326..329
  ok(S.atCell(329, GROUND, 38) === wTee, 'joining T-wall cleanly claims wall A buttress column');
  run(1200);
  eq(wA.hp, wA.maxHp, 'wall A takes zero damage/audit penalty when its buttress yields');

  // Add an east leg at (331..334, 38) to form a 4-way cross at (330, 38)!
  const wEast = put('wall', 333, 38, { facing: 3 }); // z=38, x=331..334
  const joints = computeWallJoints(S.snapshot());
  const cornerCol = joints.columns.get('330,42');
  const crossCol = joints.columns.get('330,38');
  const seamCol = joints.columns.get('330,37');
  const endCol = joints.columns.get('327,42');
  eq([cornerCol.corner, cornerCol.degree, cornerCol.junction], [true, 2, 'corner'], 'L-corner detected at (330,42)');
  eq([crossCol.corner, crossCol.degree, crossCol.junction], [true, 4, 'cross'], '4-way intersection detected at (330,38)');
  eq([seamCol.corner, seamCol.degree, seamCol.junction], [false, 2, 'straight'], 'merged straight seam detected at (330,37)');
  eq([endCol.corner, endCol.degree, endCol.junction], [false, 1, 'end'], 'free endpoint detected at (327,42)');
  ok(wStraight && wCorner && wEast, 'all merged walls stand cleanly');
  clear();
}

// --- 3. Wall chaining (planWallChain & L-corner planDrag) ---
{
  const { env } = makeEnv([]);
  const rest = { supply: 9999, env, player: { x: 325, y: GROUND, z: 50 } };
  const chain = planWallChain({ x: 330, y: GROUND, z: 40 }, { x: 322, y: GROUND, z: 48 }, { kind: 'wall', facing: 0, ...rest });
  ok(chain.ok >= 4, `L-wall chain planned ${chain.ok} segments`);
  eq(chain.corner, [330, 50], 'L-wall chain computes exact flush corner vertex');
  ok(chain.segs.some(s => s.facing === 0) && chain.segs.some(s => s.facing === 1), 'L-wall chain transitions cleanly from facing 0 to facing 1');
  // Place the whole L-wall chain on the server and verify every segment succeeds!
  for (const seg of chain.segs) {
    const res = S.place(chain.kind, seg.cell, seg.facing, null, { free: true, instant: true });
    ok(res.ok, `chained segment placed at (${seg.cell.x},${seg.cell.z}) f=${seg.facing}: ${res.reason}`);
  }
  const j = computeWallJoints(S.snapshot());
  eq(j.corners.length, 1, 'chained L-wall creates exactly one clean corner vertex');
  eq([j.corners[0].x, j.corners[0].z], chain.corner, 'server corner matches client preview vertex');

  // Dragging with allowCorner: true pivots onto the new leg cleanly.
  clear();
  const { env: env2 } = makeEnv([]);
  const rest2 = { supply: 9999, env: env2, player: { x: 325, y: GROUND, z: 50 } };
  const first = planRow({ kind: 'wall', anchor: { x: 330, y: GROUND, z: 40 }, facing: 0, count: 1, ...rest2 });
  const drag = startDrag(first, { x: 330, y: GROUND, z: 40 });
  const bend = planDrag(drag, { x: 322, y: GROUND, z: 46 }, { ...rest2, allowCorner: true });
  ok(bend.ok >= 2 && bend.turnFacing === 1, `corner drag turns onto facing 1 (${bend.ok} segs)`);
  extendDrag(drag, bend);
  eq(drag.facing, 1, 'extendDrag pivots drag axis onto the turned leg');

  // Regression (#3): multi-segment drag (low.k=0 z=40 .. high.k=2 z=48) turning off-axis never reverses into [low..high].
  clear();
  put('wall', 330, 40, { facing: 0 });
  put('wall', 330, 44, { facing: 0 });
  put('wall', 330, 48, { facing: 0 });
  const { env: env3 } = makeEnv(S.snapshot());
  const rest3 = { supply: 9999, env: env3, player: { x: 325, y: GROUND, z: 48 } };
  const multiDrag = {
    kind: 'wall', facing: 0,
    origin: { x: 330, y: GROUND, z: 40 },
    low: { k: 0, cell: { x: 330, y: GROUND, z: 40 } },
    high: { k: 2, cell: { x: 330, y: GROUND, z: 48 } },
  };
  const nearHighBend = planDrag(multiDrag, { x: 322, y: GROUND, z: 47 }, { ...rest3, allowCorner: true });
  eq(nearHighBend.corner, [330, 50], 'multi-segment drag off z=47 pivots outward past high end [330,50]');
  ok(nearHighBend.ok === nearHighBend.segs.length && nearHighBend.ok >= 2, 'all segments of outward corner turn are valid and connected');
  const midRowBend = planDrag(multiDrag, { x: 322, y: GROUND, z: 44 }, { ...rest3, allowCorner: true });
  eq(midRowBend.corner, [330, 50], 'mid-row off-axis drag pivots past outer end without colliding with existing segments');
  ok(midRowBend.ok === midRowBend.segs.length && midRowBend.ok >= 2, 'all mid-row turn segments are valid');
  const nearLowBend = planDrag(multiDrag, { x: 322, y: GROUND, z: 39 }, { ...rest3, allowCorner: true });
  eq(nearLowBend.corner, [330, 37], 'near-low off-axis drag pivots outward past low end [330,37]');
  ok(nearLowBend.ok === nearLowBend.segs.length && nearLowBend.ok >= 2, 'all low-end turn segments are valid');
  for (const seg of nearHighBend.segs) {
    ok(S.place(nearHighBend.kind, seg.cell, seg.facing, null, { free: true, instant: true }).ok, `outward corner seg at (${seg.cell.x},${seg.cell.z}) places cleanly`);
  }
  clear();
}

// --- 4. Turrets on walls: all 6 defensive turrets, wall & steelwall & corners, refusals ---
{
  const w1 = put('wall', 330, 50, { facing: 0 }); // x=330, z=48..51, y=8..10, topY=11
  const sw1 = put('steelwall', 340, 50, { facing: 0 }); // x=340, z=48..51, y=8..11, topY=12
  const w2 = put('wall', 328, 52, { facing: 1 }); // corner at (330, 52), topY=11

  // Place all 6 mountable turrets cleanly on concrete wall (topY=11) and steelwall (topY=12).
  for (const kind of ['mgturret', 'tesla', 'flame']) {
    const tW = put(kind, 330, 50, { y: GROUND + 3, facing: 0 });
    ok(tW.wallMount, `${kind} mounted on concrete wall`);
    ok(!S.blockingAt(331.5, 50.5), `${kind} overhang does not block ground navigation`);
    eq(S.blockingAt(330.5, 50.5), w1, `${kind} leaves wall as ground blocker`);
    S.remove(tW.id);
    const tS = put(kind, 340, 50, { y: GROUND + 4, facing: 0 });
    ok(tS.wallMount, `${kind} mounted on steelwall (4m high, no terrain foundation needed)`);
    ok(tS.parts.every(p => p.level >= 0), `${kind} on steelwall creates zero ground foundation pillars`);
    S.remove(tS.id);
  }
  for (const kind of ['atturret', 'mortar', 'railgun']) {
    const tW = put(kind, 329, 50, { y: GROUND + 3, facing: 0 });
    ok(tW.wallMount, `${kind} (3x3) centered on concrete wall`);
    S.remove(tW.id);
    const tS = put(kind, 339, 50, { y: GROUND + 4, facing: 0 });
    ok(tS.wallMount, `${kind} (3x3) centered on steelwall`);
    S.remove(tS.id);
  }

  // Turret on L-corner bastion (3 of 4 columns supported for 2x2, 4 of 9 for 3x3).
  const cornerMg = put('mgturret', 329, 52, { y: GROUND + 3, facing: 0 }); // x=329..330, z=51..52 -> 3 wall cells!
  ok(cornerMg.wallMount && cornerMg.supports.has(w1.id) && cornerMg.supports.has(w2.id), 'MG turret mounted on L-corner supported by both walls');

  // Refusals: cannot stack turret on top of another turret!
  const stacked = S.place('mgturret', { x: 329, y: GROUND + 5, z: 52 }, 0, null, { free: true, instant: true });
  eq([stacked.ok, stacked.reason], [false, 'support'], 'cannot stack a turret on top of another turret');
  S.remove(cornerMg.id);

  // Refusals: 3x3 turret hanging 2 blocks off one side of wall -> refused.
  const offBalance = S.place('atturret', { x: 330, y: GROUND + 3, z: 50 }, 0, null, { free: true, instant: true });
  eq([offBalance.ok, offBalance.reason], [false, 'support'], 'off-balance 3x3 turret hanging 2 blocks off wall is refused');

  // Refusals: 2x2 turret with only 1 cell on wall tip -> refused.
  const dangling = S.place('mgturret', { x: 330, y: GROUND + 3, z: 48 }, 0, null, { free: true, instant: true }); // z=47..48, only z=48 on wall
  eq([dangling.ok, dangling.reason], [false, 'support'], '2x2 turret dangling with only 1 column on wall is refused');

  // Refusals: cannot mount on sandbags, gate, ammo, or unfinished wall; cannot mount wall on wall.
  const bags = put('sandbags', 350, 50, { facing: 0 });
  eq(S.place('mgturret', { x: 350, y: GROUND + 1, z: 50 }, 0, null, { free: true, instant: true }).reason, 'support', 'cannot mount turret on sandbags');
  const gate = put('gate', 355, 50, { facing: 0 });
  eq(S.place('mgturret', { x: 355, y: GROUND + 4, z: 50 }, 0, null, { free: true, instant: true }).reason, 'support', 'cannot mount turret on gate');
  eq(S.place('wall', { x: 330, y: GROUND + 3, z: 50 }, 0, null, { free: true, instant: true }).reason, 'support', 'cannot stack wall on wall');
  eq(S.place('ammo', { x: 330, y: GROUND + 3, z: 50 }, 0, null, { free: true, instant: true }).reason, 'support', 'cannot mount ammo crate on wall');

  // Client anchorFromAim + snapAnchor + planRow for top-down and first-person turret-on-wall picking!
  const rows = S.snapshot();
  const { cells, env } = makeEnv(rows);
  const topHit = { x: 330, y: GROUND + 2, z: 48, nx: 0, ny: 1, nz: 0, t: 10 };
  const aimedTop = anchorFromAim(topHit, { x: 330.5, y: GROUND + 13, z: 48.5 }, { x: 0, y: -1, z: 0 }, solidForKind('mgturret', cells, solid), { kind: 'mgturret', cells, rows });
  eq([aimedTop.x, aimedTop.y, aimedTop.z, aimedTop.onWall], [330, GROUND + 3, 48, true], 'top-down hit on wall top produces elevated onWall anchor');
  const snappedMg = snapAnchor('mgturret', aimedTop, 0, rows, env);
  eq([snappedMg.x, snappedMg.y, snappedMg.z, snappedMg.onWall], [330, GROUND + 3, 49, true], 'aiming at wall edge snaps 2x2 MG inward onto solid wall top');
  const mgPlan = planRow({ kind: 'mgturret', anchor: snappedMg, facing: 0, count: 1, supply: 5000, env, player: { x: 325, y: GROUND, z: 50 } });
  ok(mgPlan.ok === 1 && mgPlan.segs[0].wallMount, 'client planRow validates wall-mounted MG turret');

  // 3x3 AT turret aimed at wall center snaps centered over wall!
  const sideHit = { x: 340, y: GROUND + 3, z: 50, nx: -1, ny: 0, nz: 0, t: 6 };
  const aimedSide = anchorFromAim(sideHit, { x: 334, y: GROUND + 1.6, z: 50.5 }, { x: 1, y: 0.3, z: 0 }, solidForKind('atturret', cells, solid), { kind: 'atturret', cells, rows });
  eq([aimedSide.y, aimedSide.onWall], [GROUND + 4, true], '1st-person aim at upper steelwall coping targets wall top');
  const snappedAt = snapAnchor('atturret', aimedSide, 0, rows, env);
  eq([snappedAt.x, snappedAt.y, snappedAt.z, snappedAt.onWall], [339, GROUND + 4, 50, true], '3x3 AT turret auto-centers over steelwall');
  const atPlan = planRow({ kind: 'atturret', anchor: snappedAt, facing: 0, count: 1, supply: 5000, env, player: { x: 334, y: GROUND, z: 50 } });
  ok(atPlan.ok === 1 && atPlan.segs[0].wallMount, 'client planRow validates wall-mounted 3x3 AT turret');

  // Lower wall side hit keeps normal ground placement next to wall.
  const lowHit = { x: 330, y: GROUND, z: 50, nx: -1, ny: 0, nz: 0, t: 6 };
  const aimedLow = anchorFromAim(lowHit, { x: 324, y: GROUND + 1.6, z: 50.5 }, { x: 1, y: -0.2, z: 0 }, solidForKind('mgturret', cells, solid), { kind: 'mgturret', cells, rows });
  ok(!aimedLow.onWall && aimedLow.y === GROUND, 'aiming at lower wall base still targets ground beside wall');

  ok(sw1 && bags && gate, 'fixtures stood cleanly');
  clear();
}

// --- 5. Elevated line-of-sight: wall-mounted turret shoots OVER a forward 4m wall that blocks ground turret ---
{
  // Build a 4m-high forward obstacle wall at x=320 blocking ground-level sight (ground MG pivot is +3.55m).
  for (let z = 44; z <= 76; z++) for (let y = GROUND; y < GROUND + 4; y++) world.setBlock(320, y, z, 3);
  const groundMg = put('mgturret', 310, 60, { y: GROUND, facing: 0 });
  const target1 = units.spawn('acolyte', 332.5, GROUND, 60.5, { force: true });
  target1.behavior = { update() {} };
  run(2500);
  eq(target1.hp, target1.maxHp, 'ground-level turret cannot shoot through 4m forward obstacle');
  S.remove(groundMg.id);

  // Now mount an MG turret on top of a 4m steel wall at x=310 (pivot at GROUND + 4 + 3.55 = GROUND + 7.55)!
  put('steelwall', 310, 60, { facing: 0 });
  const highMg = put('mgturret', 310, 60, { y: GROUND + 4, facing: 0 });
  ok(highMg.data.turret.y > GROUND + 7, `wall-mounted turret elevates firing pivot (${highMg.data.turret.y})`);
  ok(runUntil(() => !target1.alive, 15000) < 15000, 'wall-mounted turret shoots OVER the 4m obstacle and kills the enemy');
  clear();
}

// --- 6. Support damage, collapse cascade, voxel carving, selling & upkeep rebuild ---
{
  // 6a. Stage 1 & Stage 2 (RUINED) wall damage keeps parapet solid under mounted turret; Stage-3 collapse immediately destroys it with zero floating voxels.
  const w = put('wall', 330, 60, { facing: 0 });
  const mg = put('mgturret', 330, 60, { y: GROUND + 3, facing: 0 });
  const mgCells = mg.cells.map(c => [...c]);
  S.damage(w.id, w.maxHp * 0.45, null);
  eq(w.stage, 1, 'wall enters stage 1 (cracked)');
  run(1200);
  ok(!!S.get(mg.id), 'mounted turret survives Stage 1 wall damage');
  ok(solid(330, GROUND + 2, 59) && solid(330, GROUND + 2, 60), 'parapet directly under turret stays solid at Stage 1');
  S.damage(w.id, w.maxHp * 0.3, null);
  eq(w.stage, 2, 'wall enters stage 2 (ruined)');
  run(1200);
  ok(!!S.get(mg.id), 'mounted turret survives Stage 2 wall damage');
  ok(solid(330, GROUND + 2, 59) && solid(330, GROUND + 2, 60), 'parapet directly under turret stays solid at Stage 2 (no air gap)');

  // Regression (#2): Stage-2 steelwall also keeps parapet blocks solid under mounted turret.
  const sw = put('steelwall', 340, 50, { facing: 0 });
  const swMg = put('mgturret', 340, 50, { y: GROUND + 4, facing: 0 });
  S.damage(sw.id, sw.maxHp * 0.75, null);
  eq(sw.stage, 2, 'steelwall enters stage 2 (ruined)');
  run(1200);
  ok(!!S.get(swMg.id), 'steelwall-mounted turret survives Stage 2');
  ok(solid(340, GROUND + 3, 49) && solid(340, GROUND + 3, 50), 'steelwall parapet directly under turret stays solid at Stage 2');
  S.remove(sw.id);
  ok(!S.get(swMg.id), 'removing steelwall collapses its mounted turret cleanly');

  events.length = 0;
  S.damage(w.id, w.hp, null);
  ok(!S.get(w.id), 'supporting wall collapsed');
  ok(!S.get(mg.id), 'mounted turret immediately collapsed with its supporting wall');
  ok(mgCells.every(([x, y, z]) => !solid(x, y, z)), 'zero floating turret rubble voxels left in midair');
  run(TICK_MS * 2);
  ok(fx('wall').some(row => row[1] === mg.id && row[2] === 3), 'client receives stage-3 collapse FX for mounted turret');
  clear();

  // 6b. Multi-wall corner support: losing secondary wall keeps turret standing if primary still holds; losing primary collapses it.
  const wMain = put('wall', 330, 60, { facing: 0 }); // x=330, z=58..61
  const wSide = put('wall', 328, 62, { facing: 1 }); // z=62, x=327..330
  const at = put('atturret', 329, 60, { y: GROUND + 3, facing: 0 }); // x=329..331, z=59..61 -> 3 cells on wMain!
  // Also test straddling turret needing BOTH walls (mgturret at z=61..62, 1 cell on wMain + 2 cells on wSide):
  S.remove(at.id);
  const mgCorner = put('mgturret', 329, 62, { y: GROUND + 3, facing: 0 }); // x=329..330, z=61..62 -> (330,61) on wMain, (329,62)+(330,62) on wSide
  S.damage(wMain.id, wMain.hp, null);
  ok(!!S.get(mgCorner.id), 'corner turret survives losing 1 wall when remaining wall still supports 2 columns');
  S.damage(wSide.id, wSide.hp, null);
  ok(!S.get(mgCorner.id), 'corner turret collapses as soon as remaining support drops below minimum');
  clear();

  // 6c. Direct voxel carving under mounted turret triggers audit collapse cleanly.
  const wCarve = put('wall', 330, 60, { facing: 0 });
  const tCarve = put('tesla', 330, 60, { y: GROUND + 3, facing: 0 });
  const tCells = tCarve.cells.map(c => [...c]);
  for (let y = GROUND; y < GROUND + 3; y++) for (const z of [59, 60]) world.setBlock(330, y, z, 0);
  run(1200);
  ok(!S.get(tCarve.id), 'blasting out wall voxels underneath turret collapses it on audit');
  ok(tCells.every(([x, y, z]) => !solid(x, y, z)), 'blasted-out turret leaves zero floating blocks');
  if (S.get(wCarve.id)) S.remove(wCarve.id);
  clear();

  // 6d. Selling supporting wall via player action cleanly removes & refunds BOTH wall and mounted turret.
  game.addClient('h1', 'h1');
  const me = game.entities.get('h1');
  Object.assign(me, { x: 325.5, y: GROUND, z: 60.5, vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtectedUntil: 0 });
  policy.economy.set(10000);
  const boughtWall = S.place('wall', { x: 330, y: GROUND, z: 60 }, 0, me, { instant: true }).structure;
  const boughtTurret = S.place('mgturret', { x: 330, y: GROUND + 3, z: 60 }, 0, me, { instant: true }).structure;
  const beforeSell = policy.economy.supply;
  const expectedRefund = S.refundFor(boughtWall) + S.refundFor(boughtTurret);
  // Regression (#5): client dependentMountsOf + refundOf match server combined sell refund.
  const snapBeforeSell = S.snapshot();
  const wallRow = snapBeforeSell.find(r => r[0] === boughtWall.id);
  const clientDeps = dependentMountsOf(wallRow, snapBeforeSell, solid);
  eq(clientDeps.map(r => r[0]), [boughtTurret.id], 'client sell card detects dependent mounted turret on wall');
  eq(refundOf(wallRow) + clientDeps.reduce((sum, r) => sum + refundOf(r), 0), expectedRefund, 'client combined sell refund matches server authoritative refund');
  const sellRes = policy.invasionAction(me, parseInvasionAction(`inv:sell:${boughtWall.id}`));
  ok(sellRes.ok, 'selling wall under turret succeeds');
  ok(!S.get(boughtWall.id) && !S.get(boughtTurret.id), 'both wall and dependent turret are removed cleanly');
  eq(policy.economy.supply - beforeSell, expectedRefund, 'player receives full refund for both wall and mounted turret');
  ok(boughtTurret.cells.every(([x, y, z]) => !solid(x, y, z)), 'zero floating voxels after selling supporting wall');

  // 6e. Unfinished turret building during assault collapses if wall underneath falls.
  const wAssault = put('wall', 330, 60, { facing: 0, by: me });
  policy.waves.phase = 'assault';
  const unfinished = S.place('mgturret', { x: 330, y: GROUND + 3, z: 60 }, 0, me, { free: true }).structure;
  ok(unfinished.building && unfinished.wallMount, 'turret begins building on top of wall during assault');
  S.damage(wAssault.id, wAssault.hp, null);
  ok(!S.get(unfinished.id), 'unfinished wall-mounted turret collapses if supporting wall falls');

  // 6f. Upkeep REBUILD ALL rebuilds the wall first, then mounts the turret back on top!
  policy.waves.phase = 'build';
  clear();
  policy.economy.set(10000);
  const rWall = S.place('wall', { x: 330, y: GROUND, z: 60 }, 0, me, { instant: true }).structure;
  const rGun = S.place('mgturret', { x: 330, y: GROUND + 3, z: 60 }, 0, me, { instant: true }).structure;
  policy.waves.phase = 'assault';
  S.damage(rWall.id, rWall.hp, null);
  ok(!S.get(rWall.id) && !S.get(rGun.id), 'both collapsed in assault');
  policy.waves.phase = 'build';
  const reb = policy.invasionAction(me, parseInvasionAction('inv:rebuild'));
  ok(reb.ok, `upkeep rebuild started: ${reb.reason}`);
  run(1200);
  const rebuiltWall = S.list().find(s => s.kind === 'wall' && s.x === 330 && s.z === 60);
  const rebuiltGun = S.list().find(s => s.kind === 'mgturret' && s.x === 330 && s.y === GROUND + 3 && s.z === 60);
  ok(!!rebuiltWall && !!rebuiltGun && rebuiltGun.wallMount, 'REBUILD ALL restores wall first and remounts turret on top');
  me.state = 'dead'; me.respawnAt = Infinity;
  clear();
}

// --- 7. Client 3D FX (structures.js corner pillars, defences.js mount platform, ghost.js) ---
{
  const w1 = put('wall', 330, 50, { facing: 0 });
  const w2 = put('wall', 328, 52, { facing: 1 });
  const sw1 = put('steelwall', 336, 50, { facing: 0 });
  const sw2 = put('steelwall', 334, 52, { facing: 1 });
  const mgWall = put('mgturret', 329, 52, { y: GROUND + 3, facing: 0 });
  const atWall = put('atturret', 335, 50, { y: GROUND + 4, facing: 0 });
  const mgGround = put('mgturret', 315, 50, { y: GROUND, facing: 0 });
  const rows = S.snapshot();
  const root = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
  camera.position.set(320, GROUND + 12, 50);
  const ctx = {
    THREE, root, camera,
    getBlock: (x, y, z) => world.getBlock(x, y, z),
    groundAt: () => GROUND,
    state: { structures: rows },
    fx: { emit() {}, sparks() {}, shards() {}, explosion() {}, shakeAt() {}, registerStyle() {}, tracer() {}, telegraph() {} },
  };
  const sfx = createStructuresFx(ctx);
  sfx.onState({ structures: rows });
  sfx.update(0.05, { serverTime: 1000 });
  const boxesMesh = root.getObjectByName('invasion-structures').children[0];
  ok(boxesMesh.count > 40, `structures.js instanced merged walls & corner pillars (${boxesMesh.count} boxes)`);

  // Regression (#4): T-junction onto a firing-slit column never places an opaque pillar box across the open AIR slit.
  const slitWall = put('wall', 350, 50, { facing: 0 }); // slit at a=2 -> (350, GROUND+1, 50) is AIR
  const slitTee = put('wall', 347, 50, { facing: 1 }); // z=50, x=346..349 -> T-junction at (350, 50)
  ok(!solid(350, GROUND + 1, 50), 'slit voxel (350, GROUND+1, 50) is AIR');
  const slitRows = S.snapshot();
  ctx.state = { structures: slitRows };
  sfx.onState({ structures: slitRows });
  sfx.update(0.05, { serverTime: 1050 });
  const mat4 = new THREE.Matrix4(), pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  let slitCovered = false;
  for (let i = 0; i < boxesMesh.count; i++) {
    boxesMesh.getMatrixAt(i, mat4);
    mat4.decompose(pos, quat, scl);
    if (Math.abs(pos.x - 350.5) < scl.x * 0.45 && Math.abs(pos.y - (GROUND + 1.5)) < scl.y * 0.45 && Math.abs(pos.z - 50.5) < scl.z * 0.45) {
      slitCovered = true;
      break;
    }
  }
  ok(!slitCovered && slitWall && slitTee, 'T-junction pillar leaves open firing-slit level clear (no opaque box over AIR slit)');

  // Regression (#1): straight cantilevered 2x2 turret corbel lower anchor tips sit strictly inside supporting wall masonry.
  const cantWall = put('wall', 360, 50, { facing: 0 }); // wall x=[360,361]
  const cantMg = put('mgturret', 360, 50, { y: GROUND + 3, facing: 0 }); // turret x=[360,362], center x=361.0
  const dfx = createDefencesFx(ctx);
  dfx.warm(new THREE.Group());
  const allRows = S.snapshot();
  dfx.onState({ structures: allRows });
  dfx.update(0.05);
  const partsMesh = root.getObjectByName('invasion-defences').getObjectByName('invasion-defence-parts');
  ok(partsMesh && partsMesh.visible && cantWall && cantMg, 'defences.js batched wall-mounted turrets with cell-anchored cantilever platforms');
  // Verify the cantilevered 2x2 turret's mount geometry has zero lower vertices overhanging past the wall face (local x > 0.05 at y < -0.7).
  const cantGroup = root.getObjectByName(`invasion-mgturret-${cantMg.id}`);
  ok(cantGroup && Math.abs(cantGroup.position.x - 361) < 1e-6, 'cantilevered MG turret centered at x=361 (wall is local x in [-1, 0])');
  // Check exact lower corbel vertices (< -0.55 y) of 2x2 cantilevered mounts stay flush with supporting wall masonry (<= 6cm wall flange)!
  const leftSupGeo = wallMountParts(2, 0b0101); // ix=0 supported (local x in [-1, 0])
  const lp = leftSupGeo.getAttribute('position');
  let maxLowerX = -Infinity;
  for (let i = 0; i < lp.count; i++) if (lp.getY(i) < -0.55) maxLowerX = Math.max(maxLowerX, lp.getX(i));
  ok(maxLowerX <= 0.07, `2x2 forward-cantilevered corbel anchors bolt flush on wall face x<=0.06 (max x=${maxLowerX.toFixed(3)})`);
  leftSupGeo.dispose();
  const southSupGeo = wallMountParts(2, 0b1100); // iz=1 supported (local z in [0, 1])
  const sp = southSupGeo.getAttribute('position');
  let minLowerZ = Infinity;
  for (let i = 0; i < sp.count; i++) if (sp.getY(i) < -0.55) minLowerZ = Math.min(minLowerZ, sp.getZ(i));
  ok(minLowerZ >= -0.07, `2x2 corner-overhanging corbel anchors bolt flush on wall face z>=-0.06 (min z=${minLowerZ.toFixed(3)})`);
  southSupGeo.dispose();
  // Trigger stage-3 destruction of wall-mounted turret on client FX.
  dfx.onEvent(['wall', mgWall.id, 3, mgWall.x, mgWall.y, mgWall.z]);
  dfx.update(0.2);

  const ghost = createGhost(THREE, root, () => GROUND);
  const { env } = makeEnv(rows);
  const cornerPlan = planRow({
    kind: 'wall',
    anchor: { x: 330, y: GROUND, z: 46, vertex: [330, 48] },
    facing: 0, count: 1, supply: 5000, env, player: { x: 325, y: GROUND, z: 50 },
  });
  ghost.showPlan(cornerPlan);
  const mountPlan = planRow({
    kind: 'mgturret',
    anchor: { x: 330, y: GROUND + 3, z: 49, onWall: true },
    facing: 0, count: 1, supply: 5000, env, player: { x: 325, y: GROUND, z: 50 },
  });
  ghost.showPlan(mountPlan);
  ghost.hide();

  ghost.dispose();
  dfx.dispose();
  sfx.dispose();
  eq(root.children.length, 0, 'all client FX & ghost groups disposed cleanly');
  ok(w1 && w2 && sw1 && sw2 && atWall && mgGround, 'client FX fixtures verified');
  clear();
}

eq(units.errors, 0, `no behavior threw: ${units.lastError?.stack ?? ''}`);
console.log(`invasion walls-turrets: ${checks} checks passed`);
process.exit(0);
