/**
 * The wreck of a fabricator, a landmark for the rest of the match. The server leaves the burnt-out kiln as voxels
 * with one tall corner (server/.../fabricator/wreck.js) and reports fire and smoke as a `war` piece; this draws the
 * machine that lies in it: the tower over the tall corner still up and leaning, the others flat on the ground, the
 * crown slid off over the low side, the halo stuck in the earth. Over it stands the darkest, tallest smoke of the
 * field, which is what one steers by from the line; a living fabricator has its orange beam instead.
 *
 *   ['outpost_wreck', id, line, side, x, y, z, corner]   every 5 s, so late joiners see it too
 */
import * as THREE from '../../../vendor/three.module.js';
import { byLoad, load } from '../../../engine/load-level.js';
import { merge } from '../../units/kit.js';
import { WAR_FX_SHADERS, quads } from '../wardamage.js';
import { CORNERS, createMaterial } from './building.js';

/** How a fallen tower lies: turned by `angle` away from the kiln, sunk into the ground; `lean` is the one left standing. */
export const FALLEN = Object.freeze({ angle: 1.5, sink: -0.6, lean: 0.13 });
const CAP = 12, STALE_S = 16, DETAIL = 620;
/** The plume: puffs, metres high, metres wide; flames in the hearth and along the tall wall. */
const PLUME = Object.freeze({ puffs: 46, height: 150, width: 32, flames: 10 });
const NEVER = 1e7;
const SPRITE = [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0];
const CARD = [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0];

export function fallAxis(corner) {
  const [x, z] = CORNERS[corner], len = Math.hypot(x, z);
  return new THREE.Vector3(z / len, 0, -x / len);
}

const poses = new Map();
/** Where crown and halo end up, as offsets for their meshes: { position, axis, angle, ground: [x, z] }. */
export function wreckPose(corner) {
  let pose = poses.get(corner);
  if (pose) return pose;
  const [cx, cz] = CORNERS[corner], len = Math.hypot(cx, cz), ox = -cx / len, oz = -cz / len;
  // A mesh whose own point `base` has to come to rest at `at`, turned by `angle` about `axis`.
  const place = (base, at, axis, angle) => {
    const turn = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    return { position: new THREE.Vector3(...at).sub(new THREE.Vector3(...base).applyQuaternion(turn)), axis, angle, ground: [at[0], at[2]] };
  };
  pose = {
    crown: place([0, 7.4, 0], [ox * 3.9, 2.4, oz * 3.9], new THREE.Vector3(oz, 0, -ox), 1.02),
    halo: place([0, 0, 0], [oz * 9.2 + ox * 2, 0.9, -ox * 9.2 + oz * 2], new THREE.Vector3(ox, 0.15, oz).normalize(), 1.28),
  };
  poses.set(corner, pose);
  return pose;
}

function wreckGeometry({ pylon, crown, halo }, corner) {
  const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), parts = [];
  const put = (geometry, position, axis, angle) => { parts.push(geometry.clone().applyMatrix4(matrix.compose(position, turn.setFromAxisAngle(axis, angle), one))); };
  CORNERS.forEach(([x, z], i) => put(pylon, new THREE.Vector3(x, i === corner ? 0 : FALLEN.sink, z), fallAxis(i), i === corner ? FALLEN.lean : FALLEN.angle));
  const pose = wreckPose(corner);
  put(crown, pose.crown.position, pose.crown.axis, pose.crown.angle);
  put(halo, pose.halo.position, pose.halo.axis, pose.halo.angle);
  const all = merge(parts);
  for (const g of parts) g.dispose();
  return all;
}

export function createWrecks({ ctx, group, eye, assets }) {
  /** key -> { key, x, y, z, line, side, mesh, last } */
  const wrecks = new Map(), geometries = new Map();
  let material = null, clock = 0;
  const time = { value: 0 }, light = { value: 1 }, one = { value: 1 };
  const fog = { value: new THREE.Color(ctx.worldview?.palette?.fog ?? '#8a7466') };
  const smoke = quads('wreck-smoke', CAP * PLUME.puffs, [['iBase', 4], ['iShape', 4], ['iLife', 4]], WAR_FX_SHADERS.smoke,
    { uTime: time, uFog: fog, uLight: light, uWind: { value: new THREE.Vector3(-0.6, 0, 0.18) } }, 4, SPRITE);
  const flames = quads('wreck-flames', CAP * PLUME.flames, [['iPos', 3], ['iSize', 4], ['iLife', 3]], WAR_FX_SHADERS.flames, { uTime: time, uFlicker: one }, 6, CARD);
  group.add(smoke.mesh, flames.mesh);

  /** Instance data of every plume; only written when a wreck comes or goes or the load level changes. */
  let drawnLevel = 0;
  function writePlumes() {
    drawnLevel = load.level;
    const puffs = byLoad(PLUME.puffs, PLUME.puffs, 30, 20);
    let n = 0, f = 0;
    for (const w of wrecks.values()) {
      const [cx, cz] = CORNERS[w.corner], seed = Math.abs(Math.sin(w.x * 12.9 + w.z * 78.2));
      for (let k = 0; k < puffs; k++) {
        smoke.set(n++, [w.x, w.y + 3, w.z, seed, PLUME.height, PLUME.width, (k * 0.618034) % 1, 1, w.born, NEVER, 1, 0.75]);
      }
      for (let k = 0; k < PLUME.flames; k++) {
        const a = k * 2.4 + seed * 6, r = k < 5 ? 1.8 : 0, up = k < 5 ? 0.8 : 2.2 + (k - 5) * 1.3, h = k < 5 ? 4.6 + 2.6 * ((k * 0.37 + seed) % 1) : 2.6;
        const x = k < 5 ? Math.cos(a) * r : cx * 2.9 * (1 - 0.35 * (k % 2)), z = k < 5 ? Math.sin(a) * r : cz * 2.9 * (1 - 0.35 * ((k + 1) % 2));
        // Two glows, on the ruin and up in its smoke: at night they are what one sees from the line.
        flames.set(f++, k === 0 || k === 9 ? [w.x - (k ? 3 : 0), w.y + (k ? 15 : 2), w.z, k ? 17 : 12, 8, seed, 1, w.born, NEVER, 1]
          : [w.x + x, w.y + up, w.z + z, h * 0.8, h, (seed + k * 0.29) % 1, 0, w.born, NEVER, 1]);
      }
    }
    smoke.commit(n);
    flames.commit(f);
  }

  function geometryFor(corner) {
    let geometry = geometries.get(corner);
    if (!geometry) geometries.set(corner, geometry = wreckGeometry(assets().geometry, corner));
    return geometry;
  }

  function remove(w) {
    w.mesh.parent?.remove(w.mesh);
    wrecks.delete(w.key);
    writePlumes();
  }

  return {
    wrecks,
    /** A fabricator falls in the middle of a fight: what it leaves is ready before. */
    warm() { for (let corner = 0; corner < CORNERS.length; corner++) geometryFor(corner); },
    /** One wreck row; `wait` while its collapse still draws the pieces. */
    report(key, line, side, x, y, z, corner, wait) {
      let w = wrecks.get(key);
      if (w && (Math.abs(w.x - x) > 1 || Math.abs(w.z - z) > 1)) { remove(w); w = null; }
      if (!w) {
        if (wrecks.size >= CAP) remove(wrecks.values().next().value);
        if (!material) {
          material = createMaterial();
          material.uniforms.opDamage.value = 0.86;
          material.uniforms.opGlow.value = 0.3;
        }
        const c = CORNERS[corner] ? corner : 0;
        const mesh = new THREE.Mesh(geometryFor(c), material.material);
        mesh.name = `invasion-outpost-wreck-${key}`;
        mesh.position.set(x, y, z);
        mesh.castShadow = mesh.receiveShadow = true;
        // Seen for the first time without its collapse it has been burning for a while.
        w = { key, x, y, z, corner: c, mesh, ready: !wait, born: wait ? clock : clock - 40 };
        group.add(mesh);
        wrecks.set(key, w);
        writePlumes();
      }
      Object.assign(w, { line, side, last: clock });
      if (!wait) w.ready = true;
    },
    settled(key) { const w = wrecks.get(key); if (w) w.ready = true; },
    update(dt) {
      clock += dt;
      time.value = clock;
      if (drawnLevel !== load.level) writePlumes();
      const c = ctx.scene?.fog?.color;
      if (c) { fog.value.copy(c); light.value = Math.max(0.3, Math.min(1, (c.r * 0.3 + c.g * 0.55 + c.b * 0.15) * 3.2)); }
      // Embers still breathe in what is left of its vents.
      if (material) material.uniforms.opGlow.value = 0.32 + 0.14 * Math.sin(clock * 1.7) + 0.08 * Math.sin(clock * 5.3);
      for (const w of wrecks.values()) {
        if (clock - w.last > STALE_S) { remove(w); continue; }
        w.mesh.visible = w.ready && eye(w.x, w.y, w.z) < DETAIL;
      }
    },
    dispose() {
      for (const w of [...wrecks.values()]) remove(w);
      for (const g of geometries.values()) g.dispose();
      material?.material.dispose();
      smoke.dispose();
      flames.dispose();
    },
  };
}
