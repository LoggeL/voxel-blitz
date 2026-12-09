// Detailed procedural models for the deployable gadgets: supply crates, ammo
// pouch, AT mine, spawn beacon and motion sensor. Paint, canvas and stencil
// textures are small DataTextures (no canvas, so Node tests build them too).
// Parts are merged per material: a whole gadget costs a handful of draw calls.
// Envelopes follow the shared hit boxes; geometries and textures are page-owned.
import * as THREE from '../vendor/three.module.js';

const cache = new Map();
const once = (key, make) => cache.get(key) ?? (cache.set(key, make()), cache.get(key));

/* ------------------------------------------------------------------ textures */

function random(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
}

function valueNoise(rand, cells) {
  const grid = Array.from({ length: cells * cells }, rand);
  const at = (x, y) => grid[((y % cells) * cells) + (x % cells)];
  return (u, v) => {
    const x = u * cells, y = v * cells, ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
    return a + (b - a) * fy;
  };
}

function dataTexture(data, width, height, color) {
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  if (color) texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  texture.userData.pageOwned = true;
  return texture;
}

const rgb = hex => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];

/** Worn paint (or woven cloth): tonal mottling, scratches, chipped face edges and ground dirt. */
function surface(hex, { seed = 7, wear = 0x8c887a, chips = 1, dirt = 1, weave = false, rough = 0.72 } = {}) {
  const size = 128, rand = random(seed);
  const broad = valueNoise(rand, 5), fine = valueNoise(rand, 32), grit = valueNoise(rand, 64);
  const base = rgb(hex), bare = rgb(wear), mud = [92, 76, 54];
  const albedo = new Uint8Array(size * size * 4), roughness = new Uint8Array(size * size * 4);
  const scratch = new Float32Array(size * size);
  for (let i = 0; i < 26 * chips; i++) {
    let x = rand() * size, y = rand() * size;
    const angle = rand() * Math.PI, length = 3 + rand() * 15, strength = 0.25 + rand() * 0.45;
    for (let t = 0; t < length; t++, x += Math.cos(angle), y += Math.sin(angle)) {
      if (x >= 0 && y >= 0 && x < size && y < size) scratch[(y | 0) * size + (x | 0)] = strength;
    }
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    let tone = 0.86 + broad(u, v) * 0.22 + (fine(u, v) - 0.5) * 0.12 + (rand() - 0.5) * 0.06;
    if (weave) tone *= ((x >> 1) + (y >> 1)) & 1 ? 1.09 : 0.88;
    const edge = Math.min(x, y, size - 1 - x, size - 1 - y);
    let chip = Math.max(scratch[i], edge < 7 ? Math.max(0, grit(u, v) + fine(u, v) * 0.5 - 0.62 - edge * 0.07) * 2.4 : 0) * Math.min(1, chips);
    chip = Math.min(1, chip);
    const soil = Math.max(0, 1 - v / 0.3) * broad(v, u) * 0.75 * dirt;
    for (let c = 0; c < 3; c++) {
      let value = base[c] * tone;
      value += (bare[c] - value) * chip;
      value += (mud[c] - value) * soil;
      albedo[i * 4 + c] = Math.max(0, Math.min(255, value));
    }
    const r = Math.max(0, Math.min(1, rough + (broad(v, u) - 0.5) * 0.24 - chip * 0.3 + soil * 0.2)) * 255;
    albedo[i * 4 + 3] = roughness[i * 4 + 3] = 255;
    roughness[i * 4] = roughness[i * 4 + 1] = roughness[i * 4 + 2] = r;
  }
  const maps = { map: dataTexture(albedo, size, size, true), roughnessMap: dataTexture(roughness, size, size, false) };
  for (const texture of Object.values(maps)) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return maps;
}

function material(key, hex, { metalness = 0.15, ...options } = {}) {
  return once(`material:${key}`, () => {
    const m = new THREE.MeshStandardMaterial({ ...surface(hex, options), color: 0xffffff, roughness: 1, metalness });
    m.name = `gadget-${key}`;
    return m;
  });
}

// 5x7 stencil capitals and digits, one number per row (bit 4 is the left column).
const GLYPHS = {
  A: [14, 17, 17, 31, 17, 17, 17], C: [14, 17, 16, 16, 16, 17, 14], D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31], I: [14, 4, 4, 4, 4, 4, 14], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 25, 21, 19, 17, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], R: [30, 17, 17, 30, 20, 18, 17],
  5: [31, 16, 30, 1, 1, 17, 14], 6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8],
  1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31], '-': [0, 0, 0, 31, 0, 0, 0], '.': [0, 0, 0, 0, 0, 12, 12],
};

/** A flat stencilled legend `width` metres wide, lying in its local XY plane. */
function stencil(text, width, hex) {
  const cols = text.length * 6 + 1, scale = 4, w = cols * scale, h = 9 * scale;
  const legend = once(`stencil:${text}:${hex}`, () => {
    const data = new Uint8Array(w * h * 4), color = rgb(hex), rand = random(text.length * 977 + hex);
    for (let i = 0; i < w * h; i++) data.set(color, i * 4);
    [...text].forEach((char, n) => GLYPHS[char]?.forEach((row, ry) => {
      for (let cx = 0; cx < 5; cx++) {
        if (!(row & (16 >> cx))) continue;
        for (let py = 0; py < scale; py++) for (let px = 0; px < scale; px++) {
          const x = (1 + n * 6 + cx) * scale + px;
          // Data rows run bottom-up; a few missing flecks read as chipped paint.
          const y = h - 1 - ((1 + ry) * scale + py);
          data[(y * w + x) * 4 + 3] = rand() < 0.07 ? 0 : 255;
        }
      }
    }));
    const m = new THREE.MeshStandardMaterial({ map: dataTexture(data, w, h, true), alphaTest: 0.5,
      roughness: 0.65, metalness: 0.05, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.name = 'gadget-stencil';
    return m;
  });
  return { geometry: new THREE.PlaneGeometry(width, width * h / w), material: legend };
}

/* ------------------------------------------------------------------ geometry */

/** A box with chamfered, smooth-shaded edges and 0..1 UVs on every face. */
function bevelBox(w, h, d, r = 0.012) {
  // A chamfer this small never shows: a plain box saves nine tenths of the triangles.
  if (r <= 0.004) return new THREE.BoxGeometry(w, h, d);
  const geometry = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), uv = geometry.getAttribute('uv');
  const half = [w / 2, h / 2, d / 2], radius = Math.min(r, ...half.map(v => v * 0.9));
  const p = [0, 0, 0], inner = [0, 0, 0];
  for (let i = 0; i < position.count; i++) {
    const face = [normal.getX(i), normal.getY(i), normal.getZ(i)];
    p[0] = position.getX(i); p[1] = position.getY(i); p[2] = position.getZ(i);
    for (let a = 0; a < 3; a++) {
      if (Math.abs(p[a]) < half[a] * 0.99) p[a] = Math.sign(p[a]) * (half[a] - radius);
      inner[a] = Math.max(-(half[a] - radius), Math.min(half[a] - radius, p[a]));
    }
    const out = new THREE.Vector3(p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]).normalize();
    const x = inner[0] + out.x * radius, y = inner[1] + out.y * radius, z = inner[2] + out.z * radius;
    position.setXYZ(i, x, y, z);
    normal.setXYZ(i, out.x, out.y, out.z);
    if (Math.abs(face[0]) > 0.5) uv.setXY(i, z / d + 0.5, y / h + 0.5);
    else if (Math.abs(face[1]) > 0.5) uv.setXY(i, x / w + 0.5, z / d + 0.5);
    else uv.setXY(i, x / w + 0.5, y / h + 0.5);
  }
  return geometry;
}

const cylinder = (top, bottom, height, segments = 14, open = false) =>
  new THREE.CylinderGeometry(top, bottom, height, segments, 1, open);
const torus = (radius, tube, arc = Math.PI * 2) => new THREE.TorusGeometry(radius, tube, 6, 24, arc);
const flat = (geometry) => geometry.rotateX(-Math.PI / 2);

/** Turned metal from a [radius, y] profile: smooth around, crisp between the steps. */
function turned(add, mat, profile, segments = 28) {
  for (let i = 1; i < profile.length; i++) {
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i];
    if (Math.abs(y1 - y0) < 1e-4) add(flat(new THREE.RingGeometry(Math.min(r0, r1), Math.max(r0, r1), segments)), mat, [0, y0, 0]);
    else {
      // Tile the paint around the wall and keep clear of its chipped, muddy borders.
      const wall = cylinder(r1, r0, y1 - y0, segments, true), uv = wall.getAttribute('uv');
      for (let n = 0; n < uv.count; n++) uv.setXY(n, uv.getX(n) * 4, 0.42 + uv.getY(n) * 0.14);
      add(wall, mat, [0, (y0 + y1) / 2, 0]);
    }
  }
}

/** Collects placed parts and merges them into one geometry per material. */
function assembly() {
  const lists = new Map();
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), euler = new THREE.Euler();
  const add = (geometry, mat, position = [0, 0, 0], rotation = [0, 0, 0]) => {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    quaternion.setFromEuler(euler.set(rotation[0], rotation[1], rotation[2], 'YXZ'));
    part.applyMatrix4(matrix.compose(new THREE.Vector3(...position), quaternion, new THREE.Vector3(1, 1, 1)));
    if (part !== geometry) geometry.dispose();
    if (!lists.has(mat)) lists.set(mat, []);
    lists.get(mat).push(part);
  };
  const finish = () => [...lists].map(([mat, list]) => {
    const merged = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) {
      const out = new Float32Array(list.reduce((n, g) => n + g.getAttribute(name).array.length, 0));
      let at = 0;
      for (const g of list) { out.set(g.getAttribute(name).array, at); at += g.getAttribute(name).array.length; }
      merged.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    for (const g of list) g.dispose();
    merged.computeBoundingSphere();
    merged.userData.pageOwned = true;
    return { geometry: merged, material: mat };
  });
  return { add, finish };
}

/** Meshes (sharing the cached merged geometry) for the model built by `build(add)`. */
function instance(key, build) {
  const parts = once(`model:${key}`, () => { const a = assembly(); build(a.add); return a.finish(); });
  return parts.map(({ geometry, material: mat }) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.castShadow = mat.name !== 'gadget-stencil';
    mesh.receiveShadow = true;
    return mesh;
  });
}

const steelDark = () => material('steel-dark', 0x34393c, { metalness: 0.55, wear: 0x9a9b96, dirt: 0.5, rough: 0.55, seed: 31 });
const steelBare = () => material('steel-bare', 0x8a9096, { metalness: 0.7, wear: 0xc4c6c4, dirt: 0.4, rough: 0.42, seed: 43 });
const rubber = () => material('rubber', 0x1c1f20, { metalness: 0.05, wear: 0x55564f, chips: 0.5, rough: 0.88, seed: 59 });

/* -------------------------------------------------------------- supply crate */

/** 'ammocrate' | 'medcrate': feet at the origin, long side along x, about 0.9 x 0.5 x 0.6 m. */
export function supplyCrateMeshes(kind) {
  const med = kind === 'medcrate';
  return instance(kind, (add) => {
    const shell = med
      ? material('med-shell', 0xdedbd0, { wear: 0x8f949a, dirt: 0.8, rough: 0.55, seed: 11 })
      : material('ammo-shell', 0x555e31, { metalness: 0.28, wear: 0x9b9578, rough: 0.66, seed: 13 });
    const lid = med
      ? material('med-lid', 0xcdcbc2, { wear: 0x7f858b, dirt: 0.35, rough: 0.5, seed: 17 })
      : material('ammo-lid', 0x454e27, { metalness: 0.3, wear: 0x938d70, dirt: 0.35, rough: 0.64, seed: 19 });
    const trim = med ? material('med-trim', 0x7d858c, { metalness: 0.6, dirt: 0.5, rough: 0.45, seed: 23 }) : steelDark();
    const paint = med
      ? material('med-red', 0xc8201f, { wear: 0xe0d8cc, dirt: 0.2, chips: 0.6, rough: 0.55, seed: 29 })
      : material('ammo-yellow', 0xe9b81c, { wear: 0x6c6440, dirt: 0.4, rough: 0.6, seed: 37 });
    const gasket = rubber();

    for (const z of [-0.19, 0.19]) add(bevelBox(0.76, 0.045, 0.1, 0.012), gasket, [0, 0.0225, z]);
    add(bevelBox(0.8, 0.375, 0.55, 0.028), shell, [0, 0.222, 0]);
    add(bevelBox(0.79, 0.018, 0.54, 0.004), gasket, [0, 0.413, 0]);
    add(bevelBox(0.835, 0.07, 0.585, 0.022), lid, [0, 0.455, 0]);
    // Pressed lid panel with two stacking rails.
    add(bevelBox(0.66, 0.012, 0.41, 0.005), lid, [0, 0.492, 0]);
    for (const x of [-0.36, 0.36]) add(bevelBox(0.036, 0.022, 0.46, 0.008), trim, [x, 0.496, 0]);
    // Corner armour with rivets, and the lid corner caps.
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(bevelBox(0.07, 0.36, 0.014, 0.004), trim, [sx * 0.37, 0.222, sz * 0.277]);
      add(bevelBox(0.014, 0.36, 0.07, 0.004), trim, [sx * 0.402, 0.222, sz * 0.245]);
      add(bevelBox(0.085, 0.078, 0.085, 0.018), trim, [sx * 0.38, 0.455, sz * 0.255]);
      for (const y of [0.08, 0.215, 0.36]) {
        add(cylinder(0.009, 0.011, 0.008, 8), steelBare(), [sx * 0.37, y, sz * 0.286], [sz * Math.PI / 2, 0, 0]);
      }
    }
    for (const sz of [-1, 1]) {
      // Over-centre latches across the seam and the stiffening ribs under them.
      for (const x of [-0.22, 0.22]) {
        add(bevelBox(0.07, 0.05, 0.012, 0.004), trim, [x, 0.368, sz * 0.28]);
        add(bevelBox(0.038, 0.085, 0.012, 0.005), steelBare(), [x, 0.41, sz * 0.296]);
        add(cylinder(0.008, 0.008, 0.08, 8), trim, [x, 0.446, sz * 0.296], [0, 0, Math.PI / 2]);
        add(bevelBox(0.03, 0.27, 0.014, 0.006), shell, [x * 1.32, 0.2, sz * 0.278]);
      }
    }
    // Folding handles on both ends: two lugs, a bail and a rubber grip.
    for (const sx of [-1, 1]) {
      for (const z of [-0.095, 0.095]) {
        add(bevelBox(0.022, 0.065, 0.032, 0.006), trim, [sx * 0.41, 0.31, z]);
        add(cylinder(0.009, 0.009, 0.05, 8), steelBare(), [sx * 0.432, 0.3, z], [0, 0, Math.PI / 2]);
      }
      add(cylinder(0.012, 0.012, 0.2, 8), steelBare(), [sx * 0.447, 0.3, 0], [Math.PI / 2, 0, 0]);
      add(cylinder(0.019, 0.019, 0.12, 10), gasket, [sx * 0.447, 0.3, 0], [Math.PI / 2, 0, 0]);
    }
    const legend = (text, width, hex, position, rotation) => {
      const s = stencil(text, width, hex);
      add(s.geometry, s.material, position, rotation);
    };
    if (med) {
      for (const sz of [-1, 1]) {
        const turn = [0, sz > 0 ? 0 : Math.PI, 0];
        add(bevelBox(0.23, 0.072, 0.008, 0.002), paint, [0, 0.245, sz * 0.278]);
        add(bevelBox(0.072, 0.23, 0.009, 0.002), paint, [0, 0.245, sz * 0.278]);
        legend('MEDICAL', 0.24, 0x7d1a18, [0, 0.092, sz * 0.2765], turn);
      }
      add(bevelBox(0.27, 0.006, 0.085, 0.002), paint, [0, 0.5, 0]);
      add(bevelBox(0.085, 0.007, 0.27, 0.002), paint, [0, 0.5, 0]);
    } else {
      // Sharp-edged and proud of the shell: a rounded band loses its flat face.
      add(bevelBox(0.808, 0.068, 0.558, 0.004), paint, [0, 0.118, 0]);
      for (const sz of [-1, 1]) {
        const turn = [0, sz > 0 ? 0 : Math.PI, 0];
        legend('AMMO', 0.25, 0xf0c419, [0, 0.252, sz * 0.2765], turn);
        legend('5.56 - 7.62', 0.27, 0xd8d3ba, [0, 0.19, sz * 0.2765], turn);
        for (const [x, tilt] of [[-0.026, Math.PI / 4], [0.026, -Math.PI / 4]]) {
          add(bevelBox(0.085, 0.024, 0.006, 0.002), paint, [x, 0.346, sz * 0.277], [0, 0, tilt]);
        }
      }
      legend('AMMO', 0.4, 0xf0c419, [0, 0.4995, 0], [-Math.PI / 2, 0, 0]);
    }
  });
}

/** Hidden stand-ins so the crate programs link during shader warm-up, not at the first placement. */
export function gadgetWarmupRig() {
  const rig = new THREE.Group();
  rig.name = 'gadget-warmup';
  rig.visible = false;
  const seen = new Set();
  for (const mesh of [...supplyCrateMeshes('ammocrate'), ...supplyCrateMeshes('medcrate')]) {
    const key = mesh.material.name === 'gadget-stencil' ? 'stencil' : 'paint';
    if (!seen.has(key)) { seen.add(key); rig.add(mesh); }
  }
  return rig;
}

/* ------------------------------------------------------------------- AT mine */

/** AT MINE, radius 0.24 m, y -0.06..0.08. The caller owns `lamp` (arming light). */
export function atMineMeshes(lamp) {
  const meshes = instance('atmine', (add) => {
    const body = material('mine-body', 0x4a5134, { metalness: 0.3, wear: 0x8d856a, rough: 0.7, seed: 41 });
    const plate = material('mine-plate', 0x373d28, { metalness: 0.38, wear: 0x8a8570, dirt: 0.3, rough: 0.6, seed: 47 });
    const metal = steelDark();
    turned(add, body, [[0.001, -0.06], [0.2, -0.06], [0.23, -0.046], [0.24, -0.03], [0.24, 0.008], [0.231, 0.014],
      [0.231, 0.02], [0.239, 0.025], [0.222, 0.04], [0.163, 0.044], [0.15, 0.052], [0.137, 0.044], [0.001, 0.044]]);
    turned(add, plate, [[0.12, 0.044], [0.12, 0.062], [0.106, 0.071], [0.072, 0.071], [0.068, 0.064], [0.052, 0.064], [0.048, 0.07], [0.001, 0.07]]);
    // Fuze cap with its arming slot, deck bolts and pressure-plate ribs.
    add(cylinder(0.033, 0.036, 0.012, 8), metal, [0, 0.074, 0]);
    add(bevelBox(0.05, 0.005, 0.009, 0.001), steelBare(), [0, 0.081, 0]);
    for (let i = 0; i < 8; i++) {
      const a = (i + 0.5) * Math.PI / 4;
      add(cylinder(0.01, 0.011, 0.009, 6), metal, [Math.cos(a) * 0.188, 0.046, Math.sin(a) * 0.188]);
      add(bevelBox(0.04, 0.007, 0.012, 0.002), plate, [Math.cos(a) * 0.088, 0.073, Math.sin(a) * 0.088], [0, -a, 0]);
    }
    // Folding carry handle on one side, lamp bezel on the other.
    for (const z of [-0.05, 0.05]) add(bevelBox(0.03, 0.026, 0.02, 0.005), metal, [0.236, -0.002, z]);
    add(torus(0.05, 0.007, Math.PI), steelBare(), [0.244, -0.002, 0], [Math.PI / 2, -Math.PI / 2, 0]);
    add(cylinder(0.021, 0.024, 0.014, 12), metal, [-0.15, 0.049, 0.095]);
    const s = stencil('M15 AT', 0.13, 0xd9b23a);
    add(s.geometry, s.material, [0, 0.0456, 0.174], [-Math.PI / 2, 0, 0]);
  });
  const bulb = new THREE.Mesh(once('atmine-lamp', () => {
    const g = new THREE.SphereGeometry(0.015, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    g.userData.pageOwned = true;
    return g;
  }), lamp);
  bulb.position.set(-0.15, 0.056, 0.095);
  return [...meshes, bulb];
}

/* --------------------------------------------------------------- recon gear */

/** Spawn beacon (case, antenna) or motion sensor body, without the team lamp. */
export function reconBodyMeshes(kind) {
  return instance(kind, (add) => {
    const shell = material('recon-shell', 0x59615f, { metalness: 0.34, wear: 0xa6aaa2, rough: 0.62, seed: 53 });
    const metal = steelDark(), bare = steelBare(), black = rubber();
    if (kind === 'beacon') {
      add(bevelBox(0.4, 0.024, 0.3, 0.008), metal, [0, 0.018, 0]);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        add(cylinder(0.026, 0.032, 0.014, 10), black, [sx * 0.165, 0.007, sz * 0.115]);
        add(cylinder(0.011, 0.011, 0.012, 6), bare, [sx * 0.175, 0.034, sz * 0.125]);
        // Rubber corner bumpers on the case.
        add(bevelBox(0.044, 0.206, 0.044, 0.016), black, [sx * 0.151, 0.133, sz * 0.101]);
      }
      add(bevelBox(0.32, 0.196, 0.22, 0.022), shell, [0, 0.131, 0]);
      add(bevelBox(0.326, 0.01, 0.226, 0.003), black, [0, 0.19, 0]);
      add(bevelBox(0.25, 0.118, 0.012, 0.004), black, [0, 0.112, 0.111]);
      add(bevelBox(0.09, 0.05, 0.006, 0.002), metal, [-0.062, 0.133, 0.117]);
      for (const x of [0.035, 0.085]) {
        add(cylinder(0.017, 0.019, 0.022, 12), bare, [x, 0.136, 0.122], [Math.PI / 2, 0, 0]);
        add(bevelBox(0.004, 0.022, 0.004, 0.001), black, [x, 0.14, 0.134]);
      }
      for (let i = 0; i < 6; i++) add(bevelBox(0.01, 0.036, 0.006, 0.002), metal, [-0.09 + i * 0.019, 0.078, 0.118]);
      for (const sx of [-1, 1]) {
        add(bevelBox(0.012, 0.06, 0.05, 0.004), bare, [sx * 0.164, 0.17, 0]);
        add(cylinder(0.007, 0.007, 0.06, 8), metal, [sx * 0.169, 0.19, 0], [Math.PI / 2, 0, 0]);
      }
      // Carry handle, antenna socket, spring and telescopic mast with a lamp guard.
      for (const x of [-0.11, 0.01]) add(bevelBox(0.016, 0.04, 0.022, 0.005), metal, [x, 0.245, -0.04]);
      add(cylinder(0.011, 0.011, 0.14, 10), black, [-0.05, 0.264, -0.04], [0, 0, Math.PI / 2]);
      add(cylinder(0.032, 0.036, 0.034, 14), metal, [0.1, 0.244, 0]);
      for (let i = 0; i < 4; i++) add(flat(torus(0.019, 0.005)), bare, [0.1, 0.268 + i * 0.012, 0]);
      add(cylinder(0.014, 0.016, 0.2, 10), metal, [0.1, 0.41, 0]);
      add(cylinder(0.016, 0.016, 0.018, 10), bare, [0.1, 0.51, 0]);
      add(cylinder(0.01, 0.01, 0.13, 8), bare, [0.1, 0.57, 0]);
      add(cylinder(0.012, 0.012, 0.012, 8), metal, [0.1, 0.635, 0]);
      add(cylinder(0.007, 0.007, 0.09, 8), bare, [0.1, 0.685, 0]);
      add(cylinder(0.028, 0.019, 0.018, 12), metal, [0.1, 0.732, 0]);
      for (const x of [-0.037, 0.037]) add(cylinder(0.0035, 0.0035, 0.07, 6), metal, [0.1 + x, 0.774, 0]);
      add(cylinder(0.022, 0.042, 0.012, 12), metal, [0.1, 0.814, 0]);
      const s = stencil('SR-2 RECON', 0.19, 0xdfe4dc);
      add(s.geometry, s.material, [0, 0.13, -0.1112], [0, Math.PI, 0]);
    } else {
      turned(add, black, [[0.118, 0], [0.13, 0.008], [0.13, 0.018]], 24);
      turned(add, shell, [[0.13, 0.018], [0.122, 0.024], [0.122, 0.042], [0.1, 0.058], [0.066, 0.064], [0.001, 0.064]], 24);
      turned(add, metal, [[0.062, 0.064], [0.056, 0.076], [0.043, 0.076], [0.041, 0.066]], 24);
      // Ground tabs, microphone ports and a short whip antenna.
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI * 2 / 3 + 0.5;
        add(bevelBox(0.038, 0.012, 0.034, 0.004), metal, [Math.cos(a) * 0.126, 0.008, Math.sin(a) * 0.126], [0, -a, 0]);
        add(cylinder(0.007, 0.007, 0.012, 6), bare, [Math.cos(a) * 0.136, 0.018, Math.sin(a) * 0.136]);
      }
      for (let i = 0; i < 9; i++) {
        const a = i * Math.PI * 2 / 9;
        add(cylinder(0.008, 0.008, 0.008, 8), black, [Math.cos(a) * 0.083, 0.061, Math.sin(a) * 0.083]);
      }
      add(cylinder(0.012, 0.014, 0.02, 8), metal, [-0.065, 0.069, -0.062]);
      add(cylinder(0.003, 0.004, 0.07, 6), black, [-0.065, 0.11, -0.062]);
    }
  });
}

/** The lamp geometry of a recon gadget (one mesh, tinted by the owner's lamp material). */
export function reconLampGeometry(kind) {
  return once(`lamp:${kind}`, () => {
    const a = assembly(), lamp = {};
    if (kind === 'beacon') {
      a.add(new THREE.SphereGeometry(0.036, 12, 10), lamp, [0.1, 0.772, 0]);
      a.add(bevelBox(0.075, 0.012, 0.006, 0.002), lamp, [0.062, 0.082, 0.119]);
    } else {
      a.add(new THREE.SphereGeometry(0.039, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.55, 1), lamp, [0, 0.067, 0]);
      a.add(flat(torus(0.108, 0.004)), lamp, [0, 0.053, 0]);
    }
    return a.finish()[0].geometry;
  });
}

/* ---------------------------------------------------------------- ammo pouch */

/** Body, flap/straps and brass hardware of one pouch (feet at the origin). */
export function pouchGeometries() {
  const body = assembly(), trim = assembly(), brass = assembly(), key = {};
  body.add(bevelBox(0.33, 0.15, 0.19, 0.05), key, [0, 0.077, 0]);
  for (const x of [-0.078, 0.078]) body.add(bevelBox(0.132, 0.105, 0.05, 0.022), key, [x, 0.062, 0.093]);
  trim.add(bevelBox(0.34, 0.04, 0.202, 0.018), key, [0, 0.157, -0.004]);
  trim.add(bevelBox(0.33, 0.06, 0.018, 0.008), key, [0, 0.136, 0.104]);
  for (const x of [-0.078, 0.078]) {
    trim.add(bevelBox(0.034, 0.008, 0.215, 0.003), key, [x, 0.181, -0.002]);
    trim.add(bevelBox(0.034, 0.11, 0.008, 0.003), key, [x, 0.122, 0.121]);
    for (const [w, h, dx, dy] of [[0.044, 0.007, 0, 0.0135], [0.044, 0.007, 0, -0.0135], [0.007, 0.034, 0.0195, 0], [0.007, 0.034, -0.0195, 0]]) {
      brass.add(bevelBox(w, h, 0.01, 0.002), key, [x + dx, 0.103 + dy, 0.128]);
    }
    brass.add(bevelBox(0.006, 0.028, 0.008, 0.002), key, [x, 0.103, 0.132]);
  }
  // Shoulder webbing loop at the back and end tabs.
  trim.add(torus(0.045, 0.008, Math.PI), key, [0, 0.167, -0.07], [-0.35, 0, 0]);
  for (const x of [-0.168, 0.168]) trim.add(bevelBox(0.014, 0.1, 0.07, 0.004), key, [x, 0.09, 0]);
  return [body, trim, brass].map(a => a.finish()[0].geometry);
}

export function pouchMaterials() {
  const cloth = (hex, seed) => {
    const maps = surface(hex, { seed, wear: 0xa3a27a, chips: 0.5, dirt: 0.8, weave: true, rough: 0.93 });
    return new THREE.MeshStandardMaterial({ ...maps, roughness: 1, metalness: 0 });
  };
  return [
    cloth(0x747e47, 61), cloth(0x4f5731, 67),
    new THREE.MeshStandardMaterial({ color: 0xb48f45, roughness: 0.35, metalness: 0.75, emissive: 0xd9a544, emissiveIntensity: 0.3 }),
  ];
}
