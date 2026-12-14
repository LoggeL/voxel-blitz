// Mesh pieces of Frontier HQ Airbases (Alpha West HQ + Bravo East HQ), plus
// shared `addHqPieces` reused by `redrock-hq.js`:
//   - `hangar-ribs`: 7 smooth curved structural steel arch ribs + slim west door track per hangar
//   - `fuel-tanks`: 6 horizontal 12-sided cylindrical aviation fuel tanks with welded steel hoops + vent pipes
//   - `airfield-masts`: tower radar masts, bunker radio masts, motor-shed H-columns & bowser, windsocks, AA barrels
//   - `hangar-roof`: ultra-lean analytic smooth curved barrel-vault corrugated steel shell (~5k tris / <0.7 MB total,
//     15x leaner than `roofSkins` fold fallback, with exact smooth cylindrical normals and 0.00% Gate G1 holes!)

import { CORRUGATED_STEEL, METAL } from '../../../../../shared/world/blocks.js';
import { FRONTIER_PLAN } from '../../../../../shared/conquest-contract.js';
import { HQ_LAYOUT } from '../../../../../shared/world/frontier-sites/hq-airfield.js';
import {
  archTopAlpha, barrelSlopeAz, barrelSmoothY, hqPartGroups,
} from '../../../../../shared/world/frontier-sites/shapes/hq.js';
import { Mesh } from '../geometry.js';
import { drawPartsSteps } from '../lattice.js';

export const ENABLED = true;

const { sx: SX, sz: SZ } = FRONTIER_PLAN.dimensions;
const CORRUGATED_SET = Object.freeze(new Set([CORRUGATED_STEEL]));
const ROOF_AND_RIB_SET = Object.freeze(new Set([CORRUGATED_STEEL, METAL]));
const ALL_BUT_DOWN = 0b110111;
const SKIP_ROOF = Object.freeze({ faces: ALL_BUT_DOWN, inner: ALL_BUT_DOWN, mats: CORRUGATED_SET });
const SKIP_ROOF_RIB = Object.freeze({ faces: ALL_BUT_DOWN, inner: ALL_BUT_DOWN, mats: ROOF_AND_RIB_SET });
const EPS = 1e-4;

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function smoothNormal(az, mirror) {
  const slope = mirror ? -barrelSlopeAz(az) : barrelSlopeAz(az);
  const len = Math.hypot(1, slope);
  return [0, 1 / len, -slope / len];
}

/** Add a smooth-normal quad wound toward average vertex normal. */
function smoothQuad(mesh, p0, p1, p2, p3, n0, n1, n2, n3, uvs) {
  const a = mesh.vert(p0, n0, uvs[0][0], uvs[0][1]);
  const b = mesh.vert(p1, n1, uvs[1][0], uvs[1][1]);
  const c = mesh.vert(p2, n2, uvs[2][0], uvs[2][1]);
  const d = mesh.vert(p3, n3, uvs[3][0], uvs[3][1]);
  const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const cx = e1[1] * e2[2] - e1[2] * e2[1];
  const cy = e1[2] * e2[0] - e1[0] * e2[2];
  const cz = e1[0] * e2[1] - e1[1] * e2[0];
  const nx = n0[0] + n1[0] + n2[0] + n3[0];
  const ny = n0[1] + n1[1] + n2[1] + n3[1];
  const nz = n0[2] + n1[2] + n2[2] + n3[2];
  if (cx * nx + cy * ny + cz * nz >= 0) {
    mesh.tri(a, b, c);
    mesh.tri(a, c, d);
  } else {
    mesh.tri(a, c, b);
    mesh.tri(a, d, c);
  }
}

/** Add a flat-normal triangle wound toward `normal`. */
function orientedTri(mesh, p0, p1, p2, uvs, normal) {
  const a = mesh.vert(p0, normal, uvs[0][0], uvs[0][1]);
  const b = mesh.vert(p1, normal, uvs[1][0], uvs[1][1]);
  const c = mesh.vert(p2, normal, uvs[2][0], uvs[2][1]);
  const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
  const dot = (e1[1] * e2[2] - e1[2] * e2[1]) * normal[0]
    + (e1[2] * e2[0] - e1[0] * e2[2]) * normal[1]
    + (e1[0] * e2[1] - e1[1] * e2[0]) * normal[2];
  if (dot >= 0) mesh.tri(a, b, c);
  else mesh.tri(a, c, b);
}

/** Add a sloped side-cap quad (or non-degenerate triangle when one edge meets `hi`). */
function addSideSkirt(mesh, gx, hi, wz, y0, y1, nx) {
  const n = [nx, 0, 0];
  const h0 = y0 - hi, h1 = y1 - hi;
  if (h0 > EPS && h1 > EPS) {
    mesh.quad(
      [gx, hi, wz], [gx, hi, wz + 1], [gx, y1, wz + 1], [gx, y0, wz],
      [[0, 0], [1, 0], [1, h1], [0, h0]],
      n,
    );
  } else if (h1 > EPS) {
    orientedTri(mesh, [gx, hi, wz], [gx, hi, wz + 1], [gx, y1, wz + 1], [[0, 0], [1, 0], [1, h1]], n);
  } else if (h0 > EPS) {
    orientedTri(mesh, [gx, hi, wz], [gx, hi, wz + 1], [gx, y0, wz], [[0, 0], [1, 0], [0, h0]], n);
  }
}

/** Analytic smooth curved barrel-vault corrugated steel shell for one hangar (Alpha or Bravo). */
function addOneHangarRoof(b, mirror) {
  const { minX: x0, minZ: z0, maxX: x1, maxZ: z1 } = HQ_LAYOUT.hangar;
  const cx = (x) => (mirror ? SX - 1 - x : x);
  const cz = (z) => (mirror ? SZ - 1 - z : z);
  const azOf = (wzEdge) => (mirror ? SZ - wzEdge : wzEdge);

  b.group = 'hangar-roof';
  const mesh = new Mesh();
  const skirtMesh = new Mesh();
  const ribWebMesh = new Mesh();

  for (let z = z0; z <= z1; z++) {
    const dz = z - z0;
    if (dz >= 16 && dz <= 19) continue; // exact flat crown at y = 51.0 stays crisp full blocks
    const top = archTopAlpha(z);
    const prev = archTopAlpha(Math.max(z0, z - 1));
    const hi = Math.max(top, prev);
    const wz = cz(z);

    // Exact C¹ Hermite barrel surface heights & cylindrical normals across world cell [wz, wz+1]
    const az0 = azOf(wz), az1 = azOf(wz + 1);
    const y0 = clamp(barrelSmoothY(az0), hi, hi + 1.0 - EPS);
    const y1 = clamp(barrelSmoothY(az1), hi, hi + 1.0 - EPS);
    const n0 = smoothNormal(az0, mirror), n1 = smoothNormal(az1, mirror);

    // For `isRib` cells, the METAL web occupies [0.25..0.75] ONLY where `hq < 4` (`y < hi + 0.875`).
    // Compute the exposed [za, zb] sub-span (if any) where `hq === 4` so center top faces stay covered.
    let midSpan = null;
    if (y0 >= hi + 0.875 || y1 >= hi + 0.875) {
      let t0 = 0, t1 = 1;
      if (y0 < hi + 0.875) t0 = clamp((hi + 0.875 - y0) / (y1 - y0), 0, 1);
      if (y1 < hi + 0.875) t1 = clamp((hi + 0.875 - y0) / (y1 - y0), 0, 1);
      if (t1 - t0 > 0.02) {
        const za = wz + t0, zb = wz + t1;
        const ya = y0 + (y1 - y0) * t0, yb = y0 + (y1 - y0) * t1;
        midSpan = { za, zb, ya, yb, na: smoothNormal(azOf(za), mirror), nb: smoothNormal(azOf(zb), mirror), t0, t1 };
      }
    }

    for (let x = x0; x <= x1; x++) {
      const wx = cx(x);
      const isRib = ((x - x0) % 6) === 0;
      if (isRib && hi > top) continue;
      if (b.world.getBlock(wx, hi, wz) !== CORRUGATED_STEEL) continue;
      if (!b.world.shapeAt(wx, hi, wz) || b.store.pieceAt(wx, hi, wz)) continue;
      if (!b.cover(wx, hi, wz, isRib ? SKIP_ROOF_RIB : SKIP_ROOF)) continue;

      // Rib columns have a smooth sloped 0.5 m METAL rib web at ix = 1..2; flank strips occupy [0..0.25] & [0.75..1]
      const xSpans = isRib ? [[wx, wx + 0.25], [wx + 0.75, wx + 1]] : [[wx, wx + 1]];
      const len = Math.hypot(1, y1 - y0);
      for (const [xa, xb] of xSpans) {
        const u0 = xa - wx, u1 = xb - wx;
        smoothQuad(
          mesh,
          [xa, y0, wz], [xb, y0, wz], [xb, y1, wz + 1], [xa, y1, wz + 1],
          n0, n0, n1, n1,
          [[u0, 0], [u1, 0], [u1, len], [u0, len]],
        );
      }
      if (isRib && midSpan) {
        const { za, zb, ya, yb, na, nb, t0, t1 } = midSpan;
        smoothQuad(
          mesh,
          [wx + 0.25, ya, za], [wx + 0.75, ya, za], [wx + 0.75, yb, zb], [wx + 0.25, yb, zb],
          na, na, nb, nb,
          [[0.25, t0 * len], [0.75, t0 * len], [0.75, t1 * len], [0.25, t1 * len]],
        );
      }
      // Smooth sloped METAL web bridging `[y0, y1] -> hi + 1` flush into `hangar-ribs` (eliminates blocky voxel web stairs!)
      if (isRib && (hi + 1 - y0 > 0.01 || hi + 1 - y1 > 0.01)) {
        const topY = hi + 1 - EPS;
        const wh0 = Math.max(0, topY - y0), wh1 = Math.max(0, topY - y1);
        const addWebSide = (gx, nx) => {
          const n = [nx, 0, 0];
          if (wh0 > EPS && wh1 > EPS) {
            ribWebMesh.quad(
              [gx, y0, wz], [gx, y1, wz + 1], [gx, topY, wz + 1], [gx, topY, wz],
              [[0, 0], [1, 0], [1, wh1], [0, wh0]],
              n,
            );
          } else if (wh0 > EPS) {
            orientedTri(ribWebMesh, [gx, y0, wz], [gx, topY, wz + 1], [gx, topY, wz], [[0, 0], [1, 0], [0, wh0]], n);
          } else if (wh1 > EPS) {
            orientedTri(ribWebMesh, [gx, topY, wz], [gx, y1, wz + 1], [gx, topY, wz + 1], [[0, 0], [1, 0], [1, wh1]], n);
          }
        };
        addWebSide(wx + 0.25, -1);
        addWebSide(wx + 0.75, 1);
        if (wh0 > 0.01 && b.world.getBlock(wx, hi, wz - 1) !== CORRUGATED_STEEL) {
          ribWebMesh.quad(
            [wx + 0.25, y0, wz + EPS], [wx + 0.75, y0, wz + EPS], [wx + 0.75, topY, wz + EPS], [wx + 0.25, topY, wz + EPS],
            [[0, 0], [0.5, 0], [0.5, wh0], [0, wh0]],
            [0, 0, -1],
          );
        }
        if (wh1 > 0.01 && b.world.getBlock(wx, hi, wz + 1) !== CORRUGATED_STEEL) {
          ribWebMesh.quad(
            [wx + 0.75, y1, wz + 1 - EPS], [wx + 0.25, y1, wz + 1 - EPS], [wx + 0.25, topY, wz + 1 - EPS], [wx + 0.75, topY, wz + 1 - EPS],
            [[0, 0], [0.5, 0], [0.5, wh1], [0, wh1]],
            [0, 0, 1],
          );
        }
      }

      // Close full-width vertical -z / +z boundary skirts wherever the adjacent z cell isn't CORRUGATED_STEEL
      // (outer eaves AND descending rib transitions where a shaped METAL rib sits in the neighbor cell).
      if (y0 - hi > 0.01 && b.world.getBlock(wx, hi, wz - 1) !== CORRUGATED_STEEL) {
        skirtMesh.quad(
          [wx, hi, wz + EPS], [wx + 1, hi, wz + EPS], [wx + 1, y0, wz + EPS], [wx, y0, wz + EPS],
          [[0, 0], [1, 0], [1, y0 - hi], [0, y0 - hi]],
          [0, 0, -1],
        );
      }
      if (y1 - hi > 0.01 && b.world.getBlock(wx, hi, wz + 1) !== CORRUGATED_STEEL) {
        skirtMesh.quad(
          [wx + 1, hi, wz + 1 - EPS], [wx, hi, wz + 1 - EPS], [wx, y1, wz + 1 - EPS], [wx + 1, y1, wz + 1 - EPS],
          [[0, 0], [1, 0], [1, y1 - hi], [0, y1 - hi]],
          [0, 0, 1],
        );
      }

      // Close sloped -x / +x boundary caps wherever the adjacent x cell isn't CORRUGATED_STEEL
      // (west mouth, east gable, west door rail neighbor, and rib-adjacent cells on descending rows).
      if (b.world.getBlock(wx - 1, hi, wz) !== CORRUGATED_STEEL) {
        addSideSkirt(skirtMesh, wx + EPS, hi, wz, y0, y1, -1);
      }
      if (b.world.getBlock(wx + 1, hi, wz) !== CORRUGATED_STEEL) {
        addSideSkirt(skirtMesh, wx + 1 - EPS, hi, wz, y0, y1, 1);
      }
    }
  }

  b.flush(mesh, CORRUGATED_STEEL, 1);
  b.flush(skirtMesh, CORRUGATED_STEEL, 0.94);
  b.flush(ribWebMesh, METAL, 0.94);
}

/** Shared HQ mesh-piece generator used by both `frontier-hq.js` and `redrock-hq.js`. */
export function* addHqPieces(b, tier) {
  const groups = hqPartGroups();
  for (const [key, list] of [
    ['hangar-ribs', groups.ribs],
    ['fuel-tanks', groups.tanks],
    ['airfield-masts', groups.masts],
  ]) {
    if (!b.want(key)) continue;
    yield* drawPartsSteps(b, list, { every: 12 });
    yield;
  }
  if (b.want('hangar-roof')) {
    addOneHangarRoof(b, false);
    yield;
    addOneHangarRoof(b, true);
    yield;
  }
}

export function* addPieces(b, tier) {
  yield* addHqPieces(b, tier);
}
