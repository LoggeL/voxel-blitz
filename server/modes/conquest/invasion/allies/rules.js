// Allied squad: every tuning value, and the small helpers its modules share.
import { WEAPON_IDS, WEAPONS } from '../../../../../shared/combatmath.js';
import { botDifficulty } from '../../../../../shared/bot-difficulty.js';

export const ALLY_RULES = Object.freeze({
  /** Allied bots of a new lobby (the client's INVASION_DEFAULT_BOTS). */
  defaultAllies: 4,
  /** Kits by place in the squad, repeating: whatever its size, the medic, the AT soldier and the ammo come first. */
  kits: Object.freeze(['medic', 'engineer', 'support', 'assault', 'recon', 'engineer', 'assault', 'support']),
  /** m a soldier gives ground from its firing position; from a charge or a giant it may run `fleeLeash`. */
  leash: 4.5,
  fleeLeash: 16,
  /** At or below this health, or with an empty magazine, a soldier stays on the line instead of running for cover. */
  holdHp: 45,
  /** m from its position a soldier still goes to revive someone. */
  reviveLeash: 18,

  // --- fire plan (score factors) ---
  /** A unit standing on the front post, one closing in on it, one showing a weak point (Recon: reconWeak). */
  onPost: 3,
  nearPost: 1.6,
  postApproach: 16,
  weakShown: 1.8,
  reconWeak: 3,
  /** A unit a player pinged, one the Recon marked, and one that is after a player (or stands over a fallen one). */
  focusMark: 6,
  reconMark: 1.3,
  menace: 1.8,
  menaceRadius: 14,
  /** Light units: this many guns per unit are enough, the next one looks elsewhere. */
  gunsPerLight: 2,
  crowded: 0.4,
  /** A unit below this share of its health is finished off first. */
  finishAt: 0.3,
  finish: 1.3,
  /** Support: score per further unit within groupRadius (up to groupMax), so the belt goes into the largest group. */
  groupRadius: 5,
  groupStep: 0.3,
  groupMax: 5,
  /** m: units this close to a soldier are target candidates (mounted guns: mountSight). */
  sight: 95,
  mountSight: 150,
  /** Full target sweep and held-target recheck, per bot. */
  scanMs: 250,
  recheckMs: 120,
  /** Best-scored candidates a sweep may raycast, and how long a hidden one is skipped. */
  candidates: 6,
  hiddenMs: 700,
  /** Sight rays of all bots and gunners in one server tick. */
  raysPerTick: 120,

  // --- rockets ---
  /** No closer (splash), no farther (flight time), and how much a carrier prefers armour in that band. */
  rocketMin: 14,
  rocketMax: 130,
  rocketTarget: 5,
  /** Health one rocket is counted for, and the least a target must have left after the rockets already on their way. */
  rocketWorth: 200,
  rocketLeft: 90,
  /** ms per rocket a carrier gets back, up to what its kit deployed with. */
  rocketEveryMs: 8000,

  // --- frag grenades ---
  /** Units in the blast for a throw, the throwing band (m), squad and personal pauses. */
  fragGroup: 3,
  fragRadius: 4.5,
  fragMin: 9,
  fragMax: 34,
  fragSquadMs: 3000,
  fragSelfMs: 11000,
  /** m the landing point keeps to soldiers and to our own walls (the blast carves both). */
  fragFriend: 9.5,
  fragWall: 4.5,
  /** ms until a used frag or smoke comes back, up to the kit's issue. */
  grenadeEveryMs: 45000,

  // --- positions ---
  /** Squad plan cadence; slots are resurveyed at most this often after walls change. */
  planMs: 250,
  surveyMs: 2000,
  maxSlots: 48,
  slotSpacing: 2.6,
  /** A slot with this many ground units within overrunRadius, not held off by a wall, is given up for a while. */
  overrunUnits: 3,
  overrunRadius: 8,
  overrunMs: 5000,
  /** A slot its bot has not reached after this long is unreachable for it. */
  slotTimeoutMs: 40000,
  /** Soldiers sent behind a fresh hole in the wall, how far behind it, and for how long. */
  breachGuards: 2,
  breachBack: 7,
  breachMs: 40000,

  // --- post ring, escort, retreat ---
  /** Capture progress at which the nearest half of the squad goes into the ring, and at which everyone does. */
  ringAt: 0.03,
  ringAllAt: 0.55,
  ringReach: 110,
  /**
   * A player on foot more than `escortFrom` metres off the front post (and no more
   * than `escortTo`) has half the squad with it, at `escortBack` metres behind
   * and `escortSide` to the flanks. It lets them go again inside `escortFrom - 6`.
   */
  escortFrom: 28,
  escortTo: 210,
  escortBack: 5,
  escortSide: 4.5,
  /** A lost post a player has walked to this closely is taken back with it, wave or not. */
  pushReach: 60,
  /** Bounding back after a line fell: one half covers while the other runs a leg; nobody covers with a unit this close. */
  boundLegMs: 3500,
  boundNear: 13,
  boundSight: 60,
  boundMaxMs: 26000,
  /** Before an assault starts this many ms out, errands end and everyone is back in position. */
  gatherMs: 12000,

  // --- survival ---
  /** Reaction to a telegraph (ms, spread over the squad) and the margin (m) a soldier wants to its edge. */
  dodgeMs: 260,
  dodgeSpreadMs: 380,
  dodgeMargin: 1.4,
  /** m to either side of a charging unit's lane. */
  laneMargin: 2.2,

  /** A soldier sprints (no shooting) with more than runFrom metres to go and no ground unit within runClear. */
  runFrom: 5,
  runClear: 9,

  // --- errands ---
  reviveRange: 32,
  /** A fallen player is fetched from further away, and from further off the line. */
  revivePlayerRange: 60,
  revivePlayerLeash: 55,
  /** Units around a fallen player at which even a covered medic stays away. */
  reviveCrowd: 5,
  reviveCrowdCovered: 8,
  /** A call by a player is answered from this far. */
  callRange: 130,
  /** Unasked: the medic goes to a player below healAt, support to one below ammoAt, within careRange. */
  healAt: 0.6,
  ammoAt: 0.35,
  careRange: 45,
  /** A soldier below this share of its own reserve fetches ammunition, up to this far. */
  dryAt: 0.25,
  dryRange: 60,
  /** Everything empty this long: one magazine turns up, so nobody stands on the wall with an empty gun. */
  bareMs: 6000,

  // --- hand repairs (free for the team's supply, and slow) ---
  /** Supply worth of repairs one engineer does per second, in the build phase and under fire. */
  repairBuild: 3,
  repairAssault: 1.5,
  /** Never more than this share of the structure's health per second. */
  repairCap: 0.05,
  repairers: 2,
  repairReach: 3.4,
  repairRange: 60,
  /** Under fire only what is below this share; the work stops for `repairPauseMs` after a hit and with a ground unit this close. */
  repairAssaultAt: 0.6,
  repairPauseMs: 1200,
  repairClear: 10,
  /** A working engineer looks up only for units this close. */
  repairGuard: 24,

  // --- orders ---
  /** Y on a machine: every gun prefers it this long. Y on the ground or ORDER: soldiers hold there this long. */
  focusMs: 12000,
  reconMarkMs: 4000,
  pingRange: 260,
  pingCone: 0.05,
  pingEveryMs: 500,
  holdMs: 45000,
  orderMs: 120000,
  orderRange: 150,
  followMs: 240000,

  // --- voice ---
  voiceEveryMs: 9000,
  voiceLineMs: 45000,
});

/**
 * How an allied soldier handles its gun, over the lobby's bot difficulty. The PvP
 * values are a handicap for the sake of human opponents (a new lobby is `easy`);
 * against machines the squad reacts, turns and holds its trigger like a player.
 */
const PROFILES = Object.freeze(Object.fromEntries(Object.entries({
  easy: { reactionMs: 200, recognition: 1.6, aimError: 0.8, turnRate: 4.8, skillCeiling: 0.95, burstPauseMs: 130, burstScale: 3 },
  normal: { reactionMs: 160, recognition: 1.9, aimError: 0.68, turnRate: 5.4, skillCeiling: 1, burstPauseMs: 110, burstScale: 3 },
  hard: { reactionMs: 130, recognition: 2.2, aimError: 0.58, turnRate: 6, skillCeiling: 1, burstPauseMs: 90, burstScale: 3 },
}).map(([id, tune]) => [id, Object.freeze({ ...botDifficulty(id), ...tune })])));
export const allyProfile = difficulty => PROFILES[difficulty] ?? PROFILES.easy;

/** East is +X: the yaw every defender watches by default (forward = -sin, -cos). */
export const YAW_EAST = -Math.PI / 2;

/** How dangerous a unit type is before distance and armour. */
export const THREAT = Object.freeze({
  mite: 1.6, acolyte: 1.8, scythe: 3, moth: 2.2, bellringer: 6, warden: 1.8, hound: 3.2, cantor: 3, deacon: 2.8,
  sexton: 3.4, stilt: 3.2, ark: 2.4, censer: 3, seraph: 2.8, plowshare: 3.6, abbot: 3.4, organist: 3.4, cathedral: 3, templar: 3.3, pod: 1, aegis: 1.2, evensong: 0.7, requiem: 1, gravitor: 1.2,
  tithe: 2.4, rosary: 3, mimic: 3.4, carillon: 2.6,
});

/** m beyond the unit's radius a soldier on foot wants between itself and the unit. */
export const KEEP_AWAY = Object.freeze({
  mite: 6, scythe: 9, hound: 10, bellringer: 13, warden: 8, sexton: 11, plowshare: 15, stilt: 9, abbot: 9,
  cathedral: 22, deacon: 6, templar: 9, rosary: 10, mimic: 8,
  // Far over everybody's head: never a reason to step back, never `near`.
  evensong: -100, requiem: -100,
});

/** Units nobody holds a position against: they explode or crush it. */
export const FLEE = new Set(['bellringer', 'plowshare', 'cathedral']);

export const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const isHeavy = def => def.armor === 'heavy' || def.armor === 'siege';
export const isLight = def => def.armor === 'light' || def.armor === 'none';
export const isLauncher = slot => WEAPONS[WEAPON_IDS[slot]]?.projectile === 'rocket';
export const isHuman = e => !!e && !e.bot && !e.npcRole && !e.unitBody;
/** Armour a shoulder rocket can be trusted to hit: nothing that flies, but the ARK hangs still enough. */
export const rocketTarget = (def, type) => isHeavy(def) && (def.nav !== 'air' || type === 'ark');
export function hashOf(id) {
  let h = 0;
  for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}
