import * as THREE from '../vendor/three.module.js';
import { AIR, GLASS, MC_WATER, SLIDE_BLUE, isSolidBlock } from '../../../shared/world/blocks.js';
import { patchVoxelLitMaterial } from './voxel-light.js';
import { MeshBuilder, addPiece, squircle } from './waterworld-models.js';
import { createCausticTexture, createMural, createPrintAtlas } from './waterworld-art.js';

/**
 * WATERWORLD set dressing: the models over the dressing pieces of
 * shared/world/waterworld-dressing.js, pool coping with depth markers, lane
 * ropes and floating rings, caustics on the pool floors, wall paintings,
 * hanging banners and bunting, the doors and the traitor-tester beam rig.
 *
 * Collision lives in the shared voxels alone. A piece hides its voxels while
 * all of them are intact; the first damaged or destroyed cell brings the raw
 * blocks back, so the picture never disagrees with what stops a bullet.
 */

/** Wall paintings: `along` the axis the wall runs, `at` its face, `into` the room. */
const MURALS = Object.freeze([
  { art: 'panorama', along: 'x', at: 2, into: 1, from: 40, to: 180, y0: 17, y1: 27 },
  { art: 'lagoon', along: 'z', at: 2, into: 1, from: 4, to: 133, y0: 13, y1: 30 },
  { art: 'flumeBay', along: 'z', at: 198, into: -1, from: 2, to: 67, y0: 17, y1: 30 },
  { art: 'welcome', along: 'x', at: 116, into: -1, from: 103, to: 149, y0: 14, y1: 27 },
  // The foyer's two side walls.
  { art: 'lagoon', along: 'z', at: 42, into: 1, from: 138, to: 162, y0: 12, y1: 20 },
  { art: 'welcome', along: 'z', at: 98, into: -1, from: 138, to: 162, y0: 12, y1: 20 },
]);
const SLICE = 8;
/** [atlas banner, centre x, bottom y, z] of the boards hung over the deck. */
const BANNERS = Object.freeze([[0, 70, 14, 108.5], [1, 104, 14, 107.5], [2, 152, 14, 108.5], [3, 86, 13.5, 121.5],
  [4, 76, 14, 165.5]]);
/** The changing cubicles (SLIDE_BLUE walls) west of x1 get doors, except behind the room sign. */
const CUBICLES = Object.freeze({ x1: 26, z1: 132, sign: Object.freeze({ x0: 14, x1: 18, z: 45 }) });
/** Bunting strings [x0, x1, y, z] over the pools (not on Low). */
const BUNTING = Object.freeze([[44, 90, 17, 44.5], [44, 90, 17, 84.5], [92, 140, 18, 98.5], [142, 190, 18, 64.5]]);
/** Inflatable rings [x, z, hex]; skipped where there is no pool water. */
const RINGS = Object.freeze([[58, 32, '#ff6f59'], [64, 40, '#ffc532'], [86, 56, '#35c3a2'], [108, 62, '#ff6f59'],
  [161, 49, '#ffc532'], [176, 43, '#ff7bb0'], [52, 86, '#35c3a2']]);
const LANES = Object.freeze([40.5, 46.5, 52.5]);
const SIDES = Object.freeze([[1, 0], [-1, 0], [0, 1], [0, -1]]);

const CAUSTIC_VERT = /* glsl */`
#include <common>
#include <fog_pars_vertex>
varying vec2 vWorld;
void main() {
  vec4 worldPosition = modelMatrix * vec4(position, 1.0);
  vWorld = worldPosition.xz;
  vec4 mvPosition = viewMatrix * worldPosition;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const CAUSTIC_FRAG = /* glsl */`
#include <common>
#include <fog_pars_fragment>
uniform sampler2D web;
uniform float time;
varying vec2 vWorld;
void main() {
  float a = texture2D(web, vWorld * 0.23 + time * vec2(0.021, 0.013)).r;
  float b = texture2D(web, vWorld.yx * 0.31 - time * vec2(0.017, 0.024)).r;
  float light = min(a, b) * 1.1 + a * b * 0.4;
#ifdef USE_FOG
  light *= 1.0 - smoothstep(30.0, 90.0, vFogDepth);
#endif
  gl_FragColor = vec4(vec3(0.62, 0.95, 1.0) * light * 0.34, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export function buildWaterworldDetails(meta, {
  lightUniforms = null, getBlock = null, getBlockDamage = () => 0, chunkStore = null,
  dimensions = { sx: 200, sy: 36, sz: 188 }, tier = 'high',
} = {}) {
  const group = new THREE.Group();
  group.name = 'waterworld-details';
  const props = meta?.props || {};
  const { sx: SX, sy: SY, sz: SZ } = dimensions;
  const cellIndex = (x, y, z) => x + SX * (z + SZ * y);
  const block = (x, y, z) => (getBlock && x >= 0 && y >= 0 && z >= 0 && x < SX && y < SY && z < SZ ? getBlock(x, y, z) : AIR);
  const whole = (x, y, z) => !(getBlockDamage(x, y, z) > 0);
  const atlas = createPrintAtlas();
  const textures = atlas ? [atlas.texture] : [];

  const builder = new MeshBuilder();
  // Switchable parts: { intact(), ranges per bucket, voxel cells to hide }.
  const items = [];
  const watch = new Map();
  const addItem = (cells, intact, draw, { hide = null, into = builder } = {}) => {
    const before = into.marks();
    draw(into);
    const ranges = [];
    for (const [name, end] of into.marks()) {
      const start = before.get(name) || 0;
      if (end > start) ranges.push({ builder: into, name, start, end });
    }
    const item = { intact, ranges, hide, shown: true };
    items.push(item);
    for (const [x, y, z] of cells) {
      const key = cellIndex(x, y, z);
      if (!watch.has(key)) watch.set(key, []);
      watch.get(key).push(item);
    }
    return item;
  };

  // ---------------------------------------------------------- dressing pieces
  const openness = (piece, [fx, fz]) => {
    let open = 0, total = 0;
    const along = fx ? piece.d : piece.w;
    for (let i = 0; i < along; i++) {
      const x = fx > 0 ? piece.x + piece.w : fx < 0 ? piece.x - 1 : piece.x + i;
      const z = fz > 0 ? piece.z + piece.d : fz < 0 ? piece.z - 1 : piece.z + i;
      for (let y = piece.y; y < piece.y + Math.min(2, piece.h); y++, total++) if (block(x, y, z) === AIR) open++;
    }
    return open / total;
  };
  // Printed fronts turn to the most open side, preferring the authored one.
  const faceOf = (piece) => [piece.face, [-piece.face[0], -piece.face[1]], ...SIDES]
    .reduce((best, side) => (openness(piece, side) > openness(piece, best) ? side : best), piece.face);
  const pieces = getBlock && chunkStore ? meta?.dressing || [] : [];
  for (const piece of pieces) {
    const cells = [];
    for (const [x, y, z, w, h, d, type] of piece.boxes) {
      for (let iy = y; iy < y + h; iy++) for (let iz = z; iz < z + d; iz++) for (let ix = x; ix < x + w; ix++) cells.push([ix, iy, iz, type]);
    }
    addItem(cells, () => cells.every(([x, y, z, type]) => block(x, y, z) === type && whole(x, y, z)),
      (m) => addPiece(m, piece, faceOf(piece), atlas), { hide: cells.map(([x, y, z]) => cellIndex(x, y, z)) });
  }

  // ------------------------------------------------- pool coping, depth marks
  const caustics = [], edges = [];
  // Water sides per walkway cell: a depth mark only fits a cell with one.
  const waterSides = new Map();
  if (getBlock) {
    for (let z = 1; z < SZ - 1; z++) {
      for (let x = 1; x < SX - 1; x++) {
        for (let y = 2; y < 14; y++) {
          if (block(x, y, z) !== MC_WATER || block(x, y + 1, z) !== AIR) continue;
          let bottom = y;
          while (bottom > 1 && block(x, bottom - 1, z) === MC_WATER) bottom--;
          if (isSolidBlock(block(x, bottom - 1, z))) caustics.push([x, bottom, z]);
          for (const [dx, dz] of SIDES) {
            const nx = x + dx, nz = z + dz;
            // The walkway beside the water: flush with it or one step above.
            const top = [y + 2, y + 1].find((t) => isSolidBlock(block(nx, t - 1, nz)) && block(nx, t, nz) === AIR);
            if (top === undefined) continue;
            const key = cellIndex(nx, top, nz);
            waterSides.set(key, (waterSides.get(key) || 0) + 1);
            edges.push({ nx, nz, top, dx, dz, depth: y - bottom + 1, key });
          }
        }
      }
    }
  }
  for (const { nx, nz, top, dx, dz, depth, key } of edges) {
    const deck = block(nx, top - 1, nz);
    const marked = atlas && depth <= 8 && waterSides.get(key) === 1 && (nx * 3 + nz * 5) % 7 === 0;
    addItem([[nx, top - 1, nz], [nx, top, nz]],
      () => block(nx, top - 1, nz) === deck && whole(nx, top - 1, nz) && block(nx, top, nz) === AIR,
      (m) => {
        // Local +z points inland; the water edge lies at z = -0.5.
        m.place(nx + 0.5, top, nz + 0.5, Math.atan2(dx, dz));
        // Kerb top and its inner face, then the painted line. It stays
        // 2 cm low and flush with the edge: it has no collider, so it
        // must not hide a swimmer a shot could still reach.
        m.quad('gloss', [[-0.5, 0.02, -0.3], [0.5, 0.02, -0.3], [0.5, 0.02, -0.5], [-0.5, 0.02, -0.5]], '#eef7f6');
        m.decal('gloss', -0.5, 0, 0.5, 0.02, -0.3, '#dbe9ea');
        m.quad('gloss', [[0.5, 0, -0.5], [-0.5, 0, -0.5], [-0.5, 0.02, -0.5], [0.5, 0.02, -0.5]], '#dbe9ea');
        m.quad('gloss', [[-0.5, 0.012, -0.23], [0.5, 0.012, -0.23], [0.5, 0.012, -0.3], [-0.5, 0.012, -0.3]], '#1f9fc0');
        if (marked) {
          // Read from the walkway, facing the water.
          m.quad('print', [[-0.38, 0.014, 0.19], [0.38, 0.014, 0.19], [0.38, 0.014, -0.16], [-0.38, 0.014, -0.16]],
            '#ffffff', atlas.rect(`depth${depth}`));
        }
      });
  }

  // ---------------------------------------------------------- cubicle doors
  if (getBlock) {
    for (let z = 1; z < CUBICLES.z1; z++) {
      for (let x = 1; x < CUBICLES.x1; x++) {
        for (const [dx, dz] of SIDES) {
          // Every other cell of a cubicle wall reads as one door.
          const { sign } = CUBICLES;
          if (((dx ? z : x) & 1) !== 0 || (x >= sign.x0 && x < sign.x1 && Math.abs(z - sign.z) <= 1 && dz < 0)) continue;
          const cells = [9, 10, 11].map((y) => [x, y, z]);
          const front = [9, 10].map((y) => [x + dx, y, z + dz]);
          const intact = () => cells.every(([cx, cy, cz]) => block(cx, cy, cz) === SLIDE_BLUE && whole(cx, cy, cz))
            && front.every(([cx, cy, cz]) => block(cx, cy, cz) === AIR);
          if (!intact() || !isSolidBlock(block(x + dx, 8, z + dz))) continue;
          addItem([...cells, ...front], intact, (m) => {
            // Local +z leaves the wall.
            m.place(x + 0.5 + dx * 0.5, 9, z + 0.5 + dz * 0.5, Math.atan2(dx, dz));
            m.decal('gloss', -0.42, 0.14, 0.42, 2.3, 0.015, (x + z) % 6 < 2 ? '#f2b62e' : '#38b6c2');
            m.decal('matte', -0.44, 2.3, 0.44, 2.36, 0.02, '#e9eff1');
            m.decal('gloss', 0.22, 1.05, 0.34, 1.11, 0.03, '#eef2f3');
            m.decal('matte', 0.24, 1.18, 0.32, 1.24, 0.025, (x * 5 + z) % 7 < 2 ? '#e5483c' : '#3cc46a');
            if (tier === 'low') return;
            for (let y = 0.34; y < 0.6; y += 0.08) m.decal('matte', -0.26, y, 0.26, y + 0.035, 0.025, '#1b5a68');
          });
        }
      }
    }
  }

  // --------------------------------------------- lane ropes, inflatable rings
  const floats = new MeshBuilder();
  const wet = (x, z) => block(x, 7, z) === MC_WATER && block(x, 8, z) === AIR;
  for (const z of LANES) {
    for (let x = 146.2, i = 0; x < 192; x += 0.42, i++) {
      if (!wet(Math.floor(x), Math.floor(z))) continue;
      const end = x < 151 || x > 181;
      floats.place(x, 0, z);
      floats.prism('gloss', squircle(0.11, 2, 8), 7.88, 8.07, end ? '#e5483c' : i % 2 ? '#fbfbf8' : '#1d79c4');
      floats.box('matte', -0.21, 7.95, -0.015, 0.21, 7.98, 0.015, '#3a4650');
    }
  }
  for (const [x, z, hex] of RINGS) {
    if (![[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => wet(x + dx, z + dz))) continue;
    floats.place(x + 0.5, 0, z + 0.5);
    floats.torus('gloss', 0, 7.97, 0, 0.56, 0.17, [hex, '#fbfbf8'], { flat: true, segments: 18, sides: 8 });
  }

  // ------------------------------------------------------------ wall painting
  const murals = [];
  if (getBlock) {
    for (const wall of MURALS) {
      const texture = createMural(wall.art, wall.to - wall.from, wall.y1 - wall.y0, tier === 'low' ? 7 : 15);
      if (!texture) continue;
      textures.push(texture);
      const own = new MeshBuilder();
      murals.push({ builder: own, texture });
      const alongX = wall.along === 'x';
      const rightward = (alongX ? wall.into : -wall.into) > 0;
      const backing = wall.into > 0 ? wall.at - 1 : wall.at, front = wall.into > 0 ? wall.at : wall.at - 1;
      const face = wall.at + wall.into * 0.02;
      const u = (c) => (rightward ? c - wall.from : wall.to - c) / (wall.to - wall.from);
      const point = (c, y) => (alongX ? [c, y, face] : [face, y, c]);
      for (let a = wall.from; a < wall.to; a += SLICE) {
        const b = Math.min(wall.to, a + SLICE);
        const [left, right] = rightward ? [a, b] : [b, a];
        const cells = [];
        for (let c = a; c < b; c++) {
          for (let y = wall.y0; y < wall.y1; y++) {
            cells.push(alongX ? [c, y, backing, 'wall'] : [backing, y, c, 'wall']);
            cells.push(alongX ? [c, y, front, 'air'] : [front, y, c, 'air']);
          }
        }
        addItem(cells, () => cells.every(([x, y, z, role]) => {
          const type = block(x, y, z);
          return role === 'air' ? type === AIR : type !== AIR && type !== GLASS && whole(x, y, z);
        }), (m) => m.quad('mural', [point(left, wall.y0), point(right, wall.y0), point(right, wall.y1), point(left, wall.y1)],
          '#ffffff', [u(left), 0, u(right), 1]), { into: own });
      }
    }
  }

  // ------------------------------------------------------- banners and bunting
  builder.place(0, 0, 0);
  if (atlas && getBlock) {
    for (const [banner, x, y, z] of BANNERS) {
      const rect = atlas.rect(`banner${banner}`);
      builder.quad('print', [[x - 2.4, y, z + 0.06], [x + 2.4, y, z + 0.06], [x + 2.4, y + 1.35, z + 0.06], [x - 2.4, y + 1.35, z + 0.06]], '#ffffff', rect);
      builder.quad('print', [[x + 2.4, y, z - 0.06], [x - 2.4, y, z - 0.06], [x - 2.4, y + 1.35, z - 0.06], [x + 2.4, y + 1.35, z - 0.06]], '#ffffff', rect);
      builder.box('gloss', x - 2.45, y + 1.35, z - 0.07, x + 2.45, y + 1.43, z + 0.07, '#e9eff1', { bottom: true });
      let top = Math.ceil(y + 2);
      while (top < SY - 2 && block(Math.floor(x), top, Math.floor(z)) === AIR) top++;
      for (const dx of [-2.2, 2.2]) builder.box('matte', x + dx - 0.015, y + 1.43, z - 0.015, x + dx + 0.015, top, z + 0.015, '#8b979d');
    }
  }
  if (tier !== 'low' && getBlock) {
    const hexes = ['#ff6f59', '#ffc532', '#35c3a2', '#2f8fe0', '#fbfbf8'];
    for (const [x0, x1, y, z] of BUNTING) {
      const height = (x) => y - Math.sin(Math.PI * Math.min(1, (x - x0) / (x1 - x0))) * 1.1;
      for (let x = x0, i = 0; x < x1 - 0.5; x += 0.6, i++) {
        const a = height(x), b = height(x + 0.6);
        if (block(Math.floor(x), Math.floor(a), Math.floor(z)) !== AIR) continue;
        builder.quad('leaf', [[x, a - 0.025, z], [x + 0.6, b - 0.025, z], [x + 0.6, b, z], [x, a, z]], '#5d6a72');
        builder.tri('leaf', [x + 0.08, a - 0.02, z], [x + 0.28, (a + b) / 2 - 0.5, z], [x + 0.48, b - 0.02, z], hexes[i % hexes.length]);
      }
    }
  }

  // --------------------------------------------------- doors and tester beams
  // Doors: a panel on the frame's open side, swung 90 degrees into the room.
  for (const [x, y, z, dx, dz] of props.doors || []) {
    const along = 1.35;
    const panel = (px, py, pz, w, h, d, hex) => builder.box('gloss', px - w / 2, py - h / 2, pz - d / 2, px + w / 2, py + h / 2, pz + d / 2, hex, { bottom: true });
    panel(x + dx * along / 2, y + 1.65, z + dz * along / 2, dx ? along : 0.1, 3.3, dz ? along : 0.1, '#1f8f9c');
    panel(x + dx * along / 2, y + 2.4, z + dz * along / 2, dx ? 0.6 : 0.13, 0.7, dz ? 0.6 : 0.13, '#cdeef2');
    panel(x + dx * (along - 0.2), y + 1.55, z + dz * (along - 0.2), dx ? 0.12 : 0.16, 0.12, dz ? 0.12 : 0.16, '#e6e2d6');
  }
  // Traitor tester: the beam rig above the tower shows the verdict lamps.
  const beams = meta?.tester?.beams || [];
  if (beams.length === 2) {
    const [[ax, ay, az], [bx, by, bz]] = beams;
    const length = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(-(bz - az), bx - ax);
    builder.place((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, yaw);
    builder.box('matte', -length / 2 - 0.2, 0.38, -0.07, length / 2 + 0.2, 0.52, 0.07, '#3a3f46', { bottom: true });
    builder.box('glow', -length / 2, -0.04, -0.04, length / 2, 0.04, 0.04, '#62ff3a', { bottom: true });
    for (const [px, py, pz] of beams) {
      builder.place(px, py + 0.2, pz, yaw);
      builder.box('matte', -0.15, -0.3, -0.15, 0.15, 0.3, 0.15, '#1f2328', { bottom: true });
    }
  }

  // ------------------------------------------------------------------ meshes
  const materials = [];
  const geometries = [];
  const makeMaterial = (options, { unlit = false } = {}) => {
    let material;
    if (unlit) material = new THREE.MeshBasicMaterial(options);
    else if (tier === 'low') {
      const { roughness, metalness, ...lambert } = options;
      material = new THREE.MeshLambertMaterial(lambert);
    } else material = new THREE.MeshStandardMaterial(options);
    if (!unlit && lightUniforms) patchVoxelLitMaterial(material, lightUniforms, 'waterworld');
    materials.push(material);
    return material;
  };
  const shared = {
    matte: () => makeMaterial({ vertexColors: true, roughness: 0.86, metalness: 0 }),
    gloss: () => makeMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.05 }),
    leaf: () => makeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, side: THREE.DoubleSide }),
    print: () => (atlas ? makeMaterial({ vertexColors: true, map: atlas.texture, roughness: 0.55, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }) : null),
    glow: () => makeMaterial({ vertexColors: true }, { unlit: true }),
  };
  const meshes = new Map();   // builder -> bucket name -> { mesh, original }
  const cache = new Map();
  const addMeshes = (from, prefix, materialFor) => {
    const byName = new Map();
    meshes.set(from, byName);
    for (const name of from.buckets.keys()) {
      const material = materialFor(name);
      if (!material) continue;
      const geometry = from.geometry(name);
      geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = `waterworld-${prefix}-${name}`;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
      byName.set(name, { mesh, original: geometry.attributes.position.array.slice() });
    }
  };
  const sharedMaterial = (name) => {
    if (!cache.has(name)) cache.set(name, shared[name]?.() || null);
    return cache.get(name);
  };
  addMeshes(builder, 'set', sharedMaterial);
  addMeshes(floats, 'float', sharedMaterial);
  // Offset towards the camera: the far walls are 150 m away, where 2 cm is not enough.
  murals.forEach(({ builder: own, texture }, i) => addMeshes(own, `mural${i}`,
    () => makeMaterial({ vertexColors: true, map: texture, roughness: 0.8, metalness: 0,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 })));
  const floatMeshes = [...meshes.get(floats).values()].map((entry) => entry.mesh);

  let causticTime = null;
  if ((tier === 'high' || tier === 'ultra') && caustics.length) {
    const web = createCausticTexture();
    if (web) {
      textures.push(web);
      const position = [];
      for (const [x, y, z] of caustics) {
        const h = y + 0.015;
        position.push(x, h, z + 1, x + 1, h, z + 1, x + 1, h, z, x, h, z + 1, x + 1, h, z, x, h, z);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geometry.computeBoundingSphere();
      geometries.push(geometry);
      const material = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { web: { value: null }, time: { value: 0 } }]),
        vertexShader: CAUSTIC_VERT, fragmentShader: CAUSTIC_FRAG,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: true,
        polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      });
      material.uniforms.web.value = web;
      causticTime = material.uniforms.time;
      materials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.name = 'waterworld-caustics';
      mesh.renderOrder = 2;   // after the floor, before the water surface
      group.add(mesh);
    }
  }

  // --------------------------------------------------------------- switching
  const paint = (item, shown) => {
    item.shown = shown;
    for (const { builder: from, name, start, end } of item.ranges) {
      const entry = meshes.get(from)?.get(name);
      if (!entry) continue;
      const attribute = entry.mesh.geometry.attributes.position;
      if (shown) attribute.array.set(entry.original.subarray(start * 3, end * 3), start * 3);
      else attribute.array.fill(0, start * 3, end * 3);
      attribute.addUpdateRange(start * 3, (end - start) * 3);
      attribute.needsUpdate = true;
    }
  };
  for (const item of items) {
    if (!item.intact()) paint(item, false);
    else if (item.hide) chunkStore.hideCells(item.hide);
  }
  const refresh = (item) => {
    const shown = item.intact();
    if (shown === item.shown) return;
    paint(item, shown);
    if (item.hide) chunkStore[shown ? 'hideCells' : 'showCells'](item.hide);
  };

  let clock = 0;
  return {
    group,
    /** Re-check whatever sits on or beside the changed cells. */
    applyDeltas(deltas) {
      const touched = new Set();
      for (const { x, y, z } of deltas) for (const item of watch.get(cellIndex(x, y, z)) || []) touched.add(item);
      for (const item of touched) refresh(item);
    },
    update(dt) {
      if (!(dt > 0)) return;
      clock = (clock + dt) % 600;
      if (causticTime) causticTime.value = clock;
      for (const mesh of floatMeshes) {
        mesh.position.y = Math.sin(clock * 1.4) * 0.025 - 0.02;
        mesh.updateMatrix();
      }
    },
    get stats() {
      return { pieces: pieces.length, shown: items.filter((item) => item.hide && item.shown).length, drawCalls: group.children.length };
    },
    dispose() {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      for (const texture of textures) texture.dispose();
      watch.clear();
      items.length = 0;
      group.removeFromParent();
      group.clear();
    },
  };
}
