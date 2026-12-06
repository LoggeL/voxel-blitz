// Vehicle geometry profile (less-blocky vehicles, plan D5): which geometry upgrades the vehicle
// models build. Fixed at map load like the shader program keys: `ensureGraphicsProfile` sets it from
// the graphics tier before any model is built; a tier change applies at the next map load.
//   round        real round parts (lathe, tube, sweep, ...) instead of today's 0.2 m pixel hardware
//   roundDetail  'full' | 'low' (segment counts x LOW_SEGMENT_FACTOR on LOW and touch)
//   skin         per-part surface skin (part.skin('smooth' | 'bevel')) is meshed
//   types        per-type kill switches: { tank: false } (today's voxels) or { tank: { skin: false } }
// `?vehgeo=0|round|full` (Node: VEHGEO) overrides the tier for captures and A/B: 0 = today's mesh,
// vertex for vertex; round = round parts without skin; full = round parts and skin.
// The geometry cache and the blueprint cache key on vehicleGeometryKey(type), so two profiles never
// mix in one cache (tests build both in one process).

export const LOW_SEGMENT_FACTOR = 0.6;
const DETAILS = new Set(['full', 'low']);
const BASE = Object.freeze({ round: true, roundDetail: 'full', skin: true, types: Object.freeze({}) });

function readOverride() {
  try {
    if (typeof location !== 'undefined' && location.search) {
      const value = new URLSearchParams(location.search).get('vehgeo');
      if (value != null) return value;
    }
    if (typeof process !== 'undefined' && process.env?.VEHGEO != null) return process.env.VEHGEO;
  } catch {}
  return null;
}

/** Parse a `vehgeo` value into a partial profile (null when absent or unknown). */
export function parseVehicleGeometryOverride(value) {
  if (value == null) return null;
  const v = String(value).trim().toLowerCase();
  if (v === '' ) return null;
  if (v === '0' || v === 'off' || v === 'base' || v === 'voxel') return { round: false, skin: false };
  if (v === 'round' || v === 'a') return { round: true, skin: false };
  if (v === 'full' || v === '1' || v === 'on' || v === 'all') return { round: true, skin: true };
  if (v === 'low') return { round: true, skin: false, roundDetail: 'low' };
  return null;
}

let override = parseVehicleGeometryOverride(readOverride());
let profile = freeze(BASE);

function freeze(next) {
  const types = {};
  for (const [type, value] of Object.entries(next.types || {})) {
    if (value === false || value === true) types[type] = value;
    else if (value && typeof value === 'object') types[type] = Object.freeze({ ...value });
  }
  return Object.freeze({
    round: next.round !== false,
    roundDetail: DETAILS.has(next.roundDetail) ? next.roundDetail : 'full',
    skin: next.skin !== false,
    types: Object.freeze(types),
  });
}

/**
 * Set the profile (map load, before any vehicle model is built). Missing fields keep their current
 * value; `types` replaces the kill-switch table when given. A `?vehgeo=` / VEHGEO override still wins.
 */
export function setVehicleGeometryProfile(next = {}) {
  profile = freeze({ ...profile, ...next, types: next.types ?? profile.types });
  return vehicleGeometryProfile();
}

/** Back to the defaults (tests). `{ keepOverride: false }` also drops the URL/env override. */
export function resetVehicleGeometryProfile({ keepOverride = true } = {}) {
  profile = freeze(BASE);
  if (!keepOverride) override = null;
  return vehicleGeometryProfile();
}

/** Replace the URL/env override (tests and capture tools); null removes it. */
export function setVehicleGeometryOverride(value) {
  override = typeof value === 'object' && value !== null ? { ...value } : parseVehicleGeometryOverride(value);
  return vehicleGeometryProfile();
}

/**
 * Effective profile, for one type when `type` is given (kill switches applied):
 * { round, roundDetail, skin, segmentFactor, key }.
 */
export function vehicleGeometryProfile(type = null) {
  let round = profile.round, skin = profile.skin, roundDetail = profile.roundDetail;
  if (override) {
    if (override.round != null) round = override.round;
    if (override.skin != null) skin = override.skin;
    if (override.roundDetail) roundDetail = override.roundDetail;
  }
  if (type != null) {
    const sw = profile.types[type];
    if (sw === false) { round = false; skin = false; }
    else if (sw && typeof sw === 'object') {
      if (sw.round === false) round = false;
      if (sw.skin === false) skin = false;
      if (DETAILS.has(sw.roundDetail)) roundDetail = sw.roundDetail;
    }
  }
  // The skin belongs to the upgraded geometry: without round parts the model is today's mesh.
  if (!round) skin = false;
  const segmentFactor = roundDetail === 'low' ? LOW_SEGMENT_FACTOR : 1;
  const key = !round ? 'v0' : `r${roundDetail === 'low' ? 'l' : 'f'}${skin ? 's' : ''}`;
  return Object.freeze({ round, roundDetail, skin, segmentFactor, key });
}

/** Cache key of the effective profile ('v0' = today's voxels). Per type when `type` is given. */
export const vehicleGeometryKey = (type = null) => vehicleGeometryProfile(type).key;

/** Scale a round part's segment count by the profile's detail (at least `min`). */
export function profileSegments(seg, { type = null, min = 3 } = {}) {
  const factor = vehicleGeometryProfile(type).segmentFactor;
  return Math.max(min, Math.round(seg * factor));
}
