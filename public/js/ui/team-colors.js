/**
 * The colours of the two sides, for every place that shows them: styles (custom properties on the root element),
 * canvases, 3D markers, suits, lamps and canopies. The first colour of a pair is the own side, or WEST where a place
 * is fixed per team; the second is the enemy, or EAST. Which of the two a place shows is its own business.
 *
 * Each place keeps its shipped tone. With another pair, that tone keeps its lightness and saturation relative to the
 * side's main colour and takes the new hue, so a dark suit stays dark and a glow stays a glow.
 * tools/comfort-settings-test.mjs measures the pairs with simulated colour vision deficiencies.
 */
export const TEAM_COLORS_KEY = 'vb-team-colors';
export const TEAM_COLOR_PAIRS = Object.freeze([
  Object.freeze({ id: 'standard', label: 'BLUE / ORANGE', own: '#4cc3ff', enemy: '#ff8a3d' }),
  Object.freeze({ id: 'yellow', label: 'BLUE / YELLOW · PROTANOPIA', suits: 'protanopia', own: '#5c7cff', enemy: '#ffff3d' }),
  Object.freeze({ id: 'amber', label: 'VIOLET / AMBER · DEUTERANOPIA', suits: 'deuteranopia', own: '#ad5cff', enemy: '#ff9900' }),
  Object.freeze({ id: 'red', label: 'CYAN / RED · TRITANOPIA', suits: 'tritanopia', own: '#2ec4ff', enemy: '#ff4036' }),
]);
const STANDARD = TEAM_COLOR_PAIRS[0];
const SIDES = Object.freeze({ own: 'own', enemy: 'enemy', alpha: 'own', bravo: 'enemy' });

/** Root custom properties and their shipped tone; public/style.css and public/styles hold the same values as defaults. */
const STYLE_TONES = Object.freeze({
  '--team-alpha': ['own', '#38bdf8'], '--team-alpha-dim': ['own', '#0c4a6e'],
  '--team-bravo': ['enemy', '#fb923c'], '--team-bravo-dim': ['enemy', '#7c2d12'],
  '--side-own': ['own', '#4cc3ff'], '--side-own-dim': ['own', '#0e3a52'], '--side-own-deep': ['own', '#1f8fc4'],
  '--side-enemy': ['enemy', '#ff8a3d'], '--side-enemy-dim': ['enemy', '#55260a'], '--side-enemy-deep': ['enemy', '#c45a1f'],
});

/* ------------------------------------------------------------------ colour */

const mul = (m, v) => m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

/** Linear sRGB to OKLab (Ottosson 2020). */
export function oklab(linear) {
  const lms = mul([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566],
    [0.0883024619, 0.2817188376, 0.6299787005]], linear).map(Math.cbrt);
  return mul([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099],
    [0.0259040371, 0.7827717662, -0.8086757660]], lms);
}
const fromOklab = lab => mul([[4.0767416621, -3.3077115913, 0.2309699292], [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.7076147010]],
mul([[1, 0.3963377774, 0.2158037573], [1, -0.1055613458, -0.0638541728], [1, -0.0894841775, -1.2914855480]], lab).map(v => v ** 3));

const toLinear = v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGamma = v => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);

/** 0xrrggbb to linear sRGB, 0..1. */
export const linearOf = hex => [hex >> 16 & 255, hex >> 8 & 255, hex & 255].map(v => toLinear(v / 255));

const polar = hex => { const [l, a, b] = oklab(linearOf(hex)); return { l, c: Math.hypot(a, b), h: Math.atan2(b, a) }; };

/** The closest displayable colour with that lightness and hue. */
function hexOf({ l, c, h }) {
  for (let chroma = c; ; chroma -= 0.004) {
    const rgb = fromOklab([l, Math.max(0, chroma) * Math.cos(h), Math.max(0, chroma) * Math.sin(h)]);
    if (chroma <= 0 || rgb.every(v => v > -0.002 && v < 1.002)) {
      return rgb.reduce((hex, v) => hex << 8 | Math.round(255 * toGamma(Math.min(1, Math.max(0, v)))), 0);
    }
  }
}

const parse = color => Number.parseInt(color.slice(1), 16);

function shift(hex, from, to) {
  const tone = polar(hex), a = polar(parse(from)), b = polar(parse(to));
  return hexOf({ l: Math.min(0.97, b.l * tone.l / a.l), c: b.c * Math.min(1.1, tone.c / a.c), h: b.h });
}

/* ------------------------------------------------------------------ the chosen pair */

const pairOf = id => TEAM_COLOR_PAIRS.find(pair => pair.id === id) ?? STANDARD;

function saved() {
  try { return pairOf(globalThis.localStorage?.getItem(TEAM_COLORS_KEY)); } catch { return STANDARD; }
}

let pair = saved();
const tones = new Map(), palettes = [], listeners = new Set();

export const teamColorPair = () => pair;

/**
 * The tone of one side ('own'/'alpha' or 'enemy'/'bravo') for a place that ships with `standard`: '#rrggbb',
 * 0xrrggbb or [r, g, b] 0..1. The answer has the same form, and is `standard` itself with the shipped pair.
 */
export function teamTone(side, standard, chosen = pair) {
  if (chosen === STANDARD) return standard;
  const hex = typeof standard === 'number' ? standard : Array.isArray(standard)
    ? standard.reduce((value, v) => value << 8 | Math.round(255 * v), 0) : parse(standard);
  const key = `${chosen.id}:${SIDES[side]}:${hex}`;
  let tone = tones.get(key);
  if (tone === undefined) tones.set(key, tone = shift(hex, STANDARD[SIDES[side]], chosen[SIDES[side]]));
  if (typeof standard === 'number') return tone;
  return Array.isArray(standard) ? [tone >> 16 & 255, tone >> 8 & 255, tone & 255].map(v => v / 255)
    : `#${tone.toString(16).padStart(6, '0')}`;
}

/** For marks that ship in a tone of their own (a red enemy tag): the pair's main colour once another pair is chosen. */
export const teamMain = (side, standard) => pair === STANDARD ? standard
  : teamTone(side, typeof standard === 'number' ? parse(STANDARD[SIDES[side]]) : STANDARD[SIDES[side]]);

/**
 * A module's palette that follows the setting. `sides` names the entries that belong to a side, { own: 'own' }; a
 * plain side name means all of them. Read entries when drawing instead of keeping a copy.
 */
export function teamPalette(standard, sides) {
  const live = { ...standard };
  const names = typeof sides === 'string' ? Object.fromEntries(Object.keys(standard).map(key => [key, sides])) : sides;
  const refresh = () => { for (const [key, side] of Object.entries(names)) live[key] = teamTone(side, standard[key]); };
  palettes.push(refresh);
  refresh();
  return live;
}

function paintStyles() {
  const style = globalThis.document?.documentElement?.style;
  if (!style?.setProperty) return;
  for (const [name, [side, standard]] of Object.entries(STYLE_TONES)) {
    if (pair === STANDARD) style.removeProperty(name);
    else style.setProperty(name, teamTone(side, standard));
  }
}

export function setTeamColors(id) {
  const next = pairOf(id);
  try { globalThis.localStorage?.setItem(TEAM_COLORS_KEY, next.id); } catch { /* still applies on this page */ }
  if (next === pair) return pair.id;
  pair = next;
  for (const refresh of palettes) refresh();
  paintStyles();
  for (const listener of [...listeners]) listener(pair);
  return pair.id;
}

/** For things that keep a colour once painted: materials, merged geometry, cached canvases. */
export function onTeamColors(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

paintStyles();
