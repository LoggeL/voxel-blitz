/**
 * Drop pods (server/modes/conquest/invasion/droppods.js). The falling pod is a unit and draws itself
 * (units/models/pod.js); this adds the marker beam over the ring where it will land, the blow of the landing, and the
 * empty shells that stay as cover.
 *
 *   ['telegraph', x, y, z, radius, ms, 'pod', key]   ring and beam
 *   ['boom', x, y, z, radius, 'pod']                 landing
 *   ['pod_shell', id, x, y, z, yaw256]               an empty shell, every 5 s
 *   ['pod_gone', id]                                 it is destroyed
 */
import * as THREE from '../../vendor/three.module.js';
import { Poser, UnitType } from '../units/view.js';
import { openBrakes, openDoors, podParts } from '../units/models/pod.js';

const BEAMS = 8, BEAM_H = 90, SHELLS = 16, STALE_S = 16;
const POD_AMBER = '#ff5a1e';

const VERTEX = `
varying vec2 vAt;
varying vec3 vN;
varying vec3 vV;
void main() {
  vAt = vec2( 0.0, position.y );
  vec4 mv = modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
  vN = normalMatrix * vec3( position.x, 0.0, position.z );
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = `
uniform float uTime;
varying vec2 vAt;
varying vec3 vN;
varying vec3 vV;
void main() {
  float core = pow( abs( dot( normalize( vN ), normalize( vV ) ) ), 1.6 );
  float fall = 0.7 + 0.3 * sin( vAt.y * 60.0 + uTime * 16.0 );
  float fade = pow( max( 1.0 - vAt.y, 0.0 ), 1.4 );
  gl_FragColor = vec4( vec3( 1.0, 0.3, 0.08 ) * 1.6, core * fall * fade * 0.6 );
}`;

/** The pose of an empty shell: doors down, brakes out, nearly dark. */
const SHELL_MODEL = {
  id: 'pod-shell',
  build: ({ geo }) => ({ parts: podParts(geo) }),
  pose(p) { openDoors(p, 1); openBrakes(p, 1); p.glowAll(0.12); },
};

export function create(ctx) {
  const group = new THREE.Group();
  group.name = 'invasion-droppods';
  ctx.root?.add(group);
  const shadows = ctx.app?.worldview?.dynamicShadows;
  shadows?.addCasterRoot(group);

  const time = { value: 0 };
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true).translate(0, 0.5, 0);
  const material = new THREE.ShaderMaterial({ uniforms: { uTime: time }, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true,
    depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
    blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const beamMesh = new THREE.InstancedMesh(geometry, material, BEAMS);
  beamMesh.count = 0;
  beamMesh.visible = false;
  beamMesh.frustumCulled = false;
  beamMesh.userData.noShadow = true;
  beamMesh.renderOrder = 4;
  group.add(beamMesh);
  const beams = [], matrix = new THREE.Matrix4();

  ctx.fx?.registerStyle?.('pod', { color: POD_AMBER, blast: 'shell' });

  const shells = new Map(), poser = new Poser();
  let type = null, clock = 0, dirty = false, smokeAt = 0;

  function drawShells() {
    dirty = false;
    type ??= new UnitType({ id: 'pod-shell', height: 5.4, radius: 2, zones: [] }, SHELL_MODEL, ctx.units.material, group);
    type.begin();
    for (const s of shells.values()) {
      type.evaluate(poser, {}, 0, s.x, s.y, s.z, s.yaw);
      for (let i = 0; i < type.parts.length; i++) type.push(i, type.world[i], 0, 0.12, 0, 0.55);
    }
    type.end();
  }

  const handlers = {
    telegraph([, x, y, z, radius, ms, style]) {
      if (style !== 'pod' || ![x, y, z].every(Number.isFinite)) return;
      if (beams.length >= BEAMS) beams.shift();
      beams.push({ x, y, z, r: Math.max(0.5, radius * 0.13), t: 0, life: Math.max(0.3, ms / 1000) });
    },
    boom([, x, y, z, , style]) {
      if (style !== 'pod') return;
      ctx.fx?.emit?.('dust', [x, y + 0.4, z], { count: 26, scale: 3.4 });
      ctx.fx?.emit?.('smoke', [x, y + 1, z], { count: 10, scale: 2.2 });
      ctx.fx?.emit?.('ember', [x, y + 1, z], { count: 26, scale: 1.8 });
      ctx.fx?.shards?.(x, y + 0.6, z, 26, 0.2);
      ctx.fx?.shakeAt?.(x, y, z, 9);
    },
    pod_shell([, id, x, y, z, yaw]) {
      if (![x, y, z].every(Number.isFinite)) return;
      const had = shells.get(id);
      if (had) { had.last = clock; return; }
      if (shells.size >= SHELLS) shells.delete(shells.keys().next().value);
      shells.set(id, { x, y, z, yaw: (yaw || 0) * Math.PI / 128, born: clock, last: clock });
      dirty = true;
    },
    pod_gone([, id]) {
      const s = shells.get(id);
      if (!s) return;
      shells.delete(id);
      dirty = true;
      ctx.fx?.shards?.(s.x, s.y + 2.4, s.z, 40, 0.24);
      ctx.fx?.emit?.('smoke', [s.x, s.y + 2, s.z], { count: 10, scale: 2 });
    },
  };

  return {
    shells, beams,
    update(dt) {
      clock += dt;
      time.value = clock % 3600;
      let n = 0;
      for (let i = beams.length - 1; i >= 0; i--) {
        const b = beams[i];
        b.t += dt;
        if (b.t >= b.life) { beams.splice(i, 1); continue; }
        // Wide and faint at first, a hard thin line when it is about to hit.
        const k = b.t / b.life, r = b.r * (1.25 - 0.8 * k) * Math.min(1, b.t * 5);
        beamMesh.setMatrixAt(n++, matrix.makeScale(r, BEAM_H, r).setPosition(b.x, b.y, b.z));
      }
      if (n || beamMesh.count) { beamMesh.count = n; beamMesh.visible = n > 0; beamMesh.instanceMatrix.needsUpdate = true; }
      for (const [id, s] of shells) if (clock - s.last > STALE_S) { shells.delete(id); dirty = true; }
      if (dirty && ctx.units) drawShells();
      smokeAt -= dt;
      if (smokeAt > 0) return;
      smokeAt = 0.5;
      const eye = ctx.camera?.position;
      for (const s of shells.values()) {
        if (clock - s.born > 25 || (eye && (eye.x - s.x) ** 2 + (eye.z - s.z) ** 2 > 150 ** 2)) continue;
        ctx.fx?.emit?.('smoke', [s.x, s.y + 4.6, s.z], { count: 1, scale: 1.1 });
      }
    },
    onEvent(entry) { handlers[entry[0]]?.(entry); },
    dispose() {
      shadows?.removeCasterRoot(group);
      type?.dispose();
      beamMesh.dispose();
      geometry.dispose();
      material.dispose();
      group.parent?.remove(group);
    },
  };
}
