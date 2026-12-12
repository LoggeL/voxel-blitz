// QV-6 QUARRY. Three bounded draws for the room: real pieces of the voxel
// atlas, thin pressure fronts, and the two filaments streaming off the core.
// Only authoritative grabs and contacts spawn debris or change presentation.
import * as THREE from '../vendor/three.module.js';
import { ATLAS_SIZE, GRID, TILE_PX, paintTerrainLayers, tileColor } from '../engine/atlas.js';
import { canQuarryBlock, quarryProfile, stepQuarry, sweepQuarryWall } from '../../../shared/quarry-rules.js';
import { quarryGeometry, quarryTile } from './quarry-core.js';

const Z = new THREE.Vector3(0, 0, 1);
const PULL_TIME = 0.15; // QuarryMotion starts to seat the material at 120 ms.
const MAX_GRABS = 16, MAX_RIPPLES = 48, MAX_CORES = 384, MAX_FRONTS = 512;
const MAX_TAILS = 72, SEGMENTS = 16;
const smooth = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
const valid = v => v && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const point = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);

// Standalone weapon captures have no WorldView to lend them the terrain sheet.
function previewSheet() {
  const layers = paintTerrainLayers();
  const pixels = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  const bytes = TILE_PX * 4;
  for (let i = 0; i < layers.length; i += bytes) {
    const tile = Math.floor(i / (bytes * TILE_PX));
    const row = Math.floor(tile / GRID) * TILE_PX + (i / bytes) % TILE_PX;
    pixels.set(layers.subarray(i, i + bytes), row * ATLAS_SIZE * 4 + (tile % GRID) * bytes);
  }
  const map = new THREE.DataTexture(pixels, ATLAS_SIZE, ATLAS_SIZE);
  map.colorSpace = THREE.SRGBColorSpace;
  map.magFilter = THREE.NearestFilter;
  map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// UV strips on the held prop and the flight LOD have identical face order.
// The instance attribute selects the three layers without one draw per block.
function flyingCores(map) {
  const shape = quarryGeometry(true);
  shape.setAttribute('tiles', new THREE.InstancedBufferAttribute(new Float32Array(4 * MAX_CORES), 4)
    .setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.76,
    metalness: 0.075, emissive: 0x073a37, emissiveIntensity: 0.48 });
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'attribute vec4 tiles;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>', `#include <uv_vertex>
      float tile = uv.y < 0.33333 ? tiles.x : uv.y < 0.66667 ? tiles.y : tiles.z;
      vec2 uvCell = vec2(mod(tile, ${GRID}.0), floor(tile / ${GRID}.0));
      vec2 face = vec2(uv.x, fract(uv.y * 3.0));
      // Loose chips expose small islands of the parent tile. The mortar
      // and board seams should never shrink to fit the fragment.
      if (tiles.w > 0.) face = 0.84 * fract(tiles.w * vec2(0.273, 0.741)) + 0.16 * face;
      vMapUv = (uvCell + vec2(0.035) + 0.93 * face) / ${GRID}.0;
      ${map.flipY ? 'vMapUv.y = 1. - vMapUv.y;' : ''}`);
  };
  material.customProgramCacheKey = () => 'quarry:' + map.flipY;
  return new THREE.InstancedMesh(shape, material, MAX_CORES);
}

// The pressure ridge curves backwards around an annular crest. Seen from
// the side the trough has real depth; from behind the centre stays clear.
// The lightly darkened leading edge keeps it legible against a bright sky.
function pressureFronts() {
  const shape = new THREE.RingGeometry(0.53, 1.47, 64, 4);
  shape.setAttribute('wave', new THREE.InstancedBufferAttribute(new Float32Array(2 * MAX_FRONTS), 2)
    .setUsage(THREE.DynamicDrawUsage));
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    vertexShader: `
      attribute vec2 wave;
      varying vec4 crest;
      void main() {
        vec3 p = position;
        float offset = length(p.xy) - 1.;
        float a = atan(p.y, p.x) + wave.y;
        float turbulence = sin(5.*a + wave.y) * 0.58 + sin(9.*a - wave.y) * 0.29 + cos(15.*a) * 0.13;
        p.xy *= 1. + 0.07 * turbulence;
        p.z = -4. * offset * offset - 1.15 * abs(offset) + 0.085 * turbulence;
        float sparkle = 0.69 + 0.31 * sin(7. * a + 3. * turbulence);
        crest = vec4(offset, turbulence, wave.x, sparkle);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.);
      }
    `,
    fragmentShader: `
      varying vec4 crest;
      void main() {
        float t = crest.x;
        float turbulence = crest.y;
        float blur = clamp(fwidth(t), 0.01, 0.18);
        float crestWidth = 0.046 + 0.52 * blur;
        float rim = 1. - smoothstep(0., crestWidth, abs(t));
        float mist = pow(max(0., 1. - abs(t) / 0.47), 2.);
        float fringe = 1. - smoothstep(0., 0.057 + blur, abs(t + 0.125));
        float light = clamp(0.79 + 0.41 * turbulence, 0.35, 1.);
        float opacity = (rim * 0.8 + mist * 0.25 + 0.26 * fringe) * crest.z * light;
        vec3 c = mix(vec3(0.043, 0.4, 0.38), vec3(0.54, 2.6, 2.24), rim * crest.w);
        c = mix(c, vec3(0.005, 0.035, 0.045), fringe * 0.88);
        gl_FragColor = vec4(c, min(0.95, opacity));
        #include <colorspace_fragment>
      }
    `,
  });
  material.forceSinglePass = true;
  return new THREE.InstancedMesh(shape, material, MAX_FRONTS);
}

// Two curled streaks per source. Reconstruct the preceding chord at each
// sample so a correction never draws a line to the obsolete position.
function wake() {
  const shape = new THREE.BufferGeometry();
  const count = MAX_TAILS * 2 * (SEGMENTS + 1) * 2;
  const positions = new Float32Array(count * 3);
  const uv = new Float32Array(count * 2);
  const index = [];
  for (let i = 0; i < count; i += 2) {
    const f = (i / 2) % (SEGMENTS + 1);
    uv[2 * i] = uv[2 * i + 2] = f / SEGMENTS;
    uv[2 * i + 3] = 1;
    if (f < SEGMENTS) index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  shape.setIndex(index);
  shape.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  shape.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  shape.setDrawRange(0, 0);
  const material = new THREE.ShaderMaterial({
    blending: THREE.AdditiveBlending, transparent: true, side: THREE.DoubleSide, depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 trail;
      void main() {
        trail = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 trail;
      void main() {
        float s = trail.x;
        float r = abs(trail.y * 2. - 1. + 0.085 * sin(s * 21.));
        float blur = clamp(fwidth(r), 0.015, 0.45);
        float white = 1. - smoothstep(0., 0.23 + blur, r);
        float haze = (1. - smoothstep(0., 0.98, r));
        float gain = (1. - smoothstep(0., 1., s)) * smoothstep(0., 0.07, s);
        gl_FragColor = vec4(mix(vec3(0.018, 0.62, 0.6), vec3(0.25, 1.32, 1.02), white),
          (0.32 * haze + 0.41 * white) * gain);
        #include <colorspace_fragment>
      }
    `,
  });
  material.forceSinglePass = true;
  return new THREE.Mesh(shape, material);
}

// Only send the live portion of the three buffers. Clearing first also
// covers skipped renders (e.g. the live scene while a replay is active).
function upload(attribute, count) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count * attribute.itemSize);
  attribute.needsUpdate = true;
}

function place(scene, mesh, name, order) {
  mesh.name = 'quarry-' + name;
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.visible = false;
  if (mesh.instanceMatrix) {
    mesh.count = 0;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }
  scene.add(mesh);
  return mesh;
}

export class QuarryFX {
  constructor(owner) {
    this.owner = owner;
    this.previewSheet = owner.atlas ? null : previewSheet();
    this.cores = place(owner.scene, flyingCores(this.previewSheet ?? owner.atlas.texture()), 'cores', 0);
    this.fronts = place(owner.scene, pressureFronts(), 'pressure', 6);
    this.wake = place(owner.scene, wake(), 'wake', 5);
    this.pulls = [];
    this.ripples = [];
    this.tiles = new Map();
    this.tailCount = 0;
    this.matrix = new THREE.Matrix4();
    this.rotation = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.scale = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    this.anchor = new THREE.Vector3();
    this.axis = new THREE.Vector3();
    this.side = new THREE.Vector3();
    this.up = new THREE.Vector3();
    this.temp = new THREE.Vector3();
    this.start = [0, 0, 0];
    this.direction = [0, 0, 0];
  }

  _tiles(block) {
    if (!this.tiles.has(block)) this.tiles.set(block, [0, 2, 3].map(face => quarryTile(block, face, this.owner.mapId)));
    return this.tiles.get(block);
  }

  grab(event, own) {
    if (!point(event?.o) || !canQuarryBlock(event.block)) return false;
    const origin = new THREE.Vector3().fromArray(event.o);
    this._endPull(event.id, own);
    if (this.pulls.length >= MAX_GRABS) this.pulls.shift();
    this.pulls.push({ id: event.id, own, block: event.block, age: 0, origin });
    const dust = tileColor(this._tiles(event.block)[0]);
    this.owner.impacts?.spawnParticles(origin.x, origin.y, origin.z, 7, dust,
      { speed: 0.64, gravity: 3, size: 2, life: 0.24, spread: 0.41, softness: true, self: 0.36 });
    return true;
  }

  _endPull(id, own) {
    for (let i = this.pulls.length - 1; i >= 0; i--) {
      const pull = this.pulls[i];
      if (own ? pull.own : pull.id === id) this.pulls.splice(i, 1);
    }
  }

  launch(p, event, own) {
    p.own = own;
    p.ownerId = event.id;
    this._endPull(event.id, own);
    const muzzle = this.owner.getMuzzle?.(event.id, own, this.anchor);
    p.offset = new THREE.Vector3();
    if (valid(muzzle) && p.group.position.distanceToSquared(muzzle) < 3.24) {
      p.offset.copy(muzzle).sub(p.group.position);
    }
    this._profile(p, event);
  }

  _profile(p, event) {
    const rules = quarryProfile(event.block, event.chaos);
    p.block = rules.material === 'air' ? 0 : event.block;
    p.radius = rules.radius;
    p.gravity = rules.gravity;
    p.parked = false;
  }

  adopt(p, event, fuse) {
    this._endPull(event.id, p.own);
    this._profile(p, event);
    p.ownerId = event.id;
    p.fuse = fuse;
    [p.x, p.y, p.z] = event.o;
    [p.vx, p.vy, p.vz] = event.v;
    // Confirmation can change a ring into a core (release on the exact
    // capture tick). Advance the accepted trajectory, never rewind the shot.
    const dt = Math.min(fuse, p.age);
    for (let t = 0; t < dt && !p.parked; t += 1 / 60) this.step(p, Math.min(1 / 60, dt - t));
    p.group.position.set(p.x, p.y, p.z);
  }

  step(p, dt) {
    if (p.parked || !(dt > 0)) return;
    const s = this.start, dir = this.direction;
    s[0] = p.x; s[1] = p.y; s[2] = p.z;
    stepQuarry(p, dt);
    const x = p.x - s[0], y = p.y - s[1], z = p.z - s[2];
    const distance = Math.hypot(x, y, z);
    if (distance < 1e-8) return;
    dir[0] = x / distance; dir[1] = y / distance; dir[2] = z / distance;
    const wall = sweepQuarryWall(this.owner.cellSolid, s, dir, distance, p.radius);
    if (!wall) return;
    // Hide at contact pending the impact event. A prediction never emits
    // chips, a sound or an additional impact.
    p.x = s[0] + wall.t * dir[0]; p.y = s[1] + wall.t * dir[1]; p.z = s[2] + wall.t * dir[2];
    p.parked = true;
  }

  impact(event, p) {
    if (event.expired) return;
    const normal = point(event.n) ? new THREE.Vector3().fromArray(event.n) : new THREE.Vector3();
    if (normal.lengthSq() < 1e-6 && p) normal.set(-p.vx, -p.vy, -p.vz);
    if (normal.lengthSq() < 1e-6) normal.set(0, 1, 0);
    normal.normalize();
    const origin = new THREE.Vector3(event.x, event.y, event.z).addScaledVector(normal, 0.034);
    const block = event.block ?? p?.block;
    const profile = quarryProfile(block);
    const { material } = profile;
    if (this.ripples.length >= MAX_RIPPLES) this.ripples.shift();
    this.ripples.push({ origin, normal, age: 0, radius: block ? 0.65 : 0.82, life: block ? 0.22 : 0.18 });
    const impacts = this.owner.impacts;
    if (!impacts) return;
    const { x, y, z } = origin;
    const outward = normal.multiplyScalar(0.42).toArray();
    if (material === 'air') {
      impacts.spawnParticles(x, y, z, 7, 0xc3fff7,
        { speed: 4, gravity: 2, size: 0.92, life: 0.14, spread: 0.1, sparks: true, outward });
      return;
    }
    const glass = material === 'glass', metal = material === 'metal';
    const tint = tileColor(this._tiles(block)[0]) || profile.color;
    impacts.spawnParticles(x, y, z, glass ? 20 : 14, tint, { speed: glass ? 7 : 5, gravity: 18, spread: 0.045,
      thin: glass || material === 'wood', size: glass ? 1.3 : 1.65, life: 0.75, debris: true, outward });
    if (glass || metal) {
      impacts.spawnParticles(x, y, z, metal ? 16 : 9, metal ? 0xffc267 : 0xbff5ff,
        { speed: 8, gravity: 13, size: 1.05, life: 0.21, sparks: true, outward });
    } else {
      impacts.spawnParticles(x, y, z, material === 'earth' ? 12 : 7, tint,
        { speed: 1.85, gravity: -0.5, size: 2.5, life: 0.43, spread: 0.16, softness: true, self: 0.27 });
    }
  }

  _core(at, size, block, spin, chip = 0) {
    const mesh = this.cores;
    if (mesh.count >= MAX_CORES || !(size > 0)) return;
    this.rotation.setFromEuler(this.euler.set(spin * 0.83, spin * 1.19, spin * 0.47));
    const flat = chip ? 0.28 + 0.18 * (chip % 4) : 1;
    this.matrix.compose(at, this.rotation, this.scale.set(size, size * flat, size));
    mesh.setMatrixAt(mesh.count, this.matrix);
    const tiles = this._tiles(block);
    mesh.geometry.attributes.tiles.setXYZW(mesh.count++, tiles[0], tiles[1], tiles[2], chip);
  }

  _front(at, axis, radius, depth, gain, phase) {
    const mesh = this.fronts;
    if (mesh.count >= MAX_FRONTS || gain < 0.01 || radius < 0.001) return;
    this.rotation.setFromUnitVectors(Z, axis);
    this.matrix.compose(at, this.rotation, this.scale.set(radius, radius, depth));
    mesh.setMatrixAt(mesh.count, this.matrix);
    mesh.geometry.attributes.wave.setXY(mesh.count++, gain, phase);
  }

  _basis() {
    const a = this.axis;
    if (Math.abs(a.y) > 0.94) this.side.set(1, 0, 0);
    else this.side.set(0, 1, 0);
    this.side.cross(a).normalize();
    this.up.crossVectors(a, this.side);
  }

  _streak(at, radius, phase, length, drop = 0) {
    if (this.tailCount >= MAX_TAILS || length < 0.01) return;
    const attr = this.wake.geometry.attributes.position;
    let offset = this.tailCount++ * 4 * (SEGMENTS + 1);
    const { axis, side, up } = this;
    for (let direction = -1; direction <= 1; direction += 2) {
      for (let i = 0; i <= SEGMENTS; i++) {
        const f = i / SEGMENTS, a = phase - f * 3.4;
        const c = Math.cos(a) * direction, s = Math.sin(a) * direction;
        const x = c * side.x + s * up.x, y = c * side.y + s * up.y, z = c * side.z + s * up.z;
        const r = radius * (1 + f * 0.28);
        const w = radius * (0.24 - f * 0.15);
        const dx = at.x - axis.x * length * f;
        const dy = at.y - axis.y * length * f - drop * f * f;
        const dz = at.z - axis.z * length * f;
        attr.setXYZ(offset++, dx + x * (r - w), dy + y * (r - w), dz + z * (r - w));
        attr.setXYZ(offset++, dx + x * (r + w), dy + y * (r + w), dz + z * (r + w));
      }
    }
  }

  _flying(p) {
    if (p.parked || p.age >= p.fuse) return;
    const { axis, temp } = this;
    const age = p.age;
    const head = this.origin.copy(p.group.position).addScaledVector(p.offset, 1 - smooth(age / 0.085));
    axis.set(p.vx, p.vy, p.vz);
    const speed = axis.length();
    if (!(speed > 0)) return;
    axis.multiplyScalar(1 / speed);
    this._basis();
    const size = p.radius * (0.34 + 0.66 * smooth(age / 0.056));
    const fade = 1 - smooth((age - p.fuse + 0.1) / 0.1);
    // Keep the near end well ahead of the eye. Extending a trail all the
    // way to the launch tick would wrap the first-person view in ribbons.
    const eye = this.owner.camera?.position;
    const eyeLimit = valid(eye) ? head.distanceTo(eye) * (p.own ? 0.32 : 0.64) / speed : Infinity;
    const tailTime = Math.min(0.085, 3.2 / speed, age * (p.own ? 0.32 : 0.9), eyeLimit);
    if (p.block) {
      this._core(head, size * 1.78, p.block, age * 10 + 0.5);
      this._front(head, axis, size * 1.4, size * 0.8, 0.55 * fade, age * 7);
    } else {
      this._front(head, axis, size, size * 1.1, fade, age * 9);
      temp.copy(head).addScaledVector(axis, -Math.min(0.32, age * speed * 0.38));
      this._front(temp, axis, size * 1.3, size * 0.5, fade * 0.48, -age * 11);
    }
    this._streak(head, size * 1.08, age * 24, speed * tailTime, 0.5 * p.gravity * tailTime ** 2);
  }

  _pull(p) {
    const { anchor, axis, temp } = this;
    const muzzle = this.owner.getMuzzle?.(p.id, p.own, anchor);
    if (valid(muzzle)) anchor.copy(muzzle);
    else {
      const feet = this.owner.getEntityPosition?.(p.id);
      if (valid(feet)) anchor.set(feet.x, feet.y + 1.31, feet.z);
      else if (p.own && this.owner.camera) anchor.copy(this.owner.camera.position);
      else anchor.copy(p.origin);
    }
    axis.subVectors(anchor, p.origin);
    const distance = axis.length();
    if (distance < 1e-4) axis.copy(Z);
    else axis.multiplyScalar(1 / distance);
    this._basis();
    const t = p.age / PULL_TIME, travel = smooth(t);
    const lift = Math.sin(travel * Math.PI) * Math.min(distance * 0.03, 0.27);
    const head = this.origin.lerpVectors(p.origin, anchor, travel);
    head.y += lift;
    const size = (0.084 + 0.79 * (1 - travel) ** 0.9) * (1 - smooth((t - 0.76) / 0.24));
    this._core(head, size, p.block, t * 1.7);
    this._front(head, axis, 0.77 * size, size * 0.53, 0.77, t * 2.4);
    this._streak(head, size * 0.64, t * 4.1, Math.min(1.7, travel * distance) * (1 - t));
    for (let i = 0; i < 9; i++) {
      const angle = i * 2.4 + t * 3.75, r = size * (0.58 + 0.31 * (i % 3));
      temp.copy(head).addScaledVector(axis, -size * (i + 1) * 0.12)
        .addScaledVector(this.side, Math.sin(angle) * r).addScaledVector(this.up, Math.cos(angle) * r);
      this._core(temp, size * (0.075 + (i % 4) * 0.028), p.block, angle * 1.7, i + 1);
    }
  }

  update(dt, elapsed = dt) {
    this.cores.count = this.fronts.count = this.tailCount = 0;
    for (const p of this.owner.projectiles.values()) if (p.type === 'quarry') this._flying(p);
    for (let i = this.pulls.length - 1; i >= 0; i--) {
      const pull = this.pulls[i];
      pull.age += elapsed;
      if (pull.age >= PULL_TIME) this.pulls.splice(i, 1);
      else this._pull(pull);
    }
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const ripple = this.ripples[i];
      const f = (ripple.age += dt) / ripple.life;
      if (f >= 1) { this.ripples.splice(i, 1); continue; }
      const radius = ripple.radius * (1 - (1 - f) ** 3);
      // Negative depth bows the trailing skirt away from the contact plane.
      this._front(ripple.origin, ripple.normal, radius, -0.073, (1 - f) ** 1.4, f * 2.3);
    }
    this.cores.visible = !!this.cores.count;
    this.fronts.visible = !!this.fronts.count;
    if (this.cores.visible) {
      upload(this.cores.instanceMatrix, this.cores.count);
      upload(this.cores.geometry.attributes.tiles, this.cores.count);
    }
    if (this.fronts.visible) {
      upload(this.fronts.instanceMatrix, this.fronts.count);
      upload(this.fronts.geometry.attributes.wave, this.fronts.count);
    }
    this.wake.visible = this.tailCount !== 0;
    this.wake.geometry.setDrawRange(0, this.tailCount * SEGMENTS * 2 * 6);
    if (this.tailCount) upload(this.wake.geometry.attributes.position, this.tailCount * 4 * (SEGMENTS + 1));
  }

  clear() {
    this.ripples.length = this.pulls.length = this.tailCount = 0;
    this.cores.count = this.fronts.count = 0;
    this.wake.geometry.setDrawRange(0, 0);
    this.cores.visible = this.fronts.visible = this.wake.visible = false;
  }

  dispose() {
    this.clear();
    this.previewSheet?.dispose();
    for (const mesh of [this.cores, this.fronts, this.wake]) {
      mesh.removeFromParent();
      mesh.dispose?.();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
