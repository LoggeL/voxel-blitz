// Mesh pieces of Redrock Dam (flag C, Redrock), including the South Canyon Trestle:
//   - Twin cylindrical reservoir intake towers (`intake`, R2 revolve drawn directly
//     from `damIntakeParts()` — exact 1:1 twin, Gate G1);
//   - Overhead spillway travelling gantry crane, intake catwalks & finials, 16
//     tubular dam-crest streetlight poles, control-house radio mast, east power
//     pylon, and canyon trestle steel bents & X-bracing (`gantry`, `catwalks`,
//     `pylon`, `trestle`, R3 lattice from `damSteel()`);
//   - Smooth corrugated steel gable roof on the East Turbine Hall (`roof`, R1
//     `roofSkins` over `DAM_TURBINE_ROOF_BOX`).
//
// Pure data (no three.js); matches `public/js/engine/mesh-pieces/index.js`.

import { CONCRETE, CORRUGATED_STEEL, GLASS } from '../../../../../shared/world/blocks.js';
import {
  DAM_LAYOUT, DAM_TURBINE_ROOF_BOX, damIntakeParts, damSteel,
} from '../../../../../shared/world/redrock-sites/shapes/dam.js';
import { Mesh } from '../geometry.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts, roundSegments } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

const STEEL_KEYS = Object.freeze(['gantry', 'catwalks', 'pylon', 'trestle']);
const INTAKE_MATS = new Set([CONCRETE]);

/**
 * Draw the smooth cylindrical mid-shaft (`y = 34..39`) of both reservoir intake
 * towers matching `damIntakeParts()` (`r = 2.875`, `segs = roundSegments(2.875)`)
 * vertex-for-vertex while skipping the open south catwalk doorway (`y = 35..37`)
 * and 3 flush recessed window openings (`y = 38..39`) and closing all jambs/sills.
 */
function drawOpenIntakeMid(b, layout = DAM_LAYOUT) {
  const rOut = 2.875, rIn = 2.625, rMid = 2.75;
  const segs = roundSegments(rOut);
  const { world } = b;
  const y0 = layout.crest, y1 = layout.crest + 6; // y = 34..39 (34 outer wall, 35..39 hollow)

  b.group = 'intake';
  for (const t of layout.intakes) {
    const cx = t.x, cz = t.z;
    const covered = new Set();
    for (let y = y0; y < y1; y++) {
      for (let z = Math.floor(cz - rOut); z <= Math.floor(cz + rOut); z++) {
        for (let x = Math.floor(cx - rOut); x <= Math.floor(cx + rOut); x++) {
          if (world.getBlock(x, y, z) !== CONCRETE || !world.shapeAt(x, y, z)) continue;
          if (b.cover(x, y, z, { faces: 63, inner: 63, mats: INTAKE_MATS })) covered.add(`${x},${y},${z}`);
        }
      }
    }
    if (!covered.size) continue;

    const outMesh = new Mesh();
    const inMesh = new Mesh();
    const trimMesh = new Mesh();
    const P = (r, y, ang) => [cx + Math.cos(ang) * r, y, cz + Math.sin(ang) * r];

    const layers = y1 - y0;
    const grid = Array.from({ length: layers }, () => new Uint8Array(segs));
    for (let ly = 0; ly < layers; ly++) {
      const y = y0 + ly;
      for (let i = 0; i < segs; i++) {
        const am = ((i + 0.5) / segs) * Math.PI * 2;
        // Sample at outer radius r = 3.0 so inner hollow AIR corners never punch false vertical slits;
        // skip ONLY the open south doorway (y = 35..37), catwalk threshold (y = 34), and 3 GLASS windows (y = 38..39)!
        const px = cx + Math.cos(am) * rOut;
        const pz = cz + Math.sin(am) * rOut;
        const wx = Math.floor(cx + Math.cos(am) * 3.0);
        const wz = Math.floor(cz + Math.sin(am) * 3.0);
        const isDoor = y >= y0 && y <= y0 + 3 && px >= t.cx && px <= t.cx + 2 && pz >= t.cz + 2.5;
        const isWin = y >= y0 + 4 && world.getBlock(wx, y, wz) === GLASS;
        grid[ly][i] = isDoor || isWin ? 0 : 1;
      }
    }

    for (let ly = 0; ly < layers; ly++) {
      const y = y0 + ly;
      const present = grid[ly];
      const isHollow = y > y0;
      for (let i = 0; i < segs; i++) {
        if (!present[i]) continue;
        const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2;
        const u0 = (i % 2) / 2, u1 = u0 + 0.5;
        const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
        const ov0 = outMesh.vert(P(rOut, y, a0), n0, u0, 0);
        const ov1 = outMesh.vert(P(rOut, y, a1), n1, u1, 0);
        const ov2 = outMesh.vert(P(rOut, y + 1, a1), n1, u1, 1);
        const ov3 = outMesh.vert(P(rOut, y + 1, a0), n0, u0, 1);
        outMesh.tri(ov0, ov2, ov1);
        outMesh.tri(ov0, ov3, ov2);
        if (isHollow) {
          const in0 = [-n0[0], 0, -n0[2]], in1 = [-n1[0], 0, -n1[2]];
          const iv0 = inMesh.vert(P(rIn, y, a0), in0, u0, 0);
          const iv1 = inMesh.vert(P(rIn, y, a1), in1, u1, 0);
          const iv2 = inMesh.vert(P(rIn, y + 1, a1), in1, u1, 1);
          const iv3 = inMesh.vert(P(rIn, y + 1, a0), in0, u0, 1);
          inMesh.tri(iv0, iv1, iv2);
          inMesh.tri(iv0, iv2, iv3);
          // Close vertical doorway/window jamb cheeks
          if (!present[(i + segs - 1) % segs]) {
            trimMesh.quad(P(rIn, y, a0), P(rOut, y, a0), P(rOut, y + 1, a0), P(rIn, y + 1, a0),
              [[0, 0], [0.25, 0], [0.25, 1], [0, 1]], [Math.sin(a0), 0, -Math.cos(a0)]);
          }
          if (!present[(i + 1) % segs]) {
            trimMesh.quad(P(rOut, y, a1), P(rIn, y, a1), P(rIn, y + 1, a1), P(rOut, y + 1, a1),
              [[0, 0], [0.25, 0], [0.25, 1], [0, 1]], [-Math.sin(a1), 0, Math.cos(a1)]);
          }
          // Close horizontal sill / lintel faces where above or below segment is open
          if (ly + 1 < layers && !grid[ly + 1][i]) {
            trimMesh.quad(P(rIn, y + 1, a0), P(rOut, y + 1, a0), P(rOut, y + 1, a1), P(rIn, y + 1, a1),
              [[0, 0], [0.25, 0], [0.25, 0.25], [0, 0.25]], [0, 1, 0]);
          }
          if (ly > 0 && !grid[ly - 1][i]) {
            trimMesh.quad(P(rOut, y, a0), P(rIn, y, a0), P(rIn, y, a1), P(rOut, y, a1),
              [[0, 0], [0.25, 0], [0.25, 0.25], [0, 0.25]], [0, -1, 0]);
          }
        } else {
          // Solid y=34 floor perimeter: close exposed interior floor ring (r=1.875..rIn, and out to rOut under doorway!)
          const rTopOut = !grid[1][i] ? rOut : rIn;
          trimMesh.quad(P(1.875, y + 1, a0), P(rTopOut, y + 1, a0), P(rTopOut, y + 1, a1), P(1.875, y + 1, a1),
            [[0, 0], [0.75, 0], [0.75, 0.5], [0, 0.5]], [0, 1, 0]);
        }
      }
    }
    b.flush(outMesh, CONCRETE, 1);
    b.flush(inMesh, CONCRETE, 0.55);
    if (trimMesh.i.length) b.flush(trimMesh, CONCRETE, 0.85);
  }
}

export function* addPieces(b, tier) {
  // 1. Smooth revolved twin reservoir intake towers (full height y=27..47 with open doorway & flush windows!)
  if (b.want('intake')) {
    drawOpenIntakeMid(b);
    drawRevolveParts(b, damIntakeParts(), { courses: false, group: 'intake' });
    yield;
  }

  // 2. 1:1 steel lattice gantry crane, catwalks & lamps, east pylon, canyon trestle bents
  const wanted = STEEL_KEYS.filter((key) => b.want(key));
  if (wanted.length) {
    const steel = damSteel();
    for (const key of wanted) {
      const list = steel[key];
      if (list?.length) yield* drawPartsSteps(b, list, { every: 8 });
      yield;
    }
  }

  // 3. Smooth corrugated steel gable roof on the Turbine Hall
  if (b.want('roof')) {
    yield* roofSkins(b, DAM_TURBINE_ROOF_BOX, {
      courses: tier !== 'planes',
      materials: [CORRUGATED_STEEL],
      group: 'roof',
    });
  }
}
