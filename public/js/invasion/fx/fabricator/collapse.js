/**
 * A fabricator going up: charges cook off, the towers fall, the main charge throws crown and halo, what was stored
 * inside follows. The thrown pieces land where the wreck (wreck.js) keeps them; once they lie still `onSettled`
 * hands over to it, and only the fires of the blast go on.
 */
import * as THREE from '../../../vendor/three.module.js';
import { AMBER, CORNERS, HALO_Y, HOT, VENTS, WHITE_HOT, openBuilding, releaseBuilding } from './building.js';
import { FALLEN, fallAxis, wreckPose } from './wreck.js';

export const COLLAPSE = Object.freeze({ cap: 6, range: 450, detail: 560, seconds: 30 });
/** The main charge; the server turns the voxels into the wreck at the same moment (outposts.js wreckDelayMs). */
const MAIN_BLAST_S = 1.7;
const COLLAPSE_S = COLLAPSE.seconds;

const lerp = (a, b, t) => a + (b - a) * t;
const ringMaterial = () => new THREE.MeshBasicMaterial({ color: 0xffab4a, transparent: true, opacity: 0.85,
  depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });

/** `assets()` gives the shared geometry (building.js), `eye(x, y, z)` the distance to the camera. */
export function createCollapses({ ctx, group, random, assets, eye: eyeDistance, onSettled }) {
  const list = [];
  let sample = null;
  const pick = items => items[Math.floor(random() * items.length) % items.length];
  const emit = (kind, x, y, z, count, scale) => ctx.fx?.emit?.(kind, [x, y, z], { count, scale });

  function start(key, x, y, z, view, corner = 0) {
    while (list.length >= COLLAPSE.cap) end(list.shift());
    const root = view?.root ?? new THREE.Group();
    if (!view) {
      root.name = `invasion-outpost-${key}`;
      root.position.set(x, y, z);
      group.add(root);
    }
    const c = { key, x: root.position.x, y: root.position.y, z: root.position.z, root, view, t: 0, tasks: [],
      corner,
      pylons: [], pieces: [], smokeT: 0, blown: false, settled: false, ring: null, ringMat: null };
    x = c.x; y = c.y; z = c.z;
    if (view) {
      openBuilding(assets(), view);
      view.detail.visible = eyeDistance(x, y, z) < COLLAPSE.detail;
      view.detail.scale.y = 1;
      // The tower over the wreck's tall corner stays up; the others fall outward, where the wreck shows them.
      c.pylons = view.pylons.map((mesh, i) => ({ mesh, stands: i === corner, axis: fallAxis(i), from: 0.74 + i * 0.24, angle: 0, speed: 0, landed: false }));
    }
    const later = (time, run) => { c.tasks.push({ at: time, run }); };
    const near = () => eyeDistance(x, y, z) < COLLAPSE.range;
    later(0, () => {
      ctx.fx?.sparks?.(x, y + HALO_Y, z, 50, { speed: 12, size: 1.2, life: 0.8 });
      emit('ember', x, y + HALO_Y, z, 20, 1.8);
      ctx.fx?.shakeAt?.(x, y, z, 4);
    });
    // Stage one: charges cook off along the walls and the pylons start to go.
    [0.2, 0.48, 0.74, 0.98, 1.22, 1.46].forEach((time, i) => {
      later(time, () => {
        const corner = CORNERS[i % 4], vent = pick(VENTS);
        const px = x + (i & 1 ? corner[0] : vent[0]), pz = z + (i & 1 ? corner[1] : vent[2]);
        const py = y + (i & 1 ? 8 + 3 * random() : vent[1]);
        ctx.fx?.explosion?.(px, py, pz, 2.6 + 1.8 * random(), i & 1 ? 'rocket' : 'shell');
        if (!near()) return;
        ctx.fx?.shards?.(px, py, pz, 16, 0.15);
        emit('fire', px, py, pz, 8, 1.8);
        emit('smoke', px, py + 1, pz, 6, 1.8);
      });
    });
    // Stage two: the main charge.
    later(MAIN_BLAST_S, () => {
      c.blown = true;
      ctx.fx?.explosion?.(x, y + 6, z, 14, 'shell');
      ctx.fx?.explosion?.(x, y + 12, z, 8, 'core');
      ctx.fx?.shakeAt?.(x, y, z, 18);
      ctx.fx?.shards?.(x, y + 9, z, 70, 0.26);
      ctx.fx?.sparks?.(x, y + 8, z, 90, { speed: 18, size: 1.4, life: 0.9 });
      emit('fire', x, y + 6, z, 30, 3.2);
      emit('smokeColumn', x, y + 7, z, 10, 2);
      emit('dust', x, y + 0.6, z, 24, 4);
      emit('ember', x, y + 9, z, 40, 2);
      const ringMat = ringMaterial();
      c.ring = new THREE.Mesh(assets().geometry.ring, ringMat);
      c.ring.position.y = 0.4;
      c.ring.userData.noShadow = true;
      c.ringMat = ringMat;
      root.add(c.ring);
      if (!view) return;
      view.faces.visible = view.core.visible = false;
      const pose = wreckPose(corner);
      c.pieces = [
        { mesh: view.crown, to: pose.crown, t: 0, time: 1.9, arc: 13, spins: 1, size: 5.5 },
        { mesh: view.halo, to: pose.halo, t: 0, time: 1.5, arc: 12, spins: 2, size: 0 },
      ];
      for (const piece of c.pieces) { piece.from = piece.mesh.position.clone(); piece.mesh.rotation.set(0, 0, 0); }
    });
    // Stage three: what was stored inside goes up in turn.
    [2.05, 2.45, 2.9, 3.45].forEach(time => {
      later(time, () => {
        const a = random() * Math.PI * 2, r = 2 + 5 * random();
        const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, py = y + 1.5 + 4 * random();
        ctx.fx?.explosion?.(px, py, pz, 3 + 2.2 * random(), 'shell');
        if (!near()) return;
        ctx.fx?.shards?.(px, py, pz, 14, 0.18);
        emit('fire', px, py, pz, 10, 2.2);
      });
    });
    list.push(c);
  }

  function end(c) {
    c.root.parent?.remove(c.root);
    c.ringMat?.dispose();
    if (c.view) releaseBuilding(c.view);
  }

  /** Crown and halo are thrown up and come down exactly where the wreck keeps them. */
  function flyPiece(c, piece, dt) {
    if (piece.t >= 1) return;
    piece.t = Math.min(1, piece.t + dt / piece.time);
    const k = piece.t, to = piece.to, p = piece.mesh.position;
    p.lerpVectors(piece.from, to.position, k);
    p.y += piece.arc * 4 * k * (1 - k);
    piece.mesh.quaternion.setFromAxisAngle(to.axis, (to.angle + piece.spins * Math.PI * 2) * k);
    if (k < 1) return;
    piece.mesh.quaternion.setFromAxisAngle(to.axis, to.angle);
    const wx = c.x + to.ground[0], wz = c.z + to.ground[1];
    if (piece.size) ctx.fx?.explosion?.(wx, c.y + 2, wz, piece.size, 'shell');
    emit('dust', wx, c.y + 0.6, wz, 14, 2.6);
    ctx.fx?.shards?.(wx, c.y + 1.2, wz, 20, 0.2);
  }

  /** false once the collapse is over. */
  function step(c, dt) {
    c.t += dt;
    if (c.t >= COLLAPSE_S) return false;
    for (let i = 0; i < c.tasks.length;) {
      if (c.tasks[i].at > c.t) { i++; continue; }
      c.tasks.splice(i, 1)[0].run();
    }
    const view = c.view, t = c.t;
    if (view) {
      const slow = Math.min(dt, 0.05);
      for (const p of c.pylons) {
        if (p.stands) {
          p.mesh.quaternion.setFromAxisAngle(p.axis, FALLEN.lean * Math.min(1, Math.max(0, t - MAIN_BLAST_S) * 2));
          continue;
        }
        if (t < p.from || p.landed) continue;
        p.speed += (1.2 + 6.5 * Math.sin(p.angle + 0.1)) * slow;
        p.angle = Math.min(FALLEN.angle, p.angle + p.speed * slow);
        p.mesh.quaternion.setFromAxisAngle(p.axis, p.angle);
        p.mesh.position.y = FALLEN.sink * (p.angle / FALLEN.angle) ** 3;
        if (p.angle >= FALLEN.angle) {
          p.landed = true;
          const reach = 8 / Math.hypot(p.mesh.position.x, p.mesh.position.z);
          emit('dust', c.x + p.mesh.position.x * (1 + reach), c.y + 0.5, c.z + p.mesh.position.z * (1 + reach), 10, 2.2);
        }
      }
      for (const piece of c.pieces) flyPiece(c, piece, slow);
      // Core overloads before the main blast, flashes with it and dies away.
      if (!c.blown) {
        const k = Math.min(1, t / MAIN_BLAST_S);
        view.coreMat.color.copy(AMBER).lerp(WHITE_HOT, k).multiplyScalar(2.2 + 3 * k + Math.sin(t * (12 + 30 * k)));
        view.core.scale.setScalar(1 + 1.6 * k * k);
        view.glowMat.opacity = 0.85 + 0.15 * k;
        view.glow.scale.setScalar(16 + 30 * k * k);
        view.uniforms.opGlow.value = 1.3 + 1.4 * k + 0.6 * Math.sin(t * 26);
        view.uniforms.opFlash.value = 0.5 + 0.5 * Math.sin(t * (10 + 24 * k));
        view.beamMat.uniforms.opacity.value = 0.72 + 0.28 * Math.sin(t * (9 + 20 * k));
      } else {
        const k = Math.min(1, (t - MAIN_BLAST_S) / 1.5);
        view.glowMat.color.copy(WHITE_HOT).lerp(HOT, k);
        view.glowMat.opacity = (1 - k) ** 2;
        view.glow.scale.setScalar(52 - 20 * k);
        view.glow.visible = k < 1;
        view.uniforms.opDamage.value = 1;
        view.uniforms.opGlow.value = 0.35 * (1 - k);
        view.uniforms.opFlash.value = 0;
        view.discMat.opacity = 0.22 * (1 - k);
        const beam = Math.max(0, 1 - (t - MAIN_BLAST_S) / 0.9);
        view.beamMat.uniforms.opacity.value = beam * 0.9;
        view.beam.visible = beam > 0;
      }
      view.beamMat.uniforms.time.value = t;
      if (!c.settled && c.blown && c.pieces.every(p => p.t >= 1) && c.pylons.every(p => p.stands || p.landed)) {
        // From here on the wreck draws the same pieces in the same places.
        c.settled = true;
        view.detail.visible = false;
        onSettled(c);
      }
    }
    if (c.ring) {
      const k = (t - MAIN_BLAST_S) / 1.4;
      if (k >= 1) {
        c.root.remove(c.ring);
        c.ringMat.dispose();
        c.ring = c.ringMat = null;
      } else {
        c.ring.scale.setScalar(3 + 46 * (1 - (1 - k) ** 2));
        c.ringMat.opacity = 0.85 * (1 - k) ** 1.5;
      }
    }
    if (c.blown && (c.smokeT -= dt) <= 0 && eyeDistance(c.x, c.y, c.z) < COLLAPSE.range) {
      const heat = 1 - (t - MAIN_BLAST_S) / (COLLAPSE_S - MAIN_BLAST_S);
      c.smokeT = lerp(1.6, 0.3, heat);
      const a = random() * Math.PI * 2, r = 4.5 * random();
      emit('smokeColumn', c.x + Math.cos(a) * r, c.y + 3, c.z + Math.sin(a) * r, 1, 1.4 + heat);
      if (heat > 0.35) {
        emit('fire', c.x + Math.cos(a) * r, c.y + 1.2 + 3 * random(), c.z + Math.sin(a) * r, 3, 1.2 + 1.6 * heat);
        emit('ember', c.x, c.y + 3, c.z, 3, 1.4);
      }
    }
    return true;
  }

  return {
    list,
    start,
    /** One ring kept for its program. */
    warm(target) { target.add(new THREE.Mesh(assets().geometry.ring, sample ??= ringMaterial())); },
    /** Is the fabricator `key` still coming down, so that its wreck has to wait? */
    busy: key => list.some(c => c.key === key && c.view && !c.settled),
    update(dt) {
      for (let i = list.length - 1; i >= 0; i--) if (!step(list[i], dt)) end(list.splice(i, 1)[0]);
    },
    dispose() { for (const c of list.splice(0)) end(c); sample?.dispose(); },
  };
}
