// QV-6: the piece held in the cradle is the same material that left the map.
import * as THREE from '../vendor/three.module.js';
import { DEFAULT_BLOCK_TILES, faceTile, mapSurface, TILE, TILE_PX, TILE_PAINTERS, tileStructure } from '../engine/atlas.js';
import { DETAIL_PX, paintDetailLayers } from '../engine/terrain-detail.js';
import { quarryProfile } from '../../../shared/quarry-rules.js';

const tileNames = Object.fromEntries(Object.entries(TILE).map(([name, slot]) => [slot, name]));
const strips = new Map();

/**
 * Keep each edge shared between faces. The chipped corners are cut back more
 * deeply than the arrises and the broad, just-broken planes catch the light.
 */
export function quarryGeometry(world = false) {
  const n = world ? 4 : 8;
  const geometry = new THREE.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed();
  geometry.clearGroups();
  const { position, uv } = geometry.attributes;
  const colors = new THREE.BufferAttribute(new Float32Array(position.count * 3), 3);
  const vertex = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    vertex.fromBufferAttribute(position, i);
    const { x, y, z } = vertex;
    const edge = (Math.abs(x) === 0.5) + (Math.abs(y) === 0.5) + (Math.abs(z) === 0.5);
    const h = Math.sin(x * 91 + y * 157 + z * 47 + 2.91) * 15731.745;
    const noise = h - Math.floor(h);
    const loss = edge === 3 ? 0.115 + noise * 0.16 : edge === 2 ? 0.036 + (noise ** 3) * 0.121
      : 0.009 * noise;
    vertex.multiplyScalar(1 - loss);
    position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    const shade = edge > 1 ? 0.75 + noise * 0.6 : 0.925 + noise * 0.15;
    colors.setXYZ(i, shade, shade, shade);
    // One draw for the whole block: the texture strip stores side, top, bottom.
    const face = Math.floor(i / (n * n * 6));
    const tile = face === 2 ? 1 : face === 3 ? 2 : 0;
    uv.setXY(i, 0.01 + 0.98 * uv.getX(i), (tile + 0.99 - 0.98 * uv.getY(i)) / 3);
  }
  geometry.setAttribute('color', colors);
  geometry.computeVertexNormals();
  return geometry;
}

export function quarryTile(block, face, mapId = null) {
  if (!DEFAULT_BLOCK_TILES[block]) return null;
  const surface = mapSurface(mapId);
  const base = faceTile(block, face);
  const tile = surface.remap?.[base] ?? base;
  return face === 2 || face === 3 ? tile : surface.sides?.[tile] ?? tile;
}

function texture(pixels, side, colorSpace) {
  const height = pixels.length / (4 * side);
  const map = new THREE.DataTexture(pixels, side, height);
  if (height === side) {
    map.wrapT = THREE.RepeatWrapping;
    map.repeat.y = 3;
  }
  map.colorSpace = colorSpace;
  map.magFilter = side === TILE_PX ? THREE.NearestFilter : THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.userData.pageOwned = true;
  map.needsUpdate = true;
  return map;
}

/**
 * Paint only the three faces that a held voxel needs. The first-person
 * close-up uses the world's detailed surface generator (real board seams,
 * brick mortar, metal panels and end grain). Avatars share the small strip.
 * The finite tile triples are cached across lives, never keyed by player.
 */
function coreMaps(block, world, mapId) {
  const tiles = [0, 2, 3].map(face => quarryTile(block, face, mapId));
  // Most solids use one tile on all faces. Repeat its UVs rather than
  // generating three copies of the same PBR material on the capture frame.
  if (tiles[0] === tiles[1] && tiles[0] === tiles[2]) tiles.length = 1;
  const key = (world ? 'far:' : 'near:') + tiles.join('.');
  if (strips.has(key)) return strips.get(key);
  const base = new Uint8Array(TILE_PX * TILE_PX * 4 * tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    const paint = TILE_PAINTERS[tiles[i]];
    if (!paint) return null;
    for (let y = 0; y < TILE_PX; y++) for (let x = 0; x < TILE_PX; x++) {
      base.set(paint(x, y), ((i * TILE_PX + y) * TILE_PX + x) * 4);
    }
  }
  let albedo = base, normalMap = null;
  if (!world) {
    const detail = paintDetailLayers(base, TILE_PX, tiles.map(tile => tileNames[tile]), i => tileStructure(tiles[i]));
    albedo = detail.albedo;
    // The terrain shader stores gloss and panel flags in BA. Reconstruct
    // tangent-space Z for the rig's standard material instead.
    const n = detail.surface;
    for (let i = 0; i < n.length; i += 4) {
      const x = n[i] / 127.5 - 1, y = n[i + 1] / 127.5 - 1;
      n[i + 2] = Math.round(127.5 * (1 + Math.sqrt(Math.max(0, 1 - x * x - y * y))));
      n[i + 3] = 255;
    }
    normalMap = texture(n, DETAIL_PX, THREE.NoColorSpace);
  }
  const map = texture(albedo, world ? TILE_PX : DETAIL_PX, THREE.SRGBColorSpace);
  map.name = 'quarry:' + key;
  const maps = { map, normalMap };
  strips.set(key, maps);
  return maps;
}

// A few loose grains still in the field. The mesh rotates around the
// captured piece as a whole; the smallest fragments catch the coil light.
function suspendedGrains() {
  const geometry = new THREE.TetrahedronGeometry(1);
  const positions = [], colors = [], v = new THREE.Vector3();
  for (let i = 0; i < 13; i++) {
    const angle = 2.4 * i;
    const r = 0.63 + 0.11 * Math.sin(i * 42);
    const scale = 0.019 + 0.03 * (0.5 + 0.5 * Math.sin(i * 21));
    for (let j = 0; j < geometry.attributes.position.count; j++) {
      v.fromBufferAttribute(geometry.attributes.position, j);
      positions.push(r * Math.cos(angle) + v.x * scale, Math.cos(i * 33) * 0.29 + v.y * scale * 0.62,
        r * Math.sin(angle) + v.z * scale * 1.3);
      const brightness = i % 3 === 0 ? 1.3 : 0.26;
      colors.push(brightness * 0.47, brightness * 1.2, brightness);
    }
  }
  geometry.dispose();
  const dust = new THREE.BufferGeometry();
  dust.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  dust.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const grains = new THREE.Mesh(dust, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
  grains.name = 'quarry-suspended-grains';
  return grains;
}

/** The motion owner supplies seconds since contact, not a per-frame increment. */
export function createQuarryCore({ edge = 0.082, world = false } = {}) {
  const group = new THREE.Group();
  group.name = 'quarry-core';
  group.visible = false;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0x073a37, emissiveIntensity: 0.65 });
  const rock = new THREE.Mesh(quarryGeometry(world), material);
  rock.name = 'quarry-material';
  rock.scale.setScalar(edge);
  group.add(rock);
  const grains = world ? null : suspendedGrains();
  if (grains) {
    grains.scale.setScalar(edge);
    group.add(grains);
  }
  group.userData.pose = (block, age, reducedMotion = false, mapId = null) => {
    const profile = quarryProfile(block);
    group.visible = profile.material !== 'air';
    if (!group.visible) return;
    if (group.userData.block !== block || group.userData.mapId !== mapId) {
      group.userData.block = block;
      group.userData.mapId = mapId;
      const metal = profile.material === 'metal', glass = profile.material === 'glass';
      const maps = coreMaps(block, world, mapId);
      material.color.setHex(maps ? 0xffffff : profile.color);
      material.map = maps?.map ?? null;
      material.normalMap = maps?.normalMap ?? null;
      material.normalScale.setScalar(0.82);
      material.metalness = metal ? 0.65 : 0.04;
      material.roughness = glass ? 0.14 : metal ? 0.39 : 0.82;
      material.transparent = glass;
      material.opacity = glass ? 0.8 : 1;
      material.needsUpdate = true;
    }
    const time = reducedMotion || !Number.isFinite(age) ? 0 : age;
    rock.rotation.set(0.31 + time * 0.64, -0.54 + time * 1.56, 0.12 + 0.25 * Math.sin(time * 2.18));
    if (grains) grains.rotation.set(0.2 * Math.cos(time * 7), -time * 4.7, 0.16 * Math.sin(time * 6));
  };
  return group;
}
