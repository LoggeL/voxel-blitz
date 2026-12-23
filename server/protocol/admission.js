import { isTttRequest } from '../../shared/ttt.js';
import { parseBastionPurchase } from '../../shared/bastion.js';
import { parseChaosPurchase } from '../../shared/chaos.js';
import { parseInvasionAction } from '../../shared/invasion/actions.js';
import { parseLoadout } from '../../shared/invasion/loadout.js';
import { MAX_BOTS } from '../../shared/lobby-limits.js';
import { KIT_IDS, KITS } from '../../shared/conquest-contract.js';
import { SPAWN_CHOICE_PATTERN } from '../../shared/conquest.js';
import { COMM_KINDS } from '../../shared/conquest-comms.js';
import { PING_KINDS } from '../../shared/pings.js';
import { vehicleUpgrade } from '../../shared/vehicle-upgrades.js';
import { MAP_FINGERPRINT_PATTERN } from '../../shared/world/serialize.js';
// Wire protocol constants and strict client-frame parsers. Pure data
// functions only — no engine state or world access.

import {
  DEFAULT_MODE_ID,
  mapForMode,
  isMapId,
  isModeId,
  isModeMapCompatible,
  isWeaponId,
} from '../../shared/modes.js';
import { DEFAULT_QUICK_PLAY, isQuickPlayId } from '../../shared/quick-play.js';

/** Authoritative simulation rate. */
export const TICK_RATE_HZ = 60;
/** Milliseconds per fixed step (16.67). */
export const TICK_MS = 1000 / TICK_RATE_HZ;

/** Invite-code alphabet excludes ambiguous glyphs (I, L, O, 0 and 1). */
export const LOBBY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const LOBBY_CODE_LENGTH = 5;

/** Normalize an exact invite code without accepting whitespace or lookalikes. */
export function normalizeLobbyCode(raw) {
  if (typeof raw !== 'string' || raw.length !== LOBBY_CODE_LENGTH) return null;
  const code = raw.toUpperCase();
  if (code.length !== LOBBY_CODE_LENGTH) return null;
  for (let i = 0; i < code.length; i++) {
    if (!LOBBY_CODE_ALPHABET.includes(code[i])) return null;
  }
  return code;
}

export function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function hasExactKeys(value, expected) {
  const keys = Object.keys(value);
  return keys.length === expected.length &&
    expected.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

// Controls, zero-widths and bidi overrides never reach other players' screens.
// eslint-disable-next-line no-control-regex
const INVISIBLE_TEXT = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;
export const CHAT_MAX_LENGTH = 120;

/** Strip controls/zero-widths, collapse whitespace, clamp to 16 chars. */
export function sanitizeName(raw, ordinal) {
  const name = typeof raw === 'string' ? raw
    .replace(INVISIBLE_TEXT, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16) : '';
  const suffix = Number.isSafeInteger(ordinal) ? ordinal : '';
  return name.length > 0 ? name : 'Rookie' + suffix;
}

/** Room chat text: invisible characters stripped, then at most 120 trimmed characters. */
export function sanitizeChatText(raw) {
  return typeof raw === 'string' ? raw.replace(INVISIBLE_TEXT, '').slice(0, CHAT_MAX_LENGTH).trim() : '';
}

export function validLobbyPassword(value) {
  return typeof value === 'string' && value.length <= 64;
}

export function validBotCount(value) {
  return Number.isInteger(value) && value >= 0 && value <= MAX_BOTS;
}

export function resolveModeMap(gameMode, map) {
  const resolvedMode = gameMode === undefined ? DEFAULT_MODE_ID : gameMode;
  const resolvedMap = map === undefined ? mapForMode(resolvedMode) : map;
  if (!isModeId(resolvedMode) ||
      !isMapId(resolvedMap) ||
      !isModeMapCompatible(resolvedMode, resolvedMap)) {
    throw new RangeError('invalid or incompatible game mode and map');
  }
  return { gameMode: resolvedMode, map: resolvedMap };
}

/**
 * Validate and normalize the first client frame. Null signals the transport's
 * "invalid join" path. Quick play and lobby joins deliberately reject mode/map
 * keys: only the room manager owns those choices.
 */
/** Map templates a client may announce as cached (admission `mapCache`). */
export const MAX_ADMISSION_MAP_CACHE = 8;

/**
 * Optional admission field `mapCache`: the template fingerprints (16 hex
 * chars, see shared/world/serialize.js mapFingerprint) the client holds. Its
 * presence, even empty, opts the connection into V3 map frames.
 */
function parseMapCache(value) {
  if (!Array.isArray(value) || value.length > MAX_ADMISSION_MAP_CACHE) return null;
  if (!value.every(entry => typeof entry === 'string' && MAP_FINGERPRINT_PATTERN.test(entry))) return null;
  return [...new Set(value)];
}

/**
 * Optional admission field `contract`: the CONQUEST_CONTRACT_VERSION the
 * client's code was built against. Clients without it predate the check; the
 * lobby keeps both out of Conquest rooms (server/lobby.js staleConquestClient).
 */
function parseContract(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 0xffff ? value : null;
}

export function parseAdmissionFrame(raw) {
  if (!isRecord(raw) || typeof raw.name !== 'string') return null;
  const hasMapCache = Object.prototype.hasOwnProperty.call(raw, 'mapCache');
  const mapCache = hasMapCache ? parseMapCache(raw.mapCache) : null;
  if (hasMapCache && !mapCache) return null;
  const hasContract = Object.prototype.hasOwnProperty.call(raw, 'contract');
  const contract = hasContract ? parseContract(raw.contract) : null;
  if (hasContract && contract === null) return null;
  // Optional `titanfall`: the TITANFALL_CONTRACT_VERSION (server/lobby.js staleTitanfallClient).
  const hasTitanfall = Object.prototype.hasOwnProperty.call(raw, 'titanfall');
  const titanfall = hasTitanfall ? parseContract(raw.titanfall) : null;
  if (hasTitanfall && titanfall === null) return null;
  // Optional `mapVote`: this client can move to another map on the same socket (server/lobby.js _nextArena).
  const hasMapVote = Object.prototype.hasOwnProperty.call(raw, 'mapVote');
  if (hasMapVote && raw.mapVote !== true) return null;
  const result = parseAdmissionFields(raw, [['mapCache', hasMapCache], ['contract', hasContract],
    ['titanfall', hasTitanfall], ['mapVote', hasMapVote]].filter(([, has]) => has).map(([key]) => key));
  if (!result) return null;
  return { ...result, ...(hasMapCache ? { mapCache } : {}), ...(hasContract ? { contract } : {}),
    ...(hasTitanfall ? { titanfall } : {}), ...(hasMapVote ? { mapVote: true } : {}) };
}

function parseAdmissionFields(raw, optional) {
  const keys = (list) => [...list, ...optional];

  const hasPassword = Object.prototype.hasOwnProperty.call(raw, 'password');
  if (hasPassword && !validLobbyPassword(raw.password)) return null;
  const hasBots = Object.prototype.hasOwnProperty.call(raw, 'bots');
  if (raw.t === 'join' &&
      !Object.prototype.hasOwnProperty.call(raw, 'lobby')) {
    const hasQuick = Object.prototype.hasOwnProperty.call(raw, 'quick');
    const expected = keys(['t', 'name', ...(hasBots ? ['bots'] : []), ...(hasQuick ? ['quick'] : [])]);
    if (!hasExactKeys(raw, expected) || (hasBots && !validBotCount(raw.bots))) return null;
    if (hasQuick && !isQuickPlayId(raw.quick)) return null;
    return {
      kind: 'quick',
      name: raw.name,
      bots: hasBots ? raw.bots : 0,
      quick: hasQuick ? raw.quick : DEFAULT_QUICK_PLAY,
      gameMode: DEFAULT_MODE_ID,
      map: null,
      lobby: null,
    };
  }

  if (raw.t === 'create') {
    const hasMode = Object.prototype.hasOwnProperty.call(raw, 'gameMode');
    const hasMap = Object.prototype.hasOwnProperty.call(raw, 'map');
    const hasDirectStart = Object.prototype.hasOwnProperty.call(raw, 'directStart');
    const expected = ['t', 'name', 'bots'];
    if (hasPassword) expected.push('password');
    if (hasMode) expected.push('gameMode');
    if (hasMap) expected.push('map');
    if (hasDirectStart) expected.push('directStart');
    if (!hasExactKeys(raw, keys(expected)) || !validBotCount(raw.bots)) return null;
    if (hasMode && !isModeId(raw.gameMode)) return null;
    if (hasMap && !isMapId(raw.map)) return null;

    const gameMode = hasMode ? raw.gameMode : DEFAULT_MODE_ID;
    const map = hasMap
      ? raw.map
      : mapForMode(gameMode);
    if (!map || !isModeMapCompatible(gameMode, map)) return null;
    if (hasDirectStart && (raw.directStart !== true || gameMode !== 'training'
      || map !== 'killhouse' || raw.bots !== 0 || hasPassword)) return null;
    return {
      kind: 'create',
      directStart: hasDirectStart,
      password: raw.password || '',
      name: raw.name,
      bots: raw.bots,
      gameMode,
      map,
      lobby: null,
    };
  }

  if (raw.t === 'join' &&
      hasExactKeys(raw, keys(hasPassword ? ['t', 'name', 'lobby', 'password'] : ['t', 'name', 'lobby'])) &&
      typeof raw.lobby === 'string') {
    const lobby = normalizeLobbyCode(raw.lobby);
    if (!lobby) return null;
    return {
      kind: 'join',
      password: raw.password || '',
      name: raw.name,
      bots: 0,
      gameMode: null,
      map: null,
      lobby,
    };
  }

  return null;
}

/** Validate an exact authoritative purchase request. */
export function parseBuyFrame(raw) {
  return isRecord(raw) &&
    hasExactKeys(raw, ['t', 'weapon']) &&
    raw.t === 'buy' &&
    (isTttRequest(raw.weapon) || isWeaponId(raw.weapon) || parseChaosPurchase(raw.weapon) || parseBastionPurchase(raw.weapon)
      || parseInvasionAction(raw.weapon))
    ? raw.weapon
    : null;
}

const isIdString = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max;
const VEHICLE_WEAPON_SLOTS = 4;

/**
 * Vehicle interaction identifiers never select arbitrary simulation
 * operations: enter {vehicleId, seatId?} | exit {} | seat {seatId} | cm {} |
 * weapon {index 0..3}. Anything else, including extra keys, is rejected.
 */
export function parseVehicleAction(raw) {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'exit':
      return hasExactKeys(raw, ['type']) ? { type: 'exit' } : null;
    case 'cm':
      return hasExactKeys(raw, ['type']) ? { type: 'cm' } : null;
    case 'enter': {
      const withSeat = Object.hasOwn(raw, 'seatId');
      if (!hasExactKeys(raw, withSeat ? ['type', 'vehicleId', 'seatId'] : ['type', 'vehicleId'])) return null;
      if (!isIdString(raw.vehicleId, 64) || (withSeat && !isIdString(raw.seatId, 32))) return null;
      return { type: 'enter', vehicleId: raw.vehicleId, ...(withSeat ? { seatId: raw.seatId } : {}) };
    }
    case 'seat':
      return hasExactKeys(raw, ['type', 'seatId']) && isIdString(raw.seatId, 32) ? { type: 'seat', seatId: raw.seatId } : null;
    case 'weapon':
      return hasExactKeys(raw, ['type', 'index']) && Number.isInteger(raw.index)
        && raw.index >= 0 && raw.index < VEHICLE_WEAPON_SLOTS ? { type: 'weapon', index: raw.index } : null;
    default:
      return null;
  }
}

const TITANFALL_INTENT_KEYS = Object.freeze(['loadout', 'call', 'ability', 'eject', 'tac', 'rodeo', 'deploy']);
const TITANFALL_ABILITY_VERBS = Object.freeze(['def', 'tac', 'ord', 'core', 'smoke', 'dash', 'melee', 'mode']);
const TITANFALL_RODEO_VERBS = Object.freeze(['mount', 'rip', 'insert', 'dismount']);
const flagValue = value => value === 1 || value === true;

/**
 * Titanfall intent frame `{t:'titanfall', <one key>}` (docs/titanfall.md §3.7):
 * loadout (packed int 0..0xffff), call ([x,y,z] aim hint, or 1), ability
 * (def|tac|ord|core|smoke|dash|melee|mode), eject (1), tac (1), rodeo
 * (mount|rip|insert|dismount), deploy (the packed loadout to spawn with, 0..0xffff).
 * Returns `{type, value}` or null.
 */
export function parseTitanfallIntent(raw) {
  if (!isRecord(raw)) return null;
  if (Object.hasOwn(raw, 't') && raw.t !== 'titanfall') return null;
  const intents = Object.keys(raw).filter(key => key !== 't');
  if (intents.length !== 1 || !TITANFALL_INTENT_KEYS.includes(intents[0])) return null;
  const type = intents[0], value = raw[type];
  switch (type) {
    case 'loadout':
    case 'deploy': return Number.isInteger(value) && value >= 0 && value <= 0xffff ? { type, value } : null;
    case 'call':
      if (flagValue(value)) return { type, value: null };
      return Array.isArray(value) && value.length === 3 && value.every(n => Number.isFinite(n) && Math.abs(n) <= 8192)
        ? { type, value: value.slice() } : null;
    case 'ability': return TITANFALL_ABILITY_VERBS.includes(value) ? { type, value } : null;
    case 'rodeo': return TITANFALL_RODEO_VERBS.includes(value) ? { type, value } : null;
    default: return flagValue(value) ? { type, value: 1 } : null; // eject, tac
  }
}

const CONQUEST_INTENT_KEYS = Object.freeze(['deploy', 'spot', 'support', 'redeploy', 'comm', 'order', 'mortar', 'fpv', 'crate']);
// `use` (contract v7): hold a map event's interaction point (shared/conquest-map-events.js).
const SUPPORT_TYPES = Object.freeze(['revive', 'repair', 'use']);
const ORDER_FLAG_PATTERN = /^[A-Z]$/;

/**
 * Conquest intent frame `{t:'conquest', deploy | spot | support | redeploy}` with exactly
 * one intent field:
 * - deploy {spawn, kit?, variant?, gadget?, loadout?}: spawn matches the strict spawn
 *   grammar, kit is a KIT_IDS id (default assault), variant is 0 or 1
 *   (default 0), gadget is 0 or an index into that kit's `gadgets` (default 0:
 *   the Engineer's AT launcher; 1 is the STINGER, 2 the FPV drone, the Support's 1 the MORTAR);
 *   loadout {primary, grenade, calls} belongs to Invasion (shared/invasion/loadout.js), other modes ignore it;
 * - spot: 1 (or true);
 * - support {type: 'revive'|'repair'|'use', targetId: string <= 64} (`use`: a map event point `<eventId>:<index>`);
 * - redeploy: 1 (or true), the in-game menu RESPAWN;
 * - mortar: 1 (or true), the Support places and mans his mortar;
 * - fpv: 1 (or true), the FPV Engineer launches his drone or cuts its link;
 * - crate: 1 (or true), the Support or Medic places (moves) his supply crate (v8).
 * Returns `{type:'deploy', spawn, kit, variant, gadget, loadout?}`, `{type:'spot'}`,
 * `{type:'support', support, targetId}`, `{type:'redeploy'}`, `{type:'mortar'}`, `{type:'fpv'}`, `{type:'crate'}` or null.
 */
export function parseConquestIntent(raw) {
  if (!isRecord(raw)) return null;
  const keys = Object.keys(raw);
  if (Object.hasOwn(raw, 't') && raw.t !== 'conquest') return null;
  const intents = keys.filter(key => key !== 't');
  if (intents.length !== 1 || !CONQUEST_INTENT_KEYS.includes(intents[0])) return null;
  const key = intents[0], value = raw[key];
  if (key === 'spot') return value === 1 || value === true ? { type: 'spot' } : null;
  if (key === 'redeploy') return value === 1 || value === true ? { type: 'redeploy' } : null;
  // Comm rose pick and full-map squad order (shared/conquest-comms.js).
  if (key === 'comm') return COMM_KINDS.includes(value) ? { type: 'comm', comm: value } : null;
  if (key === 'order') return typeof value === 'string' && (value === '' || ORDER_FLAG_PATTERN.test(value)) ? { type: 'order', flag: value } : null;
  if (key === 'mortar') return value === 1 || value === true ? { type: 'mortar' } : null;
  if (key === 'fpv') return value === 1 || value === true ? { type: 'fpv' } : null;
  if (key === 'crate') return value === 1 || value === true ? { type: 'crate' } : null;
  if (key === 'support') {
    if (!isRecord(value) || !hasExactKeys(value, ['type', 'targetId'])) return null;
    if (!SUPPORT_TYPES.includes(value.type) || !isIdString(value.targetId, 64)) return null;
    return { type: 'support', support: value.type, targetId: value.targetId };
  }
  if (!isRecord(value) || typeof value.spawn !== 'string') return null;
  if (Object.keys(value).some(k => k !== 'spawn' && k !== 'kit' && k !== 'variant' && k !== 'gadget' && k !== 'upgrades' && k !== 'loadout')) return null;
  if (!SPAWN_CHOICE_PATTERN.test(value.spawn)) return null;
  if (Object.hasOwn(value, 'kit') && !KIT_IDS.includes(value.kit)) return null;
  if (Object.hasOwn(value, 'variant') && value.variant !== 0 && value.variant !== 1) return null;
  const kit = value.kit ?? KIT_IDS[0];
  if (Object.hasOwn(value, 'gadget') && value.gadget !== 0 && !((value.gadget === 1 || value.gadget === 2) && (KITS[kit].gadgets?.length ?? 0) > value.gadget)) return null;
  const upgrades = Object.hasOwn(value, 'upgrades') ? parseUpgradeChoice(value.upgrades) : undefined;
  if (upgrades === null) return null;
  const loadout = Object.hasOwn(value, 'loadout') ? parseLoadout(value.loadout) : undefined;
  if (loadout === null) return null;
  return { type: 'deploy', spawn: value.spawn, kit, variant: value.variant ?? 0, gadget: value.gadget ?? 0, ...(upgrades ? { upgrades } : {}), ...(loadout ? { loadout } : {}) };
}

/**
 * Team ping (shared/pings.js), `{t:'teamPing'}` for whatever the crosshair is on or
 * `{t:'teamPing', call:<kind>}` for a pick from the rose. The aim is the server's own.
 * Returns `{call: null | kind}` or null.
 */
export function parsePing(raw) {
  if (!isRecord(raw) || raw.t !== 'teamPing') return null;
  if (hasExactKeys(raw, ['t'])) return { call: null };
  return hasExactKeys(raw, ['t', 'call']) && PING_KINDS.includes(raw.call) ? { call: raw.call } : null;
}

/** Most hull types a deploy's `upgrades` map may name (the table has six today; room for new hulls). */
const MAX_UPGRADE_TYPES = 16;
/**
 * Deploy `upgrades`: `{<vehicle type>: <upgrade id>}` (shared/vehicle-upgrades.js);
 * a type left out drives stock. Unknown types or ids refuse the frame.
 */
function parseUpgradeChoice(raw) {
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw);
  if (entries.length > MAX_UPGRADE_TYPES || entries.some(([type, id]) => !vehicleUpgrade(type, id))) return null;
  return Object.fromEntries(entries);
}
