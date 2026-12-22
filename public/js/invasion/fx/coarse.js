/**
 * The same shape with fewer triangles, for a distance at which `cell` metres are about a pixel: all vertices of a grid
 * cell move to their common middle and every triangle that collapses goes. Normals and colours are kept apart by the
 * side they face and the material they have, so edges stay edges. For merged kit geometry (units/kit.js).
 */
import * as THREE from '../../vendor/three.module.js';

export function coarse(geometry, cell) {
  const { position, normal, color, surf } = geometry.attributes, index = geometry.index.array, count = position.count;
  const spots = new Map(), corners = new Map(), spotOf = new Uint32Array(count), cornerOf = new Uint32Array(count);
  const middle = [], out = { normal: [], color: [], surf: [], spot: [] };
  for (let i = 0; i < count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const place = `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
    let spot = spots.get(place);
    if (spot === undefined) { spots.set(place, spot = middle.length); middle.push([0, 0, 0, 0]); }
    const m = middle[spot];
    m[0] += x; m[1] += y; m[2] += z; m[3]++;
    spotOf[i] = spot;
    const nx = normal.getX(i), ny = normal.getY(i), nz = normal.getZ(i), ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
    const side = ax >= ay && ax >= az ? (nx > 0 ? 0 : 1) : ay >= az ? (ny > 0 ? 2 : 3) : nz > 0 ? 4 : 5;
    const key = `${spot},${side},${color.getX(i).toFixed(2)},${color.getY(i).toFixed(2)},${surf.getZ(i).toFixed(2)}`;
    let corner = corners.get(key);
    if (corner === undefined) {
      corners.set(key, corner = out.spot.length);
      out.spot.push(spot);
      out.normal.push(0, 0, 0);
      out.color.push(color.getX(i), color.getY(i), color.getZ(i));
      out.surf.push(surf.getX(i), surf.getY(i), surf.getZ(i), surf.getW(i));
    }
    out.normal[corner * 3] += nx; out.normal[corner * 3 + 1] += ny; out.normal[corner * 3 + 2] += nz;
    cornerOf[i] = corner;
  }
  const triangles = [], seen = new Set();
  for (let t = 0; t < index.length; t += 3) {
    const a = spotOf[index[t]], b = spotOf[index[t + 1]], c = spotOf[index[t + 2]];
    if (a === b || b === c || a === c) continue;
    // Several slivers often end up as the same triangle.
    const low = Math.min(a, b, c), key = a === low ? `${a},${b},${c}` : b === low ? `${b},${c},${a}` : `${c},${a},${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    triangles.push(cornerOf[index[t]], cornerOf[index[t + 1]], cornerOf[index[t + 2]]);
  }
  const at = new Float32Array(out.spot.length * 3), facing = new Float32Array(out.normal);
  out.spot.forEach((spot, i) => {
    const m = middle[spot], k = 1 / (Math.hypot(facing[i * 3], facing[i * 3 + 1], facing[i * 3 + 2]) || 1);
    for (let j = 0; j < 3; j++) { at[i * 3 + j] = m[j] / m[3]; facing[i * 3 + j] *= k; }
  });
  const result = new THREE.BufferGeometry();
  result.setAttribute('position', new THREE.BufferAttribute(at, 3));
  result.setAttribute('normal', new THREE.BufferAttribute(facing, 3));
  result.setAttribute('color', new THREE.BufferAttribute(new Float32Array(out.color), 3));
  result.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(out.surf), 4));
  result.setIndex(triangles);
  result.computeBoundingSphere();
  return result;
}
