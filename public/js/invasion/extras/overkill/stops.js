/**
 * ALL STOPS OUT as everybody sees it: a rack of small organ pipes stands on the soldier's back. With each shot the
 * pipes blow flames and the muzzle throws a jet. Two instanced draw calls while somebody has it, none otherwise.
 */
const SOLDIERS = 12;
/** Side offset and length of the pipes. */
const PIPES = [[-0.25, 0.4], [-0.125, 0.52], [0, 0.66], [0.125, 0.52], [0.25, 0.4]];
const JETS = 16;
const JET_S = 0.11;
const BLOW_S = 0.16;
const RANGE = 150;
/** Linear brass from shadow to light, the dark mouth, the hot rim. */
const BRASS = [[0.03, 0.012, 0.004], [0.156, 0.058, 0.012], [0.44, 0.185, 0.036]];
const MOUTH = [0.008, 0.004, 0.002];
const RIM = [0.95, 0.3, 0.04];

/** A pipe of length 1 standing on the origin, its shading baked in (the material is unlit). */
function pipeGeometry(THREE) {
  const g = new THREE.CylinderGeometry(0.047, 0.04, 1, 10, 10).translate(0, 0.5, 0);
  const at = g.attributes.position, color = new Float32Array(at.count * 3);
  for (let i = 0; i < at.count; i++) {
    const y = at.getY(i), angle = Math.atan2(at.getX(i), at.getZ(i)), light = 0.5 + 0.5 * Math.cos(angle - 0.7);
    const k = light * light * 2, [a, b] = k < 1 ? [BRASS[0], BRASS[1]] : [BRASS[1], BRASS[2]], t = k < 1 ? k : k - 1;
    const c = y > 0.97 ? RIM : y > 0.15 && y < 0.35 && Math.abs(angle) < 0.9 ? MOUTH : a.map((v, j) => v + (b[j] - v) * t);
    color.set(c, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g;
}

export function createStops(ctx) {
  const THREE = ctx.THREE;
  const tube = pipeGeometry(THREE), cone = new THREE.ConeGeometry(1, 1, 7).translate(0, 0.5, 0);
  const brass = new THREE.MeshBasicMaterial({ vertexColors: true });
  const fire = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.3, 0.42, 0.04) });
  const make = (geometry, material, max, name) => {
    const mesh = new THREE.InstancedMesh(geometry, material, max);
    mesh.name = `invasion-overkill-${name}`;
    mesh.frustumCulled = false;
    mesh.userData.noShadow = true;
    mesh.count = 0;
    ctx.root?.add(mesh);
    return mesh;
  };
  const pipes = make(tube, brass, SOLDIERS * PIPES.length, 'pipes');
  const flames = make(cone, fire, SOLDIERS * PIPES.length + JETS, 'flames');
  const jets = Array.from({ length: JETS }, () => ({ t: 0, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 1 }));
  /** Soldier id -> seconds left of the flames on the pipes. */
  const blowing = new Map();
  // Drawn empty for a few frames after the start, so the shaders are ready before the first soldier gets here.
  let next = 0, warm = 3;
  const at = new THREE.Matrix4(), turn = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const pos = new THREE.Vector3(), size = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3();
  const finish = (mesh, count) => {
    mesh.count = count;
    mesh.visible = count > 0 || warm > 0;
    if (count) mesh.instanceMatrix.needsUpdate = true;
  };

  return {
    /** A shot of another soldier who has it: `o` origin, `d` unit direction. */
    jet(id, o, d) {
      blowing.set(String(id), BLOW_S);
      Object.assign(jets[next = (next + 1) % JETS], { t: JET_S, x: o[0] + d[0] * 0.95, y: o[1] + d[1] * 0.95 - 0.16, z: o[2] + d[2] * 0.95, dx: d[0], dy: d[1], dz: d[2] });
    },
    /** `has(id)`: whether that soldier has it now; null when nobody does. */
    update(dt, players, has, selfId) {
      if (warm > 0) warm--;
      const eye = ctx.camera?.position;
      let n = 0, f = 0, soldiers = 0;
      if (has) for (const p of players ?? []) {
        if (soldiers >= SOLDIERS) break;
        const id = String(p.id);
        if (!has(id) || id === selfId || p.state !== 'alive' || p.vehicleId || !Number.isFinite(p.x)) continue;
        if (eye && (p.x - eye.x) ** 2 + (p.z - eye.z) ** 2 > RANGE * RANGE) continue;
        soldiers++;
        const left = blowing.get(id) ?? 0, blow = Math.max(0, left / BLOW_S);
        if (left > 0) blowing.set(id, left - dt);
        const yaw = p.yaw || 0, c = Math.cos(yaw), s = Math.sin(yaw), base = p.y + (p.crouch ? 0.6 : 0.98);
        turn.setFromEuler(euler.set(0.16, yaw, 0));
        for (let i = 0; i < PIPES.length; i++) {
          const [x, h] = PIPES[i];
          pos.set(p.x + x * c + 0.3 * s, base, p.z - x * s + 0.3 * c);
          pipes.setMatrixAt(n++, at.compose(pos, turn, size.set(1, h, 1)));
          if (blow <= 0) continue;
          // The top of the leaning pipe.
          pos.set(pos.x + s * h * 0.16, base + h * 0.98, pos.z + c * h * 0.16);
          flames.setMatrixAt(f++, at.compose(pos, turn, size.set(0.045 + 0.02 * blow, (0.16 + 0.05 * ((i * 7) % 3)) * (0.5 + blow), 0.045 + 0.02 * blow)));
        }
      } else if (blowing.size) blowing.clear();
      for (const j of jets) {
        if (j.t <= 0) continue;
        j.t -= dt;
        if (j.t <= 0) continue;
        const k = j.t / JET_S;
        turn.setFromUnitVectors(up, dir.set(j.dx, j.dy, j.dz));
        flames.setMatrixAt(f++, at.compose(pos.set(j.x, j.y, j.z), turn, size.set(0.13 * k, 1.25 - 0.5 * k, 0.13 * k)));
      }
      finish(pipes, n);
      finish(flames, f);
    },
    dispose() {
      for (const mesh of [pipes, flames]) { mesh.removeFromParent(); mesh.dispose(); }
      for (const item of [tube, cone, brass, fire]) item.dispose();
    },
  };
}
