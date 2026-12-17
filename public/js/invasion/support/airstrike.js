/**
 * AIRSTRIKE presentation: a painted strip on the ground, two jets screaming
 * over along the requested direction and the bombs falling from them onto the
 * impact points of `sup_air`. The explosions themselves are the server's `boom`s.
 */
import * as THREE from '../../vendor/three.module.js';
import { box, clamp01, cyl, drape, merge, mesh, paint, patch, smooth, tube } from './kit.js';

const SPEED = 145, ALTITUDE = 30, FALL = 1.05, THROW = 58;

function jetGeometries() {
  const skin = 0x8d949b, dark = 0x4d545b, glass = 0x1c252e;
  const wingShape = (points, thickness) => {
    const shape = new THREE.Shape();
    points.forEach(([x, z], i) => (i ? shape.lineTo(x, z) : shape.moveTo(x, z)));
    shape.closePath();
    return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false }).rotateX(Math.PI / 2);
  };
  const delta = [[0, -3], [1.2, -1.2], [6.6, 3.4], [6.6, 4.8], [1.1, 4.3], [-1.1, 4.3], [-6.6, 4.8], [-6.6, 3.4], [-1.2, -1.2]];
  const fin = side => {
    const shape = new THREE.Shape();
    [[2.6, 0.3], [5.6, 0.3], [6.1, 2.9], [4.9, 2.9]].forEach(([z, y], i) => (i ? shape.lineTo(z, y) : shape.moveTo(z, y)));
    shape.closePath();
    const g = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false }).rotateY(-Math.PI / 2);
    return paint(g.rotateZ(-side * 0.32).translate(side * 1.05, 0, 0), dark);
  };
  const body = merge([
    tube(0.78, 0.98, 10.5, 14, 0, 0, 0.6, skin),
    paint(new THREE.ConeGeometry(0.78, 4.2, 14).rotateX(-Math.PI / 2).translate(0, 0, -6.75), dark),
    paint(wingShape(delta, 0.24).translate(0, 0.05, 0), skin),
    paint(new THREE.SphereGeometry(1, 14, 10).scale(0.5, 0.5, 1.7).translate(0, 0.72, -3.6), glass),
    fin(1), fin(-1),
    box(1.1, 0.5, 3.6, 1.25, -0.25, 1.6, dark), box(1.1, 0.5, 3.6, -1.25, -0.25, 1.6, dark),
    cyl(0.12, 0.12, 0.6, 6, 3.6, -0.35, 2.6, dark), cyl(0.12, 0.12, 0.6, 6, -3.6, -0.35, 2.6, dark),
  ]);
  const glow = merge([
    tube(0.5, 0.5, 0.18, 14, 0.46, 0, 5.95, 0xff9a3c, 5), tube(0.5, 0.5, 0.18, 14, -0.46, 0, 5.95, 0xff9a3c, 5),
    paint(new THREE.ConeGeometry(0.42, 4.6, 10, 1, true).rotateX(Math.PI / 2).translate(0.46, 0, 8.3), 0xff7a22, 2.2),
    paint(new THREE.ConeGeometry(0.42, 4.6, 10, 1, true).rotateX(Math.PI / 2).translate(-0.46, 0, 8.3), 0xff7a22, 2.2),
  ]);
  return { body, glow };
}

function bombGeometry() {
  // Nose at +Z: Object3D.lookAt points +Z down the fall line.
  return merge([
    paint(new THREE.SphereGeometry(1, 10, 8).scale(0.3, 0.3, 1.05), 0x454b3a),
    paint(new THREE.CylinderGeometry(0.31, 0.31, 0.16, 10).rotateX(Math.PI / 2).translate(0, 0, 0.45), 0xd9a520),
    box(0.04, 0.78, 0.42, 0, 0, -1.0, 0x2b2f28), box(0.78, 0.04, 0.42, 0, 0, -1.0, 0x2b2f28),
  ]);
}

const STRIP_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform float time;
uniform float progress;
varying vec2 vP;
void main() {
  float u = abs( vP.x ), v = vP.y;
  float border = smoothstep( 0.9, 0.93, u ) * ( 1.0 - smoothstep( 0.97, 1.0, u ) );
  float chev = fract( - v * 4.0 - u * 0.55 + time * ( 1.2 + progress * 2.0 ) );
  float arrow = smoothstep( 0.0, 0.08, chev ) * ( 1.0 - smoothstep( 0.22, 0.34, chev ) ) * ( 1.0 - smoothstep( 0.78, 0.86, u ) );
  float ends = 1.0 - smoothstep( 0.9, 1.0, abs( v ) );
  float a = ( border * 0.95 + arrow * ( 0.4 + 0.45 * progress ) + 0.07 ) * ends * opacity;
  gl_FragColor = vec4( color, a );
}`;

const TRAIL_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
}`;
const TRAIL_FRAGMENT = `
uniform float opacity;
varying vec2 vUv;
void main() {
  float across = 1.0 - abs( vUv.x * 2.0 - 1.0 );
  float fade = pow( vUv.y, 1.7 );
  gl_FragColor = vec4( vec3( 0.93, 0.94, 0.96 ), across * across * fade * opacity * 0.55 );
}`;

function trailGeometry() {
  // Two crossed strips from the tail (uv.y = 1) 130 m back (uv.y = 0).
  const flat = new THREE.PlaneGeometry(2.6, 130).rotateX(-Math.PI / 2).translate(0, 0, 71);
  const tall = new THREE.PlaneGeometry(2.6, 130).rotateX(-Math.PI / 2).rotateZ(Math.PI / 2).translate(0, 0, 71);
  const out = new THREE.BufferGeometry();
  const position = [], uv = [], index = [];
  for (const [k, g] of [flat, tall].entries()) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      uv.push(g.attributes.uv.getX(i), 1 - (p.getZ(i) - 6) / 130);
    }
    for (const i of g.index.array) index.push(i + k * 4);
    g.dispose();
  }
  out.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(index);
  return out;
}

/** The jet with its contrail: { make() -> Group, dispose() }. The napalm run flies it too. */
export function createJetKit(materials) {
  const jet = jetGeometries(), trailGeo = trailGeometry();
  const trailMaterial = new THREE.ShaderMaterial({
    uniforms: { opacity: { value: 1 } }, vertexShader: TRAIL_VERTEX, fragmentShader: TRAIL_FRAGMENT,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  return {
    make() {
      const g = new THREE.Group();
      g.add(mesh(jet.body, materials.solid, false), mesh(jet.glow, materials.glow, false));
      const trail = mesh(trailGeo, trailMaterial, false);
      trail.renderOrder = 4;
      g.add(trail);
      g.scale.setScalar(1.15);
      g.traverse(o => { o.frustumCulled = false; });
      return g;
    },
    dispose() {
      jet.body.dispose(); jet.glow.dispose(); trailGeo.dispose(); trailMaterial.dispose();
    },
  };
}

export function createAirstrikes(ctx, root, materials) {
  const jets = createJetKit(materials), bombGeo = bombGeometry();
  const stripMaterial = () => new THREE.ShaderMaterial({
    uniforms: { color: { value: new THREE.Color(0xff4b2b) }, opacity: { value: 0 }, time: { value: 0 }, progress: { value: 0 } },
    vertexShader: `attribute vec2 local; varying vec2 vP; void main() { vP = local; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }`,
    fragmentShader: STRIP_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const runs = new Map();
  const dummy = new THREE.Object3D();

  function remove(serial) {
    const run = runs.get(serial);
    if (!run) return;
    runs.delete(serial);
    root.remove(run.group);
    run.bombs.dispose();
    run.strip.geometry.dispose();
    run.strip.material.dispose();
  }

  return {
    spawn([, serial, x, y, z, yaw256, ms, points], now) {
      if (!Array.isArray(points) || !points.length || runs.has(serial)) return;
      const yaw = yaw256 / 256 * Math.PI * 2, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const top = points.reduce((h, p) => Math.max(h, p[1]), y);
      const group = new THREE.Group();
      group.name = 'invasion-airstrike';
      const bombs = new THREE.InstancedMesh(bombGeo, materials.solid, points.length);
      bombs.frustumCulled = false;
      bombs.userData.noShadow = true;
      const strip = patch(stripMaterial(), 10, 44);
      drape(ctx, strip, x, y, z, 10.5, 39, yaw + Math.PI);
      const pair = [jets.make(), jets.make()];
      for (const j of pair) { j.rotation.order = 'YXZ'; j.rotation.y = yaw; }
      group.add(bombs, strip, ...pair);
      root.add(group);
      const last = points.reduce((t, p) => Math.max(t, p[3]), 0) / 1000;
      runs.set(serial, { group, bombs, strip, jets: pair, points, x, z, fx, fz, altitude: top + ALTITUDE,
        t0: now, hit: now + ms / 1000, last, landed: new Uint8Array(points.length) });
    },

    update(now) {
      for (const [serial, run] of runs) {
        const t = now - run.hit, total = run.hit - run.t0;
        if (t > Math.max(run.last + 3.2, 4.8)) { remove(serial); continue; }
        const u = run.strip.material.uniforms;
        u.time.value = now;
        u.progress.value = clamp01((now - run.t0) / Math.max(0.1, total));
        u.opacity.value = smooth((now - run.t0) * 4) * (1 - smooth((t - run.last * 0.5) / 0.9));
        run.strip.visible = u.opacity.value > 0.01;
        // The lead jet crosses the target centre a moment after the first bomb lands.
        for (let k = 0; k < run.jets.length; k++) {
          const j = run.jets[k], side = k ? 9 : -5;
          const along = SPEED * (t - 0.12) - (k ? 26 : 0);
          j.visible = along > -520 && along < 700;
          j.position.set(run.x + run.fx * along - run.fz * side, run.altitude + k * 3 + Math.max(0, along - 40) * 0.12,
            run.z + run.fz * along + run.fx * side);
          j.rotation.x = along > 40 ? Math.min(0.2, (along - 40) / 500) : 0;
          j.rotation.z = Math.sin(now * 1.3 + k * 2) * 0.05 + (along > 120 ? Math.min(0.55, (along - 120) / 260) * (k ? -1 : 1) : 0);
        }
        let falling = false;
        for (let i = 0; i < run.points.length; i++) {
          const [bx, by, bz, ms] = run.points[i], s = (t - ms / 1000 + FALL) / FALL;
          if (s <= 0 || s >= 1) {
            dummy.scale.setScalar(0);
            dummy.position.set(bx, by, bz);
            if (s >= 1 && !run.landed[i]) {
              run.landed[i] = 1;
              ctx.fx?.emit('ember', [bx, by + 0.6, bz], { count: 14, scale: 1.8, speed: 2 });
              if (i % 3 === 0) {
                ctx.fx?.emit('smokeColumn', [bx, by + 1, bz], { count: 2, scale: 0.9 });
                ctx.particles?.addEmitter?.({ kind: 'fire', pos: [bx, by + 0.3, bz], rate: 12, until: 2.6, params: { scale: 1.7 } });
              }
            }
          } else {
            falling = true;
            const carry = 1 - Math.pow(1 - s, 1.5), back = THROW * (1 - carry), h = run.altitude - by - 1;
            dummy.position.set(bx - run.fx * back, by + h * (1 - s * s), bz - run.fz * back);
            const vh = THROW * 1.5 * Math.sqrt(1 - s);
            dummy.scale.setScalar(1.35);
            dummy.lookAt(dummy.position.x + run.fx * vh, dummy.position.y - h * 2 * s, dummy.position.z + run.fz * vh);
          }
          dummy.updateMatrix();
          run.bombs.setMatrixAt(i, dummy.matrix);
        }
        run.bombs.visible = falling;
        run.bombs.instanceMatrix.needsUpdate = true;
      }
    },

    warm(group) {
      const b = new THREE.InstancedMesh(bombGeo, materials.solid, 1);
      group.add(jets.make(), b, patch(stripMaterial(), 1, 1));
    },
    clear() { for (const serial of [...runs.keys()]) remove(serial); },
    count() { return runs.size; },
    dispose() {
      this.clear();
      jets.dispose();
      bombGeo.dispose();
    },
  };
}
