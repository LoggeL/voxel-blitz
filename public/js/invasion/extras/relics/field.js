/**
 * Relics lying in the field: half sunk where the wreck threw them, under a shaft of light that can be seen from the
 * line. Driven by the state rows [id, code, x, y, z, expiresAt]; `x_relics_drop` only adds the flight out of the wreck.
 */
import * as THREE from '../../../vendor/three.module.js';
import { RELIC_RULES, relicOf } from '../../../../../shared/invasion/extras/relics.js';
import { buildRelic, hangChain } from './forge.js';

const SHAFT_H = 46, FLY_S = 0.75, NAME_AT = 26;
/** How each kind lies: metres up, Euler, size. */
const REST = Object.freeze({
  clapper: [0.98, [0.32, 0, 2.86], 1.35], organ: [0.42, [0.62, 0.5, 0.28], 1.35], saw: [0.34, [0.12, 0.3, 0.2], 1.3], censer: [0.42, [0.2, 0, 0.34], 1.6],
});

/** Open tube that fades out toward the top and the sides stay soft: vertex colours, additive. */
function shaftGeometry(r0, r1, height, power) {
  const geometry = new THREE.CylinderGeometry(r1, r0, height, 20, 14, true);
  geometry.translate(0, height / 2, 0);
  const position = geometry.getAttribute('position'), color = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const k = Math.max(0, 1 - position.getY(i) / height) ** power;
    color[i * 3] = k; color[i * 3 + 1] = k; color[i * 3 + 2] = k;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return geometry;
}

function nameSprite(text) {
  const canvas = globalThis.document?.createElement?.('canvas'), context = canvas?.getContext?.('2d');
  if (!context) return null;
  canvas.width = 384; canvas.height = 64;
  context.font = '700 34px Rajdhani, "Arial Narrow", sans-serif';
  context.textAlign = 'center'; context.textBaseline = 'middle';
  context.lineWidth = 7; context.strokeStyle = 'rgba(8,10,14,.8)'; context.fillStyle = '#ffd9a0';
  context.strokeText(text, 192, 33); context.fillText(text, 192, 33);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  sprite.scale.set(1.8, 0.3, 1);
  return sprite;
}

export function createField(ctx, forge) {
  const group = new THREE.Group();
  group.name = 'invasion-relics';
  ctx.root.add(group);
  const rows = new Map(), flights = new Map();
  let assets = null, clock = 0;

  function build(id, code) {
    assets ??= {
      shaft: shaftGeometry(0.55, 1.15, SHAFT_H, 1.5), inner: shaftGeometry(0.16, 0.34, SHAFT_H * 0.8, 1.2),
      ring: new THREE.RingGeometry(0.82, 1, 40).rotateX(-Math.PI / 2),
    };
    const relic = buildRelic(relicOf(code).id, forge), holder = new THREE.Group(), [up, turn, size] = REST[relic.id];
    const light = (geometry, color, opacity) => {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, opacity, vertexColors: geometry !== assets.ring, transparent: true, depthWrite: false,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
      mesh.userData.noShadow = true;
      mesh.renderOrder = 4;
      holder.add(mesh);
      return mesh;
    };
    const lights = [light(assets.shaft, 0xffa23a, 0.2), light(assets.inner, 0xffd590, 0.36), light(assets.ring, 0xffa23a, 0.5)];
    lights[2].position.y = 0.05;
    relic.root.rotation.set(turn[0], turn[1] + id, turn[2], 'YXZ');
    relic.root.position.y = up;
    relic.root.scale.setScalar(size);
    if (relic.id === 'clapper') { relic.root.updateMatrix(); let y = relic.tailAt; for (let i = 0; i < relic.tail.count; i++, y -= 0.042) relic.tail.userData.link(i, 0.004 * i * i, y, 0, 0.1 * i, -1, 0); relic.tail.userData.commit(); }
    if (relic.id === 'censer') { hangChain(relic.chain, 0, 0.24, 0, 0.34, 0.05, 0.12, 0.1); relic.ring.position.set(0.36, 0.04, 0.13); relic.ring.rotation.set(1.3, 0, 0.4); }
    holder.add(relic.root);
    const name = nameSprite(relicOf(code).name);
    if (name) { name.position.y = 1.95; name.visible = false; holder.add(name); }
    group.add(holder);
    const row = { id, code, relic, holder, lights, name, up, fly: 1, from: null, ends: 0, seed: id * 2.4 % 6 };
    rows.set(id, row);
    const flight = flights.get(id);
    if (flight) { flights.delete(id); row.from = flight; row.fly = 0; }
    return row;
  }

  function remove(row) {
    group.remove(row.holder);
    row.relic.dispose();
    for (const mesh of row.lights) mesh.material.dispose();
    if (row.name) { row.name.material.map.dispose(); row.name.material.dispose(); }
    rows.delete(row.id);
  }

  return {
    rows,
    drop(id, from) {
      flights.set(id, from);
      if (flights.size > 8) flights.delete(flights.keys().next().value);
    },
    onState(list) {
      for (const row of rows.values()) row.seen = false;
      for (const [id, code, x, y, z, ends] of list ?? []) {
        if (!relicOf(code)) continue;
        const row = rows.get(id) ?? build(id, code);
        row.seen = true; row.x = x; row.y = y; row.z = z; row.ends = ends;
      }
      for (const row of [...rows.values()]) if (!row.seen) remove(row);
    },
    update(dt, { serverTime, camera }) {
      if (!rows.size) return;
      clock += dt;
      for (const row of rows.values()) {
        const p = row.holder.position;
        if (row.fly < 1) {
          row.fly = Math.min(1, row.fly + dt / FLY_S);
          const k = row.fly, a = row.from;
          p.set(a[0] + (row.x - a[0]) * k, a[1] + (row.y - a[1]) * k * k + Math.sin(k * Math.PI) * 2.6, a[2] + (row.z - a[2]) * k);
          row.relic.root.rotation.x += dt * 9 * (1 - k);
          if (k >= 1) {
            const turn = REST[row.relic.id][1];
            row.relic.root.rotation.set(turn[0], turn[1] + row.id, turn[2], 'YXZ');
            ctx.fx?.emit?.('dust', [row.x, row.y + 0.2, row.z], { count: 8, scale: 1 });
            ctx.fx?.sparks?.(row.x, row.y + 0.3, row.z, 14, { color: 0xffb45a, speed: 5 });
            ctx.sound?.('relicsLand', [row.x, row.y, row.z], { gain: 0.7, ref: 9, max: 110 });
          }
        } else p.set(row.x, row.y, row.z);
        const left = serverTime === null ? Infinity : row.ends - serverTime;
        // The light goes unsteady when its time runs out.
        const failing = left < RELIC_RULES.warnMs ? 0.45 + 0.55 * (Math.sin(clock * 17 + row.seed) * Math.sin(clock * 5.3) > -0.15) : 1;
        const lit = failing * row.fly * (0.86 + 0.14 * Math.sin(clock * 1.9 + row.seed));
        row.lights[0].material.opacity = 0.2 * lit; row.lights[1].material.opacity = 0.36 * lit; row.lights[2].material.opacity = 0.5 * lit;
        const pulse = (clock * 0.55 + row.seed) % 1;
        row.lights[2].scale.setScalar(0.7 + pulse * 1.5);
        row.lights[2].material.opacity *= 1 - pulse;
        row.lights[1].rotation.y = clock * 0.4;
        row.relic.set(1.1 + 0.5 * Math.sin(clock * 2.6 + row.seed));
        if (row.name && camera) row.name.visible = row.fly >= 1 && (camera.position.x - row.x) ** 2 + (camera.position.z - row.z) ** 2 < NAME_AT ** 2;
      }
    },
    dispose() {
      for (const row of [...rows.values()]) remove(row);
      if (assets) for (const geometry of Object.values(assets)) geometry.dispose();
      group.parent?.remove(group);
    },
  };
}
