/**
 * Pure Conquest HUD read model. Every value here is derived from the
 * authoritative snapshot (match.conquest via decodeConquestMatch, player rows
 * via decodeConquestPlayer / decodeConquestStats, vehicle rows via
 * vehicleStatus and VEHICLE_WEAPON_META) or from server events. Nothing is
 * predicted, and hidden enemy positions are only exposed while spotted.
 */
import {
  CONQUEST_RULES, KITS, KIT_IDS, SCORE_LABELS, SCORE_POINTS, TEAM_DISPLAY, VEHICLE_TOPOLOGY,
  VEHICLE_WEAPON_META, COUNTERMEASURES, decodeConquestPlayer, decodeConquestStats, seatWeaponList,
  vehicleMountOrder, vehicleStatus,
} from '../../../shared/conquest-contract.js';
import {
  decodeConquestMatch, deployOptions, deployViewFromSnapshot, isBotId, oppositeTeam, parseSpawnChoice, resolveDeployChoice, teamSign,
} from '../../../shared/conquest.js';
import * as vehicleDefs from '../../../shared/vehicle-defs.js';
import { upgradeMountScale } from '../../../shared/vehicle-upgrades.js';
import { ARTILLERY_RULES, artilleryRackAmmo, artilleryRackPending } from '../../../shared/artillery-rules.js';
import { WEATHER_STATES } from '../../../shared/conquest-weather.js';
import { breakthroughFront, outsideFront, sectorRole } from '../../../shared/breakthrough.js';
import { vehicleHijackable } from '../../../shared/vehicle-seats.js';
import {
  KIT_ABILITY_LABELS, KIT_GADGET_LABELS, KIT_MENU_ORDER, KIT_ROLE_RULES, kitAbilityHint, kitUnlockLevel, kitUnlocked,
} from '../../../shared/conquest-kits.js';
import { RECON_GADGET_RULES } from '../../../shared/recon-gadgets.js';
import { SUPPLY_CRATE_RULES } from '../../../shared/supply-crates.js';
import { flagCacheTeam, inFlagCacheReach } from '../../../shared/flag-cache.js';
import { MAP_EVENT_SUPPORT, mapEventPointKey, usableMapEventPoint } from '../../../shared/conquest-map-events.js';
import { DEPOT_EVENT } from '../../../shared/map-events/depot.js';
import { WEAPON_NAMES } from './hud-support.js';
import { unitDisplayName } from '../invasion/unit-names.js';
import { heldOut, waveTag } from '../../../shared/invasion/extras/encore.js';
import { specialHull } from '../../../shared/invasion/extras/sortie.js';
import { FALKE_LOCK, isFalke } from '../../../shared/invasion/flight.js';
import { INVASION_RULES } from '../../../shared/invasion/rules.js';
import { aaReticleModel } from './conquest/aa-hud.js';
import { relativeTeam, squadName, teamDisplayName } from './conquest/scoring.js';
import {
  angleTo, ballisticAtTime, ballisticImpact, ballisticPoint, clampToEdge, forwardFromAngles, leadPoint, localPlanar,
} from './conquest/projection.js';
import { upgradeBadge, upgradeCards, upgradeChoice, upgradeRefusedText } from './conquest/upgrade-cards.js';
import { teamPalette } from './team-colors.js';

/* ------------------------------------------------------------------ teams */

/** `own` and `enemy` follow the setting (team-colors.js): read them when drawing. */
export const CQ_COLORS = teamPalette({
  own: '#4cc3ff', enemy: '#ff8a3d', neutral: '#d8d8d8', squad: '#7ef29a', self: '#ffffff',
  spotted: '#ff4b4b', down: '#ff6b6b', contested: '#ffd166',
}, { own: 'own', enemy: 'enemy' });
export const VEHICLE_LABELS = Object.freeze({ jeep: 'JEEP', tank: 'TANK', gunship: 'GUNSHIP', helicopter: 'ATTACK HELI', transport: 'TRANSPORT', plane: 'JET', jeep_at: 'AT JEEP',
  aa: 'MOBILE AA', mortar: 'MORTAR', boat: 'PATROL BOAT', fpv: 'FPV DRONE', artillery: 'ROCKET TRUCK' });
const ROLE_LABELS = Object.freeze({ driver: 'DRIVER', pilot: 'PILOT', gunner: 'GUNNER', passenger: 'PASSENGER' });
const SEAT_LABELS = Object.freeze({
  launcher: 'LAUNCHER', 'top-gunner': 'TOP GUNNER',
  driver: 'DRIVER', gunner: 'GUNNER', commander: 'COMMANDER', 'front-passenger': 'PASSENGER', 'rear-left': 'REAR LEFT',
  'rear-right': 'REAR RIGHT', 'door-left': 'LEFT DOOR', 'door-right': 'RIGHT DOOR',
});
const AIR = new Set(['helicopter', 'gunship', 'transport', 'plane']);
export const isAircraftType = type => AIR.has(type);

export { relativeTeam, teamDisplayName, scoreboardRow, conquestMvps, ticketGraphModel } from './conquest/scoring.js';
export const relativeColor = rel => CQ_COLORS[rel] ?? CQ_COLORS.neutral;

/* ---------------------------------------------------------------- reading */

const finite = (value, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp01 = value => Math.max(0, Math.min(1, finite(value)));

/** Map size from mapMeta.dimensions (voxel units = metres). */
export function worldSize(mapMeta) {
  const d = mapMeta?.dimensions;
  return { x: finite(d?.sx, 768), z: finite(d?.sz, 768) };
}

/** Decoded Conquest state plus the map statics needed by the HUD, or null outside Conquest. */
export function readConquest(match, mapMeta, { eventDefs } = {}) {
  if (match?.mode !== 'conquest' || !match.conquest) return null;
  const meta = mapMeta?.conquest ?? null;
  // Map events decode against the map's registered events (`eventDefs` swaps them for fixtures).
  const mapId = mapMeta?.id ?? match.map ?? null;
  const decoded = decodeConquestMatch(match.conquest, meta, { mapId, ...(eventDefs ? { eventDefs } : {}) });
  return { ...decoded, size: worldSize(mapMeta), meta, mapId, ...(decoded.invasion ? { invasionMeta: mapMeta?.invasion ?? null } : {}) };
}

/** Invasion: the defense line a flag stands for (`match.conquest.invasion.lines`), else null. */
export function invasionLineOf(cq, flagId) {
  return cq?.invasion?.lines?.find(line => line.flag === flagId) ?? null;
}
/** Invasion: the front line's statics from mapMeta.invasion, else null. */
function invasionFront(cq) {
  return cq?.invasion ? cq.invasionMeta?.lines?.find(line => line.n === cq.invasion.front) ?? null : null;
}

/** The side moving a flag's control, recovered from its state and per-team counts. */
export function flagMover(flag) {
  if (!flag || flag.state === 'idle' || flag.state === 'contested') return null;
  if ((flag.alpha | 0) !== (flag.bravo | 0)) return (flag.alpha | 0) > (flag.bravo | 0) ? 'alpha' : 'bravo';
  return flag.state === 'restoring' ? flag.owner ?? null : null;
}

/* --------------------------------------------------------- tickets + chips */

/** "▼ 1/3s" style label for a bleed of one ticket per `ms`. */
export function bleedLabel(ms) {
  if (!(ms > 0)) return '';
  const seconds = ms / 1000;
  return `▼ 1/${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)}s`;
}

/** Clock text m:ss for a remaining duration. */
export function clockText(ms) {
  const total = Math.max(0, Math.ceil(finite(ms) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Own team left in blue, enemy right in orange; bleed is non-zero for the team losing tickets. */
export function ticketModel(cq, selfTeam, nowMs) {
  if (!cq) return null;
  if (cq.invasion) return invasionTopModel(cq.invasion, nowMs);
  const own = selfTeam === 'bravo' ? 'bravo' : 'alpha', enemy = oppositeTeam(own);
  const max = Math.max(1, finite(cq.maxTickets, CONQUEST_RULES.tickets));
  const bt = cq.breakthrough ?? null;
  const side = (team, rel) => {
    const tickets = Math.max(0, cq.tickets?.[team] | 0);
    const bleedMs = Math.max(0, cq.bleed?.[team] | 0);
    const row = { team, rel, name: teamDisplayName(team), tickets, max, fraction: clamp01(tickets / max), bleedMs,
      bleeding: bleedMs > 0, bleed: bleedLabel(bleedMs), low: tickets <= max * CONQUEST_RULES.ticketLowFractions[0] };
    if (!bt) return row;
    // Breakthrough: only the attackers count tickets; the defenders' side names its job instead.
    const attacking = team === bt.attackers;
    return { ...row, role: attacking ? 'attack' : 'defend', name: attacking ? 'ATTACKERS' : 'DEFENDERS',
      tickets: attacking ? tickets : null, fraction: attacking ? row.fraction : 1,
      bleed: attacking ? (bt.overtime ? 'OVERTIME' : 'REINFORCEMENTS') : 'HOLD THE LINE', low: attacking && (bt.overtime || row.low) };
  };
  const timeLeftMs = Number.isFinite(cq.endsAt) && Number.isFinite(nowMs) ? Math.max(0, cq.endsAt - nowMs) : null;
  return { own: side(own, 'own'), enemy: side(enemy, 'enemy'), timeLeftMs, clock: timeLeftMs === null ? '--:--' : clockText(timeLeftMs),
    breakthrough: bt ? breakthroughModel(cq, own, nowMs) : null };
}

/** Invasion has no tickets: supply on the defenders' side, the wave and its hostiles on the Choir's. */
function invasionTopModel(inv, nowMs) {
  const side = (team, rel, name, tickets, bleed) => ({ team, rel, name, tickets, max: 1, fraction: 1,
    bleedMs: 0, bleeding: false, bleed, low: false });
  const building = inv.phase === 'build';
  const wave = waveTag(inv, building ? (inv.wave | 0) + 1 : inv.wave | 0);
  const timeLeftMs = building && Number.isFinite(inv.phaseEndsAt) && Number.isFinite(nowMs) ? Math.max(0, inv.phaseEndsAt - nowMs) : null;
  return {
    own: side('alpha', 'own', 'SUPPLY', Math.max(0, inv.supply | 0), building ? 'BUILD PHASE' : 'HOLD THE LINE'),
    enemy: side('bravo', 'enemy', 'IRON CHOIR', building ? null : (inv.hostiles?.alive | 0) + (inv.hostiles?.queued | 0), wave),
    timeLeftMs, clock: timeLeftMs !== null ? clockText(timeLeftMs) : String(inv.phase || '').toUpperCase(),
    breakthrough: null,
  };
}

/* ------------------------------------------------------------ breakthrough */

/**
 * Breakthrough sector track (docs/conquest.md, Breakthrough) from the
 * authoritative `match.conquest.bt` and flag rows: one entry per sector with
 * its role (captured / active / locked) and, for the active one, the
 * attackers' share of its flags' control; the local side's job (`role`
 * attack | defend), the fall-back grace left and the overtime flag. Null in
 * plain Conquest.
 */
export function breakthroughModel(cq, selfTeam, nowMs = null) {
  const bt = cq?.breakthrough;
  if (!bt) return null;
  const own = selfTeam === 'bravo' ? 'bravo' : 'alpha';
  const role = own === bt.attackers ? 'attack' : 'defend';
  const sign = teamSign(bt.attackers);
  const byId = new Map((cq.flags || []).map(f => [f.id, f]));
  const sectors = bt.sectors.map((ids, index) => {
    const state = index < bt.sector ? 'captured' : index === bt.sector ? 'active' : 'locked';
    // Attackers' progress on the sector: each flag counts 1 when theirs, else its control toward them.
    const progress = state === 'captured' ? 1 : state === 'locked' ? 0
      : ids.reduce((sum, id) => { const f = byId.get(id); return sum + (f?.owner === bt.attackers ? 1 : clamp01(finite(f?.control) * sign)); }, 0) / Math.max(1, ids.length);
    return { index, number: index + 1, flags: ids.slice(), role: state, label: `SECTOR ${index + 1}`, progress: clamp01(progress) };
  });
  const active = bt.done ? null : sectors[bt.sector];
  const graceMs = Number.isFinite(bt.graceEndsAt) && Number.isFinite(nowMs) ? Math.max(0, bt.graceEndsAt - nowMs) : 0;
  const tickets = Math.max(0, cq.tickets?.[bt.attackers] | 0);
  const max = Math.max(1, finite(cq.maxTickets, tickets || 1));
  const headline = bt.done ? (role === 'attack' ? 'BROKEN THROUGH' : 'LINE BROKEN')
    : bt.overtime ? 'OVERTIME'
      : `${role === 'attack' ? 'ATTACK' : 'DEFEND'} SECTOR ${active.number} OF ${sectors.length}`;
  return { attackers: bt.attackers, role, sector: bt.sector, count: sectors.length, done: bt.done, overtime: bt.overtime, sectors,
    active, activeFlags: active ? active.flags : [], tickets, maxTickets: max, fraction: clamp01(tickets / max), graceMs,
    grace: graceMs > 0 ? Math.ceil(graceMs / 1000) : 0, headline,
    tag: bt.overtime ? 'OVERTIME' : graceMs > 0 ? `${role === 'defend' ? 'FALL BACK' : 'SECTOR TAKEN'} ${Math.ceil(graceMs / 1000)}` : '' };
}

/** The Breakthrough front from the decoded match (statics from mapMeta), or null. */
export function breakthroughFrontOf(cq) {
  return cq?.breakthrough ? breakthroughFront(cq.breakthrough, cq.flags, cq.bases) : null;
}

/* ---------------------------------------------------------------- weather */

/**
 * The weather tab under the ticket bar (docs/conquest.md, *Weather*), from the
 * decoded `match.conquest.wx` (cq.weather): the leading state, the spotting
 * range of the own kit and the lock range of the own launcher (the jet's AA
 * missile while flying the jet, the STINGER otherwise), both the server's
 * CONQUEST_RULES / LOCK_RULES × the same multipliers, and the forecast. Null
 * while the match has no weather.
 */
export function weatherChipModel(cq, { kit = null, seatedType = null, hullSpot = null } = {}) {
  const wx = cq?.weather;
  if (!wx) return null;
  const state = wx.blend >= 0.5 ? wx.to : wx.from;
  const lead = WEATHER_STATES[state] ?? WEATHER_STATES.golden;
  const spotBase = kit === 'recon' ? CONQUEST_RULES.spotRangeRecon : CONQUEST_RULES.spotRange;
  const lockBase = seatedType === 'plane' ? vehicleDefs.LOCK_RULES.aaMissile.range : vehicleDefs.LOCK_RULES.stinger.range;
  // Thermal optics on the crewed hull (`hullSpot`, shared/vehicle-upgrades.js) see through the weather, as on the server.
  const thermal = Number.isFinite(hullSpot) && hullSpot > 0 ? hullSpot : 0;
  const spot = Math.max(Math.round(spotBase * wx.spot), thermal), lock = Math.round(lockBase * wx.lock);
  const next = wx.next ? WEATHER_STATES[wx.next] : null;
  let forecast = '', trend = '';
  if (next && wx.etaS > 0) {
    const eta = clockText(wx.etaS * 1000);
    if (wx.from !== wx.to) { forecast = `\u2192 ${next.label} ${eta}`; trend = next.spot >= (WEATHER_STATES[wx.from] ?? lead).spot ? 'better' : 'worse'; }
    else if (next.spot > lead.spot) { forecast = `CLEARING ${eta}`; trend = 'better'; }
    else { forecast = `${next.label} IN ${eta}`; trend = 'worse'; }
  }
  return {
    state, label: wx.label, spot, lock, spotText: `SPOT ${spot} M`, lockText: `LOCK ${lock} M`,
    spotReduced: spot < Math.max(spotBase, thermal), lockReduced: lock < lockBase, forecast, trend,
    severity: wx.spot <= 0.8 ? 'bad' : wx.spot < 0.995 ? 'dim' : 'clear',
    rain: wx.rain, wet: wx.wet, windDeg: wx.windDeg,
  };
}

/** One chip per flag: owner colour, progress fill toward the leaning side, contested hatch. */
export function flagChipModels(cq, selfTeam) {
  if (!cq) return [];
  const ownSign = teamSign(selfTeam === 'bravo' ? 'bravo' : 'alpha');
  return cq.flags.map(flag => {
    const relControl = flag.control * ownSign;
    const mover = flagMover(flag);
    return {
      id: flag.id, name: flag.name, state: flag.state,
      owner: relativeTeam(flag.owner, selfTeam),
      lean: relControl > 0.001 ? 'own' : relControl < -0.001 ? 'enemy' : 'neutral',
      fill: clamp01(Math.abs(flag.control)),
      control: relControl,
      contested: flag.state === 'contested',
      moving: mover ? relativeTeam(mover, selfTeam) : null,
      own: flag[selfTeam === 'bravo' ? 'bravo' : 'alpha'] | 0,
      enemy: flag[selfTeam === 'bravo' ? 'alpha' : 'bravo'] | 0,
      // Breakthrough: captured | active | locked (null in plain Conquest).
      role: cq.breakthrough ? sectorRole(cq.breakthrough, flag.id) : null,
    };
  });
}

/* ------------------------------------------------------- flag supply caches */

/**
 * The own-held flag whose supply cache serves the local player now (alive, on
 * foot, within reach, no enemy in the zone: shared/flag-cache.js), or null.
 */
export function flagCacheServing(cq, self, selfTeam) {
  if (!cq || !self || self.state === 'dead' || !(self.hp > 0) || self.vehicleId || !selfTeam) return null;
  return cq.flags.find(f => f.cache && flagCacheTeam(f) === selfTeam && inFlagCacheReach(f.cache, self)) ?? null;
}

/** Map supply pip of a flag: 'on' (its cache pays the own side), 'off' (own flag, an enemy in the zone), else null. */
export function flagSupplyPip(flag, selfTeam) {
  if (!flag?.cache || !selfTeam || flag.owner !== selfTeam) return null;
  return flagCacheTeam(flag) === selfTeam ? 'on' : 'off';
}

/* ------------------------------------------------------------ capture ring */

/** The flag whose zone contains `pos` (2D radius and presenceDy), nearest first. */
export function zoneAt(cq, pos, rules = CONQUEST_RULES) {
  if (!cq || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return null;
  let best = null, bestDistance = Infinity;
  for (const flag of cq.flags) {
    if (!Number.isFinite(flag.x) || !Number.isFinite(flag.z)) continue;
    const distance = Math.hypot(pos.x - flag.x, pos.z - flag.z);
    if (distance > flag.radius) continue;
    if (Number.isFinite(flag.y) && Number.isFinite(pos.y) && Math.abs(pos.y - flag.y) > rules.presenceDy) continue;
    if (distance < bestDistance) { best = flag; bestDistance = distance; }
  }
  return best;
}

/**
 * Ring under the crosshair while the local player stands in a zone:
 * CAPTURING / NEUTRALIZING / RESTORING (own side moving control),
 * CONTESTED, DEFENDING (own flag held), LOSING / OUTNUMBERED (the enemy moves
 * control while we are inside), NEUTRAL (idle unowned).
 */
export function captureRingModel(cq, self, selfTeam) {
  if (!cq || !self || self.state === 'dead' || !(self.hp > 0)) return null;
  const flag = zoneAt(cq, self);
  if (!flag) return null;
  const line = invasionLineOf(cq, flag.id);
  if (line) return invasionRingModel(cq, flag, line, self, selfTeam);
  const own = selfTeam === 'bravo' ? 'bravo' : 'alpha', enemy = oppositeTeam(own);
  const ownCount = flag[own] | 0, enemyCount = flag[enemy] | 0;
  const owner = relativeTeam(flag.owner, own);
  const mover = flagMover(flag), movingRel = mover ? relativeTeam(mover, own) : null;
  let label, tone;
  if (flag.state === 'contested') { label = 'CONTESTED'; tone = 'contested'; }
  else if (movingRel === 'own') {
    label = flag.state === 'neutralizing' ? 'NEUTRALIZING' : flag.state === 'restoring' ? 'RESTORING' : 'CAPTURING';
    tone = 'own';
  } else if (movingRel === 'enemy') {
    label = owner === 'own' ? 'LOSING' : 'OUTNUMBERED';
    tone = 'enemy';
  } else if (owner === 'own') { label = flag.state === 'restoring' ? 'RESTORING' : 'DEFENDING'; tone = 'own'; }
  else if (owner === 'enemy') { label = 'ENEMY FLAG'; tone = 'enemy'; }
  else { label = 'NEUTRAL'; tone = 'neutral'; }
  const relControl = flag.control * teamSign(own);
  return {
    flagId: flag.id, name: flag.name, label, tone, state: flag.state, owner,
    own: ownCount, enemy: enemyCount, counts: `${ownCount} vs ${enemyCount}`,
    control: relControl, fill: clamp01(Math.abs(flag.control)),
    lean: relControl > 0.001 ? 'own' : relControl < -0.001 ? 'enemy' : 'neutral',
    // RESUPPLYING: the own flag cache pays this player now (shared/flag-cache.js).
    supply: !!flagCacheServing(cq, self, selfTeam),
  };
}

/**
 * The same ring on an Invasion command post. Iron Choir units are not player
 * rows, so the per-team counts say nothing: the line's state and capture do.
 */
function invasionRingModel(cq, flag, line, self, selfTeam) {
  const capture = clamp01(line.capture), percent = value => `${Math.round(value * 100)}%`;
  let label, tone, lean, fill, detail;
  if (line.state === 'lost') {
    const { phase, reclaim } = cq.invasion, behind = line.n === cq.invasion.front - 1;
    const waiting = behind && reclaim?.blocked ? 'CLEAR THE CHOIR OFF THE POST' : behind && reclaim?.lockedUntil ? 'TOO SOON TO RETAKE' : '';
    const open = behind && !waiting && (phase === 'build' || (phase === 'assault' && reclaim?.assault === true));
    fill = open ? 1 - capture : 1;
    label = open ? 'RETAKING' : 'LINE LOST';
    tone = open ? 'own' : 'enemy';
    lean = open ? 'own' : 'enemy';
    detail = open ? percent(fill) : waiting || 'RETAKE THE LINE IN FRONT FIRST';
  } else if (line.state === 'contested') {
    label = capture > 0.005 ? 'COMMAND POST CONTESTED' : 'HOSTILES IN THE RING';
    tone = 'contested';
    lean = 'enemy';
    fill = capture;
    detail = capture > 0.005 ? `TAKEN ${percent(capture)} \u00b7 STAY IN TO FREEZE IT` : 'CLEAR THEM OUT';
  } else {
    label = line.n === cq.invasion.front ? 'HOLDING THE COMMAND POST' : 'COMMAND POST SECURE';
    tone = lean = 'own';
    fill = 1;
    detail = line.name || '';
  }
  return { flagId: flag.id, letter: String(line.n), name: line.name, label, tone, state: flag.state,
    owner: line.state === 'lost' ? 'enemy' : 'own', own: 0, enemy: 0, counts: detail, detail,
    control: fill, fill, lean, supply: !!flagCacheServing(cq, self, selfTeam) };
}

/* ------------------------------------------------------------- self + rows */

export const selfConquest = self => decodeConquestPlayer(self);
const playerTeam = p => (p?.team === 'alpha' || p?.team === 'bravo') ? p.team : null;
const alive = p => p && p.state !== 'dead' && p.hp > 0;

/** Squad id of the local player (0 none) and the squad roster ids. */
export function squadOf(cq, self, players = []) {
  const team = playerTeam(self);
  const squad = decodeConquestPlayer(self)?.squad | 0;
  const mates = squad > 0 ? players.filter(p => p && String(p.id) !== String(self?.id) && p.team === team &&
    (decodeConquestPlayer(p)?.squad | 0) === squad) : [];
  const entry = cq?.squads?.find(s => s.team === team && s.squadId === squad) ?? null;
  return { squad, leaderId: entry?.leaderId ?? null, mates };
}

/**
 * Squad list beside the minimap: the local player's squadmates from their
 * authoritative rows (cq kit / squad / down, hp, state, vehicleId), leader
 * first. A mate in a hull shows that hull instead of the kit. Null without a
 * squad or squadmates.
 */
export function squadListModel({ cq, self, players = [], vehicles = [] } = {}) {
  if (!self) return null;
  const { squad, leaderId, mates } = squadOf(cq, self, players);
  if (!(squad > 0) || !mates.length) return null;
  const hulls = new Map((vehicles || []).filter(Boolean).map(v => [String(v.id), v]));
  const rows = mates.map(p => {
    const info = decodeConquestPlayer(p);
    const state = info?.down ? 'down' : alive(p) ? 'alive' : 'dead';
    const hull = state === 'alive' && p.vehicleId != null ? hulls.get(String(p.vehicleId)) : null;
    return { id: String(p.id), name: p.name || '', kit: info?.kit ?? null, state, vehicleType: hull?.type ?? null,
      leader: leaderId != null && String(leaderId) === String(p.id) };
  }).sort((a, b) => (b.leader - a.leader) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { squad, name: squadName(squad), selfLeader: leaderId != null && String(leaderId) === String(self.id), rows };
}

/**
 * Restricted / out-of-bounds countdown from cq[4]. `aircraft`: the player
 * crews an aircraft, whose timer runs outside the combat airspace and whose
 * expiry destroys the aircraft (server/modes/conquest/bounds.js).
 */
export function restrictedModel(self, cq = null, { aircraft = false, nowMs = null } = {}) {
  const info = decodeConquestPlayer(self);
  if (!info || !alive(self)) return null;
  const team = playerTeam(self);
  // Breakthrough: the front (shared/breakthrough.js) bounds both sides. A defender
  // behind the lost sector's line first sees the fall-back grace run down.
  const bt = !aircraft && team ? cq?.breakthrough ?? null : null;
  const front = bt ? breakthroughFrontOf(cq) : null;
  const pastFront = !!front && outsideFront(front, self, team, bt.attackers);
  if (pastFront && !(info.restrictedMs > 0) && team !== bt.attackers) {
    const graceMs = Number.isFinite(bt.graceEndsAt) && Number.isFinite(nowMs) ? Math.max(0, bt.graceEndsAt - nowMs) : 0;
    if (graceMs > 0) {
      return { ms: graceMs, seconds: Math.ceil(graceMs / 1000), title: 'SECTOR LOST · FALL BACK',
        detail: `RETREAT TO SECTOR ${bt.sector + 1}`, urgency: 0, kind: 'grace' };
    }
  }
  if (!(info.restrictedMs > 0)) return null;
  if (pastFront) {
    const attacker = team === bt.attackers;
    return { ms: info.restrictedMs, seconds: Math.ceil(info.restrictedMs / 1000), kind: 'front',
      title: attacker ? 'BEYOND THE FRONT' : 'SECTOR LOST · OUT OF BOUNDS',
      detail: attacker ? `RETURN TO SECTOR ${bt.sector + 1}` : `RETREAT TO SECTOR ${bt.sector + 1}`,
      urgency: clamp01(1 - info.restrictedMs / CONQUEST_RULES.outOfBoundsMs) };
  }
  const enemyBase = team && cq?.bases?.[oppositeTeam(team)];
  const inEnemyHq = !aircraft && enemyBase && Number.isFinite(enemyBase.x)
    && Math.hypot(self.x - enemyBase.x, self.z - enemyBase.z) <= finite(enemyBase.radius, 56);
  return { ms: info.restrictedMs, seconds: Math.ceil(info.restrictedMs / 1000),
    title: inEnemyHq ? 'ENEMY HQ · RESTRICTED' : 'OUT OF BOUNDS',
    detail: inEnemyHq ? 'LEAVE THE ENEMY BASE' : aircraft ? 'TURN BACK OR LOSE THE AIRCRAFT' : 'RETURN TO THE BATTLEFIELD',
    urgency: clamp01(1 - info.restrictedMs / CONQUEST_RULES.outOfBoundsMs) };
}

/* --------------------------------------------------------------- vehicles */

const topology = type => VEHICLE_TOPOLOGY[type] || [];
export function seatOccupant(row, seatId) {
  const occupants = row?.seatOccupants;
  if (occupants && typeof occupants === 'object' && Object.hasOwn(occupants, seatId)) {
    const id = occupants[seatId];
    return id == null ? null : String(id);
  }
  return seatId === 'driver' && row?.occupantId != null ? String(row.occupantId) : null;
}

/** Maximum hull HP from the shared vehicle registry, or the legacy row field. */
export function vehicleMaxHp(row) {
  const fromShared = typeof vehicleDefs.vehicleMaxHp === 'function' ? vehicleDefs.vehicleMaxHp(row) : null;
  if (Number.isFinite(fromShared) && fromShared > 0) return fromShared;
  return Number.isFinite(row?.maxHp) && row.maxHp > 0 ? row.maxHp : null;
}

/** The hull and topology seat the local player occupies, by canonical crew membership. */
export function seatedVehicle(self, vehicles = []) {
  if (self?.id == null || !alive(self)) return null;
  const id = String(self.id);
  for (const row of vehicles || []) {
    if (!row || !(row.hp > 0) || row.wreck || vehicleStatus(row).wreck) continue;
    const seats = topology(row.type);
    const index = seats.findIndex(seat => seatOccupant(row, seat.id) === id);
    if (index >= 0) return { row, seat: seats[index], seatIndex: index };
  }
  return null;
}

const nameOf = (players, id) => {
  const row = (players || []).find(p => String(p?.id) === String(id));
  return { name: row?.name ? String(row.name) : null, bot: row?.bot === true };
};

/** Seat strip `F1 DRIVER (you) · F2 COMMANDER [bot]`. */
export function seatStrip(row, selfId, players = []) {
  return topology(row?.type).map((seat, index) => {
    const occupantId = seatOccupant(row, seat.id);
    const who = occupantId ? nameOf(players, occupantId) : { name: null, bot: false };
    const you = occupantId != null && String(occupantId) === String(selfId);
    const label = (row?.type === 'tank' || row?.type === 'aa') && seat.id === 'commander' ? 'COMMANDER' : SEAT_LABELS[seat.id] || ROLE_LABELS[seat.role] || seat.id.toUpperCase();
    return { key: `F${index + 1}`, id: seat.id, role: seat.role, label, occupantId, name: who.name, bot: who.bot, you,
      free: occupantId == null, exposed: seat.exposed,
      text: `${`F${index + 1}`} ${label}${you ? ' (you)' : occupantId ? (who.bot ? ' [bot]' : '') : ' · free'}` };
  });
}

/** Mount state `[yaw, pitch, ammo, heat100, reload100]` for a seat mount, from mounts[]. */
export function mountState(row, seatId, mountId) {
  const order = vehicleMountOrder(row?.type);
  const index = order.indexOf(`${seatId}:${mountId}`);
  const raw = index >= 0 && Array.isArray(row?.mounts) ? row.mounts[index] : null;
  if (!Array.isArray(raw)) return null;
  return { index, yaw: finite(raw[0]), pitch: finite(raw[1]), ammo: Number.isFinite(raw[2]) ? raw[2] : null,
    heat: clamp01(finite(raw[3]) / 100), reload: clamp01(finite(raw[4]) / 100) };
}

/** Selected weapon index of a seat (`sel` is only sent for seats with >1 weapon). */
export function selectedWeaponIndex(row, seatId) {
  const list = seatWeaponList(row?.type, seatId);
  const raw = row?.sel && typeof row.sel === 'object' ? row.sel[seatId] : 0;
  return list.length ? Math.max(0, Math.min(list.length - 1, raw | 0)) : -1;
}

/** Weapon list with ammo, heat and reload for one seat. */
export function seatWeapons(row, seatId) {
  const list = seatWeaponList(row?.type, seatId);
  const selected = selectedWeaponIndex(row, seatId);
  return list.map(({ mount, weapon }, index) => {
    const meta = VEHICLE_WEAPON_META[weapon] || {};
    const state = mountState(row, seatId, mount);
    const heat = state?.heat ?? 0;
    let ammo = state?.ammo ?? null, reload = state?.reload ?? 0;
    // The charge on the breech row is the railgun's own: HE is free while it runs.
    if (row.rail && weapon === 'tankHE' && list[selected]?.weapon === 'tankAP') reload = 0;
    if (row.type === ARTILLERY_RULES.type && mount === ARTILLERY_RULES.mount && index !== selected && state) {
      // The unselected mode draws from the same rack. Its meter shows available charges.
      const { capacity } = ARTILLERY_RULES.rack;
      const pending = list[selected].weapon === 'artyCluster' ? artilleryRackPending(Math.round(reload * 100)) : capacity - ammo;
      ammo = artilleryRackAmmo(weapon, pending);
      reload = weapon === 'artyCluster' ? pending / capacity : Number(ammo === 0);
    }
    return {
      // Invasion's motor pool tanks fire a railgun from the AP slot (row.rail).
      index, mount, weapon, label: row.rail && weapon === 'tankAP' ? 'RAILGUN' : meta.label || weapon,
      kind: row.rail && weapon === 'tankAP' ? 'rail' : meta.kind || null, cls: meta.cls || null,
      selected: index === selected, ammo, heat, overheated: heat >= 0.999,
      ...(weapon === 'aaMissile' && isFalke(row) && row.grounded === false ? { needsPad: true } : {}),
      reload, ready: reload <= 0 && heat < 0.999 && ammo !== 0,
      key: `${index + 1}`,
    };
  });
}

const STATUS_BADGES = Object.freeze([
  ['disabled', 'DISABLED', 'danger'], ['burning', 'BURNING', 'danger'], ['immobilized', 'IMMOBILIZED', 'warn'],
  // Tank subsystems (shared/tank-armor.js): broken tracks, a damaged engine or turret ring.
  ['tracksHit', 'TRACKS BROKEN', 'warn'], ['engineHit', 'ENGINE DAMAGED', 'warn'], ['turretHit', 'TURRET DAMAGED', 'warn'],
  ['flares', 'FLARES', 'info'], ['smoke', 'SMOKE', 'info'],
]);
const LOCK_LABELS = Object.freeze({ 1: 'LOCKING', 2: 'LOCKED', 3: 'MISSILE INBOUND' });

/** Bearing (radians, 0 = ahead, + clockwise/right) from an observer heading toward a point. */
export function bearingTo(from, yaw, to) {
  const local = localPlanar(to.x - from.x, to.z - from.z, yaw);
  return Math.atan2(local.right, local.forward);
}

/**
 * Lock warning for our hull: lk from the row; the bearing points at the
 * nearest enemy whose own lock progress (cq[5]) is running.
 */
export function lockWarning(row, players = [], selfTeam, yaw) {
  const state = Math.max(0, Math.min(3, row?.lk | 0));
  if (!state) return null;
  let source = null, best = Infinity;
  for (const p of players || []) {
    if (!alive(p) || !p.team || p.team === selfTeam) continue;
    if (!((decodeConquestPlayer(p)?.lockProgress ?? 0) > 0)) continue;
    const d = Math.hypot(p.x - row.x, p.y - row.y, p.z - row.z);
    if (d < best) { best = d; source = p; }
  }
  return { state, label: LOCK_LABELS[state], sourceId: source ? String(source.id) : null,
    bearing: source && Number.isFinite(yaw) ? bearingTo(row, yaw, source) : null, distance: source ? best : null };
}

/** Seconds before impact the missile warning's gauge spans. */
export const MISSILE_GAUGE_SECONDS = 3;

/**
 * Sight-guided missile coming for our aircraft, from the row's `msl`
 * ([metres, time to impact 1/100 s, x, z, tracker blinded]). `phase` follows
 * BEAM_JAM_RULES.window and the hull's flare readiness: `hold` (too early),
 * `now`, `late`, `blinded` or `reloading`. A homing missile inbound on top
 * (`lk` 3, `homing`) breaks on flares at once, so ready flares always read
 * `now` then. `at` and `window` are gauge fractions (0 = impact); `bearing`
 * points at the guided missile from the view yaw.
 */
export function missileWarning(row, { yaw = null, drives = false } = {}) {
  if (!Array.isArray(row?.msl)) return null;
  const [distance, hundredths, x, z, blinded] = row.msl.map(value => finite(value));
  const tti = hundredths / 100, [low, high] = vehicleDefs.BEAM_JAM_RULES.window;
  const homing = (row.lk | 0) >= 3, ready = finite(row.cmr) >= 100;
  const phase = homing && ready ? 'now' : blinded ? 'blinded' : !ready ? 'reloading' : tti > high ? 'hold' : tti >= low ? 'now' : 'late';
  return { distance: Math.round(distance), tti, phase, drives, homing, at: clamp01(tti / MISSILE_GAUGE_SECONDS),
    window: [low / MISSILE_GAUGE_SECONDS, high / MISSILE_GAUGE_SECONDS],
    bearing: Number.isFinite(yaw) ? bearingTo(row, yaw, { x, z }) : null };
}

/**
 * Height above ground of an aircraft row: 0 while landed, else the distance to
 * the first solid voxel straight below (`raycast(origin, dir, max)` -> { t }),
 * null without a world cast or ground within 400 m.
 */
export function aircraftAgl(row, raycast = null) {
  if (!row || !isAircraftType(row.type) || !Number.isFinite(row.y) || typeof raycast !== 'function') return null;
  if (row.grounded !== false) return 0;
  const hit = raycast({ x: finite(row.x), y: row.y + 0.5, z: finite(row.z) }, { x: 0, y: -1, z: 0 }, 400);
  return hit && Number.isFinite(hit.t) ? Math.max(0, Math.round(hit.t - 0.5)) : null;
}

/** Envelope speeds/angles for the jet from shared PLANE_RULES (with safe defaults). */
function planeEnvelope(registry = vehicleDefs) {
  const r = registry?.VEHICLE_RULES?.plane ?? registry?.vehicleDef?.('plane')?.rules ?? {};
  const stallSpeed = finite(r.stallSpeed, 20);
  const takeoffSpeed = finite(r.takeoffSpeed, 24);
  const cruiseSpeed = finite(r.cruiseSpeed, finite(r.speed, 60));
  const maxSpeed = finite(r.afterburnerSpeed, finite(r.maxSpeed, cruiseSpeed));
  const cornerMin = finite(r.cornerSpeedMin, 36);
  const cornerMax = finite(r.cornerSpeedMax, 48);
  const stallAngle = finite(r.stallAngle, 0.3);
  return { stallSpeed, takeoffSpeed, cruiseSpeed, maxSpeed, cornerMin, cornerMax, stallAngle };
}

/** Authoritative angle of attack (rad) for a jet row, or exact aerodynamic fallback from velocity & attitude. */
export function planeAngleOfAttack(row) {
  if (!row) return 0;
  if (Number.isFinite(row.aoa)) return row.aoa;
  const vx = finite(row.vx), vy = finite(row.vy), vz = finite(row.vz);
  if (Math.hypot(vx, vy, vz) < 1) return 0;
  const yaw = finite(row.yaw), pitch = finite(row.pitch), roll = finite(row.roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
  const flow = Math.max(0, -sy * cp * vx + sp * vy - cy * cp * vz);
  const upFlow = (-cy * sr + sy * sp * cr) * vx + cp * cr * vy + (sy * sr + cy * sp * cr) * vz;
  return Math.atan2(-upFlow, Math.max(0.001, flow));
}

/**
 * Pilot flight instruments from the authoritative row: airspeed (km/h), height
 * above ground, climb rate (m/s), the jet's persistent throttle (0..1, null
 * for rotors), spool power, afterburner, airbrake, G-load, AoA/pre-stall,
 * GPWS pull-up urgency, attitude (pitch/roll/heading) and map-edge guidance.
 */
export function flightInstruments(row, { raycast = null, registry = vehicleDefs, pose = null, boostHeld = false, brakeHeld = false } = {}) {
  if (!row || !isAircraftType(row.type)) return null;
  const jet = row.type === 'plane';
  const speed = jet && Number.isFinite(row.airspeed) ? row.airspeed : Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz));
  const airborne = row.grounded === false;
  const agl = aircraftAgl(row, raycast);
  const climb = Math.round(finite(row.vy) * 10) / 10;
  const throttle = jet ? clamp01(finite(row.throttle)) : null;
  const enginePower = jet ? clamp01(finite(row.enginePower, finite(row.throttle))) : null;
  const stalled = jet && airborne && row.stalled === true;
  const env = jet ? planeEnvelope(registry) : null;
  const aoa = jet && airborne ? planeAngleOfAttack(row) : 0;
  const afterburner = jet ? (Number.isFinite(row.ab) ? clamp01(row.ab) : (boostHeld && enginePower > 0.6 ? 1 : 0)) : 0;
  const airbrake = jet ? (Number.isFinite(row.airbrake) ? clamp01(row.airbrake) : (brakeHeld && airborne ? 1 : 0)) : 0;
  const gLoad = jet && airborne ? Math.round(finite(row.gLoad, 1) * 10) / 10 : null;
  const aoaRatio = jet && airborne ? Math.abs(aoa) / Math.max(0.05, env.stallAngle) : 0;
  const lowSpd = jet && !isFalke(row) && airborne && !stalled && speed < env.stallSpeed * 1.25;
  const highAoa = jet && !isFalke(row) && airborne && !stalled && aoaRatio > 0.72;
  const preStall = lowSpd || highAoa;
  const preStallReason = highAoa ? 'aoa' : lowSpd ? 'speed' : null;
  let gpws = 0;
  if (jet && airborne) {
    if (Number.isFinite(row.gpws)) gpws = clamp01(row.gpws);
    else if (agl != null && agl > 2 && agl < 65 && climb < -8 && speed > env.takeoffSpeed * 1.2) {
      const tti = agl / Math.max(1, -climb);
      if (tti < 2.0) gpws = clamp01(1 - tti / 2.0);
    }
  }
  const att = pose && String(pose.id) === String(row.id) ? pose : row;
  return {
    rotor: !jet, speedKmh: Math.round(speed * 3.6), agl,
    altitude: Number.isFinite(row.y) ? Math.round(row.y) : null, climb,
    throttle, enginePower, afterburner, airbrake, gLoad, aoa,
    stalled, preStall, preStallReason, gpws, airborne,
    pitch: finite(att.pitch), roll: finite(att.roll), headingDeg: compassDegrees(finite(att.yaw)),
    ...(jet ? {
      stallKmh: Math.round(env.stallSpeed * 3.6),
      cornerMinKmh: Math.round(env.cornerMin * 3.6),
      cornerMaxKmh: Math.round(env.cornerMax * 3.6),
      cruiseKmh: Math.round(env.cruiseSpeed * 3.6),
      maxKmh: Math.round(env.maxSpeed * 3.6),
      inCorner: airborne && speed >= env.cornerMin && speed <= env.cornerMax,
    } : {}),
    // Map-edge guidance: 'autopilot' while the safety pilot holds the
    // controls, 'edge' while the soft steer pulls hard toward the centre.
    edge: !airborne ? null : row.autopilot === true ? 'autopilot' : finite(row.edgeSteer) > 0.5 ? 'edge' : null,
  };
}

const compassDegrees = yaw => ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
const travelGear = speed => speed > 0.3 ? 'D' : speed < -0.3 ? 'R' : 'N';

/**
 * Same heading and gear as the driver view. Track speeds and road speed are
 * the server's. The driver's key/stick press only lights the control hint,
 * so a blocked or sliding vehicle never gets a predicted speed or turn.
 */
function tankDrive(row, hullYaw, driveInput) {
  const signed = finite(row.speed);
  const gear = travelGear(signed);
  const yaw = finite(hullYaw, finite(row.yaw, null));
  const rules = vehicleDefs.vehicleDef(row).rules;
  const differential = finite(row.leftTrackSpeed) - finite(row.rightTrackSpeed);
  const throttle = finite(driveInput?.throttle);
  return {
    gear,
    heading: Number.isFinite(yaw) ? Math.round(compassDegrees(yaw)) % 360 : null,
    turn: Math.abs(differential) <= 0.1 ? 0 : Math.sign(differential),
    fraction: clamp01(Math.abs(signed) / (signed < 0 ? rules.reverse : rules.speed)),
    braking: finite(driveInput?.brake) > 0 || (gear !== 'N' && throttle * signed < 0),
    throttle: Math.sign(throttle),
  };
}

/** The vehicle panel: seats, hull HP and badges, movement, countermeasure and lock state. */
export function vehiclePanelModel(seated, { selfId, players = [], selfTeam = null, yaw = null, raycast = null,
  hullYaw = null, driveInput = null, boostHeld = false, brakeHeld = false } = {}) {
  if (!seated?.row) return null;
  const { row, seat } = seated;
  const status = vehicleStatus(row);
  const maxHp = vehicleMaxHp(row);
  const hp = Math.max(0, finite(row.hp));
  const cmKind = COUNTERMEASURES[row.type] ?? null;
  const drives = seat.drives === true;
  const speed = isAircraftType(row.type)
    ? (Number.isFinite(row.airspeed) ? row.airspeed : Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz)))
    : Math.abs(finite(row.speed));
  return {
    type: row.type, name: isFalke(row) ? 'FALKE '+row.id.slice(-1) : row.id==='last-haul' ? 'LAST LOAD' :
      specialHull(row.id)?.name || VEHICLE_LABELS[row.type] || String(row.type || 'VEHICLE').toUpperCase(),
    seatId: seat.id, role: seat.role, drives,
    drive: drives && row.type === 'tank' ? tankDrive(row, hullYaw, driveInput) : null,
    seats: seatStrip(row, selfId, players),
    hp, maxHp, fraction: maxHp ? clamp01(hp / maxHp) : null,
    hpText: maxHp ? `${Math.ceil(hp)} / ${Math.ceil(maxHp)}` : `${Math.ceil(hp)}`,
    // The driver's vehicle upgrade (row `upg`) leads the badges, outlined.
    badges: [...[upgradeBadge(row)].filter(Boolean), ...STATUS_BADGES.filter(([key]) => status[key]).map(([key, label, tone]) => ({ key, label, tone })),
      ...(status.repairing ? [{ key: 'repairing', label: 'REPAIRING', tone: 'repair' }] : []),
      ...(status.servicing ? [{ key: 'servicing', label: 'SERVICING', tone: 'repair', icon: 'depot-service' }] : [])],
    // An Engineer in the crew is mending the hull (the snapshot's `repairing` bit).
    repairing: status.repairing === true,
    // A forward service depot repairs and rearms it (the `servicing` bit): the HP bar glows and a line says what it gives.
    servicing: status.servicing === true,
    service: status.servicing ? (maxHp && hp < maxHp - 0.5 ? `DEPOT · HULL +${Math.round(DEPOT_EVENT.tuning.service.hpPerSecond * 100)} %/S` : 'DEPOT · REARMING') : null,
    weapons: seatWeapons(row, seat.id),
    cm: cmKind && drives ? { kind: cmKind, label: cmKind === 'smoke' ? 'SMOKE' : 'FLARES',
      ready: clamp01(finite(row.cmr) / 100), available: finite(row.cmr) >= 100, active: status[cmKind] === true } : null,
    lock: lockWarning(row, players, selfTeam, yaw),
    missile: missileWarning(row, { yaw, drives }),
    // Height above ground (AGL); the absolute height only without a world cast.
    speedKmh: Math.round(speed * 3.6), altitude: isAircraftType(row.type) && Number.isFinite(row.y) ? Math.round(row.y) : null,
    agl: aircraftAgl(row, raycast),
    throttle: row.type === 'plane' && drives ? Math.round(clamp01(finite(row.throttle)) * 100) : null,
    afterburner: row.type === 'plane' && drives ? (Number.isFinite(row.ab) ? clamp01(row.ab) : (boostHeld ? 1 : 0)) : 0,
    airbrake: row.type === 'plane' && drives ? (Number.isFinite(row.airbrake) ? clamp01(row.airbrake) : (brakeHeld && row.grounded === false ? 1 : 0)) : 0,
    gLoad: row.type === 'plane' && drives && row.grounded === false && Number.isFinite(row.gLoad) ? Math.round(row.gLoad * 10) / 10 : null,
    stalled: row.type === 'plane' && row.grounded === false && row.stalled === true,
    aircraft: isAircraftType(row.type),
  };
}

/** F-key index of the next free seat after `seatId` (wrapping), or -1 when every other seat is taken. */
export function nextFreeSeatIndex(row, seatId) {
  const seats = topology(row?.type);
  if (!seats.length) return -1;
  const current = seats.findIndex(seat => seat.id === seatId);
  for (let step = 1; step <= seats.length; step++) {
    const index = (Math.max(0, current) + step) % seats.length;
    if (index === current) continue;
    if (seatOccupant(row, seats[index].id) == null) return index;
  }
  return -1;
}

/* ---------------------------------------------------------------- reticles */

/** Tank gunner range ladder: horizontal ranges (m) marked along the shell's arc. */
export const TANK_RANGE_TICKS = Object.freeze([100, 200, 300, 400, 500]);
const MOUNT_DEFAULT_HEIGHT = Object.freeze({ jeep: 2.15, tank: 2.3, gunship: 1.1, helicopter: 1.1, transport: 1.5, plane: 1, jeep_at: 2.15, mortar: 0.4, aa: 2.3, boat: 1.95, artillery: 2.6 });

/** Muzzle pose from the shared vehicle registry (mountPose), else from the row mount angles at the hull. */
export function mountPoseOf(row, seatId, mountId, registry = vehicleDefs) {
  const pose = typeof registry?.mountPose === 'function' ? registry.mountPose(row, seatId, mountId) : null;
  if (pose?.origin && pose?.dir) return pose;
  const state = mountState(row, seatId, mountId);
  if (!state || !Number.isFinite(row?.x)) return null;
  const yaw = state.yaw, pitch = state.pitch;
  return { origin: [row.x, finite(row.y) + (MOUNT_DEFAULT_HEIGHT[row.type] ?? 1.5), row.z], dir: forwardFromAngles(yaw, pitch) };
}

/**
 * Tank hull indicator (design docs/design/conquest/tank-hud/, variant A): the
 * hull and the turret as seen from the view, so screen up is where the camera
 * looks. `hull` and `turret` are yaw offsets from `viewYaw` (rad, +left, like
 * every yaw here), `offset` the hull's offset in whole degrees, `heading` the
 * hull's compass heading (0 = north, clockwise) and `travel` the sign of the
 * track speed (+1 forward, -1 reversing, 0 at rest). `hullYaw` is the hull as
 * presented this frame (VehicleView eases the snapshot rows); without one the
 * row's yaw is used, without a view the turret's.
 */
export function hullIndicatorModel(row, { viewYaw = null, hullYaw = null } = {}) {
  if (row?.type !== 'tank' || !Number.isFinite(row.yaw)) return null;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const yaw = finite(hullYaw, row.yaw), turretYaw = finite(row.turretYaw, yaw);
  const view = Number.isFinite(viewYaw) ? viewYaw : turretYaw;
  const hull = wrap(yaw - view), speed = finite(row.speed);
  return { hull, turret: wrap(turretYaw - view), offset: Math.round(hull * 180 / Math.PI),
    heading: Math.round(compassDegrees(yaw)) % 360,
    travel: speed > 0.3 ? 1 : speed < -0.3 ? -1 : 0 };
}

/**
 * Tank driver's periscope instruments (the DRIVER view's phosphor display;
 * design docs/design/conquest/tank-hud/phosphor/, variant B), all from the
 * authoritative row: track speed (km/h) and the gear it implies (D forward,
 * R reversing, N at rest), the hull heading (compass degrees, `headingDeg`
 * unrounded for the tape), the turret's offset from the hull (`turret` rad
 * +left, `gunOffset` whole degrees: here the hull is screen up), the seat's
 * whole armament (`weapons`, the selected one also as `weapon`; `ammo` only
 * for a magazine, null when unlimited), the main gun's load (`gun`) and the
 * coax heat (`coax`), hull integrity, smoke readiness, the danger badges,
 * the lock warning on the hull (`lock`) and the rest of the crew (`crew`,
 * names from `players`). `hullYaw` is the presented hull yaw (else the row's).
 */
export function driverHudModel(row, seatId = 'driver', { hullYaw = null, players = [] } = {}) {
  if (row?.type !== 'tank') return null;
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const yaw = finite(hullYaw, finite(row.yaw)), turret = wrap(finite(row.turretYaw, yaw) - yaw);
  const speed = finite(row.speed), maxHp = vehicleMaxHp(row), hp = Math.max(0, finite(row.hp));
  const status = vehicleStatus(row);
  const weapons = seatWeapons(row, seatId), selected = weapons.find(w => w.selected) || weapons[0] || null;
  const cm = COUNTERMEASURES[row.type] ?? null;
  const headingDeg = compassDegrees(yaw);
  // The main gun is the shell weapon in use (AP and HE share its breech), else the first one.
  const gun = selected?.kind === 'shell' || selected?.kind === 'rail' ? selected : weapons.find(w => w.kind === 'shell' || w.kind === 'rail') ?? null;
  const coax = weapons.find(w => w.kind === 'hitscan') ?? null;
  const lockState = Math.max(0, Math.min(3, row.lk | 0));
  return {
    speedKmh: Math.round(Math.abs(speed) * 3.6), gear: travelGear(speed),
    headingDeg, heading: Math.round(headingDeg) % 360, turret, gunOffset: Math.round(turret * 180 / Math.PI),
    weapon: selected ? { label: selected.label, ready: selected.ready, reload: selected.reload, ammo: selected.ammo, count: weapons.length } : null,
    weapons: weapons.map(armament), gun: gun ? armament(gun) : null, coax: coax ? armament(coax) : null,
    hp, maxHp, fraction: maxHp ? clamp01(hp / maxHp) : null,
    smoke: cm ? { kind: cm, ready: clamp01(finite(row.cmr) / 100), available: finite(row.cmr) >= 100, active: status[cm] === true } : null,
    badges: STATUS_BADGES.filter(([key, , tone]) => tone !== 'info' && status[key]).map(([key, label, tone]) => ({ key, label, tone })),
    lock: lockState ? { state: lockState, label: LOCK_LABELS[lockState] } : null,
    crew: topology(row.type).filter(seat => seat.id !== seatId).map(seat => {
      const id = seatOccupant(row, seat.id);
      return { seatId: seat.id, label: CREW_LABELS[seat.id] ?? seat.id.toUpperCase(), name: id == null ? null : nameOf(players, id).name ?? 'CREW' };
    }),
  };
}

/** Short seat names on the driver's crew line. */
const CREW_LABELS = Object.freeze({ commander: 'CMDR', gunner: 'GNR', driver: 'DRVR' });
/** Short weapon names for the phone armament chips. */
const WEAPON_SHORT = Object.freeze({ tankAP: 'AP', tankHE: 'HE', coaxMG: 'COAX', gunshipCannon: '30MM', gunshipRocket: 'ROCKETS', gunshipMissile: 'HELLFIRE' });
/** One armament row of the driver display; `ammo` only for a magazine (snapshot -1 = unlimited). */
function armament(w) {
  return { key: w.key, weapon: w.weapon, label: w.label, short: w.kind === 'rail' ? 'RAIL' : WEAPON_SHORT[w.weapon] ?? w.label, kind: w.kind, selected: w.selected,
    ready: w.ready, reload: w.reload, heat: w.heat, overheated: w.overheated, ammo: Number.isFinite(w.ammo) && w.ammo >= 0 ? w.ammo : null };
}

/**
 * Reticle description for the seat in screen space. `projector` maps world
 * points to CSS pixels; `aimDistance` is the camera-ray distance to the aimed
 * surface (defaults to 150 m without a surface). `sight` ({ x, y, z, yaw,
 * pitch, zoom }: the camera eye, look and optic zoom) is set while the seat
 * looks through its mount sight (the chin gimbal sensor). Every tank seat also
 * gets `hull` (hullIndicatorModel from `viewYaw`, the camera yaw, and
 * `hullYaw`, the presented hull yaw). In the tank driver's DRIVER view
 * (`view` 'driver') the camera looks along the hull, so the model carries
 * `periscope`, the instruments (`driver`, driverHudModel) instead of the hull
 * indicator, `impactRaw` (the unclamped projection, for an edge arrow) and
 * `aimMark`, the projection of the mouse aim (`driverAim` { yaw, pitch }).
 */
export function reticleModel(seated, { projector = null, players = [], vehicles = [], selfTeam = null, aimDistance = 150, registry = vehicleDefs, raycast = null,
  flightAim = false, flightAimDir = null, flightMode = null, flightStick = null, freeLook = false, rollOverride = 0, boostHeld = false, brakeHeld = false,
  presented = null, cameraEye = null, sight = null, viewYaw = null, hullYaw = null, view = null, driverAim = null, lockScale = 1 } = {}) {
  if (!seated?.row || !projector) return null;
  const { row, seat } = seated;
  const poseRow = presented && String(presented.id) === String(row.id)
    ? {
      ...row,
      x: finite(presented.x, row.x), y: finite(presented.y, row.y), z: finite(presented.z, row.z),
      yaw: finite(presented.yaw, row.yaw), pitch: finite(presented.pitch, row.pitch), roll: finite(presented.roll, row.roll),
    } : row;
  const weapons = seatWeapons(row, seat.id);
  const selected = weapons.find(w => w.selected) || weapons[0] || null;
  const center = { x: projector.width / 2, y: projector.height / 2 };
  const pilot = seat.drives && isAircraftType(row.type);
  const project = p => { const s = projector.project(p[0], p[1], p[2]); return s.behind ? null : s; };
  const refOrigin = cameraEye && Number.isFinite(cameraEye.x) ? [cameraEye.x, cameraEye.y, cameraEye.z] : [finite(poseRow.x), finite(poseRow.y) + 1.5, finite(poseRow.z)];
  let aimPoint = null;
  if (pilot && flightAim === true && !freeLook) {
    if (flightAimDir && Number.isFinite(flightAimDir.yaw) && Number.isFinite(flightAimDir.pitch)) {
      const aDir = forwardFromAngles(flightAimDir.yaw, flightAimDir.pitch);
      const raw = projector.project(refOrigin[0] + aDir[0] * 1000, refOrigin[1] + aDir[1] * 1000, refOrigin[2] + aDir[2] * 1000);
      const clamped = clampToEdge(raw, projector.width, projector.height, { top: 46, bottom: 56, left: 46, right: 46 });
      aimPoint = { x: clamped.x, y: clamped.y, edge: clamped.edge, angle: clamped.angle };
    } else {
      aimPoint = { x: center.x, y: center.y, edge: false, angle: 0 };
    }
  }
  const stick = pilot && flightMode === 'mouse' && !freeLook && flightStick && Number.isFinite(flightStick.x) && Number.isFinite(flightStick.y)
    ? { x: Math.max(-1, Math.min(1, flightStick.x)), y: Math.max(-1, Math.min(1, flightStick.y)) } : null;
  // Pilots get the flight instruments; a mouse-aim pilot also the aim circle
  // (at the projected world aim, hidden while freelooking) apart from the nose marker.
  const periscope = view === 'driver' && row.type === 'tank' && seat.id === 'driver';
  const hull = periscope ? null : hullIndicatorModel(row, { viewYaw, hullYaw });
  const base = { type: row.type, seatId: seat.id, center, weapon: selected?.weapon ?? null,
    ...(pilot ? {
      flight: flightInstruments(row, { raycast, registry, pose: poseRow, boostHeld, brakeHeld }),
      aim: flightAim === true && !freeLook,
      ...(aimPoint ? { aimPoint } : {}),
      ...(flightMode ? { flightMode } : {}),
      ...(stick ? { stick } : {}),
      ...(rollOverride ? { rollOverride: Math.sign(finite(rollOverride)) } : {}),
    } : {}), ...(hull ? { hull } : {}) };
  if (!selected) {
    if (pilot) {
      // Unarmed pilot (transport): the nose marker 150 m along the hull.
      const ahead = hullPoint(poseRow, registry, null, -150);
      const nose = ahead ? project(ahead) : null;
      return { ...base, kind: 'flight', nose: nose ? { x: nose.x, y: nose.y } : null };
    }
    return null;
  }
  const meta = VEHICLE_WEAPON_META[selected.weapon] || {};
  const pose = mountPoseOf(row, seat.id, selected.mount, registry);
  // Mobile AA driver: flak reticle, radar track and lead, the radar scope (conquest/aa-hud.js).
  if (row.type === 'aa' && selected.weapon === 'flak35') return aaReticleModel(base, row, selected, pose, { project, vehicles, selfTeam, viewYaw, hullYaw });
  if (row.type === 'tank' && seat.id === 'driver') {
    // Shells drop (VEHICLE_WEAPON_META gravity): the impact marker sits where the
    // arc from the barrel meets solid terrain (`raycast`, which must skip water like
    // the server's shell cast). A shell that lands nowhere within its lifetime
    // airbursts there (server explodeAt), so the marker shows that burst point.
    // Without a world picker it falls back to `aimDistance` along the arc. The
    // range ladder marks the arc at TANK_RANGE_TICKS metres up to the impact.
    const lifetime = finite(registry?.vehicleWeapon?.(selected.weapon)?.lifetimeMs, 4000) / 1000;
    // The railgun has no arc: its mark is the first surface straight down the barrel.
    const rail = selected.kind === 'rail';
    const railHit = rail && pose && raycast ? raycast({ x: pose.origin[0], y: pose.origin[1], z: pose.origin[2] }, { x: pose.dir[0], y: pose.dir[1], z: pose.dir[2] }, 260) : null;
    const landed = rail
      ? railHit && Number.isFinite(railHit.t) ? { point: pose.origin.map((n, i) => n + pose.dir[i] * railHit.t), range: railHit.t * Math.hypot(pose.dir[0], pose.dir[2]) } : null
      : pose && raycast ? ballisticImpact(pose.origin, pose.dir, meta.speed, meta.gravity, raycast, { maxSeconds: lifetime }) : null;
    let reach = landed, airburst = false;
    if (rail && pose && !landed) reach = { point: pose.origin.map((n, i) => n + pose.dir[i] * 260), range: 260 };
    else if (pose && raycast && !landed && meta.speed > 0) {
      const point = ballisticAtTime(pose.origin, pose.dir, meta.speed, meta.gravity, lifetime);
      reach = { point, range: Math.hypot(point[0] - pose.origin[0], point[2] - pose.origin[2]), time: lifetime };
      airburst = true;
    }
    const distance = Math.max(20, Math.min(600, finite(aimDistance, 150)));
    const impact = reach?.point ?? (pose ? ballisticPoint(pose.origin, pose.dir, meta.speed, meta.gravity, distance * Math.hypot(pose.dir[0], pose.dir[2])) : null);
    const point = impact ? project(impact) : null;
    const ladder = [];
    for (const range of pose && !rail ? TANK_RANGE_TICKS : []) {
      if (reach && range > reach.range + 1) break;
      const at = ballisticPoint(pose.origin, pose.dir, meta.speed, meta.gravity, range);
      const tick = at ? project(at) : null;
      if (tick && Number.isFinite(tick.x) && Number.isFinite(tick.y)) ladder.push({ x: tick.x, y: tick.y, range });
    }
    const model = { ...base, kind: 'tank', impact: point ? { x: point.x, y: point.y } : null, reload: selected.reload,
      range: reach ? Math.round(reach.range) : null, airburst, ladder, ...(rail ? { rail: true } : {}),
      ready: selected.ready, label: selected.label, aligned: point ? Math.hypot(point.x - center.x, point.y - center.y) < 6 : false };
    if (!periscope) return model;
    // Periscope: the screen centre is the hull's nose, so "aligned" means the shell marker on the aim mark.
    const raw = impact ? projector.project(impact[0], impact[1], impact[2]) : null;
    let aimMark = null;
    if (driverAim && Number.isFinite(driverAim.yaw) && pose) {
      const dir = forwardFromAngles(driverAim.yaw, finite(driverAim.pitch)), far = 150;
      const mark = projector.project(pose.origin[0] + dir[0] * far, pose.origin[1] + dir[1] * far, pose.origin[2] + dir[2] * far);
      aimMark = { x: mark.x, y: mark.y, inside: mark.inside };
    }
    return { ...model, periscope: true, driver: driverHudModel(row, seat.id, { hullYaw, players }),
      impactRaw: raw ? { x: raw.x, y: raw.y, inside: raw.inside, behind: raw.behind } : null, aimMark,
      aligned: point && aimMark?.inside ? Math.hypot(point.x - aimMark.x, point.y - aimMark.y) < 6 : false };
  }
  // Invasion gunship pilot: a pip where the selected weapon's mount lies on the world (the Hellfire rides the chin's sight).
  if (row.type === 'gunship' && seat.drives) {
    const sightMount = registry?.vehicleDef?.(row)?.mounts?.[selected.mount]?.sight ?? selected.mount;
    const gun = mountPoseOf(row, seat.id, sightMount, registry);
    let pip = null, range = null;
    if (gun) {
      const [ox, oy, oz] = gun.origin, [dx, dy, dz] = gun.dir;
      const hit = raycast ? raycast({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz }, 400) : null;
      const t = hit && Number.isFinite(hit.t) ? hit.t : Math.max(20, Math.min(400, finite(aimDistance, 150)));
      range = hit && Number.isFinite(hit.t) ? Math.round(hit.t) : null;
      const s = project([ox + dx * t, oy + dy * t, oz + dz * t]);
      pip = s ? { x: s.x, y: s.y } : null;
    }
    return { ...base, kind: 'gunship', pip, range, label: selected.label, ammo: selected.ammo, reload: selected.reload, ready: selected.ready,
      heat: selected.heat, overheated: selected.overheated, heatWeapon: selected.kind === 'shell',
      missile: selected.kind === 'missile', weapons: weapons.map(armament) };
  }
  if (row.type === 'helicopter' && seat.drives) {
    const convergence = finite(registry?.vehicleWeapon?.(selected.weapon)?.convergence, 120);
    const point = hullPoint(row, registry, selected.mount, -convergence);
    const pip = point ? project(point) : null;
    return { ...base, kind: 'pods', pip: pip ? { x: pip.x, y: pip.y } : null, convergence, ammo: selected.ammo, reload: selected.reload };
  }
  // Gimbal limits come from the shared mount definition: yawLimit [centre, half] and pitchLimit are hull-relative.
  // A sight-guided missile (the heli's wingtip GUIDED MSL) is aimed through its sight mount (the chin gimbal).
  const launcherDef = registry?.vehicleDef?.(row)?.mounts?.[selected.mount] ?? null;
  const sightMount = launcherDef?.sight ?? selected.mount;
  const mountDef = registry?.vehicleDef?.(row)?.mounts?.[sightMount] ?? null;
  const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));
  // Sight-guided missile readout: rounds, ready, reload (the gunner steers it with the crosshair).
  const missile = registry?.vehicleWeapon?.(selected.weapon)?.beam
    ? { label: selected.label, ammo: selected.ammo, ready: selected.ready, reload: selected.reload } : null;
  if ((row.type === 'helicopter' || row.type === 'gunship') && seat.id === 'gunner') {
    const state = mountState(row, seat.id, sightMount);
    const sightPose = sightMount === selected.mount ? pose : mountPoseOf(row, seat.id, sightMount, registry);
    const [centre, yawLimit] = Array.isArray(mountDef?.yawLimit) ? mountDef.yawLimit : [0, 1.9];
    const [pitchMin, pitchMax] = Array.isArray(mountDef?.pitchLimit) ? mountDef.pitchLimit : [-1.05, 0.17];
    const relYaw = state ? wrapAngle(state.yaw - finite(row.yaw) - centre) : 0;
    // Snapshot pitch is world pitch; a gimbal mount's limits ride the hull pitch.
    return { ...base, kind: 'gimbal', yaw: relYaw, pitch: state ? state.pitch - finite(row.pitch) : 0, yawLimit, pitchMin, pitchMax,
      heat: selected.heat, overheated: selected.overheated, label: selected.label, missile,
      sensor: sight ? sensorReadout(sight, { pose: sightPose, state, raycast, project }) : null };
  }
  if (row.type === 'transport' && (seat.id === 'door-left' || seat.id === 'door-right')) {
    const state = mountState(row, seat.id, selected.mount);
    const side = seat.id === 'door-left' ? 1 : -1;
    // Arc: hull-relative yaw within centre ± half (+yaw is left; the left door centres on +π/2).
    const [centerYaw, arc] = Array.isArray(mountDef?.yawLimit) ? mountDef.yawLimit : [side * Math.PI / 2, 1.4];
    const offset = state ? wrapAngle(state.yaw - finite(row.yaw) - centerYaw) : 0;
    return { ...base, kind: 'door', side: seat.id === 'door-left' ? 'left' : 'right', arc, offset,
      atLimit: Math.abs(offset) > arc - 0.08, heat: selected.heat, overheated: selected.overheated };
  }
  if (row.type === 'plane') {
    const nose = hullPoint(poseRow, registry, 'nose', 0) ?? [poseRow.x, finite(poseRow.y) + 1, poseRow.z];
    const far = hullPoint(poseRow, registry, 'nose', -300);
    const dir = far ? [far[0] - nose[0], far[1] - nose[1], far[2] - nose[2]].map(v => v / 300) : forwardFromAngles(finite(poseRow.yaw), finite(poseRow.pitch));
    const bore = project(far ?? [nose[0] + dir[0] * 300, nose[1] + dir[1] * 300, nose[2] + dir[2] * 300]);
    const speed = Number.isFinite(row.airspeed) ? row.airspeed : Math.hypot(finite(row.vx), finite(row.vy), finite(row.vz));
    // Flight path marker (velocity vector): projected along true 3D velocity while airborne.
    let fpm = null;
    if (row.grounded === false && speed > 5) {
      const vx = finite(row.vx), vy = finite(row.vy), vz = finite(row.vz), vLen = Math.hypot(vx, vy, vz);
      if (vLen > 5) {
        const p = project([refOrigin[0] + (vx / vLen) * 1000, refOrigin[1] + (vy / vLen) * 1000, refOrigin[2] + (vz / vLen) * 1000]);
        if (p) fpm = { x: p.x, y: p.y, inside: p.inside };
      }
    }
    // Infinity-collimated 3D pitch ladder & horizon along the view/hull heading, auto-rolling with camera.
    const ladder = [];
    const ladderYaw = Number.isFinite(viewYaw) ? viewYaw : finite(poseRow.yaw);
    const rCos = Math.cos(ladderYaw), rSin = Math.sin(ladderYaw);
    const rightVec = [rCos, 0, -rSin];
    const farDist = 1000;
    const projDir = (d, sRight, sUp, upVec) => project([
      refOrigin[0] + (d[0] + rightVec[0] * sRight + upVec[0] * sUp) * farDist,
      refOrigin[1] + (d[1] + rightVec[1] * sRight + upVec[1] * sUp) * farDist,
      refOrigin[2] + (d[2] + rightVec[2] * sRight + upVec[2] * sUp) * farDist,
    ]);
    for (const deg of [-40, -30, -20, -10, 0, 10, 20, 30, 40]) {
      const rad = deg * Math.PI / 180;
      const fwd = forwardFromAngles(ladderYaw, rad);
      const upVec = [rSin * Math.sin(rad), Math.cos(rad), rCos * Math.sin(rad)];
      const gap = deg === 0 ? 0.042 : 0.036;
      const span = deg === 0 ? 0.19 : 0.095;
      const tick = deg === 0 ? 0 : (deg > 0 ? -0.015 : 0.015);
      const lOut = projDir(fwd, -span, 0, upVec), lIn = projDir(fwd, -gap, 0, upVec);
      const rIn = projDir(fwd, gap, 0, upVec), rOut = projDir(fwd, span, 0, upVec);
      if (!lOut || !lIn || !rIn || !rOut) continue;
      // Keep only rungs near the central viewport so steep climbs/dives never spill outside the combiner.
      const midY = (lIn.y + rIn.y) * 0.5, midX = (lIn.x + rIn.x) * 0.5;
      if (Math.hypot(midX - center.x, midY - center.y) > Math.max(projector.width, projector.height) * 0.45) continue;
      const lTick = tick ? projDir(fwd, -span, tick, upVec) : null;
      const rTick = tick ? projDir(fwd, span, tick, upVec) : null;
      ladder.push({
        deg,
        left: [lOut.x, lOut.y, lIn.x, lIn.y],
        right: [rIn.x, rIn.y, rOut.x, rOut.y],
        ...(lTick ? { lTick: [lTick.x, lTick.y] } : {}),
        ...(rTick ? { rTick: [rTick.x, rTick.y] } : {}),
      });
    }
    const common = { ...base, kind: 'jet', boresight: bore ? { x: bore.x, y: bore.y } : null, fpm, ladder,
      speedKmh: Math.round(speed * 3.6), altitude: base.flight?.agl ?? Math.round(finite(row.y)), heat: selected.heat, label: selected.label };
    if (selected.kind === 'bomb') {
      return { ...common, pipper: null, target: null,
        ccip: bombImpactCue(poseRow, seat.id, selected, { registry, raycast, projector }) };
    }
    // The AA missile's box stays inside the server's lock range (weather `lock`, cq.weather).
    const aaScale = Number.isFinite(lockScale) && lockScale > 0 ? lockScale : 1;
    const target = pickAirTarget(poseRow, dir, nose, vehicles, selfTeam, selected.weapon === 'aaMissile' ? 350 * aaScale : 600,
      isFalke(row) ? FALKE_LOCK.cone : undefined);
    let pipper = null, lockBox = null;
    if (target) {
      const velocity = [finite(target.vx), finite(target.vy), finite(target.vz)];
      const lead = leadPoint(nose, [target.x, target.y, target.z], velocity, finite(meta.speed));
      const p = project(lead.point);
      if (p) pipper = { x: p.x, y: p.y, tof: lead.tof, range: Math.round(Math.hypot(target.x - nose[0], target.y - nose[1], target.z - nose[2])) };
      const t = project([target.x, target.y, target.z]);
      if (t) lockBox = { x: t.x, y: t.y, id: String(target.id) };
    }
    return { ...common, pipper, target: lockBox };
  }
  // Pintle, RWS and other hitscan mounts: barrel crosshair 100 m along the mount.
  const aim = pose ? project([pose.origin[0] + pose.dir[0] * 100, pose.origin[1] + pose.dir[1] * 100, pose.origin[2] + pose.dir[2] * 100]) : null;
  return { ...base, kind: 'mg', barrel: aim ? { x: aim.x, y: aim.y } : null, heat: selected.heat, overheated: selected.overheated, missile };
}

/**
 * CCIP (continuously computed impact point) for the jet's bombs: where a bomb
 * released now lands. It leaves the pylon with the row's velocity plus the
 * pylon kick (bombReleaseVelocity, as the server's VehicleMounts.fire) and
 * falls on the same constant-gravity arc, marched against `raycast` (solid
 * blocks) until the bomb's lifetime. Returns { x, y, inside, edge, angle,
 * time, slant, ammo, ready, airborne, solution } in screen space; an impact
 * off the screen slides to its edge (`edge`, `angle` toward it). Without a
 * landing point inside the lifetime `solution` is false.
 */
export function bombImpactCue(row, seatId, weapon, { registry = vehicleDefs, raycast = null, projector = null } = {}) {
  if (!row || !projector) return null;
  const airborne = row.grounded === false;
  const rules = registry?.vehicleWeapon?.(weapon.weapon) ?? vehicleDefs.VEHICLE_WEAPONS[weapon.weapon] ?? {};
  const meta = VEHICLE_WEAPON_META[weapon.weapon] || {};
  const base = { ammo: Number.isFinite(weapon.ammo) && weapon.ammo >= 0 ? weapon.ammo : null, ready: weapon.ready === true,
    reload: weapon.reload ?? 0, airborne, solution: false };
  if (airborne && base.ammo === 0 && isFalke(row)) {
    // The snapshot reports the fraction left on the next bomb's timer.
    base.rearmSeconds = base.reload * rules.rearmSeconds * upgradeMountScale(row, 'rearm', weapon.mount);
  }
  const pose = mountPoseOf(row, seatId, weapon.mount, registry);
  if (!pose || !airborne) return base;
  const velocity = vehicleDefs.bombReleaseVelocity(row), speed = Math.hypot(...velocity);
  if (!(speed > 0.1)) return base;
  const dir = velocity.map(n => n / speed);
  const landed = ballisticImpact(pose.origin, dir, speed, finite(meta.gravity, 9.8), raycast,
    { maxSeconds: finite(rules.lifetimeMs, 15000) / 1000, step: 0.1 });
  if (!landed) return base;
  const raw = projector.project(landed.point[0], landed.point[1], landed.point[2]);
  if (!raw || !Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return base;
  const width = finite(projector.width), height = finite(projector.height);
  // A point behind the camera mirrors through the centre: push it far out first.
  const onScreen = !raw.behind && raw.inside;
  const point = raw.behind ? { x: width - raw.x, y: height + Math.abs(raw.y) * 10, inside: false } : raw;
  const edge = clampToEdge({ x: point.x, y: point.y, inside: onScreen }, width, height, { top: 80, bottom: 110, left: 70, right: 70 });
  const slant = Math.hypot(landed.point[0] - pose.origin[0], landed.point[1] - pose.origin[1], landed.point[2] - pose.origin[2]);
  return { ...base, solution: true, x: edge.x, y: edge.y, inside: !edge.edge, edge: edge.edge, angle: edge.angle,
    time: Math.round(landed.time * 10) / 10, slant: Math.round(slant), point: landed.point };
}

/** Longest sensor rangefinder cast (m); farther or open sky reads as no return. */
export const SENSOR_RANGE_MAX = 1500;

/**
 * Gimbal sensor readouts from the camera and the authoritative mount row:
 * rangefinder distance along the sight line (`raycast`, null without a
 * return), compass heading and elevation of the sight (degrees, heading 0 =
 * north, clockwise), optic zoom, and `pip`, the screen point 300 m along
 * where the barrel actually points (it trails the sight while the turret
 * slews) and whether it sits on the crosshair.
 */
export function sensorReadout(sight, { pose = null, state = null, raycast = null, project = null } = {}) {
  const yaw = finite(sight.yaw), pitch = finite(sight.pitch);
  const dir = forwardFromAngles(yaw, pitch);
  let range = null;
  if (raycast && Number.isFinite(sight.x)) {
    const hit = raycast({ x: sight.x, y: finite(sight.y), z: finite(sight.z) }, { x: dir[0], y: dir[1], z: dir[2] }, SENSOR_RANGE_MAX);
    if (Number.isFinite(hit?.t)) range = Math.round(hit.t);
  }
  const heading = Math.round(((-yaw * 180 / Math.PI) % 360 + 360) % 360) % 360;
  let pip = null;
  if (pose?.origin && pose?.dir && project) {
    const far = 300, p = project([pose.origin[0] + pose.dir[0] * far, pose.origin[1] + pose.dir[1] * far, pose.origin[2] + pose.dir[2] * far]);
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) pip = { x: p.x, y: p.y };
  }
  return { range, heading, elevation: Math.round(pitch * 180 / Math.PI), zoom: Math.max(1, finite(sight.zoom, 1)),
    pip, slewing: !!state && Math.abs(Math.atan2(Math.sin(state.yaw - yaw), Math.cos(state.yaw - yaw))) + Math.abs(state.pitch - pitch) > 0.02 };
}

/** World point `ahead` metres along the hull's nose axis from a mount pivot (hull frame, -Z forward). */
function hullPoint(row, registry, mountId, ahead) {
  const pivot = registry?.vehicleDef?.(row)?.mounts?.[mountId]?.pivot;
  if (Array.isArray(pivot) && typeof registry.vehicleLocalPoint === 'function') {
    return registry.vehicleLocalPoint(row, pivot[0], pivot[1], pivot[2] + ahead);
  }
  if (!Number.isFinite(row?.x)) return null;
  const dir = forwardFromAngles(finite(row.yaw), finite(row.pitch));
  return [row.x - dir[0] * ahead, finite(row.y) + 1 - dir[1] * ahead, row.z - dir[2] * ahead];
}

/** Enemy aircraft closest to the boresight within range and a cone (default 15°). */
export function pickAirTarget(row, dir, from, vehicles, selfTeam, range, cone = 15 * Math.PI / 180) {
  let best = null, bestAngle = cone;
  for (const v of vehicles || []) {
    if (!v || v.id === row.id || !isAircraftType(v.type) || !(v.hp > 0) || !v.team || v.team === selfTeam) continue;
    const point = [v.x, v.y, v.z];
    if (Math.hypot(v.x - from[0], v.y - from[1], v.z - from[2]) > range) continue;
    const angle = angleTo(dir, from, point);
    if (angle < bestAngle) { bestAngle = angle; best = v; }
  }
  return best;
}

/**
 * Locker box for our own lock attempt (cq[5]): progress is authoritative; the
 * box marks the enemy aircraft inside the server's lock cone and range for
 * the weapon in use (jet AA missile when flying the plane, else the Engineer's
 * AX-9 STINGER), with a little slack for the view moving between snapshots.
 * `lockScale` is the weather's lock multiplier (cq.weather.lock): fog and storms
 * shorten the server's lock range, so the box never marks an aircraft past it.
 */
export function lockerModel(self, { projector = null, vehicles = [], selfTeam = null, camera = null, seated = null, registry = vehicleDefs,
  lockScale = 1 } = {}) {
  const progress = decodeConquestPlayer(self)?.lockProgress ?? 0;
  if (!(progress > 0)) return null;
  let target = null;
  if (projector && camera) {
    const rules = isFalke(seated?.row) ? FALKE_LOCK : registry?.LOCK_RULES?.[seated?.row?.type === 'plane' ? 'aaMissile' : 'stinger'] ?? { range: 400, cone: 15 * Math.PI / 180 };
    const dir = forwardFromAngles(camera.yaw, camera.pitch);
    const from = [camera.x, camera.y, camera.z];
    const scale = Number.isFinite(lockScale) && lockScale > 0 ? lockScale : 1;
    target = pickAirTarget({ id: seated?.row?.id ?? null }, dir, from, vehicles, selfTeam, rules.range * scale * 1.1, rules.cone * 1.5);
  }
  const screen = target && projector ? projector.project(target.x, target.y, target.z) : null;
  return { progress, locked: progress >= 1, label: progress >= 1 ? 'LOCKED' : `LOCKING ${Math.round(progress * 100)}%`,
    box: screen && !screen.behind ? { x: screen.x, y: screen.y } : null, targetId: target ? String(target.id) : null };
}

/* ----------------------------------------------------------------- markers */

/** Flag markers beyond this many metres that are no current objective draw small and faint (`quiet`). */
export const QUIET_FLAG_M = 150;

/**
 * Screen-space flag markers: letter, distance, progress arc, edge clamp, contested pulse.
 * `compactEdges` (phone landscape) also draws every off-screen flag small, whatever its
 * distance, unless it is the next target, contested, changing hands or the active sector.
 */
export function flagMarkerModels(cq, self, selfTeam, projector, insets, { compactEdges = false } = {}) {
  if (!cq || !projector) return [];
  const chips = new Map(flagChipModels(cq, selfTeam).map(c => [c.id, c]));
  const eye = { x: finite(self?.x), y: finite(self?.y), z: finite(self?.z) };
  const models = cq.flags.filter(f => Number.isFinite(f.x) && Number.isFinite(f.z)).map(flag => {
    const y = Number.isFinite(flag.y) ? flag.y + 6 : eye.y;
    const p = projector.project(flag.x, y, flag.z);
    const placed = clampToEdge(p, projector.width, projector.height, insets);
    const chip = chips.get(flag.id);
    const line = invasionLineOf(cq, flag.id);
    return { id: flag.id, ...(line ? { letter: String(line.n) } : {}), x: placed.x, y: placed.y, edge: placed.edge, angle: placed.angle,
      distance: Math.round(Math.hypot(flag.x - eye.x, flag.z - eye.z)), owner: chip.owner, lean: chip.lean,
      fill: chip.fill, contested: chip.contested, moving: chip.moving, inside: zoneAt(cq, self)?.id === flag.id, role: chip.role };
  });
  // The next target: the nearest flag still to take (Breakthrough: never a locked or finished one).
  const target = models.filter(m => m.owner !== 'own' && m.role !== 'locked' && m.role !== 'captured')
    .reduce((best, m) => (!best || m.distance < best.distance ? m : best), null);
  return models.map(m => ({ ...m,
    quiet: (m.distance > QUIET_FLAG_M || (compactEdges && m.edge)) && m !== target && !m.contested && !m.moving && m.role !== 'active' }));
}

/** Screen box of one flag marker around its centre: the 40 px diamond plus the distance label below it. */
export const FLAG_MARKER_BOX = Object.freeze({ left: 24, right: 24, top: 22, bottom: 36 });
/** The same box of a small (`quiet`) flag marker: the shrunk diamond with its distance close under it. */
export const QUIET_MARKER_BOX = Object.freeze({ left: 20, right: 20, top: 20, bottom: 26 });
/** A marker's direction arrow reaches this far past its box (full size, small); it keeps that much off the panels too. */
const EDGE_ARROW_REACH = 8, QUIET_ARROW_REACH = 3;
/** Clear space kept between two flag markers, so a column of edge markers reads as separate markers. */
export const EDGE_MARKER_GAP = 10;
const EDGE_STEP = 4;
const DIAMOND_HALF = 14;

const rectsHit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Edge-clamped flag markers slide along their border so they never stack on
 * each other or on fixed HUD panels (`obstacles`: screen rects of the minimap,
 * vehicle card, touch buttons...). Nearest flags keep their natural slot first;
 * the others slide away from their nearest neighbour on the same border, so
 * the order along the border follows the flags' bearings. A marker whose border
 * is full moves to the nearest free slot on another border; when no slot clears
 * the panels it still keeps clear of the other markers (a marker over a panel
 * edge reads better than two piled markers). On-screen markers are
 * world-anchored: they are avoided and only step up above a `solid` obstacle
 * (the use / exit prompt) that would hide their diamond.
 */
export function spreadEdgeMarkers(models, { width, height, insets = {}, obstacles = [], box = FLAG_MARKER_BOX, quietBox = QUIET_MARKER_BOX, gap = EDGE_MARKER_GAP } = {}) {
  if (!Array.isArray(models) || !(models.some(m => m.edge && !m.inside) || obstacles.some(o => o?.solid))) return models;
  const { top = 72, bottom = 96, left = 40, right = 40 } = insets;
  const minX = left, maxX = width - right, minY = top, maxY = height - bottom;
  const pad = gap / 2;
  const rectAt = (m, x, y, grow = 0) => {
    const b = m.quiet ? quietBox : box;
    return { left: x - b.left - grow, right: x + b.right + grow, top: y - b.top - grow, bottom: y + b.bottom + grow };
  };
  const out = models.map(m => ({ ...m }));
  for (const m of out) {
    if (m.edge || m.inside) continue;
    // Only a covered diamond moves; a prompt grazing the distance label leaves the marker on its point.
    const diamond = { left: m.x - DIAMOND_HALF, right: m.x + DIAMOND_HALF, top: m.y - DIAMOND_HALF, bottom: m.y + DIAMOND_HALF };
    for (const o of obstacles) if (o?.solid && rectsHit(diamond, o)) m.y = o.top - (m.quiet ? quietBox : box).bottom;
  }
  // Marker rects carry half the gap each, so two neighbours keep `gap` px between them.
  const placed = out.filter(m => !m.edge && !m.inside).map(m => rectAt(m, m.x, m.y, pad));
  const clearOfMarkers = (m, x, y) => { const r = rectAt(m, x, y, pad); return !placed.some(p => rectsHit(r, p)); };
  const clearOfPanels = (m, x, y) => { const r = rectAt(m, x, y, m.quiet ? QUIET_ARROW_REACH : EDGE_ARROW_REACH); return !obstacles.some(o => o && rectsHit(r, o)); };
  const free = (m, x, y) => clearOfPanels(m, x, y) && clearOfMarkers(m, x, y);
  const onBorder = [];
  const order = out.filter(m => m.edge && !m.inside).sort((a, b) => a.distance - b.distance || String(a.id).localeCompare(String(b.id)));
  const around = [];
  for (let x = minX; x <= maxX; x += EDGE_STEP) around.push({ x, y: minY }, { x, y: maxY });
  for (let y = minY; y <= maxY; y += EDGE_STEP) around.push({ x: minX, y }, { x: maxX, y });
  const nearestOf = (list, m) => list.reduce((best, p) => (!best || Math.hypot(p.x - m.x, p.y - m.y) < Math.hypot(best.x - m.x, best.y - m.y) ? p : best), null);
  for (const m of order) {
    // Left / right borders slide vertically; top / bottom borders slide horizontally.
    const vertical = Math.abs(m.x - minX) < 0.5 || Math.abs(m.x - maxX) < 0.5;
    const side = vertical ? (m.x < width / 2 ? 'left' : 'right') : (m.y < height / 2 ? 'top' : 'bottom');
    const [lo, hi, start] = vertical ? [minY, maxY, m.y] : [minX, maxX, m.x];
    // Slide away from the nearest already placed neighbour on this border (keeps the bearing order).
    const neighbour = onBorder.filter(n => n.side === side).reduce((best, n) => (!best || Math.abs(n.along - start) < Math.abs(best.along - start) ? n : best), null);
    const dir = neighbour && start < neighbour.along ? -1 : 1;
    const span = Math.max(start - lo, hi - start);
    let spot = null;
    for (let d = 0; d <= span && !spot; d += EDGE_STEP) {
      for (const along of d === 0 ? [start] : [start + d * dir, start - d * dir]) {
        if (along < lo || along > hi) continue;
        const x = vertical ? m.x : along, y = vertical ? along : m.y;
        if (free(m, x, y)) { spot = { x, y }; break; }
      }
    }
    // A full border (phone landscape's side rails are mostly HUD): take the nearest free slot on the others,
    // then the nearest slot that at least clears the other markers.
    if (!spot) spot = nearestOf(around.filter(p => free(m, p.x, p.y)), m) ?? nearestOf(around.filter(p => clearOfMarkers(m, p.x, p.y)), m);
    if (spot) { m.x = spot.x; m.y = spot.y; }
    placed.push(rectAt(m, m.x, m.y, pad));
    onBorder.push({ side, along: start });
  }
  return out;
}

const DOWN_RANGE = 40, SQUAD_RANGE = 400, TEAM_RANGE = 160, SPOT_RANGE = 600;
/** A Medic sees downed mates this far and a heal cross over mates under WOUNDED_FRACTION HP within WOUNDED_RANGE. */
const MEDIC_DOWN_RANGE = 60, WOUNDED_RANGE = 40, WOUNDED_FRACTION = 0.6;

/**
 * Unit markers: squadmates (green, named), teammates (blue dots), downed
 * teammates within 40 m (cross) and spotted enemies (red diamonds) from
 * cq[3] and vehicles[].sp. Seated players are represented by their hull.
 */
export function unitMarkerModels({ self, players = [], vehicles = [], selfTeam, projector, insets = undefined } = {}) {
  if (!projector || !self) return [];
  const selfId = String(self.id);
  const selfInfo = decodeConquestPlayer(self);
  const squad = selfInfo?.squad | 0;
  const medic = KITS[selfInfo?.kit]?.ability === 'revive';
  const out = [];
  const eye = { x: finite(self.x), y: finite(self.y), z: finite(self.z) };
  const place = (x, y, z, edgeAllowed) => {
    const p = projector.project(x, y, z);
    if (!edgeAllowed && !p.inside) return null;
    const placed = edgeAllowed ? clampToEdge(p, projector.width, projector.height, insets) : { x: p.x, y: p.y, edge: false, angle: 0 };
    return placed;
  };
  for (const p of players || []) {
    if (!p || String(p.id) === selfId || !Number.isFinite(p.x)) continue;
    const info = decodeConquestPlayer(p);
    const distance = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
    if (p.team === selfTeam) {
      if (info?.down && distance <= (medic ? MEDIC_DOWN_RANGE : DOWN_RANGE)) {
        const s = place(p.x, p.y + 0.6, p.z, true);
        if (s) out.push({ kind: 'down', id: String(p.id), name: p.name || '', distance: Math.round(distance), ...s });
        continue;
      }
      if (!alive(p) || p.vehicleId) continue;
      // Medic: a green cross over wounded mates nearby (row hp is authoritative).
      if (medic && distance <= WOUNDED_RANGE && Number.isFinite(p.hp) && p.hp > 0 && p.hp < WOUNDED_FRACTION * 100) {
        const s = place(p.x, p.y + 2.5, p.z, false);
        if (s) out.push({ kind: 'wounded', id: String(p.id), name: '', distance: Math.round(distance), hp: Math.round(p.hp), ...s });
      }
      const mate = squad > 0 && (info?.squad | 0) === squad;
      if (distance > (mate ? SQUAD_RANGE : TEAM_RANGE)) continue;
      const s = place(p.x, p.y + 2.1, p.z, false);
      if (s) out.push({ kind: mate ? 'squad' : 'team', id: String(p.id), name: mate ? p.name || '' : '', distance: Math.round(distance), ...s });
    } else if (p.team && info?.spotted && alive(p) && !p.vehicleId && distance <= SPOT_RANGE) {
      const s = place(p.x, p.y + 2.2, p.z, false);
      if (s) out.push({ kind: 'spotted', id: String(p.id), name: '', distance: Math.round(distance), ...s });
    }
  }
  for (const v of vehicles || []) {
    if (!v || !(v.hp > 0) || !Number.isFinite(v.x) || !v.team || v.team === selfTeam || v.sp !== 1) continue;
    const distance = Math.hypot(v.x - eye.x, v.y - eye.y, v.z - eye.z);
    if (distance > SPOT_RANGE * 1.5) continue;
    const s = place(v.x, v.y + 4, v.z, false);
    if (s) out.push({ kind: 'spotted-vehicle', id: String(v.id), vehicleType: v.type, name: VEHICLE_LABELS[v.type] || '', distance: Math.round(distance), ...s });
  }
  return out;
}

/** Spotted enemy hulls within this range keep their name tag; farther ones step back to the icon. */
export const VEHICLE_LABEL_M = 150;
/** A hull this close to the crosshair names itself again, so aiming identifies and ranges it. */
const VEHICLE_AIM_PX = 70;
/** A tag whose hull a reticle already boxes (lock, radar track) stands this much higher, clear of that box. */
const VEHICLE_TRACKED_LIFT = 30;
/** Highest a tag climbs to stand clear of a flag marker it would otherwise cover. */
const VEHICLE_FLAG_LIFT = 60;
/** A badge may reach this far under or over a neighbouring tag before it is counted on it instead. */
const VEHICLE_TAG_OVERLAP = 5;
/** Unit labels within this many px of a screen side hang inward (markers.js). */
export const UNIT_EDGE_PX = 70;
/**
 * Tag geometry (conquest.css spotted-vehicle): it stands VEHICLE_TAG_TAIL px above its point
 * on a pointer; hanging inward, the pointer sits VEHICLE_TAG_INSET px from the tag's end.
 */
const VEHICLE_TAG_TAIL = 5, VEHICLE_TAG_H = 18, VEHICLE_BADGE_W = 22, VEHICLE_TAG_PAD = 28, VEHICLE_CHAR_W = 6, VEHICLE_TAG_INSET = 11;

/**
 * Spotted-vehicle tags with a hierarchy (unitMarkerModels order is otherwise flat):
 * the hull under the crosshair, the nearest one and those within VEHICLE_LABEL_M carry
 * "TYPE distance"; the rest are icon badges (`quiet`). A name that would overlap a
 * better tag drops, a badge that would sit on another tag is counted on it (`more`),
 * a tag steps above a flag marker it would cover, and a hull the reticle already boxes
 * (`tracked` vehicle ids) keeps only a badge above that box. Tags stay on screen at the
 * top and sides. No spotted hull loses its marker except into a counted one.
 * `near` marks a tag over the crosshair. Tags are listed back to front.
 */
export function declutterVehicleMarkers(units, { width = 0, height = 0, flags = [], tracked = [] } = {}) {
  const vehicles = units.filter(m => m.kind === 'spotted-vehicle');
  if (!vehicles.length) return units;
  const boxed = new Set(tracked.filter(id => id != null).map(String));
  const cx = width / 2, cy = height / 2;
  const aimed = m => Math.hypot(m.x - cx, m.y - cy) <= VEHICLE_AIM_PX;
  const nearest = vehicles.filter(m => !boxed.has(m.id)).reduce((best, m) => (!best || m.distance < best.distance ? m : best), null);
  // Lowest flags first, so one lift can clear a stack.
  const flagRects = flags.filter(f => !f.inside).map(f => {
    const b = f.quiet && !f.order ? QUIET_MARKER_BOX : FLAG_MARKER_BOX;
    return { left: f.x - b.left, right: f.x + b.right, top: f.y - b.top - (f.order ? 20 : 0), bottom: f.y + b.bottom };
  }).sort((a, b) => b.top - a.top);
  const minY = VEHICLE_TAG_TAIL + VEHICLE_TAG_H + 1;
  const tagRect = (x, y, text) => {
    const w = text ? VEHICLE_TAG_PAD + text.length * VEHICLE_CHAR_W : VEHICLE_BADGE_W;
    const left = width > 0 && x > width - UNIT_EDGE_PX ? x + VEHICLE_TAG_INSET - w : width > 0 && x < UNIT_EDGE_PX ? x - VEHICLE_TAG_INSET : x - w / 2;
    return { left, right: left + w, top: y - VEHICLE_TAG_TAIL - VEHICLE_TAG_H, bottom: y - VEHICLE_TAG_TAIL };
  };
  const labelOf = m => [m.quiet ? '' : `${m.name} ${m.distance} m`, m.more ? `+${m.more}` : ''].filter(Boolean).join(' ');
  const placed = [];
  const order = [...vehicles].sort((a, b) => aimed(b) - aimed(a) || a.distance - b.distance || a.id.localeCompare(b.id));
  for (const v of order) {
    const isTracked = boxed.has(v.id);
    let quiet = isTracked || !(aimed(v) || v === nearest || v.distance <= VEHICLE_LABEL_M);
    const text = () => (quiet ? '' : `${v.name} ${v.distance} m`);
    const x = width > 0 ? Math.min(Math.max(v.x, VEHICLE_TAG_INSET), width - VEHICLE_TAG_INSET) : v.x;
    const anchor = Math.max(minY, v.y - (isTracked ? VEHICLE_TRACKED_LIFT : 0));
    const clearOfFlags = () => flagRects.reduce((y, f) => (rectsHit(tagRect(x, y, text()), f)
      && anchor - (f.top + VEHICLE_TAG_TAIL) <= VEHICLE_FLAG_LIFT ? Math.max(minY, f.top + VEHICLE_TAG_TAIL) : y), anchor);
    let y = clearOfFlags();
    // A name needs room of its own; a badge only gives way to a tag that would hide it.
    if (!quiet && placed.some(p => rectsHit(tagRect(x, y, text()), p.rect))) { quiet = true; y = clearOfFlags(); }
    const host = quiet ? placed.find(p => {
      const a = tagRect(x, y, ''), b = p.rect;
      return Math.min(a.right, b.right) - Math.max(a.left, b.left) > VEHICLE_TAG_OVERLAP
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > VEHICLE_TAG_OVERLAP;
    }) : null;
    if (host) {
      host.model.more = (host.model.more || 0) + 1;
      host.rect = tagRect(host.model.x, host.model.y, labelOf(host.model));
      continue;
    }
    const rect = tagRect(x, y, text());
    const near = rectsHit(rect, { left: cx - 14, right: cx + 14, top: cy - 14, bottom: cy + 14 });
    placed.push({ rect, model: { ...v, x, y, quiet, near, tracked: isTracked } });
  }
  // Farthest badges first, named tags last: the better tag paints over the worse one.
  const tags = placed.map(p => p.model).reverse().sort((a, b) => b.quiet - a.quiet);
  return [...units.filter(m => m.kind !== 'spotted-vehicle'), ...tags];
}

/* ----------------------------------------------------------------- minimap */

/**
 * Recon gadget map items (match.conquest.recon, docs/conquest.md "Recon
 * gadgets"): own-team spawn beacons and motion sensors (with their sensing
 * ring), enemy beacons within enemyRevealRange of the viewer or spotted by
 * its team. Sensed enemies are added by mapItems.
 */
export function reconMapItems({ cq, self, selfTeam, players = [] } = {}) {
  const recon = cq?.recon;
  if (!recon || !selfTeam) return [];
  const items = [];
  const squadOf = new Map((players || []).filter(Boolean).map(p => [String(p.id), decodeConquestPlayer(p)?.squad | 0]));
  const squad = decodeConquestPlayer(self)?.squad | 0;
  const near = (g, range) => self && alive(self) && Number.isFinite(self.x) && Math.hypot(g.x - self.x, g.z - self.z) <= range;
  for (const b of recon.beacons || []) {
    if (!Number.isFinite(b?.x)) continue;
    if (b.team === selfTeam) {
      const mine = String(b.ownerId) === String(self?.id ?? '');
      const mate = mine || (squad > 0 && squadOf.get(String(b.ownerId)) === squad);
      items.push({ kind: 'beacon', id: String(b.id), rel: mate ? 'squad' : 'own', own: mine, x: b.x, z: b.z,
        cooldownMs: finite(b.cooldownMs), hp: finite(b.hp) });
    } else if (b.spottedBy === selfTeam || near(b, RECON_GADGET_RULES.beacon.enemyRevealRange)) {
      items.push({ kind: 'beacon', id: String(b.id), rel: 'spotted', x: b.x, z: b.z });
    }
  }
  for (const g of recon.sensors || []) {
    if (!Number.isFinite(g?.x) || g.team !== selfTeam) continue;
    items.push({ kind: 'sensor', id: String(g.id), rel: 'own', own: String(g.ownerId) === String(self?.id ?? ''),
      x: g.x, z: g.z, radius: RECON_GADGET_RULES.sensor.radius, leftMs: finite(g.leftMs) });
  }
  return items;
}

/** The glyph of a supply crate kind (icons.js): the ammo box or the medical cross. */
export const CRATE_GLYPHS = Object.freeze({ ammocrate: 'ammo', medcrate: 'revive' });
/** World markers over own-team supply crates are drawn within this range (m). */
export const CRATE_MARKER_RANGE = 60;

/**
 * Supply crate map items (match.conquest.crates, docs/conquest.md "Infantry
 * supply"): the own team's crates only, with their reach ring. Enemy crates
 * never reach the map.
 */
export function crateMapItems({ cq, self, selfTeam } = {}) {
  if (!selfTeam || !Array.isArray(cq?.crates)) return [];
  return cq.crates.filter(c => c && c.team === selfTeam && Number.isFinite(c.x)).map(c => ({ kind: 'crate', crate: c.kind,
    glyph: CRATE_GLYPHS[c.kind] ?? 'ammo', id: String(c.id), rel: String(c.ownerId) === String(self?.id ?? '') ? 'self' : 'own',
    x: c.x, z: c.z, radius: SUPPLY_CRATE_RULES.radius, lingerMs: finite(c.lingerMs) }));
}

/** Screen markers (a small glyph and the distance) over own-team crates in view within CRATE_MARKER_RANGE. */
export function crateMarkerModels({ cq, self, selfTeam, projector } = {}) {
  if (!projector || !self || !selfTeam || !Array.isArray(cq?.crates)) return [];
  const out = [];
  for (const c of cq.crates) {
    if (!c || c.team !== selfTeam || ![c.x, c.y, c.z].every(Number.isFinite)) continue;
    const distance = Math.hypot(c.x - finite(self.x), c.y - finite(self.y), c.z - finite(self.z));
    if (distance > CRATE_MARKER_RANGE) continue;
    const p = projector.project(c.x, c.y + 1.1, c.z);
    if (!p?.inside) continue;
    out.push({ kind: 'crate', crate: c.kind, glyph: CRATE_GLYPHS[c.kind] ?? 'ammo', id: `crate:${c.id}`, name: '', distance: Math.round(distance), x: p.x, y: p.y });
  }
  return out;
}

/**
 * Map items in world coordinates with team-relative tones. Enemies appear
 * only while spotted or revealed by an own motion sensor; teammates and
 * own-team hulls always.
 */
export function mapItems({ cq, self, players = [], vehicles = [], selfTeam }) {
  if (!cq) return [];
  const items = [];
  const selfId = String(self?.id ?? '');
  const squad = decodeConquestPlayer(self)?.squad | 0;
  const sensed = new Set(selfTeam ? cq.recon?.sensed?.[selfTeam] ?? [] : []);
  // Invasion: there is no enemy HQ, and the soldiers' HQ is wherever the front line deploys them.
  const front = invasionFront(cq)?.deploy?.[0] ?? null;
  if (front) items.push({ kind: 'hq', team: 'alpha', rel: 'own', x: front.x, z: front.z, radius: 16, label: 'HQ', name: 'FRONT LINE' });
  for (const [team, base] of cq.invasion ? [] : Object.entries(cq.bases || {})) {
    if (!Number.isFinite(base?.x)) continue;
    items.push({ kind: 'hq', team, rel: relativeTeam(team, selfTeam), x: base.x, z: base.z, radius: finite(base.radius, 56), label: 'HQ', name: base.name || `${teamDisplayName(team)} HQ` });
  }
  for (const chip of flagChipModels(cq, selfTeam)) {
    const flag = cq.flags.find(f => f.id === chip.id);
    if (!Number.isFinite(flag?.x)) continue;
    items.push({ kind: 'flag', id: flag.id, rel: chip.owner, lean: chip.lean, fill: chip.fill, contested: chip.contested,
      x: flag.x, z: flag.z, radius: flag.radius, label: invasionLineOf(cq, flag.id)?.n?.toString() ?? flag.id, name: flag.name, ...(chip.role ? { role: chip.role } : {}),
      ...(flagSupplyPip(flag, selfTeam) ? { supply: flagSupplyPip(flag, selfTeam) } : {}) });
  }
  items.push(...frontLineItems(cq, selfTeam));
  for (const v of vehicles || []) {
    if (!v || !(v.hp > 0) || !Number.isFinite(v.x)) continue;
    const rel = relativeTeam(v.team, selfTeam);
    if (rel === 'enemy' && v.sp !== 1) continue;
    if (rel === 'neutral') continue;
    items.push({ kind: 'vehicle', id: String(v.id), rel: rel === 'enemy' ? 'spotted' : 'own', vehicleType: v.type, x: v.x, z: v.z, yaw: finite(v.yaw) });
  }
  for (const p of players || []) {
    if (!p || String(p.id) === selfId || !Number.isFinite(p.x)) continue;
    const info = decodeConquestPlayer(p);
    if (p.team === selfTeam) {
      if (info?.down) { items.push({ kind: 'down', id: String(p.id), rel: 'own', x: p.x, z: p.z }); continue; }
      if (!alive(p) || p.vehicleId) continue;
      const mate = squad > 0 && (info?.squad | 0) === squad;
      items.push({ kind: mate ? 'squad' : 'team', id: String(p.id), rel: mate ? 'squad' : 'own', x: p.x, z: p.z, yaw: finite(p.yaw), name: p.name || '' });
    } else if (p.team && info?.spotted && alive(p) && !p.vehicleId) {
      items.push({ kind: 'spotted', id: String(p.id), rel: 'spotted', x: p.x, z: p.z });
    } else if (p.team && sensed.has(String(p.id)) && alive(p) && !p.vehicleId) {
      // Revealed by an own motion sensor: a pulsing dot, not a spot mark.
      items.push({ kind: 'sensed', id: String(p.id), rel: 'spotted', x: p.x, z: p.z });
    }
  }
  items.push(...reconMapItems({ cq, self, selfTeam, players }));
  items.push(...crateMapItems({ cq, self, selfTeam }));
  if (self && alive(self) && Number.isFinite(self.x)) {
    // The Medic's heal aura reach around itself (KIT_ROLE_RULES.healRadius).
    if (KITS[decodeConquestPlayer(self)?.kit]?.aura === 'heal' && !self.vehicleId) items.push({ kind: 'aura', id: `${selfId}:aura`, rel: 'squad', x: self.x, z: self.z, radius: KIT_ROLE_RULES.healRadius });
    items.push({ kind: 'self', id: selfId, rel: 'self', x: self.x, z: self.z, yaw: finite(self.yaw) });
  }
  return items;
}

/**
 * Breakthrough front lines for the maps (world segments square to the HQ
 * axis, `half` metres either side of it): the line that bounds the local side
 * (`edge` 'rear' for defenders, 'lead' for attackers, tone 'danger') and the
 * other boundary of the active sector (tone 'border'). Empty in plain Conquest.
 */
export function frontLineItems(cq, selfTeam, { half = 900 } = {}) {
  const bt = cq?.breakthrough, front = bt ? breakthroughFrontOf(cq) : null;
  if (!front) return [];
  const own = selfTeam === 'bravo' ? 'bravo' : 'alpha', attacking = own === bt.attackers;
  const { axis } = front;
  const ahead = bt.sector < front.lines.length ? front.lines[bt.sector] : null;
  const rows = [
    { edge: 'rear', t: front.rear, tone: attacking ? 'border' : 'danger' },
    { edge: 'lead', t: attacking ? front.lead : ahead, tone: attacking ? 'danger' : 'border' },
  ];
  return rows.filter(row => Number.isFinite(row.t)).map(row => {
    const x = axis.x + axis.dx * row.t, z = axis.z + axis.dz * row.t;
    return { kind: 'front', id: `front:${row.edge}`, edge: row.edge, tone: row.tone, x, z,
      a: { x: x - axis.dz * half, z: z + axis.dx * half }, b: { x: x + axis.dz * half, z: z - axis.dx * half } };
  });
}

/** Heading-up minimap placement: px offsets from the map centre for a radius in metres. */
export function minimapPlacement(item, center, yaw, pxPerMetre) {
  const local = localPlanar(item.x - center.x, item.z - center.z, yaw);
  return { x: local.right * pxPerMetre, y: -local.forward * pxPerMetre, heading: Number.isFinite(item.yaw) ? item.yaw - yaw : 0 };
}

/* ------------------------------------------------------------------ events */

/** Score ticker entry for an own `score` event. */
export function scoreEntry(ev, selfId) {
  if (ev?.kind !== 'score' || String(ev.id) !== String(selfId)) return null;
  const pts = Math.round(finite(ev.pts));
  const reason = typeof ev.reason === 'string' ? ev.reason : '';
  return { pts, reason, label: SCORE_LABELS[reason] || reason.replace(/_/g, ' ').toUpperCase() || 'SCORE',
    text: `+${pts} ${SCORE_LABELS[reason] || 'SCORE'}`, base: SCORE_POINTS[reason] ?? null };
}

/** Banner for a hijacked hull: your own hijack, a teammate's, or one of your team's hulls lost to the enemy. */
export function hijackBanner(ev, selfTeam, selfId) {
  if (ev?.kind !== 'vehicle_hijacked' || !selfTeam) return null;
  const name = VEHICLE_LABELS[ev.type] || 'VEHICLE', key = `hij:${ev.vehicleId}:${ev.to}`;
  if (selfId != null && String(ev.by) === String(selfId)) return { key, tone: 'own', title: `${name} HIJACKED`, detail: 'IT FIGHTS FOR YOUR TEAM NOW', priority: 5 };
  if (ev.to === selfTeam) return { key, tone: 'own', title: `ENEMY ${name} HIJACKED`, detail: 'A TEAMMATE TOOK IT', priority: 2 };
  if (ev.from === selfTeam) return { key, tone: 'enemy', title: `${name} HIJACKED`, detail: 'THE ENEMY TOOK AN EMPTY HULL', priority: 3 };
  return null;
}

/** Banner for an own Recon gadget event (recon_gadget): beacon laid or lost, sensor live. */
export function reconGadgetBanner(ev, selfId) {
  if (ev?.kind !== 'recon_gadget' || selfId == null || String(ev.owner) !== String(selfId)) return null;
  const key = `rg:${ev.id}:${ev.state}`;
  if (ev.gadget === 'beacon') {
    if (ev.state === 'placed') return { key, tone: 'own', title: 'SPAWN BEACON PLACED', detail: 'YOUR SQUAD CAN DEPLOY ON IT', priority: 2 };
    if (ev.state === 'destroyed') return { key, tone: 'enemy', title: 'SPAWN BEACON DESTROYED', detail: 'REDEPLOY AS RECON FOR A NEW ONE', priority: 3 };
    return null;
  }
  if (ev.gadget === 'sensor' && ev.state === 'placed') {
    const r = RECON_GADGET_RULES.sensor;
    return { key, tone: 'own', title: 'MOTION SENSOR ACTIVE', detail: `${r.radius} M · ${Math.round(r.lifeMs / 1000)} S`, priority: 1 };
  }
  if (ev.gadget === 'sensor' && ev.state === 'destroyed') return { key, tone: 'enemy', title: 'MOTION SENSOR DESTROYED', detail: '', priority: 1 };
  return null;
}

const CRATE_NAMES = Object.freeze({ ammocrate: 'AMMO CRATE', medcrate: 'MEDICAL CRATE' });
const CRATE_REFUSED_TEXT = Object.freeze({ ground: 'NO GROUND AHEAD', blocked: 'NO ROOM AHEAD', cooldown: 'MOVED TOO RECENTLY', state: 'NOT ON FOOT' });

/** A banner for an own `supply_crate` event (placed, moved, refused, destroyed), or null. */
export function supplyCrateBanner(ev, selfId) {
  if (ev?.kind !== 'supply_crate' || selfId == null || String(ev.owner) !== String(selfId)) return null;
  const name = CRATE_NAMES[ev.crate] ?? 'SUPPLY CRATE', key = `sc:${ev.id}:${ev.state}:${ev.at ?? ''}`;
  const reach = `MATES WITHIN ${SUPPLY_CRATE_RULES.radius} M`;
  if (ev.state === 'placed' || ev.state === 'moved') {
    return { key, tone: 'own', title: `${name} ${ev.state === 'moved' ? 'MOVED' : 'PLACED'}`,
      detail: ev.crate === 'medcrate' ? `HEALS ${reach}` : `RESUPPLIES ${reach}`, priority: 1 };
  }
  if (ev.state === 'refused' && ev.reason !== 'kit') return { key, tone: 'neutral', title: `CAN'T PLACE ${name}`, detail: CRATE_REFUSED_TEXT[ev.reason] ?? '', priority: 1 };
  if (ev.state === 'destroyed') return { key, tone: 'enemy', title: `${name} DESTROYED`, detail: 'PLACE A NEW ONE', priority: 2 };
  return null;
}

/**
 * Objective banners from events: captured, lost, neutralized, under attack
 * (flag_state with the enemy moving control on an own flag), ticket low.
 * `flagOwner` is the owner of the flag in the latest snapshot before the event.
 */
export function bannerForEvent(ev, selfTeam, { flagOwner = null, flagName = null } = {}) {
  if (!ev || !selfTeam) return null;
  const label = id => `OBJECTIVE ${id}${flagName ? ` · ${String(flagName).toUpperCase()}` : ''}`;
  switch (ev.kind) {
    case 'flag_captured':
      return ev.team === selfTeam
        ? { key: `cap:${ev.flag}`, tone: 'own', title: `${label(ev.flag)} CAPTURED`, detail: 'FLAG SECURED', flag: ev.flag, priority: 3 }
        : { key: `cap:${ev.flag}`, tone: 'enemy', title: `${label(ev.flag)} TAKEN BY ${teamDisplayName(ev.team)}`, detail: 'RETAKE IT', flag: ev.flag, priority: 2 };
    case 'flag_neutralized':
      if (ev.prev === selfTeam) return { key: `neu:${ev.flag}`, tone: 'enemy', title: `${label(ev.flag)} LOST`, detail: 'FLAG NEUTRALIZED', flag: ev.flag, priority: 4 };
      if (ev.team === selfTeam) return { key: `neu:${ev.flag}`, tone: 'own', title: `${label(ev.flag)} NEUTRALIZED`, detail: 'KEEP CAPTURING', flag: ev.flag, priority: 2 };
      return null;
    case 'flag_state':
      if (flagOwner !== selfTeam) return null;
      if ((ev.state === 'neutralizing' && ev.team && ev.team !== selfTeam) || ev.state === 'contested') {
        return { key: `atk:${ev.flag}`, tone: 'enemy', title: `${label(ev.flag)} UNDER ATTACK`, detail: ev.state === 'contested' ? 'CONTESTED' : 'DEFEND IT', flag: ev.flag, priority: 1 };
      }
      return null;
    case 'sector_captured': {
      const number = (ev.sector | 0) + 1, last = !(ev.next >= 0);
      if (ev.team === selfTeam) {
        return { key: `sec:${ev.sector}`, tone: 'own', title: last ? 'BROKEN THROUGH' : `SECTOR ${number} CAPTURED`,
          detail: last ? 'THE LAST SECTOR FELL' : `${ev.refill > 0 ? `+${ev.refill} TICKETS · ` : ''}PUSH TO SECTOR ${ev.next + 1}`, priority: 6 };
      }
      return { key: `sec:${ev.sector}`, tone: 'enemy', title: last ? 'LINE BROKEN' : `SECTOR ${number} LOST`,
        detail: last ? 'THE ATTACKERS BROKE THROUGH' : `FALL BACK TO SECTOR ${ev.next + 1}`, priority: 6 };
    }
    case 'sector_overtime':
      return ev.team === selfTeam
        ? { key: 'sec:ot', tone: 'enemy', title: 'OVERTIME', detail: 'NO TICKETS LEFT · HOLD THE FLAG', priority: 7 }
        : { key: 'sec:ot', tone: 'own', title: 'ATTACKERS OUT OF TICKETS', detail: 'CLEAR THE FLAG TO WIN', priority: 7 };
    case 'ticket_low': {
      const own = ev.team === selfTeam;
      return { key: `tl:${ev.team}:${ev.tickets}`, tone: own ? 'enemy' : 'own', title: own ? 'REINFORCEMENTS LOW' : 'ENEMY REINFORCEMENTS LOW',
        detail: `${teamDisplayName(ev.team)} · ${Math.max(0, ev.tickets | 0)} TICKETS`, priority: 5 };
    }
    default:
      return null;
  }
}

/** Match-end banner from the authoritative result (phase post + winner). */
export function matchEndBanner(match, selfTeam) {
  if (match?.mode !== 'conquest' || match.phase !== 'post') return null;
  const winner = match.winner ?? null;
  if (winner == null) return { key: 'end:draw', tone: 'neutral', title: 'DRAW', detail: 'TICKETS AND FLAGS EVEN', priority: 9, outcome: 'draw' };
  const won = winner === selfTeam;
  const { breakthrough: bt, invasion } = decodeConquestMatch(match.conquest);
  const encore = won ? heldOut(invasion) : null;
  if (encore) return { key: `end:${winner}`, tone: 'own', title: encore.title, detail: encore.detail, priority: 9, outcome: 'victory' };
  const detail = invasion ? (won ? 'THE LINE HELD' : 'THE IRON CHOIR BROKE THROUGH')
    : !bt ? `${teamDisplayName(winner)} WINS` : winner === bt.attackers ? 'ATTACKERS BROKE THROUGH' : 'DEFENDERS HELD THE LINE';
  return { key: `end:${winner}`, tone: won ? 'own' : 'enemy', title: won ? 'VICTORY' : 'DEFEAT',
    detail, priority: 9, outcome: won ? 'victory' : 'defeat' };
}

/** Hitmarker variant of a vehicle_hit by the local player: yellow when effective, white spark when not (ricochets and non-penetrations too). */
export function vehicleHitMark(ev, selfId) {
  if (ev?.kind !== 'vehicle_hit' || String(ev.attacker) !== String(selfId)) return null;
  if (ev.res === 'rico' || ev.res === 'nopen') return 'spark';
  return ev.eff === 1 || ev.eff === true ? 'armor' : 'spark';
}

/** Readable names of the tank hit parts (shared/tank-armor.js TANK_PARTS). */
const TANK_PART_LABELS = Object.freeze({
  'turret-front': 'TURRET FRONT', 'turret-side': 'TURRET SIDE', 'turret-rear': 'TURRET REAR', 'turret-top': 'TURRET ROOF',
  'hull-front': 'HULL FRONT', 'hull-side': 'HULL SIDE', 'hull-rear': 'HULL REAR', 'hull-top': 'HULL ROOF', 'hull-bottom': 'BELLY',
  engine: 'ENGINE DECK', tracks: 'TRACKS',
});
const SUBSYSTEM_CALLOUTS = Object.freeze({ tracks: 'TRACKS', engine: 'ENGINE', turret: 'TURRET' });

/**
 * Callout text for an armour hit on a tank (vehicle_hit with a `part`):
 * the shooter reads RICOCHET, NO PENETRATION, a subsystem kill ("TRACKS HIT")
 * or the part a penetrating AT / HE round struck ("HULL REAR"); the crew of
 * the struck tank reads what bounced or broke. Null for everything else
 * (other hulls, small arms, someone else's hit on someone else's tank).
 * `tone`: 'good' (our win), 'bad' (our tank hurt), 'neutral'.
 */
export function tankHitCallout(ev, selfId, seatedRow = null) {
  if (ev?.kind !== 'vehicle_hit' || typeof ev.part !== 'string') return null;
  const mine = selfId != null && String(ev.attacker) === String(selfId);
  const ours = !!seatedRow && String(ev.vehicleId) === String(seatedRow.id);
  if (!mine && !ours) return null;
  const sys = SUBSYSTEM_CALLOUTS[ev.sys] ?? null;
  if (mine) {
    if (ev.res === 'rico') return { text: 'RICOCHET', tone: 'neutral', key: 'rico' };
    if (ev.res === 'nopen') return { text: 'NO PENETRATION', tone: 'neutral', key: 'nopen' };
    if (sys) return { text: `${sys} HIT`, tone: 'good', key: `sys:${ev.sys}` };
    if (!(ev.eff === 1 || ev.eff === true) || !['at', 'he'].includes(ev.cls)) return null;
    return { text: TANK_PART_LABELS[ev.part] ?? 'HIT', tone: 'good', key: `part:${ev.part}` };
  }
  if (ev.res === 'rico') return { text: 'RICOCHET · ARMOUR HELD', tone: 'neutral', key: 'rico' };
  if (ev.res === 'nopen') return { text: 'NO PENETRATION', tone: 'neutral', key: 'nopen' };
  if (sys) return { text: sys === 'TRACKS' ? 'TRACKS BROKEN' : `${sys} DAMAGED`, tone: 'bad', key: `sys:${ev.sys}` };
  return null;
}

/** Hull-zone flash on our own vehicle from a vehicle_hit. */
export function hullZoneFlash(ev, seatedRow) {
  if (ev?.kind !== 'vehicle_hit' || !seatedRow || String(ev.vehicleId) !== String(seatedRow.id)) return null;
  return { zone: typeof ev.zone === 'string' ? ev.zone : 'side', effective: ev.eff === 1 || ev.eff === true };
}

export const DEPLOY_REFUSED_TEXT = Object.freeze({
  invalid: 'THAT SPAWN IS NOT AVAILABLE', contested: 'FLAG IS CONTESTED OR BEING NEUTRALIZED', enemy: 'ENEMIES IN THE ZONE',
  busy: 'TARGET IS BUSY', cooldown: 'SQUAD SPAWN COOLING DOWN', seat: 'NO FREE SEAT', locked: 'CLASS LOCKED',
  tickets: 'NO REINFORCEMENTS LEFT',
});
/** Refusals of a Recon spawn beacon option. */
export const BEACON_REFUSED_TEXT = Object.freeze({ cooldown: 'BEACON COOLING DOWN', enemy: 'ENEMIES NEAR THE BEACON', busy: 'NO ROOM AT THE BEACON' });
/** Refusal text; a `locked` refusal names the level that opens the kit ('CLASS LOCKED · LV 5'). */
export function deployRefusedText(reason, level = null) {
  const base = DEPLOY_REFUSED_TEXT[reason] || String(reason || 'invalid').toUpperCase();
  return reason === 'locked' && Number.isFinite(level) ? `${base} · LV ${level}` : base;
}

/**
 * Kit unlock state of the local player from the latest own `kit_unlocks`
 * event (authoritative). Without one only the base kits are open.
 */
export function kitUnlockState(ev = null) {
  const level = Number.isFinite(ev?.level) && ev.level >= 1 ? Math.trunc(ev.level) : 1;
  const listed = Array.isArray(ev?.unlocked) ? ev.unlocked.filter(id => KIT_IDS.includes(id)) : null;
  const unlocked = new Set(listed ?? KIT_IDS.filter(id => kitUnlocked(id, level)));
  return { level, unlocked, known: !!ev };
}

/** `kit_unlocks` for this player, or null. */
export function ownKitUnlocks(ev, selfId) {
  if (ev?.kind !== 'kit_unlocks' || selfId == null || String(ev.id) !== String(selfId)) return null;
  return { level: ev.level, unlocked: Array.isArray(ev.unlocked) ? ev.unlocked.slice() : [], newly: Array.isArray(ev.newly) ? ev.newly.slice() : [] };
}

/** Banner for newly unlocked kits ('NEW CLASS UNLOCKED · PYRO'); in Invasion `pieces` names what they add to the loadout. */
export function kitUnlockBanner(unlocks, now = 0, pieces = null) {
  const newly = (unlocks?.newly || []).filter(id => KITS[id]);
  if (!newly.length) return null;
  if (pieces?.length) return { key: `kit:${newly.join(',')}:${now}`, tone: 'own', priority: 5, title: 'NEW FOR YOUR LOADOUT', detail: pieces.join(' · ') };
  const names = newly.map(id => KITS[id].label);
  return { key: `kit:${newly.join(',')}:${now}`, tone: 'own', priority: 5,
    title: newly.length === 1 ? `NEW CLASS UNLOCKED · ${names[0]}` : 'NEW CLASSES AVAILABLE',
    detail: newly.length === 1 ? `CAREER LV ${unlocks.level} · PICK IT ON THE DEPLOY SCREEN` : names.join(' · ') };
}

/**
 * Killer card for the deploy screen from the authoritative `kill` event of the
 * local player's death; distance from the latest snapshot rows of both.
 */
export function killerCard(ev, selfId, players = []) {
  if (ev?.kind !== 'kill' || selfId == null || String(ev.victim) !== String(selfId)) return null;
  const key = typeof ev.w === 'string' ? ev.w : '';
  const weaponName = WEAPON_NAMES[key] || (key ? key.toUpperCase() : null);
  const killerId = ev.killer == null || ev.killer === '' ? null : String(ev.killer);
  // World deaths (no killer: a fall, the restricted area) read as your own.
  const own = killerId === null || killerId === String(selfId);
  const killer = own ? null : (players || []).find(p => String(p?.id) === killerId) ?? null;
  const victim = (players || []).find(p => String(p?.id) === String(selfId)) ?? null;
  // The server's lethal shot length (ray kills) wins; otherwise the distance between the latest rows.
  const distance = Number.isFinite(ev.dist) && ev.dist > 0 ? ev.dist
    : killer && victim && [killer.x, killer.y, killer.z, victim.x, victim.y, victim.z].every(Number.isFinite)
      ? Math.hypot(killer.x - victim.x, killer.y - victim.y, killer.z - victim.z) : null;
  return {
    self: own, killerId, name: own ? (weaponName || 'YOU DIED') : String(killer?.name || unitDisplayName(killerId) || killerId),
    weapon: key || null, weaponName: own ? null : weaponName, distance, headshot: ev.hs === true || ev.hs === 1,
    team: killer?.team ?? null,
    ...(!own && typeof ev.ktype === 'string' ? { unitType: ev.ktype } : null),
  };
}

/* ------------------------------------------------------------------ deploy */

/** A primary's or gadget's name: weapons by the weapon name, the rest (pouch gadgets, the mortar, none) by KIT_GADGET_LABELS. */
const KIT_WEAPON_LABEL = id => WEAPON_NAMES[id] || KIT_GADGET_LABELS[id]?.name || String(id || '').toUpperCase();
/** Gadget index valid for a kit: 1 or 2 only where the kit offers that many gadgets (the Engineer's FPV is 2). */
export const kitGadgetIndex = (kit, gadget) => (Number.isInteger(gadget) && gadget > 0 && gadget < (KITS[kit]?.gadgets?.length ?? 0) ? gadget : 0);
/**
 * Kit cards for the picker; variant 0/1 selects the primary and `gadget` 0/1
 * the gadget of kits that offer a choice (Engineer: AT launcher or STINGER;
 * Support: none or the MORTAR; Recon: SPAWN BEACON or MOTION SENSOR).
 * `gadget` on a card is the selected gadget's name (null for kits without one).
 */
export function kitCards(selectedKit, variant = 0, gadget = 0, { unlocked = null, career = null } = {}) {
  const open = unlocked instanceof Set ? unlocked : kitUnlockState().unlocked;
  return KIT_MENU_ORDER.map(id => {
    const kit = KITS[id];
    const chosen = id === selectedKit ? kitGadgetIndex(id, gadget) : 0;
    // A null entry is "no gadget" (the Support's default next to the MORTAR): shown as 'none'.
    // A lone gadget (the Medic's MEDICAL CRATE) still shows its toggle, so its art and hint read on the card.
    const gadgets = (kit.gadgets ?? []).length > 0 ? kit.gadgets.map((choice, index) => {
      const weapon = choice ?? 'none';
      return { index, weapon, role: KIT_GADGET_LABELS[weapon]?.role ?? '', hint: KIT_GADGET_LABELS[weapon]?.hint ?? '',
        label: KIT_WEAPON_LABEL(weapon), selected: id === selectedKit && index === chosen };
    }) : [];
    const gadgetId = kit.gadgets?.[chosen] ?? kit.gadget;
    const unlockLevel = kitUnlockLevel(id);
    const isOpen = open.has(id);
    // XP toward the unlock level (careerView: xp; level L starts at 100·(L-1)² XP).
    const needXp = (unlockLevel - 1) ** 2 * 100;
    const xp = Number.isFinite(career?.xp) ? Math.max(0, career.xp) : null;
    const progress = !isOpen && xp !== null ? { xp: Math.min(xp, needXp), need: needXp, fraction: needXp > 0 ? clamp01(xp / needXp) : 1 } : null;
    return { id, label: kit.label, ability: KIT_ABILITY_LABELS[kit.ability] ?? kit.ability.toUpperCase(),
      abilityId: kit.ability, hint: kitAbilityHint(id, CONQUEST_RULES), selected: id === selectedKit,
      row: unlockLevel > 1 ? 'unlock' : 'base', unlockLevel, unlocked: isOpen, lockText: isOpen ? '' : `LV ${unlockLevel}`, progress,
      primaries: kit.primaries.map((weapon, index) => ({ index, weapon, label: KIT_WEAPON_LABEL(weapon), selected: id === selectedKit && index === (variant | 0) })),
      gadget: gadgetId ? KIT_WEAPON_LABEL(gadgetId) : null, gadgetId: gadgetId ?? null, gadgets,
      grenades: Object.entries(kit.grenades).map(([type, count]) => `${count}× ${GRENADE_LABEL[type] || type.toUpperCase()}`) };
  });
}

/** Grenade names as the HUD shows them (the limpet charge is the CLAYMORE). */
const GRENADE_LABEL = Object.freeze({ frag: 'FRAG', limpet: 'CLAYMORE', pulse: 'PULSE', molotov: 'MOLOTOV', smoke: 'SMOKE', atmine: 'AT MINE',
  beacon: 'SPAWN BEACON', sensor: 'MOTION SENSOR' });

/** Nearest living, on-foot friendly Medic (revive ability) to a point: {id, name, distance} or null. */
export function nearestMedic(players = [], self) {
  if (!self || !Number.isFinite(self.x)) return null;
  let best = null;
  for (const p of players || []) {
    if (!p || String(p.id) === String(self.id) || p.team !== self.team || !alive(p) || p.vehicleId) continue;
    if (KITS[decodeConquestPlayer(p)?.kit]?.ability !== 'revive') continue;
    const distance = Math.hypot(p.x - self.x, p.y - self.y, p.z - self.z);
    if (!best || distance < best.distance) best = { id: String(p.id), name: String(p.name || 'MEDIC').toUpperCase(), distance: Math.round(distance) };
  }
  return best;
}

/** Invasion: the line whose command post is nearest to `point`, or 0. */
function nearestLine(cq, point) {
  let best = 0, bestDistance = Infinity;
  for (const line of cq.invasionMeta?.lines ?? []) {
    const distance = Math.hypot((line.post?.x ?? 0) - finite(point.x), (line.post?.z ?? 0) - finite(point.z));
    if (distance < bestDistance) { bestDistance = distance; best = line.n; }
  }
  return best;
}

/**
 * Deploy screen model: spawn options from the shared deployOptions (the same
 * function the server validates with), the selected choice, countdown to
 * respawnAt and the refusal of the latest choice.
 */
export function deployModel({ cq, self, players = [], vehicles = [], nowMs = null, selection = null, refused = null,
  unlocks = null, career = null } = {}) {
  if (!cq || !self) return null;
  const team = playerTeam(self);
  const info = decodeConquestPlayer(self);
  const view = deployViewFromSnapshot(cq, players, vehicles, decodeConquestPlayer);
  const front = invasionFront(cq);
  let options = deployOptions(view, { id: self.id, team, squad: info?.squad | 0 });
  // Invasion: light transport jeeps sit on every held line, so only offer the front line's jeep;
  // stronger vehicles spawn once further back at rear lines and stay selectable with their line tag.
  if (front) options = options.filter(option => option.kind !== 'vehicle' || option.type !== 'jeep' || option.id === 'last-haul' || specialHull(option.id) || nearestLine(cq, option) === front.n);
  // Keep the two single-seat jets in the first visible row of the fleet.
  // Leave the selected spawn, all non-vehicle groups and other modes alone.
  if (front) {
    const hulls = options.filter(o => o.kind === 'vehicle').sort((a,b) => Number(isFalke(b)) - Number(isFalke(a)));
    let next = 0;
    options = options.map(o => o.kind === 'vehicle' ? hulls[next++] : o);
  }
  const names = new Map((players || []).map(p => [String(p.id), p.name || String(p.id)]));
  const decorated = options.map(option => {
    let label, detail, takeoverNames = null;
    const line = option.kind === 'flag' ? invasionLineOf(cq, option.id) : null;
    if (option.kind === 'hq' && front) { label = 'FRONT LINE'; detail = `LINE ${front.n} \u00b7 ${front.name || ''}`; }
    else if (line) { label = `LINE ${line.n}`; detail = line.name || ''; }
    else if (option.kind === 'hq' && option.forward) { label = 'FORWARD HQ'; detail = `FLAGS ${(option.flags || []).join(' ')}`.trim(); }
    else if (option.kind === 'hq') { label = `${teamDisplayName(team)} HQ`; detail = cq.bases?.[team]?.name || 'HEADQUARTERS'; }
    else if (option.kind === 'flag') {
      const f = cq.flags.find(fl => fl.id === option.id); label = `FLAG ${option.id}`;
      detail = `${f?.name?.toUpperCase() || ''}${option.forward ? ' · FORWARD' : ''}`;
    }
    else if (option.kind === 'beacon') {
      // A squad Recon's SPAWN BEACON: whose it is, and when it opens again.
      label = 'SPAWN BEACON';
      const owner = String(names.get(option.ownerId) || 'RECON').toUpperCase();
      detail = option.reason === 'cooldown' && option.cooldownMs > 0 ? `${owner} · READY IN ${Math.ceil(option.cooldownMs / 1000)} S`
        : option.reason === 'enemy' ? `${owner} · ENEMIES NEAR THE BEACON` : `${owner} · SQUAD BEACON`;
    }
    else if (option.kind === 'squad') {
      label = String(names.get(option.id) || 'SQUADMATE').toUpperCase();
      // A mate in an aircraft seats you in it (a free seat, else a bot's).
      detail = option.vehicleId ? `IN ${VEHICLE_LABELS[option.type] || 'AIRCRAFT'} · ${SEAT_LABELS[option.seatId] || 'SEAT'}` : 'SQUADMATE';
    }
    else {
      label = VEHICLE_LABELS[option.type] || 'VEHICLE';
      // Seats a friendly bot holds can be taken: the bot is put out on deploy.
      const hull = option.takeover ? (vehicles || []).find(v => String(v?.id) === option.id) : null;
      for (const seatId of option.takeover || []) (takeoverNames ||= {})[seatId] = String(names.get(seatOccupant(hull, seatId)) || 'BOT').toUpperCase();
      const vLine = front ? nearestLine(cq, option) : 0;
      const lineTag = vLine && vLine !== front.n ? `LINE ${vLine} · ` : '';
      detail = `${lineTag}${option.seats?.length ? `${option.seats.length} FREE SEAT${option.seats.length === 1 ? '' : 'S'}`
        : option.takeover?.length ? `TAKE SEAT · ${takeoverNames[option.takeover[0]]}` : 'FULL'}`;
      const special = front && specialHull(option.id);
      if (special) {
        label = special.name;
        if (option.seats?.length) detail = special.detail;
      }
      if (front && option.id === 'last-haul') {
        label = 'LAST LOAD';
        detail = 'RAILGUN TRAILER • NORTH BRIDGE';
      }
      if (front && isFalke(option)) {
        label = 'FALKE ' + option.id.slice(-1);
        if (option.seats?.length) detail = 'JET · LONGWATCH KEEP';
      }
    }
    const base = option.kind === 'hq' ? (front ? front.deploy?.[0] ?? front.post : cq.bases?.[team]) : null;
    return { ...option, label, detail, ...(line ? { letter: String(line.n) } : {}), x: option.x ?? base?.x ?? null, z: option.z ?? base?.z ?? null,
      ...(takeoverNames ? { takeoverNames, seatChoices: topology(option.type).map(seat => seat.id)
        .filter(id => option.seats?.includes(id) || option.takeover.includes(id)) } : {}),
      // A refused beacon row names its owner and the countdown (detail); other rows the refusal.
      reasonText: !option.reason ? '' : option.kind === 'beacon' ? detail
        : DEPLOY_REFUSED_TEXT[option.reason] || option.reason.toUpperCase() };
  });
  const parsed = typeof selection?.spawn === 'string' ? parseSpawnChoice(selection.spawn) : null;
  const key = parsed ? (parsed.kind === 'hq' ? 'hq' : `${parsed.kind}:${parsed.id}`) : null;
  const spawn = key && decorated.some(o => o.spawn === key) ? selection.spawn : 'hq';
  const resolved = resolveDeployChoice(options, spawn);
  const respawnAt = Number.isFinite(self.respawnAt) ? self.respawnAt : null;
  const waitMs = respawnAt !== null && Number.isFinite(nowMs) ? Math.max(0, respawnAt - nowMs) : null;
  const unlockState = unlocks?.unlocked instanceof Set ? unlocks : kitUnlockState(unlocks);
  // A locked pick (stored preference, older level) falls back to the default kit.
  const wanted = KIT_IDS.includes(selection?.kit) ? selection.kit : info?.kit && KIT_IDS.includes(info.kit) ? info.kit : 'assault';
  const kit = unlockState.unlocked.has(wanted) ? wanted : 'assault';
  const variant = kit === wanted && selection?.variant === 1 ? 1 : 0;
  const gadget = kit === wanted ? kitGadgetIndex(kit, selection?.gadget) : 0;
  const down = info?.down === true;
  // Vehicle upgrades (VEHICLES tab): picks above the announced career level drive stock.
  const upgrades = upgradeChoice(selection?.upgrades, unlockState.level);
  const spawnType = resolved.option?.kind === 'vehicle' ? resolved.option.type ?? null : null;
  return {
    team, teamName: cq.invasion ? 'DEFENDERS' : teamDisplayName(team), options: decorated, spawn, valid: resolved.ok, reason: resolved.reason,
    reasonText: resolved.ok ? '' : (resolved.option?.kind === 'beacon' && BEACON_REFUSED_TEXT[resolved.reason]) || DEPLOY_REFUSED_TEXT[resolved.reason] || '',
    seatId: resolved.seatId, kit, variant, gadget, kits: kitCards(kit, variant, gadget, { unlocked: unlockState.unlocked, career }),
    level: unlockState.level, medic: down ? nearestMedic(players, self) : null,
    waitMs, ready: waitMs === 0 && resolved.ok, countdown: waitMs === null ? '' : waitMs > 0 ? `${(waitMs / 1000).toFixed(1)}` : '',
    timeoutMs: respawnAt !== null && Number.isFinite(nowMs) ? Math.max(0, respawnAt + (cq.invasion ? INVASION_RULES : CONQUEST_RULES).deployTimeoutMs - nowMs) : null,
    refused: refused ? { reason: typeof refused === 'object' ? refused.reason : refused,
      text: (resolved.option?.kind === 'beacon' && BEACON_REFUSED_TEXT[typeof refused === 'object' ? refused.reason : refused])
        || (typeof refused === 'object' ? refused.upgrade ? upgradeRefusedText(refused, VEHICLE_LABELS) : deployRefusedText(refused.reason, refused.level)
          : deployRefusedText(refused)) } : null,
    down,
    upgrades: upgradeCards(upgrades, unlockState.level, { labels: VEHICLE_LABELS, career, spawnType }),
    selectedKey: resolved.option?.spawn ?? 'hq',
    // `gadget` only rides kits that offer a choice, so older servers and the other kits see the old shape.
    choice: { spawn, kit, variant, ...((KITS[kit]?.gadgets?.length ?? 0) > 1 ? { gadget } : {}), upgrades, ...(selection?.loadout ? { loadout: selection.loadout } : {}) },
  };
}

/* ---------------------------------------------------------------- interact */

/**
 * Revive / repair / enter prompts. Revive: a kit with the revive ability (the
 * Medic) within KIT_ROLE_RULES.reviveRange of a downed teammate; anyone else
 * there sees NEEDS MEDIC. Repair: an engineer within 3.5 m of a damaged friendly
 * hull. Progress of an action in flight comes from cq[6].
 */
export function interactModel({ self, players = [], vehicles = [], nearbyVehicle = null, seated = null, mapEvents = null } = {}) {
  if (!self || !alive(self)) return null;
  const info = decodeConquestPlayer(self);
  const team = playerTeam(self);
  const progress = info?.actionProgress ?? 0;
  let needsMedic = null;
  if (!seated) {
    let target = null, best = KIT_ROLE_RULES.reviveRange;
    for (const p of players || []) {
      if (!p || String(p.id) === String(self.id) || p.team !== team || !decodeConquestPlayer(p)?.down) continue;
      const d = Math.hypot(p.x - self.x, p.y - self.y, p.z - self.z);
      if (d <= best) { best = d; target = p; }
    }
    const name = String(target?.name || 'TEAMMATE').toUpperCase();
    if (target && KITS[info?.kit]?.ability === 'revive') return { type: 'revive', targetId: String(target.id), label: `REVIVE ${name}`, progress, hold: true };
    // A map event interaction point in reach (plant, defuse, turn the wheel, claim the crate): HOLD <VERB>.
    const point = usableMapEventPoint(mapEvents?.points, self, team);
    if (point) return { type: MAP_EVENT_SUPPORT, targetId: mapEventPointKey(point.event, point.index), label: point.verb, progress, hold: true, glyph: point.glyph, event: point.event };
    // Only a Medic revives: the others are told who can (after their own repair prompt, see below).
    if (target && !nearbyVehicle) needsMedic = { type: 'needs-medic', targetId: String(target.id), label: `${name} NEEDS A MEDIC`, progress: 0, hold: false };
  }
  if (!seated && info?.kit === 'engineer') {
    let target = null, best = 3.5;
    for (const v of vehicles || []) {
      if (!v || v.team !== team || !(v.hp > 0)) continue;
      const max = vehicleMaxHp(v);
      if (!max || v.hp >= max) continue;
      const d = Math.hypot(v.x - self.x, v.z - self.z);
      if (d <= best) { best = d; target = v; }
    }
    if (target) {
      const max = vehicleMaxHp(target);
      return { type: 'repair', targetId: String(target.id), label: `REPAIR ${VEHICLE_LABELS[target.type] || 'VEHICLE'} ${Math.round(target.hp / max * 100)}%`,
        progress, hold: true, hull: clamp01(target.hp / max) };
    }
  }
  if (needsMedic) return needsMedic;
  if (seated) return { type: 'exit', label: `EXIT ${VEHICLE_LABELS[seated.row.type] || 'VEHICLE'}`, progress: 0, hold: false };
  // An empty enemy hull can be boarded too: entering hijacks it.
  const hijack = !!nearbyVehicle && nearbyVehicle.hp > 0 && vehicleHijackable(nearbyVehicle, team);
  const near = nearbyVehicle && nearbyVehicle.hp > 0 && (!nearbyVehicle.team || nearbyVehicle.team === team || hijack) ? nearbyVehicle : null;
  if (near) {
    const free = topology(near.type).find(seat => seatOccupant(near, seat.id) == null);
    if (free) {
      const index = topology(near.type).indexOf(free);
      return { type: 'enter', targetId: String(near.id), seatId: free.id, ...(hijack ? { hijack: true } : {}),
        label: `${hijack ? 'HIJACK' : 'ENTER'} ${VEHICLE_LABELS[near.type] || 'VEHICLE'} · F${index + 1} ${SEAT_LABELS[free.id] || free.role.toUpperCase()}`, progress: 0, hold: false };
    }
    // A full hull with a bot aboard: Interact takes the first bot seat (the server puts the bot out).
    const held = topology(near.type).find(seat => isBotId(seatOccupant(near, seat.id)));
    if (held) {
      const index = topology(near.type).indexOf(held);
      const bot = (players || []).find(p => String(p?.id) === seatOccupant(near, held.id));
      return { type: 'enter', targetId: String(near.id), seatId: held.id, takeover: true,
        label: `TAKE ${VEHICLE_LABELS[near.type] || 'VEHICLE'} · F${index + 1} ${SEAT_LABELS[held.id] || held.role.toUpperCase()} · ${String(bot?.name || 'BOT').toUpperCase()}`, progress: 0, hold: false };
    }
  }
  return null;
}

/**
 * Parachute prompt from the predicted chute state (PlayerPhysics.chutePrompt):
 * 'ready' (falling high enough: Jump opens it) or 'open' (Jump cuts it).
 */
export function chutePromptModel(state) {
  if (state === 'ready') return { type: 'chute', binding: 'jump', label: 'OPEN PARACHUTE', progress: 0, hold: false };
  if (state === 'open') return { type: 'chute', binding: 'jump', label: 'CUT PARACHUTE', progress: 0, hold: false };
  return null;
}

/* ---------------------------------------------------------- scoreboard / results */

/* -------------------------------------------------------------------- touch */

/**
 * Conquest fields for the touch context (merged by the integrator into the
 * TouchControls context): map and spot buttons while alive, seat cycle and
 * countermeasure while seated, the DEPLOY button while the deploy screen is up,
 * MORTAR on foot for a Support carrying the M-81.
 */
export const CONQUEST_TOUCH_DEFAULTS = Object.freeze({
  conquest: false, deployOpen: false, deployValid: true, deployLabel: 'DEPLOY',
  vehicleSeatCount: 0, vehicleCountermeasure: null, vehicleCountermeasureReady: false, vehicleViewCount: 0,
  vehicleViewLabel: '', canMortar: false, mortarLabel: 'MORTAR',
});

/**
 * Always returns every key of CONQUEST_TOUCH_DEFAULTS: the integrator merges
 * this into one persistent context object, so an omitted key would keep a
 * stale value from an earlier seat or deploy screen.
 */
export function conquestTouchFields({ active = false, dead = false, deployOpen = false, deploy = null, seated = null, viewLabel = '', deployable = null, piloting = false } = {}) {
  const fields = { ...CONQUEST_TOUCH_DEFAULTS };
  if (!active) return fields;
  fields.conquest = true;
  // MORTAR button: alive on foot with the Support's M-81 picked (`deployable` from the kit and gadget).
  // The Engineer's FPV drone takes the same button: FPV launches, CUT (while flying) drops it.
  // The supply crates (Support AMMO, Medic MED) take it too: the button places (moves) the crate.
  fields.canMortar = !dead && !seated?.row && (['mortar', 'fpv', 'ammocrate', 'medcrate'].includes(deployable) || piloting === true);
  fields.mortarLabel = piloting ? 'CUT' : deployable === 'fpv' ? 'FPV' : deployable === 'ammocrate' ? 'AMMO' : deployable === 'medcrate' ? 'MED' : 'MORTAR';
  fields.deployOpen = !!(dead && deployOpen);
  if (fields.deployOpen) {
    const valid = deploy?.valid !== false;
    fields.deployValid = valid;
    fields.deployLabel = !valid ? 'UNAVAILABLE' : deploy?.waitMs > 0 ? `DEPLOY ${deploy.countdown}` : 'DEPLOY';
  }
  if (seated?.row) {
    const row = seated.row, drives = seated.seat?.drives === true;
    const cm = COUNTERMEASURES[row.type] ?? null;
    fields.vehicleSeatCount = topology(row.type).length;
    fields.vehicleCountermeasure = drives ? cm : null;
    fields.vehicleCountermeasureReady = drives && cm ? finite(row.cmr) >= 100 : false;
    // Camera views of the seat (the VIEW button), as authored on the shared seat camera.
    const views = vehicleDefs.vehicleDef?.(row)?.seats?.find(entry => entry.id === seated.seat?.id)?.camera?.views;
    fields.vehicleViewCount = Array.isArray(views) ? views.length : 0;
    // The active view's name on the VIEW button face (client camera state, view-strip.js viewButtonLabel).
    fields.vehicleViewLabel = fields.vehicleViewCount > 1 && typeof viewLabel === 'string' ? viewLabel : '';
  }
  return fields;
}
