import { EQUIPPABLE_SLOTS, LOADOUT_SLOTS, defaultCosmeticLoadout, reconcileCareerUnlocks, resolveCatalogId, treeNode } from '../../shared/career.js';
import { RETIRED_MASTERY_BADGES } from '../../shared/career-mastery.js';
import { WEAPON_IDS } from '../../shared/combatmath.js';
import { RECORD_KEYS } from '../../shared/invasion/extras/encore.js';
import { normalizeWeaponLoadout } from '../../shared/weapon-attachments.js';

export const CAREER_ID = /^(?:[a-f0-9]{64}|account:[a-f0-9]{32})$/;
export const CAREER_COUNTERS = ['xp', 'kills', 'matches', 'pvpKills', 'wins'];
/** The Invasion record (server/career-invasion.js), apart from `matches`, `wins` and `kills`: an operation is no
 * match against players and a unit is no kill. Lifetime sums, except `bestWave`, the highest wave survived, and
 * `best`: { 'veteran-2': 15 }, the same per difficulty and team size (optional; a version that does not know it drops it). */
export const INVASION_COUNTERS = ['matches', 'wins', 'waves', 'bestWave', 'units', 'structures'];
export const emptyProfile = () => ({ xp: 0, kills: 0, matches: 0, pvpKills: 0, wins: 0, mastery: {},
  owned: ['amber', 'rookie'], equipped: { theme: 'amber', title: 'rookie', ...defaultCosmeticLoadout() } });
const counter = value => Number.isSafeInteger(value) && value >= 0;
const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
// Old kills continue to back earned badges and arsenal gates. The new weapon
// starts its own counter, even though its network slot used to belong to mgl.
const STORED_WEAPONS = [...WEAPON_IDS, ...Object.keys(RETIRED_MASTERY_BADGES)];

/** Rows carry human-only `kills`/`headshots` plus optional weighted-in `botKills`.
 * `botKills` is emitted only when positive, so legacy rows round-trip identically. */
function validateMastery(value) {
  if (!record(value) || Object.keys(value).some(key => key !== 'vanguard' && !STORED_WEAPONS.includes(key))
    || Object.values(value).some(row => !record(row) || !counter(row.kills) || !counter(row.headshots) || row.headshots > row.kills
      || (row.botKills !== undefined && !counter(row.botKills))))
    throw new Error('Invalid career mastery');
  if (Object.hasOwn(value, 'vanguard')) {
    const old = value.vanguard;
    const current = value.selvedge;
    const combined = { kills: old.kills + (current?.kills ?? 0),
      headshots: old.headshots + (current?.headshots ?? 0),
      botKills: (old.botKills ?? 0) + (current?.botKills ?? 0) };
    if (!Object.values(combined).every(counter)) throw new Error('Invalid career mastery');
    value = { ...value, selvedge: combined };
  }
  return Object.fromEntries(STORED_WEAPONS.filter(weapon => Object.hasOwn(value, weapon))
    .map(weapon => [weapon, { kills: value[weapon].kills, headshots: value[weapon].headshots,
      ...(value[weapon].botKills > 0 ? { botKills: value[weapon].botKills } : {}) }]));
}
/** Null without a single positive counter, so careers and reward receipts of other modes round-trip identically. */
function validateInvasion(value) {
  if (value === undefined || value === null) return null;
  if (!record(value) || INVASION_COUNTERS.some(key => value[key] !== undefined && !counter(value[key])))
    throw new Error('Invalid career Invasion record');
  const kept = Object.fromEntries(INVASION_COUNTERS.filter(key => value[key] > 0).map(key => [key, value[key]]));
  const best = recordWaves(value.best);
  if (best) kept.best = best;
  return Object.keys(kept).length ? kept : null;
}
/** The known records of `best` in canonical order (receipts are compared as text), or null. What another version wrote is left out. */
function recordWaves(best) {
  if (!record(best)) return null;
  const rows = RECORD_KEYS.filter(key => counter(best[key]) && best[key] > 0);
  return rows.length ? Object.fromEntries(rows.map(key => [key, best[key]])) : null;
}
/** Detached per-weapon kill counts for the admission welcome payload. Empty
 * rows are dropped so matches without mastery history send no extra bytes. */
export function masteryView(mastery) {
  if (!record(mastery)) return {};
  const result = {};
  for (const weapon of WEAPON_IDS) {
    const row = mastery[weapon];
    if (record(row) && counter(row.kills) && counter(row.headshots) && row.headshots <= row.kills
      && (row.kills > 0 || row.headshots > 0)) result[weapon] = { kills: row.kills, headshots: row.headshots };
  }
  return result;
}

const LOCAL_SLOTS = LOADOUT_SLOTS.filter(slot => !slot.wire).map(slot => slot.id);
const catalogKind = (id, kind) => treeNode(id)?.kind === kind;
// Prefer an explicit QUARRY setup, then the former slot 14 setup, then slot 21.
// normalizeWeaponLoadout below keeps only parts the new weapon can mount.
const OLD_SLOTS = ['mgl', 'selvedge', 'vanguard'];
function replaceWeaponSlot(value) {
  if (!record(value)) return value;
  const slots = { ...value };
  for (const old of OLD_SLOTS) {
    if (!Object.hasOwn(slots, old)) continue;
    if (!Object.hasOwn(slots, 'quarry')) slots.quarry = slots[old];
    delete slots[old];
  }
  return slots;
}

/** Retired catalog ids are renamed through CATALOG_ALIASES before the strict checks below. */
function resolveAliases(profile) {
  if (!profile || !Array.isArray(profile.owned) || new Set(profile.owned).size !== profile.owned.length || !record(profile.equipped)) return profile;
  const equipped = { ...profile.equipped };
  for (const slot of [...LOCAL_SLOTS, ...EQUIPPABLE_SLOTS]) if (typeof equipped[slot] === 'string') equipped[slot] = resolveCatalogId(equipped[slot]);
  if (record(equipped.weaponSkins)) {
    // Neither retired weapon had a skin. Validate even a superseded selection.
    if (OLD_SLOTS.some(key => Object.hasOwn(equipped.weaponSkins, key) && equipped.weaponSkins[key] !== 'standard'))
      throw new Error('Invalid career cosmetics');
    equipped.weaponSkins = Object.fromEntries(Object.entries(replaceWeaponSlot(equipped.weaponSkins))
      .map(([weapon, id]) => [weapon, typeof id === 'string' ? resolveCatalogId(id) : id]));
  }
  return { ...profile, owned: [...new Set(profile.owned.map(id => typeof id === 'string' ? resolveCatalogId(id) : id))], equipped };
}

/** Migrate absent new fields; never invent historical PvP or weapon attribution. */
export function validateProfile(profile) {
  // A legacy `credits` field is accepted and dropped: `migrated` is rebuilt from
  // CAREER_COUNTERS, so the dead currency never survives a read.
  // Raw duplicates stay invalid; duplicates created only by alias resolution merge.
  if (profile && Array.isArray(profile.owned) && new Set(profile.owned).size !== profile.owned.length) throw new Error('Invalid career data');
  profile = resolveAliases(profile);
  if (!profile || !['xp', 'kills', 'matches'].every(key => counter(profile[key]))
    || !['pvpKills', 'wins'].every(key => profile[key] === undefined || counter(profile[key]))
    || !Array.isArray(profile.owned) || profile.owned.some(id => !treeNode(id))
    || !record(profile.equipped) || !LOCAL_SLOTS.every(kind =>
      profile.owned.includes(profile.equipped[kind]) && catalogKind(profile.equipped[kind], kind))) throw new Error('Invalid career data');
  const equipped = { ...defaultCosmeticLoadout(), ...profile.equipped, weaponSkins: { ...profile.equipped.weaponSkins } };
  equipped.weaponAttachments = normalizeWeaponLoadout(replaceWeaponSlot(profile.equipped.weaponAttachments));
  if (profile.equipped.weaponSkins !== undefined && !record(profile.equipped.weaponSkins)) throw new Error('Invalid career cosmetics');
  const validSlot = (id, kind, weapon) => id === 'standard' || profile.owned.includes(id)
    && catalogKind(id, kind) && (kind !== 'weaponSkin' || treeNode(id).weapon === weapon);
  if (Object.entries(equipped.weaponSkins).some(([weapon, id]) => !WEAPON_IDS.includes(weapon) || !validSlot(id, 'weaponSkin', weapon))
    || EQUIPPABLE_SLOTS.some(kind => !validSlot(equipped[kind], kind))) throw new Error('Invalid career cosmetics');
  const invasion = validateInvasion(profile.invasion);
  const migrated = { ...Object.fromEntries(CAREER_COUNTERS.map(key => [key, profile[key] ?? 0])),
    mastery: validateMastery(profile.mastery ?? {}), owned: [...profile.owned], equipped, ...(invasion ? { invasion } : {}) };
  reconcileCareerUnlocks(migrated);
  return migrated;
}

export function normalizeCareerProgress(delta) {
  const result = Object.fromEntries(CAREER_COUNTERS.map(key => [key, delta?.[key] ?? 0]));
  if (!Object.values(result).every(counter)) throw new Error('Invalid career reward');
  result.mastery = validateMastery(delta?.mastery ?? {});
  const invasion = validateInvasion(delta?.invasion);
  if (invasion) result.invasion = invasion;
  return result;
}

/** Shared by file and transactional SQL persistence, including overflow checks.
 * Newly granted ids are pushed into `granted` for the post-match frame follow-up. */
export function applyCareerProgress(profile, changes, granted = []) {
  const next = { ...profile, mastery: Object.fromEntries(Object.entries(profile.mastery).map(([key, row]) => [key, { ...row }])) };
  for (const key of CAREER_COUNTERS) {
    next[key] += changes[key];
    if (!counter(next[key])) throw new Error('Career reward exceeds supported progress');
  }
  for (const [weapon, row] of Object.entries(changes.mastery)) {
    // normalizeCareerProgress also reads historic SQL receipts for replay
    // detection. Only active weapons can be credited by a new operation.
    if (!WEAPON_IDS.includes(weapon)) throw new Error('Invalid career mastery');
    const previous = next.mastery[weapon] || { kills: 0, headshots: 0 };
    const merged = { kills: previous.kills + row.kills, headshots: previous.headshots + row.headshots };
    const botKills = (previous.botKills || 0) + (row.botKills || 0);
    if (botKills) merged.botKills = botKills;
    if (!Object.values(merged).every(counter)) throw new Error('Career reward exceeds supported progress');
    next.mastery[weapon] = merged;
  }
  validateMastery(next.mastery);
  if (changes.invasion) {
    const previous = profile.invasion || {}, merged = {};
    for (const key of INVASION_COUNTERS) {
      const before = previous[key] || 0, gain = changes.invasion[key] || 0;
      const value = key === 'bestWave' ? Math.max(before, gain) : before + gain;
      if (!counter(value)) throw new Error('Career reward exceeds supported progress');
      if (value) merged[key] = value;
    }
    const best = recordWaves(Object.fromEntries(RECORD_KEYS.map(key => [key, Math.max(previous.best?.[key] || 0, changes.invasion.best?.[key] || 0)])));
    if (best) merged.best = best;
    next.invasion = merged;
  }
  Object.assign(profile, next);
  granted.push(...reconcileCareerUnlocks(profile));
  return profile;
}
