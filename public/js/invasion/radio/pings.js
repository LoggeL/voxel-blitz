/**
 * Markers of the players' orders to the allied squad, from match.conquest.invasion:
 *   orders [[player id, 'hold' | 'all' | 'follow', x, y, z, bots]]   where soldiers were sent
 *   marks  [[unit n, player id]]                                     the machine every gun prefers
 * DOM nodes from a small pool; nothing is touched while there are no orders.
 */
import { viewport } from '../../ui/viewport.js';

const POOL = 6;
/** An order marker right at the player's feet says nothing. */
const NEAR = 5;

export class SquadPings {
  constructor(doc) {
    this.doc = doc?.body && doc?.createElement ? doc : null;
    this.root = null;
    this.nodes = [];
    this.shown = 0;
  }

  /** The markers of this state: { kind: 'order' | 'mark', x, y, z, label }. */
  static model(state, { units = null, selfId = null } = {}) {
    const out = [];
    for (const [, kind, x, y, z, bots] of state?.orders ?? []) {
      if (kind !== 'follow') out.push({ kind: 'order', x, y: y + 1.2, z, label: bots === 1 ? '1 ALLY' : `${bots} ALLIES` });
    }
    for (const [n, by] of state?.marks ?? []) {
      const u = units?.get?.(n);
      if (u) out.push({ kind: 'mark', x: u.x, y: u.y + (u.def?.height ?? 2) + 0.7, z: u.z, label: String(by) === String(selfId) ? 'FOCUS' : '' });
    }
    return out.slice(0, POOL);
  }

  update(ctx, frame) {
    const state = ctx.state;
    if (!this.doc || (!this.shown && !state?.orders && !state?.marks)) return;
    const camera = frame?.camera ?? ctx.camera;
    const rows = camera && ctx.root?.visible !== false ? SquadPings.model(state, { units: ctx.units, selfId: ctx.selfId }) : [];
    if (rows.length && !this.root) {
      this.root = this.doc.createElement('div');
      this.root.className = 'inv-pings';
      this.root.setAttribute('aria-hidden', 'true');
      this.doc.body.appendChild(this.root);
      this.point = new ctx.THREE.Vector3();
    }
    let used = 0;
    for (const row of rows) {
      const eye = camera.position, d = Math.hypot(row.x - eye.x, row.z - eye.z);
      if (row.kind === 'order' && d < NEAR) continue;
      const p = this.point.set(row.x, row.y, row.z).project(camera);
      if (!(p.z < 1) || Math.abs(p.x) > 0.98 || Math.abs(p.y) > 0.96) continue;
      const node = this.nodes[used] ?? this._node();
      used++;
      const text = row.kind === 'order' ? `${row.label} · ${Math.round(d)} M` : row.label;
      if (node.kind !== row.kind) node.el.dataset.kind = node.kind = row.kind;
      if (node.text !== text) node.label.textContent = node.text = text;
      if (node.el.hidden) node.el.hidden = false;
      node.el.style.transform = `translate(${((p.x + 1) / 2 * viewport.innerWidth).toFixed(1)}px, ${((1 - p.y) / 2 * viewport.innerHeight).toFixed(1)}px)`;
    }
    for (let i = used; i < this.nodes.length; i++) if (!this.nodes[i].el.hidden) this.nodes[i].el.hidden = true;
    this.shown = used;
  }

  _node() {
    const el = this.doc.createElement('div');
    el.className = 'inv-ping';
    const icon = this.doc.createElement('i'), label = this.doc.createElement('span');
    el.appendChild(icon);
    el.appendChild(label);
    this.root.appendChild(el);
    const node = { el, label, kind: '', text: null };
    this.nodes.push(node);
    return node;
  }

  dispose() {
    this.root?.remove();
    this.root = null;
    this.nodes.length = this.shown = 0;
  }
}
