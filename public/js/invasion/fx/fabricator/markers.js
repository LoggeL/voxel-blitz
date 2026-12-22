/** Screen-space objective markers of the fabricators: diamond, health, shield state, distance; clamped to the edge off screen. */
import * as THREE from '../../../vendor/three.module.js';
import { SHIELD_STATE } from '../../../../../shared/invasion/fabricator.js';

const SIDE_LABEL = { north: 'NORTH', center: 'EAST', south: 'SOUTH' };

export function createMarkers(doc) {
  const root = doc.createElement('div');
  root.className = 'inv-outpost-markers';
  root.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:calc(var(--z-menu, 100) - 10);';
  root.setAttribute('aria-hidden', 'true');
  doc.body.appendChild(root);
  const items = new Map();
  const view = new THREE.Vector3();
  const make = (tag, css, parent, text) => {
    const node = doc.createElement(tag);
    node.style.cssText = css;
    if (text !== undefined) node.textContent = text;
    parent.appendChild(node);
    return node;
  };
  const phone = () => !!doc.documentElement?.classList?.contains('vb-touch-mode');
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  function item(key) {
    let it = items.get(key);
    if (it) return it;
    const node = make('div', 'position:absolute;left:0;top:0;width:0;height:0;will-change:transform;', root);
    node.className = 'inv-outpost-marker';
    const icon = make('i', 'position:absolute;left:-10px;top:-10px;width:16px;height:16px;transform:rotate(45deg);'
      + 'border:2px solid #ffb020;border-radius:3px;background:rgba(10,16,25,.78);box-shadow:0 0 12px #ff7a2ecc;', node);
    make('b', 'position:absolute;left:4px;top:4px;width:8px;height:8px;border-radius:2px;background:#ff7a2e;', icon);
    const box = make('div', 'position:absolute;left:-80px;top:15px;width:160px;text-align:center;color:#eef3f6;'
      + 'font:700 11px/1.25 "Rajdhani","Barlow Condensed",system-ui,sans-serif;letter-spacing:1.6px;text-shadow:0 1px 2px #000,0 0 5px #000c;', node);
    box.className = 'inv-outpost-text';
    const label = make('span', 'display:block;', box);
    const bar = make('span', 'display:block;position:relative;height:5px;margin:3px 38px 2px;background:#2a1408cc;'
      + 'border:1px solid #ff7a2e88;border-radius:2px;overflow:hidden;', box);
    const fill = make('i', 'position:absolute;left:0;top:0;bottom:0;background:#ff9a1e;', bar);
    const shield = make('span', 'display:block;color:#8fd0ff;letter-spacing:1px;', box);
    const dist = make('span', 'display:block;color:#9fb0bd;font-variant-numeric:tabular-nums;', box);
    it = { node, icon, label, bar, fill, shield, dist, seen: false };
    items.set(key, it);
    return it;
  }

  return {
    items,
    root,
    /** entries: [{ key, x, y, z, hp, side, dim, down, fade, shield, wreck }]; shield = the text of its shield line */
    update(entries, camera, width, height) {
      for (const it of items.values()) it.seen = false;
      const small = phone();
      for (const e of entries) {
        const it = item(e.key);
        it.seen = true;
        view.set(e.x, e.y, e.z);
        const metres = view.distanceTo(camera.position);
        view.applyMatrix4(camera.matrixWorldInverse);
        const behind = view.z > -0.1;
        let sx, sy;
        if (behind) {
          const len = Math.hypot(view.x, view.y);
          sx = len > 1e-3 ? view.x / len * 9 : 0;
          sy = len > 1e-3 ? view.y / len * 9 : -9;
        } else {
          view.applyMatrix4(camera.projectionMatrix);
          sx = view.x; sy = view.y;
        }
        const off = behind || Math.abs(sx) > 0.92 || sy > 0.72 || sy < -0.74;
        if (off) {
          const k = Math.min(0.92 / Math.max(1e-6, Math.abs(sx)), (sy > 0 ? 0.72 : 0.74) / Math.max(1e-6, Math.abs(sy)), behind ? Infinity : 1);
          sx *= k; sy *= k;
        }
        const px = Math.round((sx + 1) / 2 * width), py = Math.round((1 - sy) / 2 * height);
        it.node.style.transform = `translate3d(${px}px,${py}px,0)`;
        if (it.node.dataset.off !== String(off)) it.node.dataset.off = String(off);
        it.node.style.opacity = String(((e.dim ? 0.55 : 1) * (e.fade ?? 1)).toFixed(2));
        if (e.down) {
          text(it.label, 'FABRICATOR DESTROYED');
          text(it.dist, '');
          text(it.shield, '');
          it.bar.style.display = 'none';
        } else if (e.wreck) {
          text(it.label, `WRECK · ${SIDE_LABEL[e.side] ?? ''}`);
          text(it.shield, '');
          text(it.dist, `${Math.round(metres)} m`);
          it.bar.style.display = 'none';
          it.icon.style.borderColor = '#9a8f86';
          it.icon.style.boxShadow = 'none';
          it.icon.firstChild.style.background = '#4a403a';
        } else {
          text(it.label, !SIDE_LABEL[e.side] ? 'FABRICATOR' : small ? SIDE_LABEL[e.side] : `FABRICATOR · ${SIDE_LABEL[e.side]}`);
          text(it.dist, `${Math.round(metres)} m`);
          text(it.shield, e.shield ?? '');
          it.bar.style.display = 'block';
          it.fill.style.width = `${Math.round(e.hp * 100)}%`;
          it.fill.style.background = e.hp < 0.34 ? '#ff4b3a' : '#ff9a1e';
        }
      }
      for (const [key, it] of items) {
        if (it.seen) continue;
        it.node.remove();
        items.delete(key);
      }
    },
    dispose() {
      items.clear();
      root.remove();
    },
  };
}

/** What the marker says about the shield `d` (dome.js): the server's state, its pylons, and when it is back. */
export function shieldText(d, now) {
  if (!d || !d.built) return '';
  if (d.state === SHIELD_STATE.UP) return `SHIELD · ${d.feeding} PYLON${d.feeding === 1 ? '' : 'S'}`;
  if (d.state === SHIELD_STATE.BROKEN) {
    const left = Number.isFinite(now) && d.backAt > now ? Math.ceil((d.backAt - now) / 1000) : 0;
    return left ? `SHIELD DOWN ${left} S` : 'SHIELD DOWN';
  }
  return 'NO SHIELD';
}
