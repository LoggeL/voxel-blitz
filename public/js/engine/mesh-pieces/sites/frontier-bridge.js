// Mesh pieces of the Iron Bridge (frontier): the bowstring truss over the C deck.
// Lifted unchanged from the study lane (bm-mesh) by B1 (plain METAL/RUST cubes, 0.5 m members, no collision twin
// yet: the deviation gate blocks this class until the S-FC package, wave 5, owns this file and shapes/bridge.js).

import { METAL, RUST } from '../../../../../shared/world/blocks.js';
import { IRON_ARCH, IRON_BRIDGE } from '../../../../../shared/conquest-bridge.js';
import { Mesh, beamCells } from '../geometry.js';

// Off since the pilot gate G1 (2026-12-06): the arch fails gate G1 (picture vs collision: A mean 0.252 m, p95 0.417 m,
// B holes 89.6 %), and plan D2 ships no class whose picture disagrees with its collision. S-FC (wave 5) turns it back on
// with its collision twin.
export const ENABLED = false;

/**
 * The bowstring truss over the C deck (shapes of shared/world/frontier-sites/
 * bridge.js ironTruss()): two planes of top chord, deck rail, verticals every
 * 3 m, alternating rust diagonals, lateral bracing on top, an X brace. The
 * voxels are plain METAL/RUST cubes, so they are covered whole (collision
 * stays the cubes); members are 0.5 m thick so no member is further than
 * 0.25 m from the cube it replaces. The top chord is the parabola through the
 * cube run's middle half (a polyline with at most +-0.25 m of the cube centre).
 */
function arch(b) {
  const { x0, x1, zs, rise } = IRON_ARCH, y0 = IRON_BRIDGE.deckY + 1;
  const mid = (x0 + x1 + 1) / 2, L = (x1 - x0) / 2 + 0.5;
  const cellTop = (x) => y0 + Math.round(rise * Math.max(0, 1 - ((x + 0.5 - mid) / L) ** 2));
  b.group = 'arch';
  const ids = new Set([METAL, RUST]);
  let covered = 0;
  for (let y = y0; y <= y0 + rise + 1; y++) for (let z = zs[0]; z <= zs[1]; z++) for (let x = x0; x <= x1; x++) {
    if (ids.has(b.world.getBlock(x, y, z)) && b.cover(x, y, z, { all: true })) covered++;
  }
  if (!covered) return 0;
  const centre = (x) => {
    const lo = Math.min(cellTop(x), cellTop(Math.min(x1, x + 1))), hi = Math.max(cellTop(x), cellTop(Math.min(x1, x + 1)));
    const ideal = y0 + 0.5 + rise * Math.max(0, 1 - ((x + 0.5 - mid) / L) ** 2);
    return Math.max(lo + 0.25, Math.min(hi + 0.75, ideal));
  };
  const chord = new Mesh(), posts = new Mesh(), diag = new Mesh(), cross = new Mesh();
  const Z = zs.map((z) => z + 0.5);
  const top = (x) => [x + 0.5, centre(x)];
  for (const z of Z) {
    for (let x = x0; x < x1; x++) {
      const [ax, ay] = top(x), [bx, by] = top(x + 1);
      beamCells(chord, [ax, ay, z], [bx, by, z], 0.5, 0.5, { up: [0, 0, 1], capA: x === x0, capB: x + 1 === x1 });
    }
    beamCells(chord, [x0 + 0.5, y0 + 0.5, z], [x1 + 0.5, y0 + 0.5, z], 0.5, 0.5, { up: [0, 0, 1] });
    // Where the chord climbs two or more cubes in one column (the feet) it also stands as a post.
    for (let x = x0; x <= x1; x++) {
      const a = cellTop(x), c = cellTop(Math.min(x1, x + 1));
      if (Math.abs(a - c) >= 2) beamCells(posts, [x + 0.5, Math.min(a, c) + 0.5, z], [x + 0.5, Math.max(a, c) + 0.5, z], 0.5, 0.5, { up: [0, 0, 1] });
    }
    for (let x = x0; x <= x1; x += 3) {
      if (centre(x) - y0 > 0.9) beamCells(posts, [x + 0.5, y0 + 1, z], [x + 0.5, centre(x) - 0.2, z], 0.5, 0.5, { up: [0, 0, 1] });
    }
    for (let x = x0; x + 3 <= x1; x += 3) {
      const up = ((x - x0) / 3) % 2 === 0;
      const A = up ? [x + 0.5, y0 + 1, z] : [x + 0.5, centre(x) - 0.25, z], B = up ? [x + 3.5, centre(x + 3) - 0.25, z] : [x + 3.5, y0 + 1, z];
      beamCells(diag, A, B, 0.5, 0.5, { up: [0, 0, 1] });
    }
  }
  for (let x = x0; x <= x1; x += 3) {
    if (cellTop(x) < y0 + 7) continue;
    beamCells(cross, [x + 0.5, centre(x) - 0.25, Z[0]], [x + 0.5, centre(x) - 0.25, Z[1]], 0.5, 0.5, { up: [1, 0, 0] });
  }
  const xa = x0 + 9, xb = x1 - 9;
  for (const [za, zb] of [[Z[0], Z[1]], [Z[1], Z[0]]]) {
    beamCells(diag, [xa + 0.5, centre(xa) - 0.25, za], [xb + 0.5, centre(xb) - 0.25, zb], 0.5, 0.5, { up: [0, 1, 0] });
  }
  b.flush(chord, METAL, 1);
  b.flush(posts, METAL, 0.95);
  b.flush(diag, RUST, 0.95);
  b.flush(cross, METAL, 0.95);
  return covered;
}

export function addPieces(b, tier) {
  if (b.want('arch')) arch(b);
}
