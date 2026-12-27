/**
 * Screen-space markers of the fabricators: a diamond in the view, and under the one that is looked at its distance, its
 * health and its shield while that holds. Off screen there is none: the minimap has them all.
 */
import * as THREE from '../../../vendor/three.module.js';
import { SHIELD_STATE } from '../../../../../shared/invasion/fabricator.js';

/** Half the width and height of the middle of the view (of 1) in which a marker says what it is. */
const LOOK = [0.1, 0.17];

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
  const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

  function item(key) {
    let it = items.get(key);
    if (it) return it;
    const node = make('div', 'position:absolute;left:0;top:0;width:0;height:0;will-change:transform;', root);
    node.className = 'inv-outpost-marker';
    const icon = make('i', 'position:absolute;left:-8px;top:-8px;width:12px;height:12px;transform:rotate(45deg);'
      + 'border:2px solid #ffb020;border-radius:3px;background:rgba(10,16,25,.78);box-shadow:0 0 6px #000a;', node);
    make('b', 'position:absolute;left:3px;top:3px;width:6px;height:6px;background:#ff7a2e;', icon);
    const box = make('div', 'position:absolute;left:-80px;top:15px;width:160px;text-align:center;color:#eef3f6;'
      + 'font:700 11px/1.25 "Rajdhani","Barlow Condensed",system-ui,sans-serif;letter-spacing:1.6px;text-shadow:0 1px 2px #000,0 0 5px #000c;', node);
    box.className = 'inv-outpost-text';
    const label = make('span', 'display:block;font-size:13px;letter-spacing:.6px;font-variant-numeric:tabular-nums;', box);
    const bar = make('span', 'display:block;position:relative;height:4px;margin:3px 50px 2px;background:#0b0f1599;overflow:hidden;', box);
    const fill = make('i', 'position:absolute;left:0;top:0;bottom:0;background:#ff9a1e;', bar);
    const shield = make('span', 'display:block;color:#8fd0ff;letter-spacing:1px;', box);
    const engine = make('span', 'display:block;color:#e2d0ff;letter-spacing:1px;white-space:nowrap;text-shadow:0 0 2px #1a0a3a,0 1px 3px #1a0a3a;', box);
    it = { node, icon, box, label, bar, fill, shield, engine, seen: false };
    items.set(key, it);
    return it;
  }

  return {
    items,
    root,
    /** entries: [{ key, x, y, z, hp, side, dim, down, fade, shield, engine, wreck }]; shield, engine = the text of these lines */
    update(entries, camera, width, height, flying = false) {
      let detail = null, nearest = Infinity;
      for (const it of items.values()) it.seen = false;
      for (const e of entries) {
        const it = item(e.key);
        it.seen = true;
        view.set(e.x, e.y, e.z);
        const metres = view.distanceTo(camera.position);
        view.applyMatrix4(camera.matrixWorldInverse);
        const behind = view.z > -0.1;
        view.applyMatrix4(camera.projectionMatrix);
        const sx = view.x, sy = view.y;
        const off = behind || Math.abs(sx) > 0.96 || sy > 0.78 || sy < -0.74;
        if (it.node.hidden !== off) it.node.hidden = off;
        if (off) continue;
        // One that has just gone down says so wherever it is.
        const words = e.down || (Math.abs(sx) < LOOK[0] && Math.abs(sy) < LOOK[1]);
        if (flying && words) {
          const aim = sx * sx + sy * sy;
          if (aim < nearest) { detail = it; nearest = aim; }
        }
        it.words = words;
        const px = Math.round((sx + 1) / 2 * width), py = Math.round((1 - sy) / 2 * height);
        it.node.style.transform = `translate3d(${px}px,${py}px,0)`;
        it.node.style.opacity = String(((e.dim ? 0.55 : 1) * (e.fade ?? 1)).toFixed(2));
        text(it.engine, e.engine ?? '');
        if (e.down) {
          text(it.label, 'FABRICATOR DESTROYED');
          text(it.shield, '');
          it.bar.style.display = 'none';
        } else if (e.wreck) {
          text(it.label, `WRECK ${Math.round(metres)} m`);
          text(it.shield, '');
          it.bar.style.display = 'none';
          it.icon.style.borderColor = '#9a8f86';
          it.icon.firstChild.style.background = '#4a403a';
        } else {
          text(it.label, `${Math.round(metres)} m`);
          text(it.shield, e.shield ?? '');
          it.bar.style.display = 'block';
          it.fill.style.width = `${Math.round(e.hp * 100)}%`;
          it.fill.style.background = e.hp < 0.34 ? '#ff4b3a' : '#ff9a1e';
        }
      }
      for (const [key, it] of items) {
        if (it.seen) {
          const visible = it.words && (!flying || detail === it);
          if (it.box.hidden === visible) it.box.hidden = !visible;
          continue;
        }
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

/** What the marker of fabricator `key` says while the GRAVITY ENGINE hangs over it (state.x.litany, shared/invasion/extras/litany.js). */
export function engineText(state, key) {
  const litany = state?.x?.litany;
  return litany?.e === key ? (litany.o ? 'GRAVITY ENGINE · SHOOT ITS CORE' : 'GRAVITY ENGINE · SHIELD FIRST') : '';
}

/** What the marker says about the shield `d` (dome.js): its pylons while it holds, and when it is back. Nothing without one. */
export function shieldText(d, now) {
  if (!d || !d.built) return '';
  if (d.state === SHIELD_STATE.UP) return `SHIELD · ${d.feeding} PYLON${d.feeding === 1 ? '' : 'S'}`;
  if (d.state === SHIELD_STATE.BROKEN) {
    const left = Number.isFinite(now) && d.backAt > now ? Math.ceil((d.backAt - now) / 1000) : 0;
    return left ? `SHIELD DOWN ${left} S` : 'SHIELD DOWN';
  }
  return '';
}
