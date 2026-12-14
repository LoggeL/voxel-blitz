// Mesh pieces of Mesa Radar (flag D, Redrock):
//   - Geodesic radome sphere & upper concrete drum collar (`radome`, R2 revolve
//     drawn directly from `radarRadomeParts()` — exact 1:1 twin, Gate G1);
//   - Steel-lattice surveillance dish tower, Warren ring girders, flush head
//     platform + perimeter handrail, tilted open-louver planar radar array,
//     rear antenna mast & red beacon (`dish`, R3 lattice from `radarSteel()`);
//   - Ops-block whip antenna, generator cylindrical exhaust stack & open-shed
//     posts (`masts`, R3 lattice from `radarSteel()`);
//   - Curved corrugated barrel-vault Quonset roofs (`roof`, R1 `roofSkins` over
//     the 3 barracks huts).
//
// Pure data (no three.js); matches `public/js/engine/mesh-pieces/index.js`.

import { CONCRETE, CORRUGATED_STEEL, PALE } from '../../../../../shared/world/blocks.js';
import {
  RADAR_LAYOUT, RADAR_ROOF_BOXES, radarRadomeParts, radarSteel,
} from '../../../../../shared/world/redrock-sites/shapes/radar.js';
import { Mesh } from '../geometry.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts, roundSegments } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const DRUM_MATS = new Set([CONCRETE, PALE]);

/**
 * Draw the smooth lower concrete drum of the Mesa Radome (`y = 34..36`)
 * matching `radarRadomeParts()` (`r = 6.875`, `thickness = 0.25`, `segs =
 * roundSegments(6.875)`) vertex-for-vertex while skipping the open west
 * doorway arc and closing its jamb cheeks.
 */
function drawOpenRadomeDrum(b, layout = RADAR_LAYOUT) {
  const { cx, cz, floorY } = layout.dome;
  const rOut = 6.875, rIn = 6.625, rMid = 6.75;
  const y0 = floorY + 1, y1 = floorY + 4; // y = 34..36
  const segs = roundSegments(rOut);
  const { world } = b;

  b.group = 'radome';
  const covered = new Set();
  for (let y = y0; y < y1; y++) {
    for (let z = Math.floor(cz - rOut); z <= Math.floor(cz + rOut); z++) {
      for (let x = Math.floor(cx - rOut); x <= Math.floor(cx + rOut); x++) {
        if (!DRUM_MATS.has(world.getBlock(x, y, z)) || !world.shapeAt(x, y, z)) continue;
        if (b.cover(x, y, z, { faces: 63, inner: 63, mats: DRUM_MATS })) covered.add(`${x},${y},${z}`);
      }
    }
  }
  if (!covered.size) return;

  const outMesh = new Mesh();
  const inMesh = new Mesh();
  const jambMesh = new Mesh();
  const P = (r, y, ang) => [cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r];

  for (let y = y0; y < y1; y++) {
    const present = new Uint8Array(segs);
    for (let i = 0; i < segs; i++) {
      const am = ((i + 0.5) / segs) * Math.PI * 2;
      const vx = Math.floor(cx + Math.cos(am) * rMid);
      const vz = Math.floor(cz + Math.sin(am) * rMid);
      present[i] = covered.has(`${vx},${y},${vz}`) ? 1 : 0;
    }
    for (let i = 0; i < segs; i++) {
      if (!present[i]) continue;
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
      const u0 = (i % 2) / 2, u1 = u0 + 0.5;
      const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
      // Outer cylinder flank (matches revolveRound normals & UVs!)
      const ov0 = outMesh.vert(P(rOut, y, a0), n0, u0, 0);
      const ov1 = outMesh.vert(P(rOut, y, a1), n1, u1, 0);
      const ov2 = outMesh.vert(P(rOut, y + 1, a1), n1, u1, 1);
      const ov3 = outMesh.vert(P(rOut, y + 1, a0), n0, u0, 1);
      outMesh.tri(ov0, ov2, ov1);
      outMesh.tri(ov0, ov3, ov2);
      // Inner cylinder flank (inward normals, darkened interior tone 0.55)
      const in0 = [-n0[0], 0, -n0[2]], in1 = [-n1[0], 0, -n1[2]];
      const iv0 = inMesh.vert(P(rIn, y, a0), in0, u0, 0);
      const iv1 = inMesh.vert(P(rIn, y, a1), in1, u1, 0);
      const iv2 = inMesh.vert(P(rIn, y + 1, a1), in1, u1, 1);
      const iv3 = inMesh.vert(P(rIn, y + 1, a0), in0, u0, 1);
      inMesh.tri(iv0, iv1, iv2);
      inMesh.tri(iv0, iv2, iv3);
      // Close vertical doorway jamb cheeks where adjacent segment is open AIR
      if (!present[(i + segs - 1) % segs]) {
        jambMesh.quad(P(rIn, y, a0), P(rOut, y, a0), P(rOut, y + 1, a0), P(rIn, y + 1, a0),
          [[0, 0], [0.25, 0], [0.25, 1], [0, 1]], [Math.sin(a0), 0, -Math.cos(a0)]);
      }
      if (!present[(i + 1) % segs]) {
        jambMesh.quad(P(rOut, y, a1), P(rIn, y, a1), P(rIn, y + 1, a1), P(rOut, y + 1, a1),
          [[0, 0], [0.25, 0], [0.25, 1], [0, 1]], [-Math.sin(a1), 0, Math.cos(a1)]);
      }
    }
  }
  b.flush(outMesh, CONCRETE, 1);
  b.flush(inMesh, CONCRETE, 0.55);
  if (jambMesh.i.length) b.flush(jambMesh, CONCRETE, 0.85);
}

export function* addPieces(b, tier) {
  // 1. Smooth revolved geodesic radome sphere + seamless lower concrete drum with open doorway
  if (b.want('radome')) {
    drawOpenRadomeDrum(b);
    drawRevolveParts(b, radarRadomeParts(), { courses: false, group: 'radome' });
    yield;
  }

  // 2. 1:1 steel lattice dish tower, tilted planar array & secondary masts
  const steelKeys = ['dish', 'masts'].filter((key) => b.want(key));
  if (steelKeys.length) {
    const steel = radarSteel();
    for (const list of [steel.dish, steel.masts]) {
      const parts = list.filter((part) => steelKeys.includes(part.group));
      if (parts.length) yield* drawPartsSteps(b, parts, { every: 8 });
      yield;
    }
  }

  // 3. Smooth curved corrugated Quonset barrel-vault roofs
  if (b.want('roof')) {
    for (const box of RADAR_ROOF_BOXES) {
      yield* roofSkins(b, box, {
        courses: tier !== 'planes',
        materials: [CORRUGATED_STEEL],
        group: 'roof',
      });
      yield;
    }
  }
}
