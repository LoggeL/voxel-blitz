// Which graphics tier a machine starts on. The browser names the GPU (WEBGL_debug_renderer_info) and
// nothing else about its speed: navigator.deviceMemory stops at 8, so every office laptop looks like a
// gaming PC by memory alone. The name gives a rough speed, the screen the number of pixels, and the
// matches this machine has played correct both (recordMatch, historyCap).

/**
 * Rough speed of a GPU family, 1 = the graphics card the tier budgets below were measured on (Apple M5 Pro,
 * about a GeForce RTX 3060). First match wins, so narrow names stand before wide ones.
 */
const FAMILIES = [
  // No GPU at all: the CPU paints the picture.
  ['software', 0, /swiftshader|basic render|llvmpipe|softpipe|software (?:rasterizer|adapter|renderer)|\bwarp\b/i],
  ['integrated', 0.06, /vmware|svga3d|virtualbox|parallels|virgl|virtio/i],
  // NVIDIA
  ['high', 1.4, /rtx\s*(?:pro\s*)?(?:[45]0[6-9]0|30[789]0|[a-z]?[456]\d00)/i],
  ['high', 0.9, /rtx\s*(?:20[6-9]0|30[6]0|[45]050|a?[23]\d00)|titan (?:x|v|rtx)/i],
  ['high', 0.8, /gtx\s*10[78]0/i],
  ['mid', 0.5, /gtx\s*(?:1660|1650|1060|9[78]0)|rtx\s*(?:[23]050|a\d{3,4})/i],
  ['entry', 0.22, /gtx\s*(?:1050|1630|9[56]0|7[678]0|titan)|\bmx\s*(?:450|5\d0)|quadro (?:p[12]\d00|t\d)|\bt[1-9]00\b/i],
  ['integrated', 0.09, /geforce|nvidia|quadro|nouveau|\bnv[0-9a-f]{2,3}\b/i],
  // AMD
  ['high', 1.3, /radeon.*rx\s*(?:6[789]|7[6-9]|9[0-9])\d0/i],
  ['high', 0.85, /radeon.*(?:rx\s*(?:5[67]00|6[56]\d0|vega\s*(?:56|64))|vii\b)|radeon pro w[67]/i],
  ['mid', 0.45, /radeon.*(?:rx\s*(?:4[78]0|5[789]0|5[35]00|6[34]00)|r9\s*(?:[23]9|fury|nano))/i],
  ['entry', 0.3, /radeon.*\b[678]\d0m\b/i],
  ['entry', 0.2, /radeon.*(?:rx\s*(?:4[56]0|5[3-6]0)|r9|r7\s*[23][67]0)/i],
  ['integrated', 0.1, /radeon|\bamd\b|\bati\b/i],
  // Intel
  ['mid', 0.6, /\barc\b.*\b[ab][357][5-9]0(?!m)/i],
  ['entry', 0.28, /\barc\b/i],
  ['entry', 0.16, /iris.*xe|intel.*xe graphics/i],
  ['integrated', 0.09, /iris|uhd graphics (?:7[357]0)/i],
  ['integrated', 0.05, /intel/i],
  // Apple: Safari only says "Apple GPU", which may be a phone or a workstation.
  ['high', 1, /apple m\d+ (?:pro|max|ultra)|apple m[4-9]\b|apple m1\d/i],
  ['mid', 0.5, /apple m[123]\b/i],
  ['mid', 0.4, /apple gpu/i],
  ['entry', 0.2, /apple|adreno.*(?:[78]\d\d|x1)/i],
  // Phones, tablets, single-board computers
  ['integrated', 0.06, /adreno|mali|powervr|videocore|tegra|immortalis|xclipse/i],
];

/** Cost of a frame in a full fight at 1920x1080 on the reference card, in ms (docs/graphics.md, GPU budget). */
const TIER_MS = Object.freeze({ high: 7.5, medium: 3.9, low: 2.1 });
/** GPU time AUTO plans for: a 60 Hz frame with some room for busier moments. */
const BUDGET_MS = 14;
const REFERENCE_PIXELS = 1920 * 1080;
/** Pixel ratio cap per tier (graphics-quality.js renderScale; repeated here to keep this module free of imports). */
const TIER_RATIO = Object.freeze({ high: 1.35, medium: 1, low: 1 });
const ORDER = Object.freeze(['minimum', 'low', 'medium', 'high', 'ultra']);

/** Classify an UNMASKED_RENDERER_WEBGL string: { kind, power, software, name }. kind 'unknown' has power null. */
export function classifyGpu(renderer = '') {
  const text = String(renderer || '');
  // Firefox rounds names: every newer GeForce reads "GeForce GTX 980, or similar", every newer Radeon "R9 200 Series".
  const bucket = /or similar/i.test(text);
  const name = gpuName(text);
  if (bucket && /gtx 980|r9 200/i.test(text)) return { kind: 'mid', power: 0.45, software: false, name };
  for (const [kind, power, pattern] of FAMILIES) {
    if (pattern.test(text)) return { kind, power, software: kind === 'software', name };
  }
  return { kind: 'unknown', power: null, software: false, name };
}

/** The card's own name out of ANGLE's wrapping: "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x5917) Direct3D11 ..., D3D11)". */
export function gpuName(renderer = '') {
  let text = String(renderer || '');
  const angle = /^ANGLE \((.*)\)$/s.exec(text);
  if (angle) text = angle[1].split(', ').slice(1, 2)[0] || angle[1];
  return text.replace(/^ANGLE Metal Renderer: /, '').replace(/\((?:R|TM)\)/gi, '').replace(/\s*\(0x[0-9a-f]+\).*$/i, '')
    .replace(/\s+(?:Direct3D|OpenGL|vs_).*$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Shown wherever the browser draws 3D on the processor; nothing in the game can make up for that. */
export const SOFTWARE_RENDERING_WARNING = 'Your browser draws this game without the graphics card. '
  + 'Switch on hardware acceleration in the browser settings, restart the browser and update the graphics driver.';

const lower = (a, b) => (ORDER.indexOf(a) <= ORDER.indexOf(b) ? a : b);

/**
 * The tier AUTO picks: the best one whose estimated fight frame fits the budget on this GPU and screen, capped by
 * few CPU cores (higher tiers also cost script time), little memory, touch, and by how past matches went (`cap`).
 * `width` x `height` are CSS pixels, `pixelRatio` the device's.
 */
export function autoTierFor({ touch = false, deviceMemory, cores, renderer = '', width = 1920, height = 1080, pixelRatio = 1, cap = null } = {}) {
  const gpu = classifyGpu(renderer);
  if (gpu.software) return 'minimum';
  let tier;
  if (gpu.power == null) tier = 'medium';
  else {
    tier = 'minimum';
    for (const candidate of ['high', 'medium', 'low']) {
      const ratio = Math.min(pixelRatio || 1, TIER_RATIO[candidate]);
      const pixels = Math.max(1, width * height * ratio * ratio) / REFERENCE_PIXELS;
      // Geometry, shadows and the half-size passes do not grow with the screen: about a third of the frame.
      if (TIER_MS[candidate] * (0.33 + 0.67 * pixels) / gpu.power <= BUDGET_MS) { tier = candidate; break; }
    }
  }
  if (Number.isFinite(cores)) tier = lower(tier, cores <= 2 ? 'low' : cores <= 4 ? 'medium' : 'high');
  if (touch || (Number.isFinite(deviceMemory) && deviceMemory <= 4)) tier = lower(tier, 'low');
  return cap ? lower(tier, cap) : tier;
}

// ------------------------------------------------------------ what past matches showed

export const GRAPHICS_HISTORY_KEY = 'vb-graphics-history';
/** A verdict is forgotten after this long: the game, the browser and the driver change. */
const HISTORY_DAYS = 45;
/** Shorter matches say nothing. */
const MIN_SECONDS = 60;
const DAY = 86_400_000;

function readHistory() {
  try { return JSON.parse(localStorage.getItem(GRAPHICS_HISTORY_KEY)) || {}; } catch { return {}; }
}
const historyKey = renderer => gpuName(renderer) || 'unknown';

/** The highest tier AUTO may still pick on this GPU after its last matches, or null. */
export function historyCap(renderer, now = Date.now()) {
  const row = readHistory()[historyKey(renderer)];
  if (!row || !ORDER.includes(row.cap) || !(now - row.at < HISTORY_DAYS * DAY)) return null;
  return row.cap;
}

/**
 * After a match on `tier`: `slowShare` of its `seconds` missed the frame budget although the game had already cut
 * back. Mostly slow: AUTO starts one tier lower next time. Clearly fine on the capped tier: the cap goes up one
 * after `need` such matches, twice as many each time that tier fails again. Returns the stored row or null.
 */
export function recordMatch({ renderer, tier, seconds, slowShare, strainedShare = slowShare }, now = Date.now()) {
  if (!(seconds >= MIN_SECONDS) || !ORDER.includes(tier) || !Number.isFinite(slowShare)) return null;
  const all = readHistory(), key = historyKey(renderer), old = all[key];
  let row = old && now - old.at < HISTORY_DAYS * DAY && ORDER.includes(old.cap) ? { ...old } : null;
  const at = ORDER.indexOf(tier);
  if (slowShare > 0.5) {
    if (at === 0) return row;
    row = { cap: ORDER[at - 1], good: 0, need: Math.min(16, (row?.need ?? 1) * 2), at: now };
  } else if (row && at >= ORDER.indexOf(row.cap) && strainedShare < 0.1) {
    // The player may have chosen a tier above the cap himself: running well there settles it at once.
    row.good++; row.at = now;
    if (at > ORDER.indexOf(row.cap)) { row.cap = tier; row.good = 0; }
    else if (row.good >= row.need) { row.cap = ORDER[Math.min(at + 1, ORDER.length - 1)]; row.good = 0; }
  } else return row;
  all[key] = row;
  try { localStorage.setItem(GRAPHICS_HISTORY_KEY, JSON.stringify(all)); } catch {}
  return row;
}
