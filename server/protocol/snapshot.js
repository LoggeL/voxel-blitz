import { normalizeCosmeticLoadout } from '../../shared/career.js';
import { normalizeAttachments } from '../../shared/weapon-attachments.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { canQuarryBlock } from '../../shared/quarry-rules.js';
import { INTERACT_KINDS } from '../../shared/interact-anim.js';
import { medkitRemaining } from '../../shared/medkit.js';
import { medkitRulesOf } from '../sim/medkit.js';
import { GRENADE_TYPE_IDS } from '../../shared/grenade-rules.js';
import {
  DEFAULT_MODE_ID,
  MAX_CREDITS,
  isTeamId,
} from '../../shared/modes.js';
import { isRecord } from './admission.js';
import { copyBlockDamage } from './block-damage.js';
import { POWERUP_RULES, POWERUP_TYPES } from '../../shared/powerups.js';
import { copySmokeFields } from '../../shared/smoke-rules.js';
import { MOLOTOV_FIRE } from '../../shared/molotov-rules.js';
import { KIT_IDS } from '../../shared/conquest-contract.js';
import { encodeTitanfallPlayer } from '../../shared/titan-contract.js';
import { TICK_DELTAS, TICK_NESTED, TICK_ROWS, isPlainRecord } from '../../shared/networking.js';

const D2 = 100, D3 = 1000;

function round(v, d) {
  return Number.isFinite(v) ? Math.round(v * d) / d : 0;
}

function ammoCopy(values) {
  const src = Array.isArray(values) ? values : [];
  return WEAPON_IDS.map((_, i) => {
    const value = src[i];
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  });
}

function grenadeCopy(values) {
  const src = Array.isArray(values) ? values : [];
  return GRENADE_TYPE_IDS.map((_, i) => {
    const value = src[i];
    return Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0;
  });
}

function weaponSlot(value) {
  const slot = Number.isFinite(value) ? Math.trunc(value) : 0;
  return Math.max(0, Math.min(WEAPON_IDS.length - 1, slot));
}

// Any real weapon, not only purchasable ones: kit-only gadgets (the Conquest
// STINGER) have no shop price but must reach the client's owned list.
const KNOWN_WEAPONS = new Set(WEAPON_IDS);

export function ownedWeapons(values) {
  if (values === undefined) return WEAPON_IDS.slice();
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const owned = [];
  for (const value of values) {
    if (KNOWN_WEAPONS.has(value) && !seen.has(value)) {
      seen.add(value);
      owned.push(value);
    }
  }
  return owned;
}

function interactionCopy(value) {
  // The hold kinds the client animates (shared/interact-anim.js): S&D plant / defuse,
  // Bastion repair, Conquest revive / repair and map-event points.
  if (!isRecord(value) || !INTERACT_KINDS.includes(value.kind)) return null;
  return {
    kind: value.kind,
    site: typeof value.site === 'string' ? value.site : null,
    progress: round(Math.max(0, Math.min(1, Number.isFinite(value.progress) ? value.progress : 0)), D3),
  };
}

// `ancestors` holds the objects on the current copy path (a cycle copies as
// null); a shallow array beats allocating a WeakSet per call every tick.
function wireCopy(value, ancestors = []) {
  if (value == null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'object' || ancestors.includes(value)) return null;
  ancestors.push(value);
  let copy;
  if (Array.isArray(value)) copy = value.map((item) => wireCopy(item, ancestors));
  else {
    copy = {};
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) copy[keys[i]] = wireCopy(value[keys[i]], ancestors);
  }
  ancestors.pop();
  return copy;
}

const percent = value => Math.round(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100);
/** A flag that is either a boolean or an "until" timestamp. */
const activeFlag = (value, nowMs) => value === true || (Number.isFinite(value) && value > nowMs) ? 1 : 0;

/**
 * Conquest player row `cq` (see decodeConquestPlayer): [kitIndex(-1 none),
 * squadId, down, spotted, restricted tenths of a second, lockProgress 0..100,
 * actionProgress 0..100, chute?]. Progress values arrive as 0..1 fractions.
 * The trailing chute state (1 canopy, 2 ejection seat) is only appended while
 * airborne under it, so grounded rows keep their 7 entries.
 */
export function conquestPlayerRow(p, nowMs) {
  const cq = p.conquest;
  const restrictedMs = Number.isFinite(cq.restrictedMs) ? Math.max(0, cq.restrictedMs) : 0;
  const row = [
    KIT_IDS.indexOf(cq.kit),
    Math.max(0, Math.trunc(cq.squad) || 0),
    activeFlag(cq.down, nowMs),
    activeFlag(cq.spotted, nowMs),
    Math.min(9999, Math.ceil(restrictedMs / 100)),
    percent(p.lockProgress),
    percent(cq.actionProgress),
  ];
  if (p.chute === 1 || p.chute === 2) row.push(p.chute);
  return row;
}

/** Conquest per-player counters `cqs`: [objectiveScore, vehiclesDestroyed, revives, captures]. */
export function conquestStatsRow(p) {
  const stats = Array.isArray(p.conquest?.stats) ? p.conquest.stats : [];
  return [0, 1, 2, 3].map(i => Math.max(0, Math.trunc(stats[i]) || 0));
}

/** One contracted player row (key order is the wire order). */
function playerRow(p, nowMs) {
  const row = {
    id: String(p.id),
    vehicleId: typeof p.vehicleId === 'string' ? p.vehicleId : null,
    vehicleSeatId: typeof p.vehicleId === 'string' && typeof p.vehicleSeatId === 'string' ? p.vehicleSeatId : null,
    name: String(p.name),
    cosmetics: normalizeCosmeticLoadout(p.cosmetics),
    x: round(p.x, D2),
    y: round(p.y, D2),
    z: round(p.z, D2),
    yaw: round(p.yaw, D3),
    pitch: round(p.pitch, D3),
    hp: round(p.hp, 1),
    medkit: {
      // 0..1 for the classic kit, 0..BANDAGE_RULES.count bandages in Conquest.
      remaining: medkitRemaining(p.medkit, medkitRulesOf(p)),
      active: !!p.medkit?.active,
      progress: round(Math.max(0, Math.min(1, (p.medkit?.elapsed || 0) / medkitRulesOf(p).seconds)), D3),
      ack: Number.isSafeInteger(p.medkit?.ack) ? p.medkit.ack : 0,
    },
    armor: round(Math.max(0, Math.min(POWERUP_RULES.maxArmor, Number.isFinite(p.armor) ? p.armor : 0)), 1),
    burning: round(Math.max(0, p.burning || 0, p.molotovBurning || 0), D3),
    panic: round(Math.max(0, Math.min(1, Number.isFinite(p.panic) ? p.panic : 0)), D3),
    pain: round(Math.max(0, Math.min(1, Number.isFinite(p.pain) ? p.pain : 0)), D3),
    // Remaining pulse concussion; prediction scales its speed the way authority does.
    concussedMs: Number.isFinite(p.concussedUntil) ? Math.max(0, Math.round(p.concussedUntil - nowMs)) : 0,
    exhaustion: round(Math.max(0, Math.min(1, Number.isFinite(p.exhaustion) ? p.exhaustion : 0)), D3),
    breathReserve: round(Math.max(0, Math.min(1, Number.isFinite(p.breath?.reserve) ? p.breath.reserve : 1)), D3),
    breathExhausted: !!p.breath?.exhausted,
    breathReleasedFor: round(Math.max(0, Math.min(1, Number.isFinite(p.breath?.releasedFor) ? p.breath.releasedFor : 0)), D3),
    spawnProtected: !!p.spawnProtected,
    weapon: weaponSlot(p.weapon),
  };
  if (p.weaponLoadout) row.attachments = normalizeAttachments(WEAPON_IDS[weaponSlot(p.weapon)], p.weaponLoadout[WEAPON_IDS[weaponSlot(p.weapon)]]);
  row.score = p.score | 0;
  row.kills = p.kills | 0;
  row.deaths = p.deaths | 0;
  row.impulse = p.impulseSeq > 0 && [p.vx, p.vy, p.vz].every(Number.isFinite)
    ? { seq: p.impulseSeq, velocity: [round(p.vx, D2), round(p.vy, D2), round(p.vz, D2)] }
    : null;
  // Map portals move the authoritative body; prediction snaps on a new sequence.
  row.teleport = Number.isSafeInteger(p.teleportSeq) && p.teleportSeq > 0 ? p.teleportSeq : 0;
  row.swimming = !!p.swimming;
  row.ping = Number.isFinite(p.ping) ? Math.max(0, Math.round(p.ping)) : null;
  row.state = p.state === 'dead' ? 'dead' : 'alive';
  // Only dead players with an automatic respawn publish a deadline.
  // Round-based modes deliberately expose null instead of Infinity.
  row.respawnAt = p.state === 'dead' && Number.isFinite(p.respawnAt)
    ? round(p.respawnAt, 1)
    : null;
  row.firing = !!p.firing;
  row.ads = !!p.ads;
  row.adsT = round(Math.max(0, Math.min(1, p.adsT || 0)), D3);
  row.scopeZoom = p.input?.scopeZoom || 0;
  row.deploying = p.deployT > 0;
  row.grenadeHandling = !!p.input?.grenadeHandling;
  row.crouch = !!p.crouch;
  row.grounded = !!p.grounded;
  row.vaulting = !!p.vault;
  row.proneT = p.proneT || 0;
  row.leanT = round(p.leanT || 0, D3);
  row.moveSpeed = round(Math.hypot(p.vx || 0, p.vz || 0), D2);
  row.mag = ammoCopy(p.mag);
  row.reserve = ammoCopy(p.reserve);
  row.minigun = p.minigun ? { ...p.minigun } : undefined;
  row.reloading = !!p.reloading;
  row.reloadAck = p.reloadAck || 0;
  row.reloadState = p.reloading && p.reloadState ? { ...p.reloadState } : null;
  row.team = isTeamId(p.team) ? p.team : null;
  row.credits = Number.isFinite(p.credits)
    ? Math.max(0, Math.min(MAX_CREDITS, Math.trunc(p.credits)))
    : 0;
  row.owned = ownedWeapons(p.owned);
  if (p.tttKarma) row.karma = Math.round(p.tttKarma.base);
  if (p.chaosUpgrades) row.chaosUpgrades = { ...p.chaosUpgrades };
  if (isRecord(p.conquest)) {
    row.cq = conquestPlayerRow(p, nowMs); row.cqs = conquestStatsRow(p);
    // A live comm rose request (shared/conquest-comms.js encodeCommField), only while one stands.
    if (Array.isArray(p.conquest.comm)) row.cqc = p.conquest.comm.slice();
    // An FPV Engineer's drones left this life (shared/fpv-rules.js fpvDronesOf), only on his row.
    if (Number.isInteger(p.conquest.fpv)) row.cqf = p.conquest.fpv;
  }
  if (isRecord(p.titanfall)) row.tf = encodeTitanfallPlayer(p.titanfall);
  if (p.bastion) { row.bastion = { ...p.bastion }; row.bastionUpgrades = { ...p.bastionUpgrades }; }
  if (p.npcRole) {
    row.npcRole = p.npcRole; row.npcAttack = p.npcAttack;
    if (Number.isFinite(p.bodyScale) && p.bodyScale !== 1) row.npcScale = round(p.bodyScale, D3);
    if (p.npcVehicle) row.npcVehicle = true;
  }
  // On a moving deck (server/sim/deck-ride.js): [unit, x, y, z] in the deck's space, cm.
  if (p.deckRide) row.ride = [p.deckRide.n, Math.round(p.deckRide.x * 100), Math.round(p.deckRide.y * 100), Math.round(p.deckRide.z * 100)];
  row.bomb = !!p.bomb;
  row.interaction = interactionCopy(p.interaction);
  row.grenades = grenadeCopy(p.grenades);
  row.charge = round(Math.max(0, Math.min(1, Number.isFinite(p.charge) ? p.charge : 0)), D3);
  // Remote hands and late joins need the actual material even if they missed the grab.
  if (p.quarryBlock && p.charging && row.state === 'alive' && WEAPON_IDS[row.weapon] === 'quarry'
      && canQuarryBlock(p.quarryBlock)) {
    row.quarryBlock = p.quarryBlock;
    // The owner can discard held rows predating a new trigger press without
    // comparing the local clock against the server's charge timer.
    if (Number.isSafeInteger(p.input?.seq) && p.input.seq > 0) row.quarryInputSeq = p.input.seq;
  }
  return row;
}

/**
 * Player-row fields only the row's own client reads (its HUD, prediction and
 * weapon reconcile; remote avatars, killcam and spectating never do). The
 * authoritative tick keeps them on every row for rewards, coalescing and mode
 * views; only the socket text drops them from other players' rows, which keeps
 * a 24-32 player tick inside the 32 KiB permessage-deflate window.
 */
export const OWNER_ONLY_FIELDS = new Set([
  'medkit', 'reserve', 'reloadAck', 'reloadState', 'credits', 'grenades', 'impulse', 'teleport',
  'concussedMs', 'exhaustion', 'breathReserve', 'breathExhausted', 'breathReleasedFor', 'quarryInputSeq',
  'ride',
]);

function publicRow(row) {
  const pub = {};
  for (const key in row) if (!OWNER_ONLY_FIELDS.has(key)) pub[key] = row[key];
  return pub;
}

/** Do two wire values serialize alike? */
function sameWire(a, b) {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameWire(a[i], b[i])) return false;
    return true;
  }
  for (const key in b) if (b[key] !== undefined && a[key] === undefined) return false;
  for (const key in a) if (!sameWire(a[key], b[key])) return false;
  return true;
}

// A row is compared twice, as the newer and then as the older one: list it once.
const listed = new WeakMap();
function listOf(object) {
  let list = listed.get(object);
  if (!list) listed.set(object, list = { keys: Object.keys(object), values: Object.values(object) });
  return list;
}

/** What turns `before` into `after`, without the braces ('' = nothing). Format: shared/networking.js applyTickDiff. */
function objectDiff(before, after, nested = null, skip = null) {
  const a = listOf(before), b = listOf(after);
  let text = '', gone = null, aligned = a.keys.length === b.keys.length;
  for (let i = 0; i < b.keys.length; i++) {
    const key = b.keys[i], value = b.values[i];
    const old = a.keys[i] === key ? a.values[i] : (aligned = false, before[key]);
    if (old === value || skip?.has(key)) continue;
    if (value === undefined) { (gone ??= []).push(key); continue; }
    let json;
    if (nested?.[key] && isPlainRecord(value) && isPlainRecord(old)) {
      const inner = objectDiff(old, value, nested[key]);
      if (!inner) continue;
      json = `{${inner}}`;
    } else if (sameWire(old, value)) continue;
    else json = JSON.stringify(value);
    text += `${text ? ',"' : '"'}${key}":${json}`;
  }
  if (!aligned) for (let i = 0; i < a.keys.length; i++) {
    const key = a.keys[i];
    if (a.values[i] !== undefined && !(key in after) && !skip?.has(key)) (gone ??= []).push(key);
  }
  return gone ? `${text}${text ? ',' : ''}"-":${JSON.stringify(gone)}` : text;
}

function rowDiff(before, row, skip) {
  if (!before) return JSON.stringify(skip ? publicRow(row) : row);
  const changes = objectDiff(before, row, null, skip);
  return `{"id":${JSON.stringify(row.id)}${changes ? `,${changes}` : ''}}`;
}

const DIFFED_APART = new Set(['t', 'now', ...TICK_DELTAS, ...TICK_ROWS]);

/**
 * Serialize one tick for every recipient at once: `text` is JSON.stringify(tick)
 * with each player row stripped of its owner-only fields, and `spans` records
 * where each stripped row sits so tickTextFor can put one recipient's own full
 * row back. With `before`, the tick these recipients were sent last, the text is
 * the diff to it (shared/networking.js applyTickDiff).
 */
export function serializeTick(tick, before = null) {
  const rows = tick.players;
  if (!Array.isArray(rows)) return { text: JSON.stringify(tick), spans: null };
  if (before && !Array.isArray(before.players)) before = null;
  const spans = new Map();
  let text = '';
  const add = (key, json) => { text += `${text ? ',' : '{'}"${key}":${json}`; };
  const addPlayers = () => {
    const known = new Map(before?.players.map(row => [row?.id, row]));
    add('players', '[');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i], old = known.get(row?.id);
      const pub = isPlainRecord(row) ? rowDiff(old, row, OWNER_ONLY_FIELDS) : JSON.stringify(row) ?? 'null';
      if (i) text += ',';
      if (isPlainRecord(row)) spans.set(String(row.id), { start: text.length, end: text.length + pub.length, row, old, full: null });
      text += pub;
    }
    text += ']';
  };
  if (!before) {
    for (const key of Object.keys(tick)) {
      const json = key === 'players' ? null : JSON.stringify(tick[key]);
      if (key === 'players') addPlayers(); else if (json !== undefined) add(key, json);
    }
    return { text: `${text || '{'}}`, spans };
  }
  text = `{"t":"tick","d":1,"now":${JSON.stringify(tick.now)}`;
  for (const key of TICK_DELTAS) if (tick[key]?.length) add(key, JSON.stringify(tick[key]));
  addPlayers();
  if (Array.isArray(tick.vehicles) && !sameWire(before.vehicles, tick.vehicles)) {
    const known = new Map((before.vehicles ?? []).map(row => [row?.id, row]));
    add('vehicles', `[${tick.vehicles.map(row => rowDiff(known.get(row?.id), row, null)).join()}]`);
  }
  const rest = objectDiff(before, tick, TICK_NESTED, DIFFED_APART);
  return { text: `${text}${rest ? `,${rest}` : ''}}`, spans };
}

/** The tick text for one recipient: its own row, if it has one, keeps every field. */
export function tickTextFor(serialized, recipientId) {
  const span = serialized.spans?.get(String(recipientId));
  if (!span) return serialized.text;
  span.full ??= rowDiff(span.old, span.row, null);
  return serialized.text.slice(0, span.start) + span.full + serialized.text.slice(span.end);
}

function defaultMatchSnapshot() {
  return {
    mode: DEFAULT_MODE_ID,
    map: null,
    phase: 'live',
    phaseEndsAt: null,
    scores: null,
    winner: null,
    round: null,
    roundWinner: null,
    attackers: null,
    defenders: null,
    bomb: null,
  };
}

/**
 * Build one wire snapshot from live engine data.
 * Player rows carry the exact contracted field set; positions are 2-decimal,
 * angles 3-decimal so payloads stay small and floats stay finite.
 */
export function makeSnapshot(playersArr, blockDeltas, eventsArr, nowMs, match = undefined, blockDamage = [], powerups = [], fireFields = [], smokeFields = [], mines = [], dimensions = undefined, vehicles = []) {
  const matchSnapshot = match === undefined
    ? defaultMatchSnapshot()
    : (isRecord(match) ? wireCopy(match) : defaultMatchSnapshot());
  return {
    t: 'tick',
    vehicles: wireCopy(vehicles),
    mines: wireCopy(mines),
    smokeFields: copySmokeFields(smokeFields),
    now: round(nowMs, 1),
    match: matchSnapshot,
    players: (playersArr || []).map((p) => playerRow(p, nowMs)),
    // Engines clear these scratch arrays after broadcasting, so snapshots must
    // not retain either source array.
    // `s` (a shaped cell's code) only when there is one: other rows keep their bytes.
    blocks: (blockDeltas || []).map((b) => (b.s ? { i: b.i | 0, v: b.v | 0, s: String(b.s) } : { i: b.i | 0, v: b.v | 0 })),
    blockDamage: copyBlockDamage(blockDamage, dimensions),
    powerups: (Array.isArray(powerups) ? powerups : []).filter((pickup) =>
      pickup && typeof pickup.id === 'string' && Object.hasOwn(POWERUP_TYPES, pickup.type)
        && [pickup.x, pickup.y, pickup.z, pickup.expiresAt].every(Number.isFinite))
      .map(({ id, type, x, y, z, expiresAt }) => ({ id, type,
        x: round(x, D2), y: round(y, D2), z: round(z, D2), expiresAt: round(expiresAt, 1) })),
    fireFields: (Array.isArray(fireFields) ? fireFields : []).filter(field => field
      && typeof field.id === 'string'
      && [field.x, field.y, field.z, field.radius, field.createdAt, field.expiresAt].every(Number.isFinite))
      .slice(0, MOLOTOV_FIRE.maxFields)
      .map(({ id, ownerId, x, y, z, radius, createdAt, expiresAt, cells, cellSize }) => ({
        id, ownerId: String(ownerId || ''), x: round(x, D2), y: round(y, D2), z: round(z, D2),
        radius: round(radius, D2), createdAt: round(createdAt, 1), expiresAt: round(expiresAt, 1),
        // A coarser flame grid (the jet's bomb fire): bigger flames per cell.
        ...(Number.isFinite(cellSize) && cellSize !== 1 ? { cellSize: round(cellSize, D2) } : {}),
        cells: (Array.isArray(cells) ? cells : []).filter(cell => Array.isArray(cell)
          && cell.length === 3 && cell.every(Number.isFinite)).slice(0, MOLOTOV_FIRE.maxCells)
          .map(cell => cell.map(value => round(value, D2))),
      })),
    events: (eventsArr || []).slice(),
  };
}
