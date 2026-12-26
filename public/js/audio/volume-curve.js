/**
 * Shared perceptual volume calibration across every slider and audio bus.
 *
 * Human loudness perception is roughly logarithmic (~10-12 dB per halving of
 * perceived loudness). A quadratic power taper (`x^2`) maps a 0..100% UI
 * slider to smooth, perceptually linear loudness with exact digital silence at
 * 0% and full unity at 100%:
 *
 *   0%   -> 0.0000 (-inf dB, true silence)
 *   10%  -> 0.0100 (-40.0 dB, soft background)
 *   25%  -> 0.0625 (-24.1 dB, ~quarter perceived loudness)
 *   50%  -> 0.2500 (-12.0 dB, ~half perceived loudness)
 *   75%  -> 0.5625 ( -5.0 dB)
 *   100% -> 1.0000 (  0.0 dB)
 *
 * Because `x^p` is multiplicatively composable (`(a * b)^p = a^p * b^p`),
 * applying it once at each bus (master SFX, category share, menu music,
 * cosmetic cues) keeps every slider consistent without double-tapering.
 */

export const VOLUME_CURVE_EXPONENT = 2;

/**
 * Post-limiter trim on the SFX master bus (-4.44 dB).
 * Chromium/Blink's DynamicsCompressorNode (-12 dB threshold, 20:1 ratio) adds
 * ~+6.3 dB of automatic makeup gain; placing the master volume gain after the
 * limiter with this ceiling trim neutralizes the hot makeup boost so 100% is
 * full without distortion/fatigue and slider changes scale loud and quiet
 * sounds equally across the entire 0..100% range.
 */
export const MASTER_OUTPUT_TRIM = 0.6;

/** Comfortable default SOUND EFFECTS slider position (0..1 -> 60%). */
export const DEFAULT_MASTER_VOLUME = 0.6;

/** Comfortable default MUSIC slider position (0..100 -> 60%). */
export const DEFAULT_MUSIC_VOLUME = 60;

/** Clamp an arbitrary numeric input to [0, 1], returning `fallback` if non-finite. */
export function clampUnitVolume(value, fallback = 0) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return n <= 0 ? 0 : n >= 1 ? 1 : n;
}

/**
 * Convert a normalized slider position (0..1) into a perceptually calibrated
 * amplitude gain (0..1). Exact 0 at <= 0, exact 1 at >= 1.
 */
export function sliderToGain(level01) {
  const x = clampUnitVolume(level01, 0);
  if (x === 0) return 0;
  if (x === 1) return 1;
  return x ** VOLUME_CURVE_EXPONENT;
}

/**
 * Convert a percentage slider value (0..100) into a perceptually calibrated
 * amplitude gain (0..1).
 */
export function percentToGain(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return sliderToGain(n / 100);
}

/** Inverse of sliderToGain: amplitude gain (0..1) -> normalized slider position (0..1). */
export function gainToSlider(gain01) {
  const g = clampUnitVolume(gain01, 0);
  if (g === 0) return 0;
  if (g === 1) return 1;
  return g ** (1 / VOLUME_CURVE_EXPONENT);
}

/**
 * Post-limiter SFX master gain for a normalized slider position (0..1).
 * Exact 0 at 0% and MASTER_OUTPUT_TRIM at 100%.
 */
export function masterOutputGain(level01) {
  const gain = sliderToGain(level01);
  return gain === 0 ? 0 : gain * MASTER_OUTPUT_TRIM;
}
