// What the squad sees of a mark in the world: the ring as wide as the pressure reaches, the core (for the SHOVEL the pit
// she will dig), a thin light standing on it; and the halos over machines that a bell shell turned.
import * as THREE from '../../../vendor/three.module.js';
import { SHELLS, pitAxis } from '../../../../../shared/invasion/extras/bertha.js';
import { beamGeometry, beamMaterial, clamp01, drape, patch, ringMaterial, smooth } from '../../support/kit.js';

const HALOS = 48;

export function createMarks(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-bertha-mark';
  group.visible = false;
  const outer = patch(ringMaterial('#ffb45a', 1), 34), core = patch(ringMaterial('#ffb45a', 0), 20);
  const beam = new THREE.Mesh(beamGeometry(16), beamMaterial('#ffb45a', 1.3));
  beam.frustumCulled = false; beam.renderOrder = 5; beam.userData.noShadow = true;
  group.add(outer, core, beam);
  const halo = new THREE.InstancedMesh(new THREE.TorusGeometry(0.62, 0.05, 6, 26).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 2.1, 4) }), HALOS);
  halo.count = 0; halo.visible = halo.frustumCulled = false; halo.userData.noShadow = true;
  ctx.root.add(group, halo);

  let laid = '', laidAt = -1, clock = 0, shown = 0, last = null, turned = null;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();

  return {
    group,
    /** Ground under a mark, from above. */
    groundAt: (x, z) => ctx.groundAt(x, 88, z),
    turn(list, ms) { turned = { units: list, until: clock + ms / 1000 }; },
    clear() { turned = null; last = null; shown = 0; group.visible = false; halo.count = 0; laid = ''; },
    /** `mark`: { x, z, shell, progress 0..1, strength } or null. */
    update(dt, mark) {
      clock += dt;
      if (mark) last = mark;
      shown = Math.max(0, Math.min(1, shown + (mark ? dt * 5 : -dt * 6)));
      group.visible = shown > 0 && !!last;
      if (group.visible) {
        const spec = SHELLS[last.shell] ?? SHELLS[0], key = `${last.x.toFixed(1)}:${last.z.toFixed(1)}:${last.shell}`;
        // A new place lays the rings again; not more than ten times a second while somebody drags it.
        if (key !== laid && clock - laidAt > 0.1) {
          laid = key; laidAt = clock;
          const y = ctx.groundAt(last.x, 88, last.z), axis = spec.id === 'shovel' ? pitAxis(ctx.mapMeta?.invasion?.lines, last.x, last.z) : null;
          drape(ctx, outer, last.x, y, last.z, spec.radius, spec.radius, 0, 6);
          drape(ctx, core, last.x, y, last.z, axis ? spec.wide : spec.core, axis ? spec.long * 0.62 : spec.core, axis ? Math.atan2(axis.x, axis.z) : 0, 6);
          beam.position.set(last.x, y, last.z);
          for (const m of [outer, core, beam]) m.material.uniforms.color.value.set(spec.color);
        }
        const k = clamp01(last.progress ?? 0), a = smooth(shown) * (last.strength ?? 1);
        for (const m of [outer, core]) { const u = m.material.uniforms; u.time.value = clock; u.progress.value = k; u.opacity.value = a * (m === core ? 0.75 : 1); }
        const r = 0.16 + 0.5 * smooth((k - 0.55) / 0.45);
        beam.scale.set(r, 130, r);
        beam.material.uniforms.time.value = clock;
        beam.material.uniforms.opacity.value = a * (0.45 + 0.4 * k) * (0.8 + 0.2 * Math.sin(clock * (5 + 18 * k)));
      }
      let n = 0;
      if (turned) {
        if (clock > turned.until) turned = null; else {
          const left = turned.until - clock;
          for (const id of turned.units) {
            const u = ctx.units?.get(id);
            if (!u || n >= HALOS || u.die || !(u.hp > 0) || !u.present) continue;
            const swing = Math.sin(clock * 6 + id) * 0.42, size = (0.7 + (u.def?.radius ?? 0.5) * 0.7) * Math.min(1, left * 2);
            halo.setMatrixAt(n++, m4.compose(p.set(u.x, u.y + (u.def?.height ?? 2) + 0.4, u.z), q.setFromEuler(e.set(swing, clock * 2, swing * 0.7)), s.setScalar(size)));
          }
        }
      }
      halo.count = n;
      halo.visible = n > 0;
      if (n) halo.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      group.parent?.remove(group); halo.parent?.remove(halo);
      for (const m of [outer, core, beam, halo]) { m.geometry.dispose(); m.material.dispose(); }
      halo.dispose();
    },
  };
}
