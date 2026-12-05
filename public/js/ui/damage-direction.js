// Damage direction: one curved blade per source on a ring around the crosshair
// (style.css #damage-direction). A source is a world point fixed at the moment of
// the hit; every frame only the viewer's own position and view turn the blades,
// so a blade never tracks an enemy who has moved since.

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Blades on screen at once; a further source replaces the weakest one. */
export const MAX_DAMAGE_SOURCES = 6;
/** One hit of this much damage paints the heaviest blade. */
const FULL_DAMAGE = 55;
/** Full brightness, longer for heavy hits, then a linear fade (seconds). */
const HOLD_S = 0.9;
const HOLD_HEAVY_S = 0.6;
const FADE_S = 0.8;
const POP_S = 0.14;
const POP_SCALE = 0.16;
/** Hits of one shooter within this many metres of his blade refresh it. */
const MERGE_M = 6;
/** A source this close (metres, flat) is underfoot and has no direction. */
const MIN_RANGE_M = 0.9;
/** Blade shapes by weight, in units of a ring radius of 100: half span (deg), thickness, tip length. */
const SHAPES = Object.freeze([
  Object.freeze({ half: 20, thick: 7, tip: 10 }),
  Object.freeze({ half: 24, thick: 10, tip: 12.5 }),
  Object.freeze({ half: 28, thick: 13.5, tip: 15 }),
]);
/** Radial shading across the blade's width: [radius in ring units, stop class]. */
const SHADING = Object.freeze([[93, 'deep'], [101, 'body'], [110, 'deep']]);
const SHADING_REACH = 120;
let gradientSerial = 0;

/**
 * Screen-space bearing (degrees, 0 = ahead, 90 = right) from the viewer at `from`
 * looking along `yaw` toward `to`; null when either point is incomplete.
 */
export function bearingDeg(from, yaw, to) {
  if (!from || !to || ![from.x, from.z, to.x, to.z, yaw].every(Number.isFinite)) return null;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  if (Math.hypot(dx, dz) < 1e-6) return null;
  const forward = dx * -Math.sin(yaw) + dz * -Math.cos(yaw);
  const right = dx * Math.cos(yaw) + dz * -Math.sin(yaw);
  return Math.atan2(right, forward) * 180 / Math.PI;
}

const clamp01 = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));

/** A point of the ring: angle in degrees clockwise from 12 o'clock. */
function polar(angle, radius) {
  const a = angle * Math.PI / 180;
  return `${(Math.sin(a) * radius).toFixed(2)} ${(-Math.cos(a) * radius).toFixed(2)}`;
}

/** The blade at 12 o'clock: a crescent that tapers to both ends, with its tip pointing outward. */
function bladePaths({ half, thick, tip }) {
  const steps = 14;
  const width = (angle) => thick * (0.16 + 0.84 * Math.cos(angle / half * Math.PI / 2));
  const notch = half * 0.24;
  const outer = [];
  const inner = [];
  const core = [];
  for (let i = 0; i <= steps; i++) {
    const angle = -half + i / steps * half * 2;
    if (Math.abs(angle) > notch) outer.push([angle, 100 + width(angle) / 2]);
    inner.push([angle, 100 - width(angle) / 2]);
    if (Math.abs(angle) <= half * 0.66) core.push([angle, 100 + width(angle) * 0.12]);
  }
  outer.push([-notch, 100 + width(notch) / 2], [0, 100 + width(0) / 2 + tip], [notch, 100 + width(notch) / 2]);
  outer.sort((a, b) => a[0] - b[0]);
  const line = (points) => points.map(([angle, radius]) => polar(angle, radius)).join(' L ');
  return {
    body: `M ${line(outer)} L ${line(inner.reverse())} Z`,
    core: `M ${line(core)}`,
  };
}

/** The blade's own radial gradient, centred on the ring; style.css colours the stops by kind. */
function buildShading(documentRef, svg) {
  const gradient = documentRef.createElementNS(SVG_NS, 'radialGradient');
  const id = `vb-dmgdir-shade-${++gradientSerial}`;
  for (const [name, value] of [['id', id], ['gradientUnits', 'userSpaceOnUse'], ['cx', '0'], ['cy', '0'], ['r', String(SHADING_REACH)]]) {
    gradient.setAttribute(name, value);
  }
  for (const [radius, tone] of SHADING) {
    const stop = documentRef.createElementNS(SVG_NS, 'stop');
    stop.setAttribute('offset', (radius / SHADING_REACH).toFixed(3));
    stop.setAttribute('class', `vb-dmgdir-${tone}`);
    gradient.appendChild(stop);
  }
  svg.appendChild(gradient);
  return `url(#${id})`;
}

/** Pooled node: glow, dark outline, shaded fill and hot core for each of the three weights. */
function buildBlade(documentRef, layer) {
  const node = documentRef.createElement('div');
  node.className = 'vb-dmgdir';
  node.hidden = true;
  const svg = documentRef.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '-120 -120 240 240');
  svg.setAttribute('focusable', 'false');
  const shading = buildShading(documentRef, svg);
  SHAPES.forEach((shape, index) => {
    const paths = bladePaths(shape);
    const group = documentRef.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', `vb-dmgdir-shape vb-dmgdir-w${index + 1}`);
    for (const [part, d] of [['glow', paths.body], ['edge', paths.body], ['fill', paths.body], ['core', paths.core]]) {
      const path = documentRef.createElementNS(SVG_NS, 'path');
      path.setAttribute('class', `vb-dmgdir-${part}`);
      path.setAttribute('d', d);
      if (part === 'fill') path.setAttribute('fill', shading);
      group.appendChild(path);
    }
    svg.appendChild(group);
  });
  node.appendChild(svg);
  layer.appendChild(node);
  return node;
}

export class DamageDirectionIndicator {
  constructor({ getLayer, now, requestFrame, cancelFrame, reducedMotion = () => false }) {
    this._getLayer = getLayer;
    this._now = now;
    this._requestFrame = requestFrame;
    this._cancelFrame = cancelFrame;
    this._reducedMotion = reducedMotion;
    this._nodes = [];
    this._sources = [];
    this._getPose = null;
    this._raf = 0;
    this._still = false;
    this._onFrame = () => {
      this._raf = 0;
      this._paint();
    };
  }

  /** Live blades as plain rows (tests and debugging). */
  get sources() {
    return this._sources.map(({ key, x, z, weight, armor, angle }) => ({ key, x, z, weight, armor, angle }));
  }

  /**
   * One hit from the world point (x, z). `getPose` returns the viewer's current
   * { x, z, yaw }. `armor` marks a hit that armour absorbed completely.
   */
  add({ x, z, key = '', damage = 0, armor = false, headshot = false }, getPose) {
    const layer = this._getLayer();
    const pose = getPose?.();
    if (!layer || !pose || ![x, z].every(Number.isFinite)) return false;
    if (Math.hypot(x - pose.x, z - pose.z) < MIN_RANGE_M) return false;
    const angle = bearingDeg(pose, pose.yaw, { x, z });
    if (angle == null) return false;
    this._getPose = getPose;
    this._still = !!this._reducedMotion();
    const now = this._now();
    const severity = clamp01(damage / FULL_DAMAGE + (headshot ? 0.2 : 0));
    let source = this._sources.find((entry) => entry.key === key && Math.hypot(entry.x - x, entry.z - z) <= MERGE_M);
    // A burst keeps its heaviest weight; a wound is never repainted as an armour hit.
    const carried = source ? source.severity * this._strength(source, now) : 0;
    if (!source) {
      if (this._sources.length >= MAX_DAMAGE_SOURCES) {
        const weakest = this._sources.reduce((low, entry) => (
          this._strength(entry, now) * (1 + entry.severity) < this._strength(low, now) * (1 + low.severity) ? entry : low));
        this._drop(weakest);
      }
      source = { key, angle, armor, node: this._claim(layer) };
      this._sources.push(source);
    }
    source.x = x;
    source.z = z;
    source.armor = source.armor && armor;
    source.severity = Math.max(severity, carried);
    source.weight = source.severity < 0.3 ? 1 : source.severity < 0.65 ? 2 : 3;
    source.hit = now;
    source.hold = HOLD_S + HOLD_HEAVY_S * source.severity;
    source.node.dataset.weight = String(source.weight);
    source.node.dataset.kind = source.armor ? 'armor' : 'wound';
    source.node.hidden = false;
    this._paint();
    return true;
  }

  clear() {
    if (this._raf) this._cancelFrame(this._raf);
    this._raf = 0;
    for (const source of [...this._sources]) this._drop(source);
    this._getPose = null;
  }

  dispose() {
    this.clear();
    for (const node of this._nodes) node.remove();
    this._nodes = [];
  }

  _claim(layer) {
    // A rebuilt HUD brings a new layer; nodes of the old one are gone with it.
    this._nodes = this._nodes.filter((node) => node.parentNode === layer);
    const used = new Set(this._sources.map((entry) => entry.node));
    const free = this._nodes.find((node) => !used.has(node));
    if (free) return free;
    const node = buildBlade(layer.ownerDocument || globalThis.document, layer);
    this._nodes.push(node);
    return node;
  }

  _drop(source) {
    const index = this._sources.indexOf(source);
    if (index >= 0) this._sources.splice(index, 1);
    source.node.hidden = true;
  }

  _strength(source, now) {
    const age = (now - source.hit) / 1000;
    return clamp01(1 - (age - source.hold) / FADE_S);
  }

  _paint() {
    const now = this._now();
    const pose = this._getPose?.();
    for (const source of [...this._sources]) {
      const strength = this._strength(source, now);
      if (strength <= 0) {
        this._drop(source);
        continue;
      }
      // Standing on the source keeps the last heading instead of spinning.
      if (pose && Math.hypot(source.x - pose.x, source.z - pose.z) >= MIN_RANGE_M) {
        source.angle = bearingDeg(pose, pose.yaw, source) ?? source.angle;
      }
      const pop = this._still ? 0 : clamp01(1 - (now - source.hit) / 1000 / POP_S);
      source.node.style.opacity = strength.toFixed(3);
      source.node.style.transform = `rotate(${source.angle.toFixed(1)}deg) scale(${(1 + POP_SCALE * pop).toFixed(3)})`;
    }
    if (this._sources.length && !this._raf) this._raf = this._requestFrame(this._onFrame);
  }
}
