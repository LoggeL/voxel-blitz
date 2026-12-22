// A deck that moves with soldiers on it (the walking REFECTORY, shared/invasion/extras/strider.js).
//
// Whoever is aboard does not move through the world but through the deck's own space: a small, still voxel world
// (`createDeckSpace`) in which the ordinary movement code runs unchanged: walls, steps, vaults, ladders, jumps.
// Afterwards the body is put back into the world with the deck's pose of that moment. So the deck carries its riders
// exactly, whatever it does, and prediction and authority agree although they see the deck at different times: they
// agree in the deck's space.
//
// pose { x, y, z, yaw, roll, pitch }: world = (x, y, z) + Ry(yaw) * (P + Rx(pitch) * Rz(roll) * (local - P)),
// P = (0, space.pivotY, 0). The tilt is small (a few degrees); a rider stands on the tilted floor, upright.
import { boxCollides, solidBelow } from './player-movement.js';

const RES = 4;
const key = (x, y, z) => (x + 64) | (y + 64) << 7 | (z + 64) << 14;

/** Cells and quarter cells filled by `boxes` ([x0, y0, z0, x1, y1, z1], metres, on a 0.25 m grid) as a `solidAt`. */
function rasterize(boxes) {
  const cells = new Map();
  for (const [x0, y0, z0, x1, y1, z1] of boxes) {
    for (let y = Math.floor(y0); y < y1; y++) for (let z = Math.floor(z0); z < z1; z++) for (let x = Math.floor(x0); x < x1; x++) {
      const k = key(x, y, z), fill = cells.get(k) ?? new Uint8Array(RES ** 3);
      const from = (v, c) => Math.max(0, Math.round((v - c) * RES)), to = (v, c) => Math.min(RES, Math.round((v - c) * RES));
      for (let iz = from(z0, z); iz < to(z1, z); iz++) for (let iy = from(y0, y); iy < to(y1, y); iy++) {
        for (let ix = from(x0, x); ix < to(x1, x); ix++) fill[ix + RES * (iy + RES * iz)] = 1;
      }
      cells.set(k, fill);
    }
  }
  const shapes = new Map();
  for (const [k, fill] of cells) shapes.set(k, fill.every(v => v) ? null : Object.freeze({ res: RES, cells: fill }));
  const solidAt = (x, y, z) => shapes.has(key(x, y, z));
  solidAt.shapeAt = (x, y, z) => shapes.get(key(x, y, z)) ?? null;
  solidAt.hasShapes = () => true;
  return solidAt;
}

/**
 * boxes: what is solid. region { min, max }: where a body in the air belongs to the deck. ladders: climb volumes
 * { minX, ... maxZ, on, along }, live while bit `on` of the deck's `ladders` is set.
 */
export function createDeckSpace({ pivotY = 0, boxes, region, ladders = [] }) {
  const solidAt = rasterize(boxes);
  // One mapMeta per set of ladders that hang down.
  const metas = Array.from({ length: 1 << ladders.length }, (_, mask) =>
    Object.freeze({ id: 'deck', ladders: Object.freeze(ladders.filter((_l, i) => mask >> i & 1)) }));
  return Object.freeze({ pivotY, solidAt, region, meta: mask => metas[mask] ?? metas[0] });
}

export function deckToWorld(space, pose, x, y, z, out) {
  const cr = Math.cos(pose.roll || 0), sr = Math.sin(pose.roll || 0), cp = Math.cos(pose.pitch || 0), sp = Math.sin(pose.pitch || 0);
  const ly = y - space.pivotY, ax = x * cr - ly * sr, ay = x * sr + ly * cr;
  const by = ay * cp - z * sp + space.pivotY, bz = ay * sp + z * cp, c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  out.x = pose.x + ax * c + bz * s; out.y = pose.y + by; out.z = pose.z - ax * s + bz * c;
  return out;
}

export function worldToDeck(space, pose, x, y, z, out) {
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw), dx = x - pose.x, dz = z - pose.z;
  const ax = dx * c - dz * s, by = y - pose.y - space.pivotY, bz = dx * s + dz * c;
  const cr = Math.cos(pose.roll || 0), sr = Math.sin(pose.roll || 0), cp = Math.cos(pose.pitch || 0), sp = Math.sin(pose.pitch || 0);
  const ay = by * cp + bz * sp;
  out.x = ax * cr + ay * sr; out.y = -ax * sr + ay * cr + space.pivotY; out.z = bz * cp - by * sp;
  return out;
}

const _h = { x: 0, y: 0, z: 0 };
/** Is the world point inside something solid of the deck? For what soldiers throw. */
export function deckHolds(deck, x, y, z) {
  const { space, pose } = deck, reach = space.region.max[2] + 2;
  if (Math.abs(x - pose.x) > reach || Math.abs(z - pose.z) > reach) return false;
  const l = worldToDeck(space, pose, x, y, z, _h), cx = Math.floor(l.x), cy = Math.floor(l.y), cz = Math.floor(l.z);
  if (!space.solidAt(cx, cy, cz)) return false;
  const shape = space.solidAt.shapeAt(cx, cy, cz);
  return !shape || shape.cells[Math.floor((l.x - cx) * RES) + RES * (Math.floor((l.y - cy) * RES) + RES * Math.floor((l.z - cz) * RES))] === 1;
}

const _l = { x: 0, y: 0, z: 0 }, _w = { x: 0, y: 0, z: 0 }, _v = { x: 0, y: 0, z: 0 };

/** Metres per second toward the middle of a ladder. */
const HUG = 3.5;
const inRegion = ({ min, max }, p) => p.x > min[0] && p.x < max[0] && p.y > min[1] && p.y < max[1] && p.z > min[2] && p.z < max[2];
const onLadder = (deck, p) => deck.space.meta(deck.ladders | 0).ladders.find(l => p.x >= l.minX && p.x <= l.maxX && p.y >= l.minY && p.y <= l.maxY && p.z >= l.minZ && p.z <= l.maxZ);

/** Speed of the deck where a rider at `l` (deck space) stands, into _v. */
function deckSpeed(deck, l, dt) {
  const a = deckToWorld(deck.space, deck.last, l.x, l.y, l.z, _w), ax = a.x, ay = a.y, az = a.z;
  const b = deckToWorld(deck.space, deck.pose, l.x, l.y, l.z, _w), k = dt > 0 ? 1 / dt : 0;
  _v.x = (b.x - ax) * k; _v.y = (b.y - ay) * k; _v.z = (b.z - az) * k;
  return _v;
}

/**
 * One movement step of a body near a deck.
 *
 * deck  { n, space, pose, last, ladders }: pose now and at the previous step, bit mask of the ladders that hang down
 * body  { pos: {x, y, z}, vel: {x, y, z} } live objects of the caller, `grounded`, and `ride` (kept by this function:
 *       null, or { n, x, y, z in deck space, wx, wy, wz where that was in the world })
 * io    { up: the body wants to climb, worldSolid, world(): the ordinary step, local(space, meta, yaw): the same step
 *       in deck space with the view turned by -yaw }
 * Velocities in the world are relative to the deck while riding. Returns what the step returned.
 */
export function stepNearDeck(deck, body, io, dt) {
  const { space, pose, last } = deck, { pos, vel } = body;
  let ride = body.ride;
  if (ride && ride.n !== deck.n) ride = leaveDeck(body);
  if (ride && (Math.abs(pos.x - ride.wx) > 1e-6 || Math.abs(pos.y - ride.wy) > 1e-6 || Math.abs(pos.z - ride.wz) > 1e-6)) {
    // A correction or a blast moved the body meanwhile; further away, it was put somewhere else.
    if (Math.hypot(pos.x - ride.wx, pos.y - ride.wy, pos.z - ride.wz) > 5) ride = leaveDeck(body);
    else worldToDeck(space, last, pos.x, pos.y, pos.z, ride);
  }
  if (!ride) {
    worldToDeck(space, last, pos.x, pos.y, pos.z, _l);
    const climbs = io.up && onLadder(deck, _l);
    // In the air over the deck, and nothing of the world right under the feet that would catch the body first.
    if (!climbs && !(!body.grounded && inRegion(space.region, _l) && !boxCollides(io.worldSolid, pos.x, pos.y - 0.6, pos.z))) return io.world();
    ride = body.ride = { n: deck.n, x: _l.x, y: _l.y, z: _l.z, wx: 0, wy: 0, wz: 0 };
    const v = deckSpeed(deck, ride, dt);
    vel.x -= v.x; vel.y -= climbs ? 0 : v.y; vel.z -= v.z;
    body.reset?.();
  }
  const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
  const vx = vel.x, vy = vel.y, vz = vel.z, x0 = ride.x, y0 = ride.y, z0 = ride.z;
  pos.x = x0; pos.y = y0; pos.z = z0;
  vel.x = vx * c - vz * s; vel.z = vx * s + vz * c;
  const result = io.local(space, space.meta(deck.ladders | 0), pose.yaw);
  const rung = io.up && onLadder(deck, pos);
  if (rung?.along && pos.y < rung.maxY - 0.6) {
    // Whoever climbs is drawn to the middle of the ladder: it hangs from something that walks, nobody hits it squarely.
    const off = (rung.along === 'z' ? rung.minZ + rung.maxZ : rung.minX + rung.maxX) / 2 - pos[rung.along];
    pos[rung.along] += Math.max(-HUG * dt, Math.min(HUG * dt, off));
  }
  ride.x = pos.x; ride.y = pos.y; ride.z = pos.z;
  const lx = vel.x, lz = vel.z;
  vel.x = lx * c + lz * s; vel.z = -lx * s + lz * c;
  deckToWorld(space, pose, ride.x, ride.y, ride.z, pos);
  ride.wx = pos.x; ride.wy = pos.y; ride.wz = pos.z;
  const held = solidBelow(space.solidAt, ride.x, ride.y, ride.z);
  if (!held && vel.y <= 0 && (solidBelow(io.worldSolid, pos.x, pos.y, pos.z) || boxCollides(io.worldSolid, pos.x, pos.y, pos.z))) {
    // The foot of the ladder, or a roof beside the deck: back to where the step began; the world's own step lands it.
    deckToWorld(space, pose, x0, y0, z0, pos);
    leaveDeck(body, deck, dt);
    body.grounded = solidBelow(io.worldSolid, pos.x, pos.y, pos.z);
  } else if (!inRegion(space.region, ride) && !onLadder(deck, ride)) leaveDeck(body, deck, dt);
  return result;
}

/** Off the deck: from here on the body moves through the world, with the speed the deck gave it. */
export function leaveDeck(body, deck = null, dt = 0) {
  if (deck && body.ride) {
    const v = deckSpeed(deck, body.ride, dt);
    body.vel.x += v.x; body.vel.y += v.y; body.vel.z += v.z;
  }
  body.ride = null;
  body.reset?.();
  return null;
}
