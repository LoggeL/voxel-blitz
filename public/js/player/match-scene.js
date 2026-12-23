// The scene of the match on the client (shared/match-scene.js, server/sim/match-scene.js): turns the
// server's clip into the killcam's own frames, finds a place for a standing camera, and holds the
// result back until this player has seen or skipped it. Playing it is the killcam's work.
import { INTERACT_KINDS } from '../../../shared/interact-anim.js';
import {
  BODY_FLAGS, BODY_SERIES, HULL_SERIES, SCENE, decodeCells, decodeSeries, sceneDeed,
} from '../../../shared/match-scene.js';
import { normalizeCosmeticLoadout } from '../../../shared/career.js';
import { decodeShape } from '../../../shared/world/voxel-shapes.js';
import { KillcamTerrainView } from './killcam-terrain.js';

/** Longer than any clip the server cuts. */
const MAX_FRAMES = 1000;
/** A clip that is not here this long after it was due does not come any more (a player who joined at the result). */
const LATE_MS = 1500;

const columns = (track, series) => series.filter(([key]) => typeof track.c?.[key] === 'string')
  .map(([key, scale]) => [key, decodeSeries(track.c[key], MAX_FRAMES).map(value => value / scale)]);

/** Fill `frames[k].players` from one body's track. */
function addBody(frames, track, cosmetics) {
  const cols = Object.fromEntries(columns(track, BODY_SERIES));
  let seat = 0, at = null;
  for (let n = 0; n < cols.x.length; n++) {
    const k = track.start + n;
    while (track.seats?.[seat]?.[0] <= k) at = track.seats[seat++];
    const flags = cols.flags[n], hold = cols.hold[n];
    const row = { id: track.id, name: track.name, team: track.team, cosmetics };
    for (const [key] of BODY_SERIES) if (key !== 'flags' && key !== 'hold' && key !== 'held') row[key] = cols[key][n];
    BODY_FLAGS.forEach((key, bit) => { if (bit) row[key] = (flags & (1 << bit)) !== 0; });
    row.state = flags & 1 ? 'alive' : 'dead';
    row.vehicleId = at?.[1] ?? null; row.vehicleSeatId = at?.[2] ?? null;
    row.interaction = hold ? { kind: INTERACT_KINDS[hold - 1], site: null, progress: cols.held[n] } : null;
    if (track.guns?.[row.weapon]) row.attachments = track.guns[row.weapon];
    frames[k].players.push(row);
  }
}

function addHull(frames, track) {
  const cols = columns(track, HULL_SERIES);
  const mounts = (track.mounts ?? []).map(mount => ({ rest: mount.rest,
    yaw: decodeSeries(mount.yaw, MAX_FRAMES), pitch: decodeSeries(mount.pitch, MAX_FRAMES) }));
  let fact = 0, facts = {};
  for (let n = 0; n < cols[0][1].length; n++) {
    while (track.facts[fact]?.[0] <= n) facts = { ...facts, ...track.facts[fact++][1] };
    const row = { id: track.id, type: track.type };
    for (const key in facts) if (facts[key] !== null) row[key] = facts[key];
    for (const [key, values] of cols) row[key] = values[n];
    if (row.hp > 0) delete row.wreckAge;
    if (mounts.length) row.mounts = mounts.map(mount => [mount.yaw[n] / 1000, mount.pitch[n] / 1000, ...mount.rest]);
    frames[track.start + n].vehicles.push(row);
  }
}

const shapeOf = (cell) => {
  if (typeof cell.s !== 'string') return null;
  try { return decodeShape(cell.s); } catch { return null; }
};

/**
 * The server's clip as a killcam clip. `base` is the client's terrain copy as of now (KillcamTerrain):
 * the clip gets a view of it with every cell put back that has changed since the scene.
 * `cosmeticsOf(id)`: what a player wears now.
 */
export function sceneClip(message, { base = null, cosmeticsOf = () => null } = {}) {
  const time = decodeSeries(message.time, MAX_FRAMES);
  if (time.length < 2) throw new RangeError('match scene: no frames');
  const frames = time.map(ms => ({ time: message.from + ms, players: [], vehicles: [], events: [], terrain: [], smokeFields: [], npcs: null }));
  for (const track of message.bodies) addBody(frames, track, normalizeCosmeticLoadout(cosmeticsOf(track.id)));
  for (const track of message.hulls) addHull(frames, track);
  for (const [k, event] of message.events) frames[k].events.push(event);
  let smoke = 0;
  frames.forEach((frame, k) => {
    while (message.smoke[smoke]?.[0] <= k) smoke++;
    frame.smokeFields = smoke ? message.smoke[smoke - 1][1] : [];
  });
  let terrain = null;
  if (base) {
    base.release();
    terrain = new KillcamTerrainView(base, message.from);
    for (const cell of decodeCells(message.cells)) {
      if (!(cell.i >= 0 && cell.i < base.blocks.length)) continue;
      terrain.setCell(cell.i, cell.v, 0, shapeOf(cell));
      terrain.changed.push({ i: cell.i, ...base.coords(cell.i), v: cell.v });
    }
    // The clip's own edits, each with what it replaces.
    const cells = decodeCells(message.blocks), counts = decodeSeries(message.blocks.n, MAX_FRAMES), now = new Map();
    let next = 0;
    counts.forEach((count, k) => {
      for (const cell of cells.slice(next, next += count)) {
        const { x, y, z } = base.coords(cell.i), old = now.get(cell.i) ?? { v: terrain.getBlock(x, y, z), shape: terrain.shapeAt(x, y, z) };
        const change = { i: cell.i, x, y, z, before: old.v, shapeBefore: old.shape, damageBefore: 0, v: cell.v, shape: shapeOf(cell), damage: 0 };
        now.set(cell.i, change);
        frames[k].terrain.push(change);
      }
    });
  }
  const still = message.view !== 'eye';
  return { killer: still ? null : message.actor, victim: message.victim, weapon: message.w, focus: null, follow: 'player', frames,
    start: frames[0].time, killTime: message.at, end: frames.at(-1).time, terrain, name: message.name,
    scene: { name: message.name, deed: sceneDeed(message.kind, message.value), still, focus: message.focus, actor: message.actor } };
}

/**
 * A place for a standing camera that sees `focus` = [x, y, z, r]: around it at an easy height, as far
 * as the size asks for, where the view is freest. `raycast(origin, direction, distance)` returns a hit
 * `{ t }` or null; `from` (the acting player) breaks ties, so the picture shows both sides.
 */
export function standingView([x, y, z, r], { raycast, solidAt = () => false, from = null }) {
  let best = null;
  const distance = Math.max(5.5, r * 2.1);
  const toward = from ? Math.atan2(from.x - x, from.z - z) : 0;
  for (const rise of [0.42, 0.75, 0.2]) for (let k = 0; k < 12; k++) {
    // A little off the line between them, so neither hides the other.
    const turn = toward + 0.6 + k * Math.PI / 6;
    const direction = { x: Math.sin(turn) * Math.cos(rise), y: Math.sin(rise), z: Math.cos(turn) * Math.cos(rise) };
    // The subject may stand in its own light (a building): look from its rim outwards.
    const rim = Math.min(r, distance - 3);
    const origin = { x: x + direction.x * rim, y: y + direction.y * rim, z: z + direction.z * rim };
    const hit = raycast(origin, direction, distance - rim);
    const reach = rim + Math.max(0, (hit ? hit.t - 0.4 : distance - rim));
    const at = { x: x + direction.x * reach, y: y + direction.y * reach, z: z + direction.z * reach };
    if (solidAt(Math.floor(at.x), Math.floor(at.y), Math.floor(at.z))) continue;
    const score = reach / distance - Math.min(k, 12 - k) * 0.02 - (rise === 0.42 ? 0 : 0.08);
    if (!best || score > best.score) best = { ...at, score };
  }
  best ??= { x, y: y + distance, z: z + 0.01 };
  const dx = x - best.x, dy = y - best.y, dz = z - best.z;
  return { x: best.x, y: best.y, z: best.z, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

/** Plays the room's scene for this player and tells the HUD how long to hold the result back. */
export class MatchScene {
  constructor({ killcam, reducedMotion = () => false, cosmeticsOf = () => null }) {
    this.killcam = killcam;
    this.reducedMotion = reducedMotion;
    this.cosmeticsOf = cosmeticsOf;
    this.clip = null;
    /** `match.scene.from` of the scene this player is through with. */
    this.seen = null;
    this.plan = null;
  }

  /** The server's `scene` message. Nothing to show it with, or a clip that makes no sense: straight to the result. */
  receive(message) {
    if (!this.plan || this.seen === this.plan.from || this.clip) return false;
    try {
      const clip = sceneClip(message, { base: this.killcam.history.terrain, cosmeticsOf: this.cosmeticsOf });
      // A still camera for everyone who asked for less motion.
      if (this.reducedMotion()) { clip.scene.still = true; clip.killer = null; }
      this.clip = clip;
      if (this.killcam.play(clip)) return true;
    } catch (error) { console.warn('[vb] match scene', error); }
    this.end();
    return false;
  }

  /** Is the result still to wait? Called with every snapshot; ends the scene when its time is up. */
  holds(match, serverNow) {
    const plan = match?.phase === 'post' && Number.isFinite(match.scene?.until) ? match.scene : null;
    this.plan = plan;
    if (!plan) { this.end(); this.seen = null; return false; }
    if (this.seen === plan.from) return false;
    const over = this.clip ? !this.killcam.plays(this.clip) : serverNow > plan.from + LATE_MS;
    // The vote may already have started the next match: the result comes first then.
    const cut = Number.isFinite(match.phaseEndsAt) && match.phaseEndsAt - serverNow < (match.continuation?.maps?.length ? SCENE.voteMs : SCENE.resultMs);
    if (!over && !cut && serverNow < plan.until) return true;
    this.end();
    this.seen = plan.from;
    return false;
  }

  end() {
    const clip = this.clip;
    this.clip = null;
    if (clip && this.killcam.plays(clip)) this.killcam.stop();
  }
}
