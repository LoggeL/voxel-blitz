// Procedural mesh pieces of Flag D: Bastion Citadel (`fjord`).
// Draws every thin steel lattice, revolved lighthouse shell & dome, and pitched
// dark-slate barbican/barracks roof directly from the same parts lists & boxes
// that `shared/world/fjord-sites/shapes/citadel.js` carves as the 1:1 collision
// twin (plan D2/D3/D4: zero collision drift, per-cell ownership, clean slicing).
//
// Pieces:
//   - `truss`:      Twin Armored Causeway Bridge Warren steel trusses (`citadel-west`, `citadel-east`)
//   - `radar`:      Command Keep rooftop Steel Naval Radar Mast (`CITADEL_RADAR_SPEC`)
//   - `lighthouse`: Smooth revolved Red-and-White Striped Fjord Lighthouse + Patinated Copper Dome
//   - `roof`:       Pitched Norwegian dark-slate roofs on all 4 Barbican towers, Barracks & Watchtower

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

  if (b.want('roof')) {
    for (const box of CITADEL_ROOF_BOXES) {
      yield* roofSkins(b, box, { courses, materials: [ROOF], group: 'roof' });
      yield;
    }
  }
}
