/**
 * World-layer markers in screen space: flag markers (letter, distance,
 * progress arc, edge clamp with a direction arrow, contested pulse) and unit
 * markers (squad names, team dots, downed-teammate crosses, spotted-enemy
 * diamonds, spotted-vehicle tags above their hulls, map event hexagons and their points). Positions come from
 * flagMarkerModels / unitMarkerModels / mapEventMarkerModels.
 */
import { el } from '../hud-support.js';
import { svgIcon } from './icons.js';
import { REQUEST_ICONS } from './comms-state.js';
import { UNIT_EDGE_PX } from '../conquest-hud-state.js';
import { viewport } from '../viewport.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ARC_R = 15;
const ARC_C = 2 * Math.PI * ARC_R;
/** On-screen flag markers within this many px of the crosshair dim. */
const NEAR_CROSSHAIR_PX = 64;
const UNIT_SHIFT = Object.freeze({ start: '0%', center: '-50%', end: '-100%' });

const setData = (node, key, value) => { if (node.dataset[key] !== value) node.dataset[key] = value; };

function flagNode(parent) {
  const doc = globalThis.document;
  const node = el('div', 'cq-flag-marker', parent);
  const graphic = doc.createElementNS(SVG_NS, 'svg');
  graphic.setAttribute('viewBox', '0 0 40 40');
  graphic.setAttribute('class', 'cq-flag-marker-svg');
  graphic.setAttribute('aria-hidden', 'true');
  const diamond = doc.createElementNS(SVG_NS, 'rect');
  for (const [k, v] of Object.entries({ x: 9, y: 9, width: 22, height: 22, rx: 2, transform: 'rotate(45 20 20)', class: 'cq-flag-marker-diamond' })) diamond.setAttribute(k, String(v));
  const arc = doc.createElementNS(SVG_NS, 'circle');
  for (const [k, v] of Object.entries({ cx: 20, cy: 20, r: ARC_R + 3, class: 'cq-flag-marker-arc', transform: 'rotate(-90 20 20)' })) arc.setAttribute(k, String(v));
  graphic.appendChild(arc);
  graphic.appendChild(diamond);
  node.appendChild(graphic);
  node.arc = arc;
  node.letter = el('span', 'cq-flag-marker-letter', node);
  node.distance = el('span', 'cq-flag-marker-distance', node);
  node.arrow = el('i', 'cq-flag-marker-arrow', node);
  // The own squad's order on this flag: an ATTACK / DEFEND tag above the diamond.
  node.order = el('span', 'cq-flag-marker-order', node);
  node.appendChild(svgIcon(doc, 'padlock', 'cq-flag-marker-lock'));
  return node;
}

export class WorldMarkers {
  constructor(parent) {
    this.root = el('div', 'cq-world', parent);
    this.root.setAttribute('aria-hidden', 'true');
    this.flags = new Map();
    this.units = [];
  }

  update(flagModels, unitModels) {
    const seen = new Set();
    const viewWidth = viewport.innerWidth, viewHeight = viewport.innerHeight;
    for (const m of flagModels) {
      seen.add(m.id);
      let n = this.flags.get(m.id);
      if (!n) { n = flagNode(this.root); this.flags.set(m.id, n); n.letter.textContent = m.letter ?? m.id; }
      if (n.hidden !== m.inside) n.hidden = m.inside;
      const at = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
      if (n.at !== at) { n.at = at; n.style.transform = at; }
      setData(n, 'owner', m.owner);
      setData(n, 'lean', m.lean);
      setData(n, 'contested', String(m.contested));
      setData(n, 'edge', String(m.edge));
      // Breakthrough: captured | active | locked (a locked flag dims and shows a padlock).
      if (n.dataset.role !== (m.role || '')) n.dataset.role = m.role || '';
      // A world-anchored flag behind the crosshair dims so the reticle and its readouts stay legible.
      const near = !m.edge && viewWidth > 0 && Math.abs(m.x - viewWidth / 2) < NEAR_CROSSHAIR_PX && Math.abs(m.y - viewHeight / 2) < NEAR_CROSSHAIR_PX;
      if (n.dataset.near !== String(near)) n.dataset.near = String(near);
      setData(n, 'moving', m.moving || '');
      // Non-objective distant flags step back; aiming at one or ordering it brings it forward.
      const quiet = String(!!m.quiet && !m.order && !near);
      if (n.dataset.quiet !== quiet) n.dataset.quiet = quiet;
      const order = m.order || '';
      if (n.dataset.order !== order) { n.dataset.order = order; n.order.textContent = order.toUpperCase(); }
      const dist = `${m.distance} m`;
      if (n.distance.textContent !== dist) n.distance.textContent = dist;
      const r = (ARC_R + 3) * 2 * Math.PI;
      const dash = `${(r * m.fill).toFixed(2)} ${r.toFixed(2)}`;
      if (n.dash !== dash) { n.dash = dash; n.arc.setAttribute('stroke-dasharray', dash); }
      const turn = m.edge ? `rotate(${(m.angle * 180 / Math.PI).toFixed(1)}deg)` : '';
      if (n.turn !== turn) { n.turn = turn; n.arrow.style.transform = turn; }
    }
    for (const [id, n] of this.flags) if (!seen.has(id)) { n.remove(); this.flags.delete(id); }
    let i = 0;
    for (const m of unitModels) {
      let n = this.units[i];
      if (!n) {
        n = el('div', 'cq-unit-marker', this.root);
        n.glyph = el('i', 'cq-unit-glyph', n);
        n.label = el('span', 'cq-unit-label', n);
        this.units.push(n);
      }
      i++;
      if (n.hidden) n.hidden = false;
      // Pooled nodes are reused across kinds and hull types: rebuild the glyph when either changes.
      const mapEvent = m.kind === 'event' || m.kind === 'event-point';
      const glyphKey = m.kind === 'spotted-vehicle' ? `${m.kind}:${m.vehicleType || ''}` : m.kind === 'request' ? `request:${m.comm}`
        : mapEvent || m.kind === 'crate' ? `${m.kind}:${m.glyph || 'event'}` : m.kind;
      if (n.glyphKey !== glyphKey) {
        n.glyphKey = glyphKey;
        n.dataset.kind = m.kind;
        n.glyph.textContent = '';
        const icon = m.kind === 'down' || m.kind === 'wounded' ? svgIcon(globalThis.document, 'revive', 'cq-unit-icon')
          : m.kind === 'spotted-vehicle' ? svgIcon(globalThis.document, m.vehicleType || 'tank', 'cq-unit-icon')
            : m.kind === 'request' ? svgIcon(globalThis.document, REQUEST_ICONS[m.comm] || 'revive', 'cq-unit-icon')
              // Map events (map-events.js): the event's glyph in its hexagon, a point's in a disc.
              : mapEvent ? svgIcon(globalThis.document, m.glyph || 'event', 'cq-unit-icon')
                // Own supply crates (conquest-hud-state.js crateMarkerModels): the ammo box or the cross.
                : m.kind === 'crate' ? svgIcon(globalThis.document, m.glyph || 'ammo', 'cq-unit-icon') : null;
        n.dataset.comm = m.comm || m.crate || '';
        if (icon) n.glyph.appendChild(icon);
      }
      // The glyph sits on the projected point; near a screen side the label hangs inward so it is never cut off.
      const align = viewWidth > 0 && m.x > viewWidth - UNIT_EDGE_PX ? 'end' : viewWidth > 0 && m.x < UNIT_EDGE_PX ? 'start' : 'center';
      if (n.dataset.align !== align) n.dataset.align = align;
      const at = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px) translateX(${UNIT_SHIFT[align]})`;
      if (n.at !== at) { n.at = at; n.style.transform = at; }
      if (n.dataset.tone !== (m.tone || '')) n.dataset.tone = m.tone || '';
      if (n.dataset.quiet !== String(!!m.quiet)) n.dataset.quiet = String(!!m.quiet);
      if (n.dataset.near !== String(!!m.near)) n.dataset.near = String(!!m.near);
      // A vehicle badge still counts the hulls merged into it (declutterVehicleMarkers).
      const text = m.kind === 'spotted-vehicle' ? [m.quiet ? '' : `${m.name} ${m.distance} m`, m.more ? `+${m.more}` : ''].filter(Boolean).join(' ')
        : m.quiet ? '' : m.kind === 'down' ? `${m.name ? `${m.name} · ` : ''}${m.distance} m` : m.kind === 'squad' ? m.name
          : m.kind === 'request' || mapEvent ? `${m.name} ${m.distance} m` : m.kind === 'crate' ? `${m.distance} m` : '';
      if (n.label.textContent !== text) n.label.textContent = text;
    }
    for (; i < this.units.length; i++) if (!this.units[i].hidden) this.units[i].hidden = true;
  }

  clear() { this.update([], []); }
}
