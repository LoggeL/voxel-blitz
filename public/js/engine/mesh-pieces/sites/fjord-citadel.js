// Procedural mesh pieces of Flag D: Downtown Island High-Rise Plaza (`fjord`).
// Draws every thin steel lattice and revolved lighthouse shell & dome directly
// from the same parts lists that `shared/world/fjord-sites/shapes/citadel.js`
// carves as the 1:1 collision twin (zero collision drift, per-cell ownership).
//
// Pieces:
//   - `truss`:      Twin Armored Causeway Bridge Warren steel trusses (`citadel-west`, `citadel-east`)
//   - `radar`:      Command Spire South Deck Steel Naval Radar Mast (`CITADEL_RADAR_SPEC`)
//   - `lighthouse`: Smooth revolved Red-and-White Striped Fjord Lighthouse + Patinated Copper Dome

import { ROOF } from '../../../../../shared/world/blocks.js';
import {
  CITADEL_ROOF_BOXES, citadelBridgeParts, citadelLighthouseRevolveParts, citadelRadarParts,
} from '../../../../../shared/world/fjord-sites/shapes/citadel.js';
import { drawPartsSteps } from '../lattice.js';
import { drawParts as drawRevolveParts } from '../revolve.js';
import { roofSkins } from '../roofs.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  const courses = tier !== 'planes';

  if (b.want('truss')) {
    const { west, east } = citadelBridgeParts();
    yield* drawPartsSteps(b, west, { every: 12 });
    yield;
    yield* drawPartsSteps(b, east, { every: 12 });
    yield;
  }

  if (b.want('radar')) {
    yield* drawPartsSteps(b, citadelRadarParts(), { every: 12 });
    yield;
  }

  if (b.want('lighthouse')) {
    drawRevolveParts(b, citadelLighthouseRevolveParts(), { courses });
    yield;
  }

  if (b.want('roof') && CITADEL_ROOF_BOXES.length) {
    for (const box of CITADEL_ROOF_BOXES) {
      yield* roofSkins(b, box, { courses, materials: [ROOF], group: 'roof' });
      yield;
    }
  }
}
