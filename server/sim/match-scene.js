// The scene of the match, server side (shared/match-scene.js holds the scores and the wire format).
// Every second tick writes the poses into a fixed ring; events, block edits and hull rows are kept by
// reference, since every tick builds them anew. A moment that beats the best one so far is cut out of
// the ring once its tail has played. From then on every voxel that changes around it is remembered as
// it was, so the clip can be shown on its own terrain minutes later. One clip leaves the room, after
// the match is over.
import { INTERACT_KINDS } from '../../shared/interact-anim.js';
import { REPLAY_EVENT_KINDS, killcamWeaponAllowed } from '../../shared/killcam-rules.js';
import {
  BODY_SERIES, HULL_FACTS, HULL_SERIES, SCENE, SCENE_CHAIN_MS, SCENE_MODES, SCENE_SCORES,
  countScore, defuseScore, encodeCells, encodeSeries, longScore,
} from '../../shared/match-scene.js';
import { COLLAPSE_WEAPON, STRUCTURE_EVENT_KINDS } from '../../shared/structure.js';
import { vehicleDef } from '../../shared/vehicle-defs.js';
import { normalizeAttachments } from '../../shared/weapon-attachments.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { TICK_MS } from '../protocol/admission.js';

const FRAMES = Math.ceil(SCENE.ringMs / (TICK_MS * SCENE.everyTicks));
const ROWS = 64, COLS = BODY_SERIES.length, STRIDE = ROWS * COLS;
const COL = Object.fromEntries(BODY_SERIES.map(([key], i) => [key, i]));
/** Voxels changed within the ring's time; more than this and moments older than the newest edits are not cut. */
const JOURNAL = 30_000;
const EVENT_KINDS = new Set([...REPLAY_EVENT_KINDS, ...STRUCTURE_EVENT_KINDS]);
const STRUCTURAL = new Set(STRUCTURE_EVENT_KINDS);
/** Modes whose last kill decides the match; Conquest ends on tickets and flags. */
const FINAL_KILL_MODES = new Set(['tdm', 'fun', 'gungame']);

const NONE = Object.freeze([]);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round2 = value => Math.round(value * 100) / 100;

/** The hull has stood empty and still since `old`: the older row serves again, so most of the ring's hulls are one object. */
function parked(old, row) {
  if (old === undefined || old.id !== row.id || old.x !== row.x || old.z !== row.z || old.y !== row.y || old.yaw !== row.yaw
    || old.hp !== row.hp || row.hp <= 0 || old.team !== row.team || row.occupantId !== undefined || old.occupantId !== undefined) return false;
  for (const seat in row.seatOccupants) if (row.seatOccupants[seat] != null) return false;
  return true;
}

/** Where an event happened, or null. */
function eventPoint(event) {
  const at = Array.isArray(event.o) ? event.o : Array.isArray(event.pos) ? event.pos
    : Number.isFinite(event.vx) ? [event.vx, event.vy, event.vz] : [event.x, event.y, event.z];
  return Number.isFinite(at[0]) && Number.isFinite(at[2]) ? { x: at[0], z: at[2] } : null;
}

export class MatchSceneRecorder {
  /** A recorder for the engine's mode, or null where no scene is shown. */
  static for(engine) {
    return SCENE_MODES.includes(engine.mode?.mode) && engine.mode.variant !== 'invasion' ? new MatchSceneRecorder(engine) : null;
  }

  constructor(engine) {
    this.engine = engine;
    this.poses = new Float32Array(FRAMES * STRIDE);
    this.frames = new Array(FRAMES).fill(null);
    this.reset();
    const world = engine.world;
    if (world && Object.hasOwn(world, 'beforeCellChange')) world.beforeCellChange = (i, block, shape) => this.cellChanging(i, block, shape);
  }

  reset() {
    this.frames.fill(null);
    /** Snapshots seen, frames written and what the ticks between two frames brought. */
    this.serial = this.count = 0;
    this.events = []; this.blocks = [];
    this.roster = null;
    this.hullRows = [];
    /** Edits of the ring's time as flat [serial, index, block, shape, ...]; those up to `lost` were dropped. */
    this.journal = [];
    this.lost = 0;
    /** The running kill chains per player, and per whoever brought a structure down. */
    this.chains = new Map();
    this.pending = this.best = this.writing = null;
    /** `match.scene` while a scene is due or on: { from, until } on the server clock. */
    this.plan = null;
    this.endedAt = null;
    this.done = false;
  }

  // --- every tick ------------------------------------------------------------

  /** Take one finished tick. Returns the scene to send to the room, once, a beat after the match has ended. */
  record(snapshot) {
    if (this.endedAt !== null && snapshot.match?.phase !== 'post') this.reset();
    let scene = null;
    if (!this.done) {
      const now = snapshot.now;
      this.serial++;
      if (snapshot.blocks.length) this.blocks.push(snapshot.blocks);
      if (snapshot.events.length) this.events.push(snapshot.events);
      if (this.serial % SCENE.everyTicks === 0) this.writeFrame(snapshot);
      if (this.endedAt === null && snapshot.events.length) this.judge(snapshot);
      const due = this.endedAt !== null && now >= this.endedAt + SCENE.beatMs;
      // The match's own last moment plays as much of its tail as the beat allowed.
      if (this.pending && (due || now >= this.pending.end)) this.cut();
      if (this.endedAt !== null && !this.pending) scene = this.write(now, due);
    }
    if (this.plan) snapshot.match.scene = this.plan;
    return scene;
  }

  /** After the match: write the best clip a part per tick, and hand it over once the beat is over. */
  write(now, due) {
    const clip = this.best;
    if (clip && !(this.writing ??= this.parts(clip)).next().done) return null;
    if (clip && !due) return null;
    const scene = clip && this.message(clip);
    this.plan = scene ? { from: this.plan.from, until: Math.round(now + scene.until - scene.from + 800) } : null;
    this.finish();
    return scene;
  }

  /** Nothing more to record in this match. */
  finish() {
    this.done = true;
    this.best = this.pending = this.roster = this.writing = null;
    this.frames.fill(null);
    this.events = []; this.blocks = []; this.journal = [];
    this.hullRows = []; this.chains.clear();
  }

  writeFrame(snapshot) {
    const rows = snapshot.players, count = Math.min(ROWS, rows.length);
    let roster = this.roster;
    if (!roster || roster.ids.length !== count) roster = null;
    else for (let i = 0; i < count; i++) if (roster.ids[i] !== rows[i].id) { roster = null; break; }
    if (!roster) {
      const ids = rows.slice(0, count).map(row => row.id);
      roster = this.roster = { ids, entities: ids.map(id => this.engine.entities.get(id) ?? null) };
    }
    const slot = this.count % FRAMES, out = this.poses;
    let at = slot * STRIDE, seats = null;
    for (let i = 0; i < count; i++, at += COLS) {
      const row = rows[i];
      out[at] = row.x; out[at + 1] = row.y; out[at + 2] = row.z; out[at + 3] = row.yaw; out[at + 4] = row.pitch;
      out[at + 5] = (row.state === 'alive' ? 1 : 0) | (row.firing ? 2 : 0) | (row.ads ? 4 : 0) | (row.reloading ? 8 : 0)
        | (row.deploying ? 16 : 0) | (row.grenadeHandling ? 32 : 0) | (row.crouch ? 64 : 0) | (row.grounded ? 128 : 0)
        | (row.vaulting ? 256 : 0) | (row.swimming ? 512 : 0);
      out[at + 6] = row.weapon; out[at + 7] = row.hp; out[at + 8] = row.adsT; out[at + 9] = row.scopeZoom; out[at + 10] = row.proneT;
      out[at + 11] = row.leanT; out[at + 12] = row.moveSpeed; out[at + 13] = row.charge; out[at + 14] = row.quarryBlock || 0;
      out[at + 15] = row.interaction ? INTERACT_KINDS.indexOf(row.interaction.kind) + 1 : 0;
      out[at + 16] = row.interaction ? row.interaction.progress : 0;
      if (row.vehicleId !== null) (seats ??= []).push(row.id, row.vehicleId, row.vehicleSeatId);
    }
    let hulls = null;
    if (snapshot.vehicles.length) {
      // The fleet keeps its order, so a hull's last row is at the same place.
      const rows = snapshot.vehicles, known = this.hullRows;
      hulls = new Array(rows.length);
      for (let i = 0; i < rows.length; i++) hulls[i] = parked(known[i], rows[i]) ? known[i] : rows[i];
      this.hullRows = hulls;
    }
    this.frames[slot] = { serial: this.serial, time: snapshot.now, roster, seats, hulls, smoke: snapshot.smokeFields,
      events: this.events.length ? this.events : NONE, blocks: this.blocks.length ? this.blocks : NONE };
    if (this.events.length) this.events = [];
    if (this.blocks.length) this.blocks = [];
    this.count++;
    // Drop the edits no frame of the ring reaches back to, in one go now and then.
    const oldest = this.frames[this.count % FRAMES]?.serial ?? 0, journal = this.journal;
    if (journal.length > 4096 && this.count % 32 === 0 && journal[0] <= oldest) {
      let from = 0;
      while (from < journal.length && journal[from] <= oldest) from += 4;
      journal.splice(0, from);
    }
  }

  /** world.beforeCellChange: the cell still holds `block` and `shape`. */
  cellChanging(i, block, shape) {
    if (this.done) return;
    // The edit reaches the clients with the next snapshot.
    const journal = this.journal;
    if (journal.length >= JOURNAL * 4) { this.lost = journal.at(-4); journal.length = 0; }
    journal.push(this.serial + 1, i, block, shape);
    if (this.best) this.pin(this.best, i, block, shape);
  }

  /** Remember a cell near the clip as it was; too many of them and the scene is given up. */
  pin(clip, i, block, shape) {
    if (clip.cells.has(i) || !this.near(clip.points, i)) return;
    clip.cells.set(i, { i, v: block, s: shape?.code });
    if (clip.cells.size > SCENE.maxChangedCells && clip === this.best) this.best = null;
  }

  near(points, i) {
    const { sx, sz } = this.engine.world.dimensions;
    const x = i % sx, z = Math.floor(i / sx) % sz, reach = SCENE.terrainRadius ** 2;
    for (const p of points) if ((p.x - x) ** 2 + (p.z - z) ** 2 <= reach) return true;
    return false;
  }

  // --- what was it worth -----------------------------------------------------

  judge(snapshot) {
    const { events, now } = snapshot, mode = this.engine.mode;
    let end = null, final = null;
    for (const event of events) if (event.kind === 'match_end') end = event;
    if (end && (FINAL_KILL_MODES.has(mode.mode) || events.some(e => e.kind === 'round_end' && e.reason === 'elimination'))) {
      for (const event of events) {
        if (event.kind === 'kill' && event.killer && (event.killer === end.winner || mode.teamFor(event.killer) === end.winner)) final = event;
      }
    }
    for (const event of events) {
      if (event.kind === 'kill') this.judgeKill(event, now, event === final);
      else if (event.kind === 'vehicle_destroyed') this.judgeHull(event, now);
      else if (event.kind === 'bomb_defuse') this.judgeDefuse(event, snapshot);
    }
    if (!end) return;
    this.endedAt = now;
    const moment = this.pending ?? this.best;
    if (!moment) { this.finish(); return; }
    // The clip goes out after the beat; the clients hold the result back from now on, `until` at the latest.
    const from = Math.round(now + SCENE.beatMs);
    this.plan = { from, until: Math.round(from + moment.end - moment.start + 800) };
  }

  judgeKill(event, now, final) {
    const { entities, mode } = this.engine;
    const killer = entities.get(event.killer) ?? null, victim = entities.get(event.victim);
    this.chains.delete(event.victim);
    if (!victim || !killcamWeaponAllowed(event.w)) return;
    const collapse = event.w === COLLAPSE_WEAPON;
    if (!collapse && (!killer || killer === victim)) return;
    if (killer && killer !== victim && !mode.isEnemy(killer, victim)) return;
    const key = collapse ? `${COLLAPSE_WEAPON}:${event.killer}` : event.killer;
    let chain = this.chains.get(key);
    if (!chain || now - chain.at(-1).at > SCENE_CHAIN_MS) this.chains.set(key, chain = []);
    chain.push({ at: now, id: event.victim, x: victim.x, y: victim.y, z: victim.z });
    // Only what the scene can show counts.
    while (now - chain[0].at > SCENE.spanMs) chain.shift();
    const merits = [];
    if (collapse) merits.push(['collapse', chain.length, countScore(SCENE_SCORES.collapse, chain.length)]);
    else {
      merits.push(['multi', chain.length, countScore(SCENE_SCORES.multi, chain.length)]);
      if (Number.isFinite(event.dist) && killer.vehicleId == null) merits.push(['long', event.dist, longScore(event.dist)]);
      if (final) merits.push(['final', 1, SCENE_SCORES.final]);
    }
    this.consider({ merits, actor: killer, victims: chain.slice(), w: event.w, first: chain[0].at, last: now });
  }

  judgeHull(event, now) {
    const actor = this.engine.entities.get(event.attacker);
    if (!actor || actor.vehicleId != null || !event.crewKilled || this.engine.mode.teamFor(actor) === event.team) return;
    const worth = SCENE_SCORES.hull[vehicleDef(event.vehicleType)?.handling];
    if (!worth) return;
    const [x, y, z] = event.pos;
    this.consider({ merits: [['hull', event.vehicleType, worth + SCENE_SCORES.hull.crew * event.crewKilled]], actor,
      victims: [{ at: now, id: null, x, y, z }], hull: event.vehicleId, w: '', first: now, last: now });
  }

  judgeDefuse(event, snapshot) {
    const actor = this.engine.entities.get(event.id), bomb = snapshot.match?.bomb;
    if (!actor || !Number.isFinite(bomb?.explodeAt)) return;
    const left = Math.max(0, bomb.explodeAt - snapshot.now) / 1000;
    this.consider({ merits: [['defuse', round2(left), defuseScore(left)]], actor, still: true,
      victims: [{ at: snapshot.now, id: null, x: bomb.x ?? actor.x, y: bomb.y ?? actor.y, z: bomb.z ?? actor.z }],
      w: '', first: snapshot.now - 1500, last: snapshot.now });
  }

  /** Keep the moment if it beats the best one; the ring is cut when its tail has played. */
  consider(moment) {
    const merits = moment.merits.filter(([, , score]) => score > 0).sort((a, b) => b[2] - a[2]);
    if (!merits.length) return;
    const score = merits[0][2] + SCENE_SCORES.extra * (merits.length - 1);
    if (score < SCENE_SCORES.enough) return;
    const rank = score + (moment.actor && !moment.actor.bot ? SCENE_SCORES.human : 0);
    if (rank <= Math.max(this.pending?.rank ?? 0, this.best?.rank ?? 0)) return;
    const { first, last } = moment;
    this.pending = { ...moment, kind: merits[0][0], value: merits[0][1], score, rank,
      actorId: moment.actor ? String(moment.actor.id) : null,
      start: Math.min(last - SCENE.minLeadMs, Math.max(first - SCENE.leadMs, last - SCENE.spanMs)), end: last + SCENE.tailMs };
  }

  // --- cutting the clip ------------------------------------------------------

  /** Copy the pending moment out of the ring; from here on its terrain is watched. */
  cut() {
    const moment = this.pending;
    this.pending = null;
    const frames = [];
    let from = Math.max(0, this.count - FRAMES);
    while (from < this.count && this.frames[from % FRAMES].time < moment.start) from++;
    const poses = new Float32Array((this.count - from) * STRIDE);
    for (let n = from; n < this.count; n++) {
      const slot = n % FRAMES;
      poses.set(this.poses.subarray(slot * STRIDE, (slot + 1) * STRIDE), frames.length * STRIDE);
      frames.push(this.frames[slot]);
    }
    if (frames.length < 2 || frames.at(-1).time - frames[0].time < 1500) return;
    // Some edits since the first frame are no longer known: the terrain would be wrong.
    if (this.lost > frames[0].serial) return;
    const people = new Map();
    for (const { roster } of frames) roster.ids.forEach((id, i) => {
      const entity = roster.entities[i];
      if (entity) people.set(id, { name: entity.name, bot: !!entity.bot, team: entity.team ?? null, loadout: entity.weaponLoadout ?? null });
    });
    const clip = { ...moment, actor: null, name: moment.actor?.name ?? '', frames, poses, people, cells: new Map() };
    clip.structure = clip.kind === 'collapse' ? this.structureOf(clip) : null;
    clip.points = this.pointsOf(clip);
    const start = frames[0].serial, journal = this.journal;
    this.best = clip;
    for (let k = 0; k < journal.length && this.best; k += 4) {
      if (journal[k] > start) this.pin(clip, journal[k + 1], journal[k + 2], journal[k + 3]);
    }
  }

  /** The largest structure that came down near the victims: { x, y, z, r }. */
  structureOf(clip) {
    const victim = clip.victims.at(-1);
    let best = null;
    for (const frame of clip.frames) for (const events of frame.events) for (const event of events) {
      if ((event.kind !== 'creak' && event.kind !== 'collapse') || !Array.isArray(event.b) || !event.b.length) continue;
      const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < event.b.length; i += 4) for (let k = 0; k < 3; k++) {
        low[k] = Math.min(low[k], event.b[i + k]); high[k] = Math.max(high[k], event.b[i + k] + 1);
      }
      const at = { x: event.o[0] + (low[0] + high[0]) / 2, y: event.o[1] + (low[1] + high[1]) / 2, z: event.o[2] + (low[2] + high[2]) / 2,
        r: Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2, n: event.n };
      if (flat(at, victim) <= at.r + 24 && !(best?.n >= at.n)) best = at;
    }
    return best;
  }

  /** Places the scene's surroundings are kept around: the player's path, the victims and the way between. */
  pointsOf(clip) {
    const points = clip.victims.map(({ x, z }) => ({ x, z }));
    if (clip.structure) points.push({ x: clip.structure.x, z: clip.structure.z });
    if (clip.actorId !== null && clip.kind !== 'collapse') {
      const last = clip.victims.at(-1);
      for (const k of [0, clip.frames.length >> 1, clip.frames.length - 1]) {
        const at = this.poseIn(clip, clip.actorId, k);
        if (!at) continue;
        points.push({ x: at[COL.x], z: at[COL.z] });
        const steps = Math.min(6, Math.floor(flat(last, points.at(-1)) / SCENE.terrainRadius));
        for (let s = 1; s <= steps; s++) points.push({ x: last.x + (at[COL.x] - last.x) * s / (steps + 1), z: last.z + (at[COL.z] - last.z) * s / (steps + 1) });
      }
    }
    // Those close together cover the same ground.
    return points.filter((p, i) => !points.slice(0, i).some(q => flat(p, q) < 12));
  }

  /** A body's pose columns in the clip's k-th frame, or null. */
  poseIn(clip, id, k) {
    const i = clip.frames[k]?.roster.ids.indexOf(id) ?? -1;
    return i < 0 ? null : clip.poses.subarray(k * STRIDE + i * COLS, k * STRIDE + (i + 1) * COLS);
  }

  /** Through the player's eye if they lived through it and looked at what they did, else a camera standing by. */
  viewOf(clip) {
    if (clip.still || clip.kind === 'collapse' || clip.actorId === null) return 'still';
    const { frames } = clip;
    for (let k = 0; k < frames.length && frames[k].time <= clip.last; k++) {
      const pose = this.poseIn(clip, clip.actorId, k);
      if (!pose || !(pose[COL.flags] & 1)) return 'still';
    }
    let seen = 0;
    for (const victim of clip.victims) {
      let k = 0;
      while (k < frames.length - 1 && frames[k + 1].time < victim.at) k++;
      if (frames[k].seats?.includes(clip.actorId)) { seen++; continue; }
      const p = this.poseIn(clip, clip.actorId, k), dx = victim.x - p[COL.x], dz = victim.z - p[COL.z], far = Math.hypot(dx, dz);
      if (far < 3 || (-Math.sin(p[COL.yaw]) * dx - Math.cos(p[COL.yaw]) * dz) / far > 0.6) seen++;
    }
    return seen * 2 > clip.victims.length ? 'eye' : 'still';
  }

  // --- the wire --------------------------------------------------------------

  /** Writes `clip.wire`, a part per step: all at once it would hold up every room for tens of milliseconds. */
  *parts(clip) {
    const { frames, points } = clip, victim = clip.victims.at(-1);
    const apart = p => { let best = Infinity; for (const q of points) best = Math.min(best, flat(p, q)); return best; };
    const principals = new Set([clip.actorId, ...clip.victims.map(v => v.id)].filter(id => id != null));
    // The clip's own edits, and room for the cells that changed since (those are written last).
    const blocks = [], blockCounts = [];
    frames.forEach((frame, k) => {
      const before = blocks.length;
      // The first frame is the terrain the clip opens on.
      if (k) for (const rows of frame.blocks) for (const row of rows) if (this.near(points, row.i)) blocks.push(row);
      blockCounts.push(blocks.length - before);
    });
    const wire = clip.wire = { blocks: { n: encodeSeries(blockCounts), ...encodeCells(blocks) }, bodies: [], hulls: [], events: [], smoke: [] };
    let room = SCENE.maxBytes - 6000 - JSON.stringify(wire).length - 6 * clip.cells.size;
    yield;
    const events = [];
    frames.forEach((frame, k) => {
      for (const list of frame.events) for (const event of list) {
        if (!EVENT_KINDS.has(event.kind)) continue;
        const own = principals.has(event.id) || principals.has(event.killer) || principals.has(event.attacker) || principals.has(event.victim);
        const at = own ? null : eventPoint(event), distance = own ? 0 : at ? apart(at) : Infinity;
        // A body the scene keeps may have fired a round that is told without a place.
        if (STRUCTURAL.has(event.kind) ? distance <= SCENE.terrainRadius * 2 : distance <= SCENE.bodyRadius || event.kind === 'projectileUpdate') {
          events.push({ k, event, order: events.length, distance: STRUCTURAL.has(event.kind) ? -1 : Math.min(60, distance) });
        }
      }
    });
    // Nearest first until their share is used, then back in their order.
    let share = Math.min(60_000, room / 2);
    wire.events = events.sort((a, b) => a.distance - b.distance || a.order - b.order).filter(({ event }) => (share -= JSON.stringify(event).length + 6) > 0)
      .sort((a, b) => a.order - b.order).map(({ k, event }) => [k, event]);
    let last = '[]';
    frames.forEach((frame, k) => {
      const text = JSON.stringify(frame.smoke ?? []);
      if (text !== last) wire.smoke.push([k, frame.smoke]);
      last = text;
    });
    room -= JSON.stringify([wire.events, wire.smoke]).length;
    yield;
    // How close each body and hull came, looked at a few times a second.
    const bodies = new Map(), hulls = new Map();
    const note = (map, id, distance) => { if (!(map.get(id) <= distance)) map.set(id, distance); };
    for (let k = 0; k < frames.length; k += 12) {
      frames[k].roster.ids.forEach((id, i) => {
        const at = k * STRIDE + i * COLS;
        note(bodies, id, principals.has(id) ? -1 : apart({ x: clip.poses[at], z: clip.poses[at + 2] }));
      });
      for (const row of frames[k].hulls ?? []) note(hulls, row.id, row.id === clip.hull ? -2 : apart(row));
      const seats = frames[k].seats ?? [];
      for (let s = 0; s < seats.length; s += 3) if (principals.has(seats[s])) note(hulls, seats[s + 1], -1);
    }
    const nearest = (map, reach, most, tracks, out) => [...map].filter(([, d]) => d <= reach).sort((a, b) => a[1] - b[1]).slice(0, most)
      .map(([id, distance]) => ({ id, distance, tracks, out }));
    const queue = [...nearest(bodies, SCENE.bodyRadius, 24, this.bodyTracks, wire.bodies),
      ...nearest(hulls, SCENE.hullRadius, 10, this.hullTracks, wire.hulls)].sort((a, b) => a.distance - b.distance);
    yield;
    for (const [n, { id, tracks, out }] of queue.entries()) {
      const wired = tracks.call(this, clip, id);
      room -= JSON.stringify(wired).length;
      if (room < 0) break;
      out.push(...wired);
      if (n % 2) yield;
    }
    const spread = Math.max(...clip.victims.map(v => flat(v, victim)));
    const focus = clip.structure ?? { x: victim.x, y: victim.y + 1, z: victim.z, r: clip.hull ? 6 : clip.still ? 2 : Math.max(3, Math.min(14, spread)) };
    wire.focus = [focus.x, focus.y, focus.z, focus.r].map(round2);
    wire.view = this.viewOf(clip);
    wire.time = encodeSeries(frames.map(frame => Math.round(frame.time - frames[0].time)));
  }

  /** The written clip with the terrain as it is needed now, at most SCENE.maxBytes long, or null. */
  message(clip) {
    const victim = clip.victims.at(-1);
    const scene = { t: 'scene', v: 1, name: clip.name, kind: clip.kind, value: clip.value, actor: clip.actorId, victim: victim.id, w: clip.w,
      at: clip.last, from: clip.frames[0].time, until: clip.frames.at(-1).time, ...clip.wire,
      cells: encodeCells([...clip.cells.values()].sort((a, b) => a.i - b.i)) };
    this.bytes = JSON.stringify(scene).length;
    return this.bytes <= SCENE.maxBytes ? scene : null;
  }

  /** One body: an unbroken run of frames each, since someone may leave and return within the clip. */
  bodyTracks(clip, id) {
    const who = clip.people.get(id), tracks = [];
    for (let k = 0; k < clip.frames.length; k++) {
      const pose = this.poseIn(clip, id, k);
      if (!pose) continue;
      if (tracks.at(-1)?.end !== k) tracks.push({ start: k, poses: [], seats: [] });
      const track = tracks.at(-1), seats = clip.frames[k].seats, s = seats ? seats.indexOf(id) : -1;
      const seat = s >= 0 && s % 3 === 0 ? [seats[s + 1], seats[s + 2]] : null;
      if ((track.seats.at(-1)?.[1] ?? null) !== (seat?.[0] ?? null) || (track.seats.at(-1)?.[2] ?? null) !== (seat?.[1] ?? null)) track.seats.push([k, ...(seat ?? [null, null])]);
      track.poses.push(pose); track.end = k + 1;
    }
    return tracks.map(({ start, poses, seats }) => {
      const slots = new Set(poses.map(pose => pose[COL.weapon])), guns = {};
      for (const slot of slots) if (who?.loadout?.[WEAPON_IDS[slot]]) guns[slot] = normalizeAttachments(WEAPON_IDS[slot], who.loadout[WEAPON_IDS[slot]]);
      return { id, name: who?.name ?? id, team: who?.team ?? null, start, ...(seats.length ? { seats } : {}), ...(Object.keys(guns).length ? { guns } : {}),
        c: Object.fromEntries(BODY_SERIES.map(([key, scale], c) => [key, encodeSeries(poses.map(pose => Math.round(pose[c] * scale)))])) };
    });
  }

  hullTracks(clip, id) {
    const tracks = [];
    clip.frames.forEach((frame, k) => {
      const row = frame.hulls?.find(hull => hull.id === id);
      if (!row) return;
      if (tracks.at(-1)?.end !== k || tracks.at(-1).rows[0].type !== row.type) tracks.push({ start: k, rows: [] });
      tracks.at(-1).rows.push(row); tracks.at(-1).end = k + 1;
    });
    return tracks.map(({ start, rows }) => {
      const facts = [];
      let known = {};
      rows.forEach((row, k) => {
        let change = null;
        for (const key of HULL_FACTS) {
          const text = JSON.stringify(row[key]);
          if (text !== known[key]) { known[key] = text; (change ??= {})[key] = row[key] ?? null; }
        }
        if (change) facts.push([k, change]);
      });
      const series = HULL_SERIES.filter(([key]) => rows.some(row => row[key] !== undefined));
      const mounts = (rows[0].mounts ?? []).map((mount, m) => ({ rest: mount.slice(2),
        yaw: encodeSeries(rows.map(row => Math.round((row.mounts?.[m]?.[0] ?? 0) * 1000))),
        pitch: encodeSeries(rows.map(row => Math.round((row.mounts?.[m]?.[1] ?? 0) * 1000))) }));
      return { id, type: rows[0].type, start, facts, ...(mounts.length ? { mounts } : {}),
        c: Object.fromEntries(series.map(([key, scale]) => [key, encodeSeries(rows.map(row => Math.round((row[key] ?? 0) * scale)))])) };
    });
  }
}
