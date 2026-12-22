/**
 * What a living Iron Choir unit shows of the shots it took.
 *
 *   marks    torn holes with a glowing inside, on the plate the shot hit; more hits there tear it wider.
 *            They hang on the model part, so a corpse and a piece of scrap keep theirs.
 *   burn     every part darkens with the damage it took itself, on top of the unit's overall soot
 *   plates   at three thresholds of the unit's health a plate comes off for good: a wide hole where the unit
 *            was last hit, torn plating in the air, and the loose parts of the model (SHED) one after the other
 *
 * All marks of the field are one instanced draw with the units' own material. Hits are queued by view.hit()
 * and resolved after the unit was posed, so a hit costs no pose of its own.
 */
import * as THREE from '../../vendor/three.module.js';
import { byLoad } from '../../engine/load-level.js';
import { merge } from './kit.js';

export const BATTLE = Object.freeze({
  thresholds: Object.freeze([0.7, 0.45, 0.2]),
  capacity: 360,                         // marks drawn per frame over the whole field
  marks: Object.freeze({ light: 4, medium: 7, heavy: 14, siege: 22 }),
  queue: 5,                              // hits of one unit resolved per frame
  minAngle: 0.0035,                      // a mark smaller than this (radius / distance) is not drawn
  corpseSeconds: 2.2,                    // how long the holes of a dead unit keep glowing
});

/** Parts that are neither a hit zone nor needed to read the unit: they fall off in this order. */
export const SHED = Object.freeze({
  acolyte: ['cloth', 'foreL', 'tabard'], scythe: ['sash'], hound: ['hackle', 'tail1'], warden: ['cape', 'tabard'],
  cantor: ['tabard'], deacon: ['tails', 'tabard'], bellringer: ['foreL'], zealot: ['foreL'], templar: ['tabard'], mason: ['clamp'], vigil: ['doorR', 'vents'],
  stilt: ['banner', 'mast'], ark: ['bannerR', 'doorL', 'bannerL', 'doorR'], seraph: ['bannerL', 'bannerR'],
  plowshare: ['flapL', 'banner', 'flapR'], abbot: ['banners', 'coax'],
  cathedral: ['bannerL', 'pipesR', 'bannerR', 'pipesL'], basilica: ['bannerR', 'bannerL', 'chains'], refectory: ['doorR', 'bell'],
});

const BURN_EDGE = 'unitBurn * 2.5';
const SOOT_EVEN = 'unitScorch * ( vSurf.w > 0.5 ? 0.9 : 0.72 )';
/**
 * Soot on the unit material (kit.js) in patches that grow together instead of an even grey: at a third of the
 * scorch channel single plates are black, at 1 the unit is charcoal. What dissolves while it is sooted crumbles
 * with a faint ember edge, not with the white-hot one. Applied once, before the first compile.
 */
export function patchSoot(material) {
  const base = material.onBeforeCompile, key = material.customProgramCacheKey?.() ?? 'invasion-unit';
  material.onBeforeCompile = function (shader, renderer) {
    base?.call(this, shader, renderer);
    if (!shader.fragmentShader.includes(SOOT_EVEN) || !shader.fragmentShader.includes('#include <packing>')) return;
    shader.fragmentShader = shader.fragmentShader.replace(SOOT_EVEN, '( vSurf.w > 0.5 ? unitScorch * 0.9 : unitSoot( vUnitLocal, unitScorch ) )')
      .replace(BURN_EDGE, 'unitBurn * mix( 2.5, 0.12, min( 1.0, unitScorch * 1.6 ) )')
      .replace('#include <packing>', `#include <packing>
float sootNoise( vec3 p ) {
  vec3 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( unitHash( i ), unitHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( unitHash( i + vec3( 0, 1, 0 ) ), unitHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( unitHash( i + vec3( 0, 0, 1 ) ), unitHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( unitHash( i + vec3( 0, 1, 1 ) ), unitHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
float unitSoot( vec3 p, float k ) {
  if ( k < 0.01 ) return 0.0;
  float n = 0.68 * sootNoise( p * 3.7 + 11.3 ) + 0.32 * sootNoise( p * 12.0 + 3.1 );
  return 0.93 * smoothstep( n - 0.1, n + 0.38, k * 1.25 ) + 0.12 * k * ( 1.0 - k );
}`);
  };
  material.customProgramCacheKey = () => `${key}-soot`;
  return material;
}

const _m = new THREE.Matrix4(), _inverse = new THREE.Matrix4(), _p = new THREE.Vector3(), _n = new THREE.Vector3(), _k = new THREE.Vector3();
const _q = new THREE.Quaternion(), _roll = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
const _look = new Float32Array(4);
const _near = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 1 };

/**
 * A hole torn into plating, about 1 in radius, facing +Z: soot that thins out at the rim's jags, a fire inside
 * that fades outwards (glow is a vertex value of the unit material) and buckled lips on some of the rim.
 */
function holeGeometry() {
  let seed = 11;
  const rand = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 17, rim = [], position = [], color = [], surf = [];
  for (let i = 0; i < N; i++) {
    const a = (i + rand() * 0.7) / N * Math.PI * 2;
    rim.push([a, (0.56 + rand() * 0.44) * (1 - 0.3 * Math.sin(a) ** 2), 0.3 + rand() * 0.35]);
  }
  // rgb (linear), roughness, metalness, glow, kind
  const hot = [1, 0.3, 0.02, 0.5, 0, 2.1, 1], ember = [0.32, 0.035, 0.004, 0.8, 0, 0.75, 1], black = [0.009, 0.008, 0.008, 0.95, 0, 0, 1];
  const steel = [0.055, 0.06, 0.075, 0.45, 0.5, 0, 0], bone = [0.42, 0.38, 0.3, 0.6, 0.05, 0, 0];
  const at = (i, k, z) => { const [a, r] = rim[(i + N) % N]; return [Math.cos(a) * r * k, Math.sin(a) * r * k, z]; };
  const vertex = (p, look) => { position.push(...p); color.push(look[0], look[1], look[2]); surf.push(look[3], look[4], look[5], look[6]); };
  const tri = (a, la, b, lb, c, lc, both = false) => {
    vertex(a, la); vertex(b, lb); vertex(c, lc);
    if (both) { vertex(a, la); vertex(c, lc); vertex(b, lb); }
  };
  for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, ki = rim[i][2], kj = rim[j][2];
    tri([0.06, -0.03, 0.08], hot, at(i, ki * 0.6, 0.075), ember, at(j, kj * 0.6, 0.075), ember);
    tri(at(i, ki * 0.6, 0.075), ember, at(i, ki + 0.15, 0.06), black, at(j, kj + 0.15, 0.06), black);
    tri(at(i, ki * 0.6, 0.075), ember, at(j, kj + 0.15, 0.06), black, at(j, kj * 0.6, 0.075), ember);
    tri(at(i, ki + 0.15, 0.06), black, at(i, 1, 0.02), black, at(j, 1, 0.02), black);
    tri(at(i, ki + 0.15, 0.06), black, at(j, 1, 0.02), black, at(j, kj + 0.15, 0.06), black);
    if (i % 7 > 3 || rand() < 0.3) continue;
    const [a0, r0] = rim[i], [a1, r1] = rim[j], am = a0 + ((a1 - a0 + Math.PI * 2) % (Math.PI * 2)) * (0.2 + rand() * 0.6);
    const r = (r0 + r1) / 2 * (0.8 + rand() * 0.45), look = rand() < 0.5 ? steel : bone;
    tri(at(i, 1.02, 0), black, at(j, 1.02, 0), black, [Math.cos(am) * r, Math.sin(am) * r, 0.12 + rand() * 0.24], look, true);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('surf', new THREE.Float32BufferAttribute(surf, 4));
  geometry.computeVertexNormals();
  return merge([geometry]);
}

export class BattleDamage {
  constructor(material, group) {
    this.group = group;
    this.geometry = holeGeometry();
    this.mesh = new THREE.InstancedMesh(this.geometry, material, BATTLE.capacity);
    this.mesh.name = 'invasion:marks';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.userData.noShadow = true;
    this.fx = new THREE.InstancedBufferAttribute(new Float32Array(BATTLE.capacity * 4), 4);
    this.fx.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('instanceFx', this.fx);
    this.count = this.mesh.count = 0;
    this.changed = false;
    this.mesh.visible = false;
    group.add(this.mesh);
  }

  /** Queue one `hit` event ({ vx, vy, vz, dmg, uf }) of a presented unit. */
  hit(unit, event, clock) {
    const { vx, vy, vz } = event;
    if (!Number.isFinite(vx) || !Number.isFinite(vy) || !Number.isFinite(vz)) return;
    unit.hits ??= [];
    if (unit.hits.length < BATTLE.queue) unit.hits.push({ x: vx, y: vy, z: vz, share: Math.max(0, Number(event.dmg) || 0) / Math.max(1, unit.def.hp), uf: event.uf ?? null, at: clock });
  }

  /** The drawn part nearest to a world point, from the pose in type.world. */
  _partAt(unit, type, x, y, z) {
    let best = -1, bd = Infinity;
    for (let i = 0; i < type.parts.length; i++) {
      if (type.hidden[i] || unit.broken?.has(i)) continue;
      const part = type.parts[i];
      _p.copy(part.centre).applyMatrix4(type.world[i]);
      const r = part.radius * (unit.scale || 1), d = Math.hypot(_p.x - x, _p.y - y, _p.z - z) / r + r * 0.02;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  /** Tear a hole of `size` metres at a world point, or widen the one that is there. Returns its world place in `out`. */
  _tear(unit, type, i, x, y, z, size, out = null) {
    _inverse.copy(type.world[i]).invert();
    _p.set(x, y, z).applyMatrix4(_inverse);
    type.surfaceNear(i, _p.x, _p.y, _p.z, _near);
    unit.marks ??= [];
    const limit = type.parts[i].radius * 0.5, cap = type.def.height * (type.def.armor === 'light' || type.def.armor === 'medium' ? 0.065 : 0.1) + 0.05;
    const s = Math.min(size / (unit.scale || 1), limit, cap);
    let mark = null;
    for (const m of unit.marks) if (m.i === i && Math.hypot(m.x - _near.x, m.y - _near.y, m.z - _near.z) < (m.size + s) * 0.75) { mark = m; break; }
    if (mark) mark.size = Math.min(limit, cap, Math.hypot(mark.size, s * 0.8));
    else {
      mark = { i, x: _near.x, y: _near.y, z: _near.z, nx: _near.nx, ny: _near.ny, nz: _near.nz, size: s, roll: Math.random() * 6.28, heat: 0, matrix: new THREE.Matrix4() };
      const most = BATTLE.marks[unit.def.armor] ?? 5;
      // Full: the smallest hole makes room.
      if (unit.marks.length >= most) unit.marks.splice(unit.marks.reduce((a, m, k, l) => (m.size < l[a].size ? k : a), 0), 1);
      unit.marks.push(mark);
    }
    mark.heat = 1;
    _n.set(mark.nx, mark.ny, mark.nz);
    if (_n.lengthSq() < 0.1) _n.set(0, 1, 0);
    _q.setFromUnitVectors(Z, _n.normalize()).multiply(_roll.setFromAxisAngle(Z, mark.roll));
    mark.matrix.compose(_p.set(mark.x, mark.y, mark.z), _q, _k.setScalar(mark.size));
    if (out) {
      _p.set(mark.x, mark.y, mark.z).applyMatrix4(type.world[i]);
      out.x = _p.x; out.y = _p.y; out.z = _p.z;
      _n.transformDirection(type.world[i]);
      out.nx = _n.x; out.ny = _n.y; out.nz = _n.z;
    }
    return mark;
  }

  /** Work off a unit's queued hits against the pose that was just evaluated. */
  resolve(unit, type) {
    if (!unit.hits?.length) return;
    unit.burn ??= new Float32Array(type.parts.length);
    for (const hit of unit.hits) {
      const i = this._partAt(unit, type, hit.x, hit.y, hit.z);
      if (i < 0) continue;
      unit.hitPart = i;
      unit.hitX = hit.x; unit.hitY = hit.y; unit.hitZ = hit.z;
      if (hit.uf === 'block') continue;
      const armor = hit.uf === 'armor';
      unit.burn[i] = Math.min(0.85, unit.burn[i] + hit.share * (armor ? 0.5 : 1.1));
      if (!armor || hit.share > 0.02) this._tear(unit, type, i, hit.x, hit.y, hit.z, (0.05 + 0.26 * Math.sqrt(hit.share)) * Math.sqrt(unit.def.height / 2));
    }
    unit.hits.length = 0;
  }

  /**
   * The plate a unit loses at a health threshold. `out` gets the world place of the hole; returns the model
   * part to drop with it, or -1.
   */
  plateOff(unit, type, step, out) {
    let i = unit.hitPart ?? -1, x = unit.hitX, y = unit.hitY, z = unit.hitZ;
    if (i < 0 || type.hidden[i] || unit.broken?.has(i) || step > 0 && Math.random() < 0.4) {
      // Nowhere in particular: one of the big plates, on its upper half.
      const big = type.bySize.filter(k => !type.hidden[k] && !unit.broken?.has(k)).slice(0, 4);
      if (!big.length) return -1;
      i = big[Math.floor(Math.random() * big.length)];
      const box = type.parts[i].geometry.boundingBox;
      _p.set(Math.random() < 0.5 ? box.min.x : box.max.x, box.min.y + (box.max.y - box.min.y) * (0.45 + Math.random() * 0.5),
        box.min.z + (box.max.z - box.min.z) * Math.random()).applyMatrix4(type.world[i]);
      x = _p.x; y = _p.y; z = _p.z;
    }
    unit.burn ??= new Float32Array(type.parts.length);
    unit.burn[i] = Math.min(0.9, unit.burn[i] + 0.3);
    this._tear(unit, type, i, x, y, z, (0.17 + 0.03 * step) * Math.sqrt(unit.def.height / 2) * 1.3, out);
    const loose = SHED[type.def.id];
    unit.shedAt ??= 0;
    while (loose && unit.shedAt < loose.length) {
      const part = type.index.get(loose[unit.shedAt++]);
      if (part !== undefined && !type.hidden[part] && !unit.broken?.has(part)) return part;
    }
    return -1;
  }

  begin() { this.count = 0; }

  _push(matrix, mark, glow, dissolve, scorch) {
    if (this.count >= byLoad(BATTLE.capacity, 240, 160, 100)) return;
    const e = _m.multiplyMatrices(matrix, mark.matrix).elements, m = this.mesh.instanceMatrix.array, a = this.fx.array;
    const at = this.count * 16, o = this.count++ * 4;
    _look[1] = glow; _look[2] = dissolve; _look[3] = scorch;
    // The holes in what lies still are the same as in the last frame, and then nothing is sent.
    for (let j = 0; j < 16; j++) { const v = Math.fround(e[j]); if (m[at + j] !== v) { m[at + j] = v; this.changed = true; } }
    for (let j = 0; j < 4; j++) if (a[o + j] !== _look[j]) { a[o + j] = _look[j]; this.changed = true; }
  }

  /** The holes of a unit drawn from type.world. `glow` 0 = cold. */
  draw(unit, type, dt, dist, glow, dissolve = 0) {
    for (const mark of unit.marks) {
      if (mark.heat > 0) mark.heat = Math.max(0, mark.heat - dt * 0.8);
      if (type.hidden[mark.i] || unit.broken?.has(mark.i)) continue;
      if (dist > 8 && mark.size * (unit.scale || 1) < dist * BATTLE.minAngle * byLoad(1, 1.3, 1.7, 2.2)) continue;
      this._push(type.world[mark.i], mark, glow * (0.75 + mark.heat * 1.5), dissolve, 0);
    }
  }

  /** The holes a thrown part carries along. */
  drawOn(body, glow, dissolve) {
    for (const mark of body.marks) this._push(body.matrix, mark, glow, dissolve, 0);
  }

  end() {
    const { mesh, count } = this;
    mesh.count = count;
    mesh.visible = count > 0;
    if (!count) return 0;
    if (!this.changed) return 1;
    this.changed = false;
    for (const attribute of [mesh.instanceMatrix, this.fx]) {
      const [pending] = attribute.updateRanges, floats = count * attribute.itemSize;
      if (pending) pending.count = Math.max(pending.count, floats); else attribute.addUpdateRange(0, floats);
      attribute.needsUpdate = true;
    }
    return 1;
  }

  dispose() {
    this.group.remove(this.mesh);
    this.mesh.dispose();
    this.geometry.dispose();
  }
}
