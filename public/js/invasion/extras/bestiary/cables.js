/** The steel cables of a ROSARY: from the coupling behind one bead to the eye in front of the next, sagging. One instanced draw. */
import { BEAD_RADIUS } from '../../../../../shared/invasion/extras/bestiary.js';

const SEGMENTS = 4, MAX = 96, EYE = BEAD_RADIUS + 0.2, RANGE = 190;

export function createCables(ctx) {
  const THREE = ctx.THREE;
  let mesh = null;
  const up = new THREE.Vector3(0, 1, 0), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3();

  function build() {
    if (mesh) return;
    mesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.045, 0.045, 1, 6, 1), new THREE.MeshStandardMaterial({ color: 0x33363c, roughness: 0.5, metalness: 0.7 }), MAX);
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    ctx.root.add(mesh);
  }

  return {
    build,
    get draws() { return mesh?.count ? 1 : 0; },
    /** `chains`: [[n, n, ...]] front to back. */
    update(chains, camera) {
      let n = 0;
      if (chains?.length) {
        if (!mesh) build();
        for (const chain of chains) for (let i = 1; i < chain.length; i++) {
          const front = ctx.units?.get(chain[i - 1]), rear = ctx.units?.get(chain[i]);
          if (!front?.present || !rear?.present || !(front.hp > 0) || !(rear.hp > 0)) continue;
          if (camera && Math.hypot(front.x - camera.position.x, front.z - camera.position.z) > RANGE) continue;
          const fx = front.x + Math.sin(front.yaw) * EYE, fz = front.z + Math.cos(front.yaw) * EYE, fy = front.y + BEAD_RADIUS;
          const rx = rear.x - Math.sin(rear.yaw) * EYE, rz = rear.z - Math.cos(rear.yaw) * EYE, ry = rear.y + BEAD_RADIUS;
          // A loose cable hangs, a tight one is straight.
          const slack = Math.max(0, 0.34 - Math.hypot(fx - rx, fy - ry, fz - rz) * 0.4);
          for (let k = 0; k < SEGMENTS && n < MAX; k++) {
            const u = k / SEGMENTS, v = (k + 1) / SEGMENTS;
            a.set(fx + (rx - fx) * u, fy + (ry - fy) * u - Math.sin(u * Math.PI) * slack, fz + (rz - fz) * u);
            b.set(fx + (rx - fx) * v, fy + (ry - fy) * v - Math.sin(v * Math.PI) * slack, fz + (rz - fz) * v);
            const length = d.subVectors(b, a).length();
            if (length < 1e-3) continue;
            q.setFromUnitVectors(up, d.multiplyScalar(1 / length));
            mesh.setMatrixAt(n++, m.compose(a.add(b).multiplyScalar(0.5), q, s.set(1, length * 1.08, 1)));
          }
        }
      }
      if (!mesh) return;
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      if (!mesh) return;
      mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.dispose();
      mesh = null;
    },
  };
}
