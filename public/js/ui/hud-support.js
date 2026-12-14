import { WEAPONS, WEAPON_IDS } from '../../../shared/combatmath.js';
import { combatDamage } from '../../../shared/combat-balance.js';
import { ROCKET_RULES } from '../../../shared/rocket-rules.js';
import { BOLT_RULES } from '../../../shared/bolt-rules.js';
import { bubbleProfile } from '../../../shared/bubble-rules.js';
import { QUARRY_RULES } from '../../../shared/quarry-rules.js';
import { VEHICLE_WEAPON_META } from '../../../shared/conquest-contract.js';
import { TITAN_WEAPON_META, TITAN_KILL_KEYS } from '../../../shared/titan-contract.js';
import { MAP_EVENT_KILL_KEYS } from '../../../shared/conquest-map-events.js';

export const GLYPH = Object.freeze({
  rifle: 'R',
  smg: 'S',
  shotgun: 'SG',
  sniper: 'SN',
  lmg: 'LMG',
  minigun: 'M6',
  revolver: 'REV',
  longarc: 'LA',
  rocket: 'RKT',
  lance: 'VL',
  knife: 'PK',
  flamethrower: 'FLM',
  grenade: 'GRN',
  glaive: 'GV',
  bubble: 'SB',
  quarry: 'QV6',
  stinger: 'AA',
  // Titanfall AT weapons (WP4 region).
  chargerifle: 'CR',
  archer: 'AR',
  thunderbolt: 'TB',
  kraber: 'KR',
  doppler: 'SP2',
});

export const WEAPON_NAMES = Object.freeze({
  revolver: 'IRONCLAD .44',
  smg: 'HORNET SMG',
  shotgun: 'M-DOCK 12',
  rifle: 'VK-77 RAPTOR',
  lmg: 'BASTION LMG',
  minigun: 'M-6 FURNACE',
  sniper: 'LONGSHOT MK-II',
  longarc: 'LN-03 LONGARC',
  rocket: 'RX-8 HAVOC',
  lance: 'CL-9 VOLTLANCE',
  knife: 'IRON PICK',
  flamethrower: 'F-4 FIRESTORM',
  glaive: 'GV-4 RIPTIDE',
  bubble: 'SB-1 SUDSBLASTER',
  quarry: WEAPONS.quarry.name,
  stinger: 'AX-9 STINGER',
  // Titanfall AT weapons (docs/titanfall.md §6, WP4 region).
  chargerifle: 'CR-6 LONGBOW',
  archer: 'AT-12 ARCHER',
  thunderbolt: 'TB-4 THUNDERBOLT',
  kraber: 'KR-50 KRABER',
  doppler: 'SP-2 DOPPLER',
  // Conquest kill keys: mounted vehicle weapons, roadkills and the restricted-area timer.
  ...Object.fromEntries(Object.entries(VEHICLE_WEAPON_META).map(([key, meta]) => [key, meta.label])),
  // Titanfall (docs/titanfall.md §2.3, WP0 region): titan mounts and the titan kill keys.
  ...Object.fromEntries(Object.entries(TITAN_WEAPON_META).map(([key, meta]) => [key, meta.label])),
  ...TITAN_KILL_KEYS,
  vehicle: 'ROADKILL',
  restricted: 'RESTRICTED AREA',
  // Conquest fall damage (shared/parachute.js): self death, or credited to the enemy who knocked you off.
  fall: 'FELL',
  // Crew of a hull wrecked by its own crash (no enemy behind it).
  crash: 'CRASHED',
  // In-game menu RESPAWN: a self death, or credited to the enemy who just hit you.
  redeploy: 'REDEPLOYED',
  // Crushed by a falling structure (shared/structure.js COLLAPSE_WEAPON), credited to whoever broke its support.
  collapse: 'COLLAPSE',
  // Conquest map event hazards (shared/map-events/<id>.js killKeys), credited to the event's trigger.
  ...Object.fromEntries(Object.entries(MAP_EVENT_KILL_KEYS).map(([key, meta]) => [key, meta.label])),
  // The Engineer's FPV kamikaze drone (shared/fpv-rules.js killKey).
  fpv: 'FPV DRONE',
});

/** Kill keys that have no weapon-slot art; the kill feed draws a vector icon for them. */
export const VEHICLE_KILL_KEYS = Object.freeze([...Object.keys(VEHICLE_WEAPON_META), 'vehicle', 'restricted', 'fall', 'crash', 'redeploy', 'collapse', 'fpv',
  // Titanfall (WP0 region): titan mounts, then the remaining titan kill keys.
  ...new Set([...Object.keys(TITAN_WEAPON_META), ...Object.keys(TITAN_KILL_KEYS)]),
  // Conquest map event hazards (drawn with their definition's glyph).
  ...Object.keys(MAP_EVENT_KILL_KEYS)]);
export const isVehicleKillKey = key => typeof key === 'string' && VEHICLE_KILL_KEYS.includes(key);

/** Slot art, rendered from the live gun model by tools/render-hud-icon.mjs. */
export function weaponImagePath(weaponId) {
  return `./assets/weapons/hud/${weaponId}.png`;
}

/**
 * Slot art of the Conquest deployables (the Support's M-81 MORTAR, the
 * Engineer's FPV drone): they are no weapon slots, but the weapon wheel, the
 * deploy-screen gadget toggles, the touch button and the kill feed show them.
 * Rendered from the world models, like the weapon art.
 */
export const DEPLOYABLE_ART = Object.freeze({ mortar: weaponImagePath('mortar'), fpv: weaponImagePath('fpv'),
  // The supply crates.
  ammocrate: weaponImagePath('ammocrate'), medcrate: weaponImagePath('medcrate') });
/** Kill keys drawn with a deployable's art in the kill feed (the drone's charge, the mortar's shell). */
export const DEPLOYABLE_KILL_ART = Object.freeze({ fpv: DEPLOYABLE_ART.fpv, mortarHE: DEPLOYABLE_ART.mortar });

/** Kill-feed / recap names for explosives that are not weapon slots. */
export const THROWABLE_NAMES = Object.freeze({
  grenade: 'GRENADE',
  frag: 'M-4 FRAG',
  limpet: 'CLAYMORE',
  pulse: 'PULSE SHOCK',
  molotov: 'MOLOTOV COCKTAIL',
  smoke: 'M-18 SMOKE',
  atmine: 'AT MINE',
  beacon: 'SPAWN BEACON',
  sensor: 'MOTION SENSOR',
});

/** One icon per throwable for the Ready Card, pouch, shop and kill feed. */
export const GRENADE_HUD_ICONS = Object.freeze({
  frag: './assets/grenades/hud/frag.png',
  limpet: './assets/grenades/hud/limpet.png',
  pulse: './assets/grenades/hud/pulse.png',
  molotov: './assets/grenades/hud/molotov.png',
  smoke: './assets/grenades/hud/smoke.png',
  atmine: './assets/grenades/hud/atmine.png',
  beacon: './assets/grenades/hud/beacon.png',
  sensor: './assets/grenades/hud/sensor.png',
});

export const WEAPON_CLASSES = Object.freeze({
  revolver: 'SIDEARM · SEMI-AUTO',
  smg: 'SUBMACHINE GUN · FULL AUTO',
  shotgun: 'TACTICAL SHOTGUN · PUMP',
  rifle: 'ASSAULT RIFLE · FULL AUTO',
  lmg: 'HEAVY MACHINE GUN · AUTO',
  minigun: 'AIM TO PRE-SPIN · HEAT BOOST',
  sniper: 'PRECISION SNIPER · 5× OPTIC',
  longarc: `AUTO COILGUN · ARC BOLTS ×${BOLT_RULES.bounces} BOUNCE`,
  rocket: 'ROCKET LAUNCHER · SPLASH & ROCKET JUMP',
  lance: 'SIEGE LANCE · LINE PIERCE ×6',
  knife: 'PICKAXE · HOLD TO MINE',
  flamethrower: 'FLAME JET · BUILD AFTERBURN · 28m',
  glaive: `DISC LAUNCHER · RETURN PIERCE ×${WEAPONS.glaive.glaive.pierce}`,
  bubble: 'BUBBLE LAUNCHER · TAP OR HOLD · FLOATS UP',
  quarry: 'TAP TO PULSE · HOLD TO LIFT A BLOCK',
  stinger: 'AA LAUNCHER · LOCK ON AIRCRAFT · FLARES DECOY',
  // Titanfall AT weapons (WP4 region).
  chargerifle: 'CHARGE RIFLE · FULL CHARGE ONLY · PIERCE',
  archer: 'AT LAUNCHER · LOCK ON TITANS · DUMB-FIRE',
  thunderbolt: 'ARC LAUNCHER · ZAPS 3 IN 6m · BURSTS ON CONTACT',
  kraber: 'ANTI-MATERIEL RIFLE · BOLT · ONE SHOT',
  doppler: 'BATTLE RIFLE · 2-ROUND HYPERBURST',
});

export const WEAPON_BUY_ORDER = Object.freeze([
  'revolver',
  'smg',
  'shotgun',
  'bubble',
  'rifle',
  'doppler',
  'lmg',
  'quarry',
  'sniper',
  'longarc',
  'glaive',
  'lance',
  'rocket',
  'flamethrower',
  'knife',
  'minigun',
]);

/** Short class names for the armory tiles; WEAPON_CLASSES holds the full line. */
export const WEAPON_SHORT_CLASSES = Object.freeze({
  revolver: 'SIDEARM',
  smg: 'SUBMACHINE GUN',
  shotgun: 'SHOTGUN',
  bubble: 'BUBBLE LAUNCHER',
  rifle: 'ASSAULT RIFLE',
  doppler: 'BATTLE RIFLE',
  lmg: 'MACHINE GUN',
  quarry: 'GRAVITY TOOL',
  sniper: 'SNIPER RIFLE',
  longarc: 'AUTO COILGUN',
  glaive: 'DISC LAUNCHER',
  lance: 'SIEGE LANCE',
  rocket: 'ROCKET LAUNCHER',
  flamethrower: 'FLAMETHROWER',
  knife: 'PICKAXE',
  minigun: 'MINIGUN',
});

const shownDamage = (value) => Number(combatDamage(value).toFixed(1));

// Only the pulse is guaranteed. Captured material determines the second figure.
const blockHits = Object.entries(QUARRY_RULES.profiles).filter(([material]) => material !== 'air')
  .map(([, profile]) => shownDamage(profile.damage));
export const QUARRY_BLOCK_DAMAGE = `${Math.min(...blockHits)}-${Math.max(...blockHits)}`;

/**
 * Damage of one trigger pull at close range, from the rules that resolve it: a
 * rocket and a tap-fired SUDSBLASTER Soap Shot count their direct hit (impact
 * plus full splash), pellet weapons every pellet, the QUARRY its pressure pulse
 * and the RIPTIDE its outbound disc. `text` is the armory notation, `perShot`
 * the health points removed when all of it lands on one body.
 */
export function weaponCardDamage(def) {
  if (def.glaive) {
    return {
      text: `${shownDamage(def.glaive.outDamage)}/${shownDamage(def.glaive.backDamage)}`,
      perShot: combatDamage(def.glaive.outDamage),
    };
  }
  const close = Array.isArray(def.damage) ? def.damage[0] : (def.damage || 0);
  const soapShot = def.projectile === 'bubble' ? bubbleProfile(0) : null;
  const base = def.projectile === 'rocket' ? ROCKET_RULES.directDamage + ROCKET_RULES.splashDamage
    : def.projectile === 'quarry' ? QUARRY_RULES.profiles.air.damage
      : soapShot ? soapShot.directDamage + soapShot.splashDamage
        : close;
  const pellets = def.pellets > 1 ? def.pellets : 1;
  return { text: `${shownDamage(base)}${pellets > 1 ? `×${pellets}` : ''}`, perShot: combatDamage(base) * pellets };
}

/**
 * Armory card stat line: weaponCardDamage's notation, then fire rate and
 * ammunition. Melee weapons carry no ammunition fields, and the RIPTIDE's
 * returning discs show the disc count (there is no reserve).
 */
export function weaponCardStats(def) {
  if (def.projectile === 'quarry') {
    return `PULSE ${weaponCardDamage(def).text} · BLOCK ${QUARRY_BLOCK_DAMAGE} · ${def.magSize} CELLS`;
  }
  const damage = `DMG ${weaponCardDamage(def).text}`;
  if (def.glaive) return `${damage} · ${def.magSize || 0} DISCS · RETURNING`;
  const rpm = def.rpm ? ` · ${def.rpm} RPM` : '';
  if (def.mode === 'melee') return `${damage}${rpm}`;
  const spare = (def.spareRounds ?? def.spareMags) || 0;
  return `${damage}${rpm} · ${def.magSize || 0} RDS · ${spare} ${def.spareRounds != null ? 'SHELLS' : 'MAGS'}`;
}

export const MODE_LABELS = Object.freeze({
  bastion: 'BASTION · CO-OP PVE',
  conquest: 'CONQUEST',
  duel: '1V1 DUEL',
  ttt: 'TROUBLE IN TERRORIST TOWN',
  chaos: 'CHAOS LAB',
  fun: 'FUN · FREE FOR ALL',
  tdm: 'TEAM DEATHMATCH',
  snd: 'SEARCH & DESTROY',
  gungame: 'GUN GAME',
  training: 'TRAINING · RANGE & KILLHOUSE',
  titanfall: 'TITANFALL',
});

export const MAP_LABELS = Object.freeze({
  frontier: 'FRONTIER · 768 × 768',
  redrock: 'REDROCK CANYON · 768 × 768',
  fjord: 'IRONFJORD · 1024 × 1024',
  harbor: 'HARBOR · LARGE',
  canyon: 'CANYON · LARGE',
  reactor: 'REACTOR 9',
  foundry: 'FOUNDRY',
  depot: 'DEPOT',
  citadel: 'CITADEL',
  solstice: 'SOLSTICE',
  caldera: 'CALDERA',
  nuketown: 'NUKETOWN',
  dust2: 'DUST 2',
  killhouse: 'KILLHOUSE',
  minecraft_b5: 'MINECRAFT B5',
  waterworld: 'WATERWORLD',
  causeway: 'CAUSEWAY · LINEAR',
  bikini_bottom: 'BIKINI BOTTOM',
  ashfall: 'ASHFALL · TITAN ARENA',
});

export const MAP_PREVIEWS = Object.freeze({
  frontier: './assets/maps/frontier.jpg',
  redrock: './assets/maps/redrock.jpg',
  fjord: './assets/maps/fjord.jpg',
  harbor: './assets/maps/harbor.webp',
  canyon: './assets/maps/canyon.webp',
  reactor: './assets/maps/reactor-preview.webp',
  foundry: './assets/maps/foundry-concept.webp',
  depot: './assets/maps/depot-concept.webp',
  citadel: './assets/maps/citadel-concept.webp',
  solstice: './assets/maps/solstice-concept.webp',
  caldera: './assets/maps/caldera-concept.webp',
  nuketown: './assets/maps/nuketown.webp',
  dust2: './assets/maps/dust2.webp',
  killhouse: './assets/maps/killhouse-range.webp',
  minecraft_b5: './assets/maps/minecraft-b5.webp',
  waterworld: './assets/maps/waterworld.webp',
  causeway: './assets/maps/causeway.webp',
  bikini_bottom: './assets/maps/bikini-bottom.webp',
  ashfall: './assets/maps/ashfall.webp',
});

export const CARDINAL = Object.freeze({ 0: 'N', 90: 'E', 180: 'S', 270: 'W' });

export function el(tag, cls, parent, id) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (id) node.id = id;
  if (parent) parent.appendChild(node);
  return node;
}

/** The bottom-left column that holds the economy rows above the health card, so they
 *  stack instead of overlapping. Touch and Conquest dissolve it (style.css). */
export function vitalsDock(hud) {
  return Array.from(hud.children ?? []).find((node) => node.id === 'vitals-dock')
    ?? el('div', 'vb-vitals-dock', hud, 'vitals-dock');
}

/** Publishes `--vb-vitals-clear`: the lowest edge of the health card, the economy rows and the
 *  network readout. The touch Bastion and TTT chips and alert plates sit below it instead of at
 *  offsets guessed for one card height (styles/mode-hud.css, ttt.css). Returns the cleanup. */
export function watchVitalsClear(hud) {
  const style = globalThis.document?.documentElement?.style;
  if (typeof ResizeObserver !== 'function' || typeof window === 'undefined' || !style) return null;
  const nodes = ['#healthbar', '#econ-cluster', '#net-meter'].map((id) => hud.querySelector?.(id)).filter(Boolean);
  if (!nodes.length) return null;
  // A node moving another one resizes at least one of them, so all rects are read together.
  // A readout set beside the health card's column (short landscape) is not under it.
  const publish = () => {
    const [card, ...rest] = nodes.map((node) => node.getBoundingClientRect());
    const bottoms = [card, ...rest.filter((r) => r.left < card.right)].filter((r) => r.height).map((r) => r.bottom);
    if (bottoms.length) style.setProperty('--vb-vitals-clear', `${Math.ceil(Math.max(...bottoms))}px`);
    else style.removeProperty('--vb-vitals-clear');
  };
  const observer = new ResizeObserver(publish);
  for (const node of nodes) observer.observe(node, { box: 'border-box' });
  window.addEventListener('resize', publish);
  return () => {
    observer.disconnect();
    window.removeEventListener('resize', publish);
    style.removeProperty('--vb-vitals-clear');
  };
}

export function clamp01(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}

export function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const remainingSeconds = String(total % 60).padStart(2, '0');
  return `${minutes}:${remainingSeconds}`;
}

export function resolveInviteBase() {
  try {
    const browserLocation =
      (typeof window !== 'undefined' && window.location)
      || (typeof globalThis !== 'undefined' && globalThis.location)
      || null;
    if (!browserLocation) return '';
    const { origin, pathname } = browserLocation;
    if (typeof origin !== 'string' || typeof pathname !== 'string') return '';
    return `${origin}${pathname}`;
  } catch (_) {
    return '';
  }
}

export function loadName() {
  try { return localStorage.getItem('vb-name') || ''; } catch (_) { return ''; }
}

export function saveName(value) {
  try { localStorage.setItem('vb-name', value); } catch (_) {}
}

export function loadPref(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch (_) { return fallback; }
}

export function savePref(key, value) {
  try { localStorage.setItem(key, String(value)); } catch (_) {}
}

export function loadPrefNum(key, fallback, minValue, maxValue) {
  try {
    const value = parseFloat(localStorage.getItem(key));
    if (Number.isFinite(value)) {
      if (minValue != null && maxValue != null) {
        return Math.min(maxValue, Math.max(minValue, value));
      }
      return value;
    }
  } catch (_) {}
  return fallback;
}

export function resolveKey(weaponId) {
  if (typeof weaponId === 'number') return WEAPON_IDS[weaponId] || '';
  if (typeof weaponId === 'string') return weaponId;
  return '';
}

export function spreadFromCone(coneDegrees) {
  const cone = Math.max(0, Number(coneDegrees) || 0);
  return 4 + 72 * (1 - Math.exp(-cone / 7));
}

export function cleanCode(raw) {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g, '').slice(0, 5);
}

export async function copyInviteLink(url) {
  let copied = false;
  if (
    typeof navigator !== 'undefined'
    && navigator.clipboard
    && typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(url);
      copied = true;
    } catch (_) {
      copied = false;
    }
  }

  if (!copied) {
    let textarea = null;
    try {
      textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.top = '0';
      textarea.style.left = '-9999px';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      textarea.setSelectionRange(0, 99999);
      copied = document.execCommand('copy');
    } catch (_) {
      copied = false;
    } finally {
      if (textarea?.parentNode) textarea.parentNode.removeChild(textarea);
    }
  }

  return copied;
}

export class HudSupport {
  constructor() {
    this._roots = new Set();
    this._ownedRoots = new Set();
    this._deferredTimers = new Set();
  }

  root(id, { className = '', attributes = null } = {}) {
    let root = document.getElementById(id);
    if (!root) {
      root = el('div', className, document.body, id);
      if (attributes) {
        for (const [name, value] of Object.entries(attributes)) {
          root.setAttribute(name, value);
        }
      }
      this._ownedRoots.add(root);
    }
    this._roots.add(root);
    return root;
  }

  defer(callback) {
    const timer = setTimeout(() => {
      this._deferredTimers.delete(timer);
      callback();
    }, 0);
    this._deferredTimers.add(timer);
    return timer;
  }

  dispose() {
    for (const timer of this._deferredTimers) clearTimeout(timer);
    this._deferredTimers.clear();

    for (const root of this._roots) {
      if (this._ownedRoots.has(root)) root.remove();
      else root.innerHTML = '';
    }

    this._roots.clear();
    this._ownedRoots.clear();
  }
}

/** Project the beam radius at the aimed surface into CSS pixels, independent of device pixel ratio. */
export function beamReticleRadiusPx(radius, distance = 20, fov = 75, height = 800, coneDegrees = 0) {
  if (!(radius > 0)) return 0;
  const angularRadius = radius / Math.max(1, distance) + Math.tan(coneDegrees * Math.PI / 180);
  const projectionScale = height / (2 * Math.tan(fov * Math.PI / 360));
  return Math.min(120, Math.max(4, angularRadius * projectionScale));
}

/**
 * Where the centre of a free-flying core crosses a plane `distance` metres
 * along the sight line. Resolve gravity into forward and downward components
 * so a steeply tilted shot gets the same arc as stepQuarry. No impact guess.
 */
export function quarryDropPx(profile, distance, pitch = 0, fov = 75, height = 800) {
  const { speed, gravity, lifetimeMs } = profile;
  const discriminant = speed ** 2 - 2 * gravity * Math.sin(pitch) * distance;
  if (!(discriminant >= 0 && distance > 0 && gravity > 0)) return null;
  const t = 2 * distance / (speed + Math.sqrt(discriminant));
  if (t * 1000 > lifetimeMs) return null;
  const drop = 0.5 * gravity * Math.cos(pitch) * t ** 2;
  return drop / distance * height / (2 * Math.tan(fov * Math.PI / 360));
}

/**
 * RIPTIDE disc pips from the authoritative ammo split. Discs in the air outrank
 * discs in hand, which outrank embedded pickups, which outrank fabrication: the
 * same order the server normaliser trims in, so a transient over-count paints
 * the way it will settle. Returns one entry per disc slot, left to right.
 */
export function glaiveDiscSlots({ magSize = 0, mag = 0, inFlight = 0, embedded = 0, fab01 = [] } = {}) {
  const count = (value) => Math.max(0, Math.floor(Number(value) || 0));
  let free = count(magSize);
  const take = (value) => {
    const n = Math.min(free, count(value));
    free -= n;
    return n;
  };
  const flight = take(inFlight);
  const hand = take(mag);
  const stuck = take(embedded);
  const fab = Array.isArray(fab01) ? fab01.slice(0, free) : [];
  free -= fab.length;
  const slots = [];
  for (let i = 0; i < hand; i++) slots.push({ state: 'hand', fill01: 1 });
  for (let i = 0; i < flight; i++) slots.push({ state: 'flight', fill01: 0 });
  for (let i = 0; i < stuck; i++) slots.push({ state: 'embedded', fill01: 0 });
  for (const progress of fab) slots.push({ state: 'fab', fill01: clamp01(progress) });
  for (let i = 0; i < free; i++) slots.push({ state: 'empty', fill01: 0 });
  return slots;
}
