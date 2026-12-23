import { isBattlefieldMap } from '../../../shared/world/battlefields.js';
import { getMapDimensions } from '../../../shared/world/dimensions.js';
import { byLoad } from './load-level.js';

// Keep the camera, atmosphere and streamed detail on the same map profile.
// The full-map silhouette remains visible when adaptive detail backs off.
const LEGACY = Object.freeze({
  cameraFar: 400, fadeStart: 290, fadeEnd: 392,
  fogGroundDensity: null, fogAirDensity: null, detail: null,
});
const detail = (minRadius, initialRadius, maxRadius) => Object.freeze({ minRadius, initialRadius, maxRadius });
const DETAIL_RANGES = [
  ['low', detail(6, 8, 8)],
  ['medium', detail(8, 10, 12)],
  ['high', detail(10, 12, 14)],
  ['ultra', detail(12, 14, 16)],
];
const battlefieldProfiles = ({ cameraFar, fadeStart, fadeEnd }) => Object.freeze(Object.fromEntries(
  DETAIL_RANGES.map(([tier, range]) => [tier, Object.freeze({
    cameraFar, fadeStart, fadeEnd,
    fogGroundDensity: tier === 'low' ? 0.0028 : 0.002,
    fogAirDensity: tier === 'low' ? 0.001 : 0.00065,
    terrainStep: 8, silhouetteStep: 2, detail: range,
  })]),
));
// Past a 768 m map's airspace apron (800 m) the horizon ranges reach ~2.3 km
// from the map centre; a pilot at the airspace limit still sees the map.
const FRONTIER = battlefieldProfiles({ cameraFar: 2800, fadeStart: 2150, fadeEnd: 2740 });
// Mega battlefields (1024 m + outer airspace apron + ranges) need a wider far plane.
const MEGA_BATTLEFIELD = battlefieldProfiles({ cameraFar: 3400, fadeStart: 2550, fadeEnd: 3320 });

export function renderDistanceProfile(mapId, tier = 'medium') {
  const { sx, sz } = getMapDimensions(mapId);
  const mega = Math.max(sx, sz) > 768;
  if (!isBattlefieldMap(mapId) && !mega) return LEGACY;
  const profiles = mega ? MEGA_BATTLEFIELD : FRONTIER;
  return profiles[tier] || profiles.medium;
}

/** A machine that struggles for good loads and rebuilds a smaller ring of detail. */
const widestRadius = ({ minRadius, maxRadius }) =>
  byLoad(maxRadius, maxRadius, Math.max(minRadius, maxRadius - 2), minRadius);

/** Hysteresis prevents geometry churn during short stalls or camera turns. */
export class AdaptiveChunkRange {
  constructor(profile) {
    this.profile = profile;
    this.radius = Math.min(profile.initialRadius, widestRadius(profile));
    this.average = null;
    this.slowSeconds = this.fastSeconds = this.cooldown = 0;
  }

  update(frameSeconds, { targetFps = 0, pendingLoads = 0, queued = 0 } = {}) {
    // A hidden tab or suspend/resume interval is not a graphics measurement.
    if (!(frameSeconds > 0) || frameSeconds > 0.25) {
      this.average = null;
      this.slowSeconds = this.fastSeconds = 0;
      return this.radius;
    }
    const { minRadius } = this.profile, widest = widestRadius(this.profile);
    const budget = 1 / Math.min(60, Math.max(15, targetFps || 60));
    this.average ??= frameSeconds;
    this.average += (frameSeconds - this.average) * (1 - Math.exp(-frameSeconds * 2));
    this.cooldown = Math.max(0, this.cooldown - frameSeconds);
    this.slowSeconds = this.average > budget * 1.65 ? this.slowSeconds + frameSeconds : 0;
    this.fastSeconds = !pendingLoads && !queued && this.average < budget * 1.12
      ? this.fastSeconds + frameSeconds : 0;
    if (!this.cooldown && ((this.slowSeconds >= 1.5 && this.radius > minRadius) || this.radius > widest)) {
      this.radius--;
      this.resetHysteresis();
    } else if (!this.cooldown && this.fastSeconds >= 8 && this.radius < widest) {
      this.radius++;
      this.resetHysteresis();
    }
    return this.radius;
  }

  resetHysteresis() {
    this.slowSeconds = this.fastSeconds = 0;
    this.cooldown = 4;
  }
}
