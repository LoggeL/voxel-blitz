/**
 * How shooting an Iron Choir unit feels. The server tags a unit `hit` event with `uf` (shared/invasion/hit-fx.js):
 *   'weak'   an open weak point took it: bright orange core burst, hot sparks, embers
 *   'part'   a breakable part took damage: a smaller gold burst and sparks
 *   'armor'  plating ate most of the shot: grey sparks and streaks glancing off the plate
 *   'block'  a closed weak point or shield stopped it: a cold ring flash and a few steel sparks, no streaks
 * A part that comes off (UnitView.onBreak) gets a large flash, a shock ring and a spark fountain
 * on top of the router's chips and smoke. Hitmarker and damage number stay with combat/feedback.js,
 * which picks their tone from the same `uf`; this module only adds the Invasion colours for them.
 */
import { isUnitId } from '../../../../shared/invasion/wire.js';
import { UNIT_FX } from '../../../../shared/invasion/hit-fx.js';

const POOL = 64;
const FX_KINDS = new Set(Object.values(UNIT_FX));
const MERGE_S = 0.05;      // pellets and fast fire on one spot share one burst
const MERGE_M = 0.7;

const VERTEX = `
attribute vec4 aAt;
attribute vec4 aLook;
varying vec2 vUv;
varying vec4 vLook;
void main() {
  vUv = position.xy;
  vLook = aLook;
  vec4 mv = modelViewMatrix * vec4( aAt.xyz, 1.0 );
  // Pulled toward the eye at constant apparent size, so the plate under the hit does not cut the flash.
  float dist = max( length( mv.xyz ), 1e-4 );
  float pull = min( aAt.w * 0.9, dist * 0.5 );
  float keep = 1.0 - pull / dist;
  mv.xyz *= keep;
  mv.xy += position.xy * aAt.w * keep;
  gl_Position = projectionMatrix * mv;
}`;
const FRAGMENT = `
varying vec2 vUv;
varying vec4 vLook;
void main() {
  float k = vLook.x, d = length( vUv );
  if ( d > 1.0 ) discard;
  float fade = ( 1.0 - k ) * ( 1.0 - k );
  vec3 color;
  float a;
  if ( vLook.z > 0.5 ) {
    float t = ( d - mix( 0.2, 0.9, 1.0 - fade ) ) / ( 0.05 + 0.09 * k );
    a = exp( -t * t ) * fade * 0.85;
    color = mix( vec3( 1.5, 1.05, 0.55 ), vec3( 1.3, 0.38, 0.04 ), k );
    // w: a cold ring, the shield flicker of a blocked shot.
    color = mix( color, mix( vec3( 0.8, 0.95, 1.25 ), vec3( 0.3, 0.4, 0.75 ), k ), vLook.w );
  } else {
    float q = d / mix( 0.45, 1.0, sqrt( k ) );
    float core = exp( -q * q * 9.0 );
    float halo = exp( -q * q * 2.6 ) * 0.55;
    float ang = atan( vUv.y, vUv.x ) + vLook.y * 6.2831853;
    float rays = pow( abs( cos( ang * 3.0 ) ), 14.0 ) * exp( -q * 2.4 ) * 0.8;
    a = ( core + halo + rays ) * fade * ( 1.0 - smoothstep( 0.82, 1.0, d ) );
    color = mix( vec3( 1.6, 0.5, 0.05 ), vec3( 1.7, 1.45, 1.0 ), core );
  }
  gl_FragColor = vec4( color, min( a, 1.0 ) );
}`;

/** Additive camera-facing flashes and shock rings, one instanced draw call. */
class Bursts {
  constructor(THREE, parent) {
    this.items = [];
    const geometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(2, 2);
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute('position', quad.getAttribute('position'));
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 4), 4);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(POOL * 4), 4);
    this.at.setUsage(THREE.DynamicDrawUsage);
    this.look.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aAt', this.at);
    geometry.setAttribute('aLook', this.look);
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'invasion-weakpoint-bursts';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.userData.noShadow = true;
    this.mesh.visible = false;
    parent?.add(this.mesh);
  }

  add(x, y, z, size, life, ring = false, cold = false) {
    if (this.items.length >= POOL) this.items.shift();
    this.items.push({ x, y, z, size, life, ring: ring ? 1 : 0, cold: cold ? 1 : 0, age: 0, seed: Math.random() });
  }

  update(dt) {
    const items = this.items, mesh = this.mesh;
    if (!items.length && !mesh.visible) return;
    let n = 0;
    for (const item of items) {
      // A burst is drawn at least once at full strength, however long the frame was.
      const k = item.age / item.life;
      if (k >= 1) continue;
      const a = this.at.array, l = this.look.array, o = n * 4;
      a[o] = item.x; a[o + 1] = item.y; a[o + 2] = item.z; a[o + 3] = item.size;
      l[o] = k; l[o + 1] = item.seed; l[o + 2] = item.ring; l[o + 3] = item.cold;
      item.age += dt;
      items[n++] = item;
    }
    items.length = n;
    mesh.geometry.instanceCount = n;
    mesh.visible = n > 0;
    if (n) { this.at.needsUpdate = true; this.look.needsUpdate = true; }
  }

  dispose() {
    this.items.length = 0;
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export function create(ctx) {
  const bursts = new Bursts(ctx.THREE, ctx.root);
  const recent = new Map();
  let clock = 0;
  ctx.fx?.registerStyle?.('ricochet', { color: '#c4c9d1', width: 1.1, len: 2.6 });

  let link = null;
  if (typeof document !== 'undefined' && document.head) {
    link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/invasion-weakpoints.css';
    document.head.appendChild(link);
  }

  // Flashes keep some size on screen at range.
  const reach = (x, y, z) => {
    const eye = ctx.camera?.position;
    return eye ? clamp(Math.hypot(x - eye.x, y - eye.y, z - eye.z) / 26, 1, 3) : 1;
  };

  function fresh(key, x, y, z) {
    const last = recent.get(key);
    if (last && clock - last.t < MERGE_S && Math.hypot(x - last.x, y - last.y, z - last.z) < MERGE_M) return false;
    if (recent.size > 160) recent.clear();
    recent.set(key, { t: clock, x, y, z });
    return true;
  }

  function weak(x, y, z, damage) {
    const fx = ctx.fx, far = reach(x, y, z);
    const power = clamp(0.75 + Math.sqrt(Math.max(0, damage)) / 14, 0.8, 1.9);
    bursts.add(x, y, z, 0.6 * power * far, 0.28);
    if (damage >= 60) bursts.add(x, y, z, 1.05 * power * far, 0.34, true);
    if (!fx) return;
    fx.sparks(x, y, z, Math.round(11 * power), { color: 0xff6a12, speed: 9, size: 1.2, life: 0.42 });
    fx.sparks(x, y, z, 4, { color: 0xffe2a8, speed: 5, size: 0.85, life: 0.2 });
    fx.emit('ember', [x, y, z], { count: Math.round(3 * power), scale: 0.45 });
  }

  function part(x, y, z, damage) {
    const fx = ctx.fx, far = reach(x, y, z);
    const power = clamp(0.7 + Math.sqrt(Math.max(0, damage)) / 18, 0.75, 1.5);
    bursts.add(x, y, z, 0.42 * power * far, 0.22);
    if (!fx) return;
    fx.sparks(x, y, z, Math.round(7 * power), { color: 0xffd24a, speed: 8, size: 1, life: 0.34 });
  }

  function block(x, y, z) {
    const fx = ctx.fx, far = reach(x, y, z);
    bursts.add(x, y, z, 0.5 * far, 0.2, true, true);
    fx?.sparks(x, y, z, 4, { color: 0xc3ccd8, speed: 5, size: 0.7, life: 0.2 });
  }

  function armor(x, y, z, event) {
    const fx = ctx.fx;
    if (!fx) return;
    fx.sparks(x, y, z, 8, { color: 0xaab0ba, speed: 10, size: 0.75, life: 0.26 });
    const eye = ctx.camera?.position;
    let sx, sy, sz;
    if (event.attacker !== ctx.selfId && Array.isArray(event.from)) { sx = event.from[0]; sy = y; sz = event.from[1]; }
    else if (eye) { sx = eye.x; sy = eye.y; sz = eye.z; }
    else return;
    let dx = x - sx, dy = y - sy, dz = z - sz;
    let len = Math.hypot(dx, dy, dz);
    if (!(len > 0.05)) return;
    dx /= len; dy /= len; dz /= len;
    // The plate's normal is approximated by the direction out of the unit's middle.
    const unit = ctx.units?.get(event.victim);
    let nx = -dx, ny = -dy, nz = -dz;
    if (unit) {
      const ox = x - unit.x, oy = (y - unit.y - unit.def.height * 0.5) * 0.5, oz = z - unit.z;
      const ol = Math.hypot(ox, oy, oz);
      if (ol > 0.05 && ox * dx + oy * dy + oz * dz < 0) { nx = ox / ol; ny = oy / ol; nz = oz / ol; }
    }
    const into = 2 * (dx * nx + dy * ny + dz * nz);
    for (let i = 0; i < 2; i++) {
      let rx = dx - into * nx + (Math.random() - 0.5) * 0.9;
      let ry = dy - into * ny + Math.random() * 0.7;
      let rz = dz - into * nz + (Math.random() - 0.5) * 0.9;
      len = Math.hypot(rx, ry, rz) || 1;
      rx *= 2.6 / len; ry *= 2.6 / len; rz *= 2.6 / len;
      fx.tracer([x, y, z], [x + rx, y + ry, z + rz], 'ricochet', { flash: false });
    }
  }

  function pop(unit, x, y, z) {
    const fx = ctx.fx, far = reach(x, y, z);
    const big = clamp(unit.def.height / 2, 1, 4);
    bursts.add(x, y, z, (1.3 + big * 0.55) * far, 0.55);
    bursts.add(x, y, z, (2.2 + big * 0.85) * far, 0.65, true);
    if (!fx) return;
    fx.sparks(x, y, z, Math.round(24 * big), { color: 0xff7a1a, speed: 11 + big, size: 1.3, life: 0.75 });
    fx.sparks(x, y, z, Math.round(9 * big), { color: 0xfff0c8, speed: 16, size: 0.95, life: 0.35 });
    fx.shards(x, y, z, Math.round(9 * big), 0.09 + big * 0.04);
    fx.emit('fire', [x, y, z], { count: Math.round(2 * big), scale: 0.45 * big });
    fx.emit('ember', [x, y, z], { count: Math.round(9 * big), scale: 0.65 * big });
    fx.shakeAt(x, y, z, 1.5 + big);
  }

  // Chained after the router's handler, which owns the chips and smoke.
  const units = ctx.units, previous = units?.onBreak ?? null;
  const onBreak = (unit, zoneId, point) => {
    previous?.(unit, zoneId, point);
    pop(unit, point[0], point[1], point[2]);
  };
  if (units) units.onBreak = onBreak;

  return {
    update(dt) {
      clock += dt;
      bursts.update(dt);
    },
    onGameEvent(event) {
      if (event.kind !== 'hit' || !event.uf || !isUnitId(event.victim)) return;
      const x = Number(event.vx), y = Number(event.vy), z = Number(event.vz);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      if (!FX_KINDS.has(event.uf)) return;
      if (!fresh(`${event.uf}:${event.victim}`, x, y, z)) return;
      const damage = Number(event.dmg) || 0;
      if (event.uf === UNIT_FX.WEAK) weak(x, y, z, damage);
      else if (event.uf === UNIT_FX.PART) part(x, y, z, damage);
      else if (event.uf === UNIT_FX.BLOCK) block(x, y, z);
      else armor(x, y, z, event);
    },
    dispose() {
      if (units && units.onBreak === onBreak) units.onBreak = previous;
      bursts.dispose();
      recent.clear();
      link?.remove();
    },
  };
}
