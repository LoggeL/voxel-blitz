// The airspace apron's ground (shared/world/airspace.js): the outer valley
// between a map with aircraft and its horizon ranges, drawn as ONE indexed
// heightfield with the backdrop's baked light and aerial-perspective fog
// (map-backdrop.js), so it melts into the ranges behind it.
//
// The authority is the apron's cell grid (8 m cells, 16 m terraces past the
// fine band); the mesh is a smooth surface through it: every vertex takes the
// mean ground of the cells it touches, on an 8 m lattice inside the fine band
// and a 16 m lattice beyond (the odd fine vertices on that seam are pinned to
// the coarse edge, so the two grids share their border without cracks). Map
// edge vertices take the outside cells only, which start at the map rim's
// own height. River cells add a flat water sheet at the surface height.
//
// Surface colour is painted per pixel, not per vertex: the vertex colour is
// only the baked light, and a one-texel-per-cell kind map picks the ground, so
// woods, fields and meadows keep sharp (noise-frayed) edges up close. With
// `detail` the shader adds tree crowns, strip fields with furrows, tufts and
// bushes, scree and sand ripples from the shared noise sheet; `trees` stands
// instanced pines on the forest cells nearest the map. Neither changes the
// ground the server flies over.

import * as THREE from '../vendor/three.module.js';
import { fbm2, mulberry32 } from '../../../shared/noise.js';
import { APRON_KIND } from '../../../shared/world/airspace.js';
import { backdropBuilder, backdropAirMaterial } from './map-backdrop.js';
import { createSkyNoiseTexture } from './sky-noise.js';

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Pines stand on forest cells up to this far beyond the map (metres). */
export const APRON_TREE_REACH = 220;
/**
 * No pine tip stands higher than this over the canopy aircraft collide with
 * (metres): the pines are drawn only, so a taller one could be flown through.
 */
export const APRON_TREE_TIP = 3;

const GROUND_HEAD = /* glsl */ `
uniform sampler2D apronKinds;
uniform vec4 apronRect;       // kind grid: origin x, z, 1 / width, 1 / depth
uniform vec3 apronTint[ 10 ]; // ground colour per APRON_KIND
uniform vec3 apronSun;        // xy: horizontal direction to the sun, z: detail on
varying float vApronSteep;    // slope towards bare rock; -1 keeps the vertex colour (water)
float apronKindAt( vec2 p ) {
  return floor( texture2D( apronKinds, ( p - apronRect.xy ) * apronRect.zw ).r * 255.0 + 0.5 );
}`;

const GROUND_COLOR = /* glsl */ `
{
  vec2 vbP = vBackdropPos.xz;
  // A few metres of noise warp the cell lookup: organic edges, not a grid.
  vec2 vbQ = vbP + ( texture2D( backdropNoise, vbP * 0.0093 ).rb - 0.5 ) * 22.0;
  int vbK = int( min( apronKindAt( vbQ ), 9.0 ) );
  vec3 vbBase = apronTint[ vbK ];
  vec3 vbCol = vbBase;
  float vbBeds = 0.0;   // rock strata by height, also drawn on cliff faces
  float vbWater = 0.0;  // faint drifting tone on the river sheet
  float vbFray = 0.0;   // ragged edge of the cliff tone
  float vbScree = 0.0;  // broken stone on the cliff faces
  if ( apronSun.z < 0.5 ) {
    // Low: one read, canopy clumps on the woods and a soft mottle elsewhere.
    float vbClump = texture2D( backdropNoise, vbP / 41.0 ).g - 0.5;
    vbCol *= 1.0 + vbClump * ( vbK == 3 ? 1.5 : vbK == 6 ? 0.0 : 0.4 );
    vbWater = vbClump * 0.12;
    vbFray = vbClump * 0.25;
  } else {
    #ifdef USE_FOG
      float vbNear = 1.0 - smoothstep( 320.0, 1100.0, vFogDepth );
    #else
      float vbNear = 1.0;
    #endif
    vec4 vbFine = texture2D( backdropNoise, vbP / 29.0 );
    vec4 vbMid = texture2D( backdropNoise, vbP / 173.0 + 0.31 );
    vbWater = ( vbMid.r - 0.5 ) * 0.4 + ( vbFine.r - 0.5 ) * 0.16;
    // Open ground: tufts, bare patches and clusters of bushes.
    vec3 vbGround = vbBase * ( 1.0 + ( vbFine.g - 0.5 ) * 0.8 * vbNear + ( vbMid.r - 0.5 ) * 0.6 );
    float vbBush = smoothstep( 0.76, 0.86, vbFine.g ) * smoothstep( 0.54, 0.68, vbMid.b );
    vbGround = mix( vbGround, apronTint[ 3 ] * 1.05, vbBush * vbNear * ( vbK < 2 ? 0.7 : 0.0 ) );
    // Woods: crowns about 5 m wide, lit on the sun side, darker gaps between.
    float vbCrown = texture2D( backdropNoise, vbP / 41.0 ).g;
    float vbCrownSun = texture2D( backdropNoise, ( vbP + apronSun.xy * 1.4 ) / 41.0 ).g;
    vec3 vbWoods = vbBase * mix( 0.4, 1.5, smoothstep( 0.32, 0.72, vbCrown ) )
      * clamp( 1.0 + ( vbCrown - vbCrownSun ) * 1.6, 0.55, 1.5 ) * ( 0.5 + vbFine.g );
    vbWoods = mix( vbBase, vbWoods, 0.55 + 0.45 * vbNear );
    // Strip fields: ripe, green, ploughed or cut plots with furrows and margins.
    vec2 vbF = vec2( vbP.x * 0.94 + vbP.y * 0.34, vbP.y * 0.94 - vbP.x * 0.34 );
    vec2 vbPlot = vbF / vec2( 58.0, 38.0 );
    float vbId = fract( sin( dot( floor( vbPlot ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    vec3 vbField = vbId < 0.35 ? vbBase : vbId < 0.6 ? apronTint[ 0 ] * vec3( 1.1, 1.25, 0.85 )
      : vbId < 0.8 ? vbBase * vec3( 0.55, 0.43, 0.42 ) : vbBase * vec3( 1.12, 1.14, 1.2 );
    float vbRow = ( vbId < 0.5 ? vbF.y : vbF.x ) / 3.4;
    float vbThin = max( fwidth( vbF.x ), fwidth( vbF.y ) ) / 3.4;
    vbField *= 1.0 + ( abs( fract( vbRow ) - 0.5 ) * 4.0 - 1.0 ) * 0.28 * ( 1.0 - smoothstep( 0.2, 0.65, vbThin ) );
    vbField *= 1.0 + ( vbFine.r - 0.5 ) * 0.25;
    vec2 vbEdge = vec2( 29.0, 19.0 ) - abs( fract( vbPlot ) - 0.5 ) * vec2( 58.0, 38.0 );
    vbField = mix( vbField, apronTint[ 0 ] * 0.72, ( 1.0 - smoothstep( 0.8, 1.9, min( vbEdge.x, vbEdge.y ) ) ) * vbNear );
    // Bedded rock, scree and shingle, and wind-rippled sand with scrub. The
    // beds wander and break up: level lines would read as corduroy on a slope.
    vbFray = ( vbFine.g - 0.5 ) * 0.45;   // stone-sized teeth
    vbScree = ( vbFine.g - 0.5 ) * 0.45 * vbNear;
    vbBeds = sin( vBackdropPos.y * 0.9 + vbMid.r * 9.0 + vbFine.r * 2.0 ) * 0.6
      + sin( vBackdropPos.y * 2.3 + vbMid.b * 5.0 + vbFine.b * 4.0 ) * 0.4;
    vec3 vbRock = vbBase * ( 1.0 + vbBeds * 0.17 - 0.25 * smoothstep( 0.36, 0.2, vbFine.g ) * vbNear + ( vbMid.g - 0.5 ) * 0.35 );
    vec3 vbShingle = vbBase * ( 1.0 + ( vbFine.g - 0.5 ) * 0.6 * vbNear + ( vbMid.r - 0.5 ) * 0.3 );
    if ( vbK == 7 ) vbShingle = mix( vbShingle, apronTint[ 8 ], 0.35 );
    float vbWave = dot( vbP, vec2( 0.86, 0.5 ) ) * 1.15;
    vec3 vbSand = vbBase * ( 1.0 + sin( vbWave + vbMid.r * 11.0 + vbFine.r * 3.0 ) * 0.065 * ( 1.0 - smoothstep( 0.6, 1.8, fwidth( vbWave ) ) )
      + ( vbMid.r - 0.5 ) * 0.4 );
    vbSand = mix( vbSand, apronTint[ 3 ] * 0.85, smoothstep( 0.76, 0.85, vbFine.g ) * smoothstep( 0.54, 0.7, vbMid.b ) * vbNear );
    vbCol = vbK == 2 ? vbField : vbK == 3 ? vbWoods : ( vbK == 4 || vbK == 9 ) ? vbRock
      : ( vbK == 5 || vbK == 7 ) ? vbShingle : vbK == 8 ? vbSand : vbK == 6 ? vbBase : vbGround;
    // The tree line throws its shadow onto the open ground away from the sun.
    float vbSunKind = apronKindAt( vbQ + apronSun.xy * 7.0 );
    if ( vbK != 3 && abs( vbSunKind - 3.0 ) < 0.5 ) vbCol *= 0.68;
    // Metre-scale grain, and under a low pass crisp leaf and stone clumps
    // half a metre wide (thresholded, so they keep an edge at arm's length).
    float vbGrain = texture2D( backdropNoise, vbP / 13.0 ).g - 0.5;
    float vbLeaf = smoothstep( 0.4, 0.62, texture2D( backdropNoise, vbP / 5.3 + 0.17 ).g ) - 0.5;
    #ifdef USE_FOG
      vbGrain += vbLeaf * 0.55 * ( 1.0 - smoothstep( 40.0, 170.0, vFogDepth ) );
    #endif
    vbCol *= 1.0 + vbGrain * ( vbK == 6 ? 0.0 : vbK == 8 ? 0.3 : ( vbK == 4 || vbK == 9 ) ? 0.55 : 1.0 ) * vbNear;
  }
  // Cliffs take the rock tone: the cell kinds would smear into streaks down
  // them. A narrow ragged step: a wide blend read as mist against the foot.
  float vbCliff = smoothstep( 0.36, 0.52, vApronSteep + vbFray );
  vbCol = mix( vbCol, apronTint[ 4 ] * ( 1.0 + vbBeds * 0.2 + vbScree ), vbCliff * ( vbK == 3 ? 0.25 : 0.92 ) );
  diffuseColor.rgb *= vApronSteep > -0.5 ? vbCol : vec3( 1.0 + vbWater );
}`;

/** One texel per apron cell (the kind); cells under the map copy their nearest outside neighbour. */
function kindTexture(apron, sx, sz) {
  const { cell, origin, nx, nz } = apron;
  const data = new Uint8Array(nx * nz);
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    let x = origin + (ix + 0.5) * cell, z = origin + (iz + 0.5) * cell;
    if (x > 0 && x < sx && z > 0 && z < sz) {
      const nearest = Math.min(x, sx - x, z, sz - z);
      if (nearest === x) x = -cell / 2;
      else if (nearest === sx - x) x = sx + cell / 2;
      else if (nearest === z) z = -cell / 2;
      else z = sz + cell / 2;
    }
    data[iz * nx + ix] = apron.kindAt(x, z);
  }
  const texture = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  texture.name = 'airspace-apron-kinds';
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
 * A unit pine: three drooping star-shaped tiers (24 triangles), light baked
 * into the vertex colours with dark creases and lit tips. Instances are scaled,
 * never turned, so the baked sun side stays right.
 */
function pineGeometry(builder, color) {
  const position = [], colors = [], fx = [], index = [];
  const vertex = (x, y, z, nx, ny, nz, lift) => {
    const len = Math.hypot(nx, ny, nz) || 1;
    position.push(x, y, z);
    colors.push(...builder.shade(color.map((value) => value * lift), nx / len, ny / len, nz / len));
    fx.push(0, 0);
  };
  for (const [radius, y0, y1, lift] of [[1, 0, 0.56, 1.05], [0.76, 0.3, 0.8, 1.25], [0.5, 0.58, 1, 1.45]]) {
    const base = position.length / 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, crease = i % 2 === 1, r = radius * (crease ? 0.56 : 1);
      vertex(Math.cos(a) * r, y0 + (crease ? 0.09 : 0), Math.sin(a) * r, Math.cos(a), 0.7, Math.sin(a), lift * (crease ? 0.65 : 1.1));
    }
    vertex(0, y1, 0, 0, 1, 0, lift * 1.2);
    for (let i = 0; i < 8; i++) index.push(base + i, base + 8, base + (i + 1) % 8);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('backdropFx', new THREE.Float32BufferAttribute(fx, 2));
  geometry.setIndex(index);
  return geometry;
}

/** Clumped needles: the backdrop material plus a metre-scale light and shade over each crown. */
function pineMaterial(air, noise) {
  const material = backdropAirMaterial(air, 'airspace-pines-v1', { surface: false });
  material.name = 'airspace-apron-pines';
  const backdropCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    backdropCompile(shader, renderer);
    shader.uniforms.backdropNoise = { value: noise };
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  // Two projections, so no face of a crown combs the noise into streaks (and
  // little vertical stretch, which drew rings round them).
  float vbNeedles = texture2D( backdropNoise, vBackdropPos.xz / 10.0 ).g
    + texture2D( backdropNoise, vec2( vBackdropPos.x + vBackdropPos.z, vBackdropPos.y * 1.2 ) / 11.0 ).g;
  diffuseColor.rgb *= max( 0.3, 1.5 * vbNeedles - 0.5 );`);
  };
  return material;
}

/**
 * Pines on the forest cells near the map, one instanced draw per side of the
 * map (so a view only pays for the woods it faces). Each stands in the canopy
 * surface with its crown reaching up to the collision canopy and a little over.
 */
function plantPines(apron, { sx, sz }, surfaceAt, geometry, material) {
  const rng = mulberry32(0x50494E45);
  const sides = [[], [], [], []];
  for (let iz = 0; iz < apron.nz; iz++) for (let ix = 0; ix < apron.nx; ix++) {
    if (apron.kind[iz * apron.nx + ix] !== APRON_KIND.FOREST) continue;
    const x0 = apron.origin + ix * apron.cell, z0 = apron.origin + iz * apron.cell;
    const cx = x0 + apron.cell / 2, cz = z0 + apron.cell / 2;
    if (Math.max(-cx, cx - sx, -cz, cz - sz) > APRON_TREE_REACH) continue;
    // Side by the wider axis offset from the map centre: east, west, south, north.
    const ox = (cx - sx / 2) / sx, oz = (cz - sz / 2) / sz;
    const side = Math.abs(ox) > Math.abs(oz) ? (ox > 0 ? 0 : 1) : (oz > 0 ? 2 : 3);
    for (let k = rng() < 0.8 ? 2 : 1; k > 0; k--) {
      const x = x0 + 1 + rng() * (apron.cell - 2), z = z0 + 1 + rng() * (apron.cell - 2);
      const y = surfaceAt(x, z);
      if (y == null) continue;
      // The drawn canopy dips below the collision one at the edge of the woods:
      // there a crown may grow taller, never past the tip limit.
      const top = Math.min(y + 6.5, apron.groundAt(x, z) + APRON_TREE_TIP * (0.4 + 0.6 * rng()));
      const girth = 0.85 + rng() * 0.3, light = 0.78 + rng() * 0.44, warm = rng();
      if (top - y < 1.2) continue;   // it would barely show over the canopy
      // Stand just under the lowest ground below the skirt (no crown floats off a
      // slope), and stay slender, so the small pine still reads as one.
      let base = y;
      for (const [dx, dz] of [[1.7, 0], [-1.7, 0], [0, 1.7], [0, -1.7]]) base = Math.min(base, surfaceAt(x + dx, z + dz) ?? y);
      base -= 0.7;
      const radius = Math.min(2.4, Math.max(1.4, (top - base) * 0.46)) * girth;
      sides[side].push([x, base, z, radius, top - base, light, warm]);
    }
  }
  const matrix = new THREE.Matrix4(), tint = new THREE.Color();
  return sides.filter((list) => list.length).map((list) => {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = 'airspace-apron-pines';
    list.forEach(([x, y, z, radius, tall, light, warm], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(radius, tall, radius).setPosition(x, y, z));
      mesh.setColorAt(i, tint.setRGB(light * (0.92 + warm * 0.22), light, light * (1.06 - warm * 0.2)));
    });
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    return mesh;
  });
}

/**
 * @param {object} palette mapAtmosphere() result (palette.backdrop.apron configures colours)
 * @param {object} apron apronFor() result
 * @param {{sx:number,sz:number}} dimensions map extents
 * @param {{detail?:boolean, trees?:boolean}} options graphics tier: surface detail and instanced pines
 * @returns {{group:THREE.Group, stats:{draws:number, vertices:number, waterCells:number, trees:number}, dispose:()=>void}|null}
 */
export function buildAirspaceApron(palette = {}, apron, dimensions, { detail = true, trees = false } = {}) {
  const cfg = palette.backdrop;
  if (!cfg || cfg.lit || !apron || !dimensions) return null;
  const style = cfg.apron || {};
  const colors = (style.colors || ['#5d7238']).map(lin);
  const bank = lin(style.bank || '#6b6648');
  const water = lin(cfg.sea?.color || '#36505a');
  const jitter = style.jitter ?? 0.08;
  const b = backdropBuilder(palette, cfg);
  const { sx, sz } = dimensions, { cell, fineBand } = apron, reach = -apron.origin;
  const inside = (x, z) => x > 0 && x < sx && z > 0 && z < sz;
  const gap = (x, z) => Math.max(0, -x, x - sx, -z, z - sz);
  const steepness = [];

  // Mean ground of the outside cells around a lattice point.
  const sample = (x, z) => {
    let sum = 0, n = 0;
    for (const [dx, dz] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
      const px = x + dx * cell, pz = z + dz * cell;
      if (px >= 0 && px < sx && pz >= 0 && pz < sz) continue;
      const h = apron.groundAt(px, pz);
      if (h < 0) continue;
      sum += h; n++;
    }
    return n ? sum / n : null;
  };

  // One lattice: (x0..x1, z0..z1) at `step`, skipping the map interior; vertices are shared.
  const lattice = (x0, z0, x1, z1, step, keep, pin) => {
    const nx = Math.round((x1 - x0) / step) + 1, nz = Math.round((z1 - z0) / step) + 1;
    const ids = new Int32Array(nx * nz).fill(-1), heights = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const x = x0 + i * step, z = z0 + j * step;
      if (inside(x, z) || !keep(x, z)) continue;
      const y = pin?.(x, z) ?? sample(x, z);
      if (y == null) continue;
      heights[j * nx + i] = y; ids[j * nx + i] = 0;
    }
    // A neighbour this lattice does not draw (under the map, or the other side
    // of the seam) reads as level: its zero height drew a rocky line there.
    const at = (i, j, own) => {
      const k = Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i));
      return ids[k] < 0 ? own : heights[k];
    };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (ids[k] < 0) continue;
      const x = x0 + i * step, z = z0 + j * step, y = heights[k];
      // Normal from the lattice slope (edges reuse their own height).
      const gx = (at(i + 1, j, y) - at(i - 1, j, y)) / (2 * step), gz = (at(i, j + 1, y) - at(i, j - 1, y)) / (2 * step);
      const len = Math.hypot(gx, 1, gz), n = [-gx / len, 1 / len, -gz / len];
      const tone = 1 + jitter * fbm2(x / 46, z / 46, 77, 3);
      const haze = clamp01(gap(x, z) / (reach * 1.15)) * 0.25;
      ids[k] = b.position.length / 3;
      // Soft relief light: half the slope normal, so lee sides stay ground, not shadow.
      const sl = Math.hypot(n[0] * 0.5, 0.5 + n[1] * 0.5, n[2] * 0.5);
      b.vertex(x, y, z, n[0], n[1], n[2], b.shade([tone, tone, tone], n[0] * 0.5 / sl, (0.5 + n[1] * 0.5) / sl, n[2] * 0.5 / sl), haze, 0);
      steepness.push(clamp01((Math.hypot(gx, gz) - 0.35) / 0.6));
    }
    for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < nx; i++) {
      const a = ids[j * nx + i], c = ids[j * nx + i + 1], d = ids[(j + 1) * nx + i], e = ids[(j + 1) * nx + i + 1];
      if (a < 0 || c < 0 || d < 0 || e < 0) continue;
      b.index.push(a, d, e, a, e, c);
    }
    return {
      at: (x, z) => heights[Math.round((z - z0) / step) * nx + Math.round((x - x0) / step)],
      /** Height of the drawn triangles at x, z, or null where this lattice has none. */
      surfaceAt(x, z) {
        const i = Math.floor((x - x0) / step), j = Math.floor((z - z0) / step);
        if (i < 0 || j < 0 || i + 1 >= nx || j + 1 >= nz) return null;
        const k = j * nx + i;
        if (ids[k] < 0 || ids[k + 1] < 0 || ids[k + nx] < 0 || ids[k + nx + 1] < 0) return null;
        const u = (x - x0) / step - i, v = (z - z0) / step - j;
        const h00 = heights[k], h10 = heights[k + 1], h01 = heights[k + nx], h11 = heights[k + nx + 1];
        return u > v ? h00 + (h10 - h00) * u + (h11 - h10) * v : h00 + (h11 - h01) * u + (h01 - h00) * v;
      },
    };
  };

  // Coarse ring first (16 m), then the fine band (8 m) pinned to it on their shared border.
  const coarse = cell * 2, f = fineBand, r = reach;
  const outer = lattice(-r, -r, sx + r, sz + r, coarse, (x, z) => gap(x, z) >= f);
  const fine = lattice(-f, -f, sx + f, sz + f, cell, () => true, (x, z) => {
    if (gap(x, z) < f) return null;
    // On the seam: the coarse surface (odd fine vertices lie halfway along a coarse edge).
    const ox = Math.floor((x + r) / coarse) * coarse - r, oz = Math.floor((z + r) / coarse) * coarse - r;
    const tx = (x - ox) / coarse, tz = (z - oz) / coarse;
    return tx > 0 ? outer.at(ox, oz) * (1 - tx) + outer.at(ox + coarse, oz) * tx
      : outer.at(ox, oz) * (1 - tz) + outer.at(ox, oz + coarse) * tz;
  });

  // River water: one flat sheet per water cell at the surface height.
  let sheets = 0;
  for (let iz = 0; iz < apron.nz; iz++) for (let ix = 0; ix < apron.nx; ix++) {
    const i = iz * apron.nx + ix, y = apron.water[i];
    if (!(y > 0)) continue;
    const x0 = apron.origin + ix * cell, z0 = apron.origin + iz * cell;
    // Overlap the neighbours a little so the sheet has no seams between cells.
    const haze = clamp01(gap(x0, z0) / (reach * 1.15)) * 0.4;
    b.quad([x0 - 0.5, y, z0 + cell + 0.5], [x0 + cell + 0.5, y, z0 + cell + 0.5], [x0 + cell + 0.5, y, z0 - 0.5], [x0 - 0.5, y, z0 - 0.5],
      [0, 1, 0], [b.shade(water, 0, 1, 0)], { haze: [haze, haze, haze, haze] });
    steepness.push(-1, -1, -1, -1);
    sheets++;
  }

  const geometry = b.build({ normals: false });
  geometry.setAttribute('apronSteep', new THREE.Float32BufferAttribute(steepness, 1));
  // The apron fogs like the map's own terrain (full scene fog, little extra
  // air), so the map does not stand out as a hazier box from the apron.
  const air = { ...cfg, air: { strength: 0.12, near: 500, far: 1600, fog: 1, ...style.air } };
  // The ground and pines paint their own detail, so they skip the backdrop's
  // three reads of soft surface noise.
  const material = backdropAirMaterial(air, 'airspace-ground-v1', { surface: false });
  material.name = 'airspace-apron';
  const kinds = kindTexture(apron, sx, sz);
  // The ground is mostly seen at a grazing angle: without anisotropy the mip
  // chain would average its detail away a few dozen metres out. It is also the
  // costliest part of the apron, so Medium takes 2x, High/Ultra 4x, Low none.
  const noise = createSkyNoiseTexture();
  noise.anisotropy = !detail ? 1 : trees ? 4 : 2;
  material.addEventListener('dispose', () => { kinds.dispose(); noise.dispose(); });
  // Ground colours in APRON_KIND order; the river bed shows the bank tone.
  const tints = Array.from({ length: 10 }, (_, k) => new THREE.Color().setRGB(
    ...(k === APRON_KIND.WATER ? bank : colors[k] || colors[0])));
  const sun = new THREE.Vector2(palette.sunDir?.[0] ?? 60, palette.sunDir?.[2] ?? 20).normalize();
  const uniforms = {
    apronKinds: { value: kinds },
    apronRect: { value: new THREE.Vector4(apron.origin, apron.origin, 1 / (apron.nx * cell), 1 / (apron.nz * cell)) },
    apronTint: { value: tints },
    apronSun: { value: new THREE.Vector3(sun.x, sun.y, detail ? 1 : 0) },
  };
  const backdropCompile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    backdropCompile(shader, renderer);
    Object.assign(shader.uniforms, uniforms, { backdropNoise: { value: noise } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float apronSteep;\nvarying float vApronSteep;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vApronSteep = apronSteep;');
    shader.fragmentShader = shader.fragmentShader
      .replace('varying vec3 vBackdropPos;', `varying vec3 vBackdropPos;${GROUND_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${GROUND_COLOR}`);
  };
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'airspace-apron';
  mesh.matrixAutoUpdate = false;
  const group = new THREE.Group();
  group.name = 'airspace-apron';
  group.add(mesh);

  // Pines (High/Ultra): silhouettes and parallax over the nearest woods.
  let pines = [], pineAssets = [];
  if (trees && (style.colors?.length ?? 0) > APRON_KIND.FOREST) {
    const pine = pineGeometry(b, colors[APRON_KIND.FOREST]);
    const needles = pineMaterial(air, noise);
    pines = plantPines(apron, dimensions, fine.surfaceAt, pine, needles);
    pineAssets = [pine, needles];
    for (const stand of pines) group.add(stand);
  }
  return {
    group,
    stats: {
      draws: 1 + pines.length, vertices: geometry.attributes.position.count, waterCells: sheets,
      trees: pines.reduce((sum, stand) => sum + stand.count, 0),
    },
    dispose() {
      group.removeFromParent();
      geometry.dispose();
      material.dispose();
      for (const stand of pines) stand.dispose();
      for (const asset of pineAssets) asset.dispose();
      group.clear();
    },
  };
}
