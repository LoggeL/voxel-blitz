// The few places on the REFECTORY one has to find: small labels in the world, only while they are of use.
import * as THREE from '../../../vendor/three.module.js';

const CSS = {
  root: 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:calc(var(--z-menu, 100) - 10);',
  item: 'position:absolute;left:0;top:0;will-change:transform;white-space:nowrap;padding:3px 9px 4px;border-left:3px solid #ff9a1e;border-radius:2px;background:rgba(10,16,25,.72);'
    + 'color:#eef3f6;font:700 12px/1.2 "Rajdhani","Barlow Condensed",system-ui,sans-serif;letter-spacing:1.4px;text-shadow:0 1px 2px #000;',
  note: 'color:#ffb75a;margin-left:7px;font-variant-numeric:tabular-nums;',
  bar: 'display:block;height:4px;margin-top:3px;background:#2a1408cc;border-radius:2px;overflow:hidden;',
  fill: 'display:block;height:100%;background:#ff9a1e;',
};

export function createMarkers(doc = globalThis.document) {
  if (!doc?.body) return { update() {}, dispose() {} };
  const items = new Map(), view = new THREE.Vector3();
  let root = null;
  const make = (tag, css, parent) => { const node = doc.createElement(tag); node.style.cssText = css; parent.appendChild(node); return node; };
  function item(key) {
    let it = items.get(key);
    if (it) return it;
    if (!root) { root = make('div', CSS.root, doc.body); root.setAttribute('aria-hidden', 'true'); }
    const node = make('div', CSS.item, root), label = make('span', '', node), note = make('span', CSS.note, node), bar = make('span', CSS.bar, node), fill = make('i', CSS.fill, bar);
    items.set(key, it = { node, label, note, bar, fill, seen: false });
    return it;
  }
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
  return {
    /** entries: [{ key, label, note, x, y, z, hp: 0..1 | null }] */
    update(entries, camera, width, height) {
      if (!entries.length && !items.size) return;
      for (const it of items.values()) it.seen = false;
      if (camera) for (const e of entries) {
        view.set(e.x, e.y, e.z).applyMatrix4(camera.matrixWorldInverse);
        const behind = view.z > -0.3;
        view.applyMatrix4(camera.projectionMatrix);
        // Off screen it waits at the edge; what lies behind waits at the foot of the screen.
        const sx = Math.max(-0.8, Math.min(0.8, behind ? -Math.sign(view.x || 1) * 0.8 : view.x)), sy = behind ? -0.35 : Math.max(-0.4, Math.min(0.62, view.y));
        const it = item(e.key);
        it.seen = true;
        text(it.label, e.label); text(it.note, e.note);
        it.bar.style.display = e.hp == null ? 'none' : 'block';
        if (e.hp != null) it.fill.style.width = `${Math.round(e.hp * 100)}%`;
        it.node.style.transform = `translate3d(${Math.round((sx + 1) / 2 * width)}px,${Math.round((1 - sy) / 2 * height)}px,0) translate(-50%,-50%)`;
      }
      for (const [key, it] of items) if (!it.seen) { it.node.remove(); items.delete(key); }
    },
    dispose() { items.clear(); root?.remove(); root = null; },
  };
}
