// The Invasion loadout: what a soldier takes into the next life (docs/pve-invasion.md). Shared by the server, which
// checks and issues it, and the deploy screen. A piece of GEAR is a Conquest kit with one of its gadgets, so revives,
// repairs, crates and launchers work as they do there; primary and grenades are free (shared/conquest-kits.js, belts).
// Only what does something against the Choir is on the list: GHOST, OVERWATCH and the motion sensor read soldiers,
// and there are none on the other side.
import { BELT_GRENADES, BELT_PRIMARIES, KIT_GADGET_LABELS, KIT_ROLE_RULES, beltVariant, kitUnlockLevel, primaryUnlockLevel } from '../conquest-kits.js';
import { FPV_RULES } from '../fpv-rules.js';
import { SUPPORT_CALLS } from './rules.js';

/** Support calls a soldier carries. */
export const LOADOUT_CALLS = 4;
export const CALL_IDS = Object.freeze(Object.keys(SUPPORT_CALLS));
/** Loadouts the deploy screen keeps for a player. */
export const LOADOUT_SLOTS = 3;

/** ADRENALINE in Invasion: machines fall all the time, so it pays less often than in Conquest. */
export const ADRENALINE_COOLDOWN_MS = 20000;

const r = KIT_ROLE_RULES, seconds = ms => `${+(ms / 1000).toFixed(1)} S`;
const REPAIR = `REPAIRS HULLS WITHIN ${r.repairRange} M`;
const gear = (id, kit, gadget, hint, name = KIT_GADGET_LABELS[id]?.name) => Object.freeze({ id, kit, gadget, name, hint, level: kitUnlockLevel(kit) });

/** `{id, kit, gadget, name, hint, level}`, in menu order. */
export const LOADOUT_GEAR = Object.freeze([
  gear('rocket', 'engineer', 0, `UNGUIDED ROCKETS AGAINST ARMOUR · ${REPAIR}`),
  gear('stinger', 'engineer', 1, `ROCKETS THAT LOCK ON TO FLYERS · ${REPAIR}`),
  gear('fpv', 'engineer', 2, `${FPV_RULES.drones} KAMIKAZE DRONES PER LIFE · ${REPAIR}`),
  gear('medcrate', 'medic', 0, `REVIVES THE FALLEN · HEALS WITHIN ${r.healRadius} M · CARRIES A CRATE`),
  gear('ammocrate', 'support', 0, `AMMO FOR MATES WITHIN ${r.resupplyRadius} M · CARRIES A CRATE`),
  gear('mortar', 'support', 1, `INDIRECT FIRE FROM BEHIND THE WALL · AMMO FOR MATES WITHIN ${r.resupplyRadius} M`),
  gear('beacon', 'recon', 0, 'YOUR SQUAD DEPLOYS WHERE IT STANDS'),
  gear('adrenaline', 'assault', 0, `A KILL BRINGS BACK A BANDAGE AND A GRENADE · EVERY ${seconds(ADRENALINE_COOLDOWN_MS)}`, 'ADRENALINE'),
  gear('firesuit', 'pyro', 0, 'FIRE DOES NOTHING TO YOU, YOUR OWN INCLUDED', 'FIRE SUIT'),
  gear('ordnance', 'grenadier', 0, `ONE MAGAZINE AND ONE GRENADE BACK EVERY ${seconds(r.ordnanceIntervalMs)}`, 'ORDNANCE BELT'),
]);
const GEAR = new Map(LOADOUT_GEAR.map(item => [item.id, item]));
export const gearOf = id => GEAR.get(id) ?? LOADOUT_GEAR[0];

export const LOADOUT_PRIMARIES = Object.freeze(BELT_PRIMARIES.map(id => Object.freeze({ id, level: primaryUnlockLevel(id) })));
export const LOADOUT_GRENADES = Object.freeze(Object.entries(BELT_GRENADES).map(([id, count]) => Object.freeze({ id, count })));

/** What the deploy screen starts with; the first one also stands in for a player who never chose. */
export const DEFAULT_LOADOUTS = Object.freeze([
  Object.freeze({ primary: 'rifle', grenade: 'frag', gear: 'rocket', calls: Object.freeze(['airstrike', 'lance', 'resupply', 'sentry']) }),
  Object.freeze({ primary: 'lmg', grenade: 'atmine', gear: 'ammocrate', calls: Object.freeze(['resupply', 'sentry', 'napalm', 'bell']) }),
  Object.freeze({ primary: 'smg', grenade: 'smoke', gear: 'medcrate', calls: Object.freeze(['resupply', 'decoys', 'emp', 'hornets']) }),
]);
export const DEFAULT_CALLS = DEFAULT_LOADOUTS[0].calls;

/** Exactly LOADOUT_CALLS different known calls, or null. */
export function parseCalls(raw) {
  return Array.isArray(raw) && raw.length === LOADOUT_CALLS && new Set(raw).size === raw.length && raw.every(id => CALL_IDS.includes(id)) ? raw.slice() : null;
}

/** The `loadout` of a deploy message, `{primary, grenade, calls}` (the gear is its kit and gadget), or null. */
export function parseLoadout(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).length !== 3) return null;
  const calls = parseCalls(raw.calls);
  return calls && beltVariant(raw.primary, raw.grenade) !== null ? { primary: raw.primary, grenade: raw.grenade, calls } : null;
}

/** A stored loadout made whole: unknown or locked pieces become those of `fallback` (a default loadout). */
export function normalizeLoadout(raw, level = Infinity, fallback = DEFAULT_LOADOUTS[0]) {
  const open = (list, id) => list.some(item => item.id === id && level >= (item.level ?? 1));
  const calls = [...new Set((Array.isArray(raw?.calls) ? raw.calls : []).filter(id => CALL_IDS.includes(id)))].slice(0, LOADOUT_CALLS);
  for (const id of [...fallback.calls, ...CALL_IDS]) if (calls.length < LOADOUT_CALLS && !calls.includes(id)) calls.push(id);
  return {
    primary: open(LOADOUT_PRIMARIES, raw?.primary) ? raw.primary : fallback.primary,
    grenade: Object.hasOwn(BELT_GRENADES, raw?.grenade ?? '') ? raw.grenade : fallback.grenade,
    gear: open(LOADOUT_GEAR, raw?.gear) ? raw.gear : fallback.gear,
    calls,
  };
}

/** Wire form of the calls in `match.conquest.invasion.belts[player]`: their places in SUPPORT_CALLS. */
export const packCalls = calls => calls.map(id => CALL_IDS.indexOf(id));
export const unpackCalls = row => (Array.isArray(row) ? row.map(i => CALL_IDS[i]).filter(Boolean) : null);
