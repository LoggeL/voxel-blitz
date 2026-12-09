import * as THREE from '../vendor/three.module.js';
import { createBlenderParts } from '../engine/blender-assets.js';

// Thigh tape in the thigh joint frame. The lift clears the fabric and its far LOD.
const BAND_LOW = -0.150, BAND_HIGH = -0.095, BAND_LIFT = 0.006;
const BAND_REACH = 0.04;
const ATTRIBUTES = ['position', 'normal', 'uv', 'color'];
const GETTERS = ['getX', 'getY', 'getZ', 'getW'];
const bands = new WeakMap();

/** Keep the part of a polygon on the `sign` side of the plane y = level. */
function clipY(polygon, level, sign) {
  const kept = [];
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i + 1) % polygon.length];
    const da = (a[1] - level) * sign, db = (b[1] - level) * sign;
    if (da >= 0) kept.push(a);
    if ((da >= 0) !== (db >= 0)) kept.push(a.map((value, k) => value + (b[k] - value) * da / (da - db)));
  }
  return kept;
}

/** Welded pieces running well past both tape edges: the leg and its seams, not the cargo pouch. */
function legTriangles(triangles) {
  const links = new Map();
  const find = vertex => {
    let key = vertex.slice(0, 3).map(value => value.toFixed(4)).join();
    if (!links.has(key)) links.set(key, key);
    while (links.get(key) !== key) {
      links.set(key, links.get(links.get(key)));
      key = links.get(key);
    }
    return key;
  };
  for (const [a, b, c] of triangles) for (const other of [b, c]) links.set(find(other), find(a));
  const spans = new Map();
  for (const triangle of triangles) {
    const root = find(triangle[0]), span = spans.get(root) || [Infinity, -Infinity];
    for (const [, y] of triangle) { span[0] = Math.min(span[0], y); span[1] = Math.max(span[1], y); }
    spans.set(root, span);
  }
  return triangles.filter(triangle => {
    const [low, high] = spans.get(find(triangle[0]));
    return low < BAND_LOW - BAND_REACH && high > BAND_HIGH + BAND_REACH;
  });
}

/** Cut the tape out of the thigh fabric itself, so it follows every fold. Page-owned. */
function thighBand(meshes) {
  const key = meshes[0].geometry;
  if (bands.has(key)) return bands.get(key);
  const layout = ATTRIBUTES.map(name => [name, key.getAttribute(name)?.itemSize]).filter(([, size]) => size);
  const output = [];
  for (const mesh of meshes) {
    const { geometry, position: offset } = mesh;
    const index = geometry.index;
    const count = index ? index.count : geometry.getAttribute('position').count;
    const read = i => layout.flatMap(([name, size]) => {
      const attribute = geometry.getAttribute(name);
      return Array.from({ length: size }, (_, k) => (attribute && k < attribute.itemSize ? attribute[GETTERS[k]](i) : 1)
        + (name === 'position' ? offset.getComponent(k) : 0));
    });
    const triangles = [];
    for (let i = 0; i < count; i += 3) triangles.push([0, 1, 2].map(k => read(index ? index.getX(i + k) : i + k)));
    for (const triangle of legTriangles(triangles)) {
      const polygon = clipY(clipY(triangle, BAND_LOW, 1), BAND_HIGH, -1);
      for (let k = 2; k < polygon.length; k++) output.push(polygon[0], polygon[k - 1], polygon[k]);
    }
  }
  // Lift radially from the limb axis: split normals would open seams.
  const lifted = output.map(vertex => {
    const grow = 1 + BAND_LIFT / Math.max(0.02, Math.hypot(vertex[0], vertex[2]));
    return [vertex[0] * grow, vertex[1], vertex[2] * grow, ...vertex.slice(3)];
  });
  const band = new THREE.BufferGeometry();
  let at = 0;
  for (const [name, size] of layout) {
    band.setAttribute(name, new THREE.Float32BufferAttribute(lifted.flatMap(vertex => vertex.slice(at, at + size)), size));
    at += size;
  }
  band.computeBoundingBox();
  band.computeBoundingSphere();
  band.userData.pageOwned = true;
  bands.set(key, band);
  return band;
}

/** Both legs carry the accent enamel, so a team still reads when the torso is behind cover. */
function addThighBand(thigh, accent) {
  const cloth = thigh.children.filter(child => child.isMesh &&
    (child.material.name === 'Cloth | anthracite twill' || child.material.name === 'Suit | shadow panels'));
  if (!cloth.length) return;
  const band = new THREE.Mesh(thighBand(cloth), accent);
  band.name = 'team_band';
  band.castShadow = cloth[0].castShadow;
  band.receiveShadow = cloth[0].receiveShadow;
  thigh.add(band);
}

/** Bind the authored PBR finishes to the existing per-avatar cosmetic and team slots. */
export function createRivetParts({ suit, dark, armor, visor, skin, accent }) {
  const parts = createBlenderParts('rivet', { materialFor(original) {
    const { slot, paletteColor } = original.userData;
    let material;
    if (slot === 'suit') material = suit.copy(original);
    else if (slot === 'dark') material = dark.copy(original);
    else if (original.name === 'Armor | rescue orange') material = accent.copy(original);
    else if (slot === 'skin') {
      const swatch = skin.color.clone();
      material = skin.copy(original);
      material.color.copy(swatch);
    } else if (paletteColor === 0x26323b) material = armor.copy(original);
    else if (paletteColor === 0x6aa5af) material = visor.copy(original);
    else material = original.clone();
    material.transparent = true;
    return material;
  } });
  if (parts) for (const side of ['l', 'r']) addThighBand(parts[`${side}Thigh`], accent);
  return parts;
}
