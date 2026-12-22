/**
 * The leader of a warband wears a halo: a slow brass ring over its head, bright enough to pick it out of the
 * line and shot away with it. Its band reels when it falls (server: units/squads/), so it is worth finding.
 * One instanced draw call; flags come with the unit rows (shared/invasion/wire.js).
 */
const MAX = 12;
const RANGE = 170;
const LEADER = 1;

export function create(ctx) {
  const THREE = ctx.THREE;
  const ring = new THREE.TorusGeometry(0.42, 0.045, 5, 22).rotateX(Math.PI / 2);
  const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.25, 0.3) });
  const mesh = new THREE.InstancedMesh(ring, material, MAX);
  mesh.name = 'invasion-leaders';
  mesh.frustumCulled = false;
  mesh.userData.noShadow = true;
  mesh.count = 0;
  mesh.visible = false;
  ctx.root?.add(mesh);
  const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), tilt = new THREE.Euler(), pos = new THREE.Vector3(), size = new THREE.Vector3();
  let time = 0;

  return {
    update(dt) {
      time = (time + Math.min(0.1, Math.max(0, dt || 0))) % 3600;
      const eye = ctx.camera?.position;
      let n = 0;
      for (const unit of ctx.units?.units.values() ?? []) {
        if (n >= MAX) break;
        if (!(unit.flags & LEADER) || !unit.present || unit.die || !(unit.hp > 0)) continue;
        if (eye && (unit.x - eye.x) ** 2 + (unit.z - eye.z) ** 2 > RANGE * RANGE) continue;
        const phase = time * 1.7 + unit.seed * 6.28;
        pos.set(unit.x, unit.y + unit.def.height + 0.28 + Math.sin(phase) * 0.04, unit.z);
        turn.setFromEuler(tilt.set(0.16 * Math.sin(phase * 0.7), phase, 0.16 * Math.cos(phase * 0.7)));
        mesh.setMatrixAt(n++, at.compose(pos, turn, size.setScalar(0.75 + unit.def.radius * 0.5)));
      }
      mesh.count = n;
      mesh.visible = n > 0;
      if (n) mesh.instanceMatrix.needsUpdate = true;
    },
    onEvent(entry) {
      if (entry[0] !== 'band' || entry[1] !== 'disorder') return;
      const [, , , x, y, z] = entry;
      ctx.fx?.sparks(x, y + 2, z, 26, { color: 0xffb13d, speed: 7, size: 1.4, life: 0.6 });
    },
    dispose() { mesh.removeFromParent(); mesh.dispose(); ring.dispose(); material.dispose(); },
  };
}
