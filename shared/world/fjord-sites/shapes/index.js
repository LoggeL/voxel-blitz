// Ordered Ironfjord shape-pass registry (all 10 authored site, airfield & infrastructure shape modules).
// Passed directly to runShapeSites() in shared/world/fjord-sites/generate.js.

import * as shipyardShapes from './shipyard.js';
import * as villageShapes from './village.js';
import * as viaductShapes from './viaduct.js';
import * as citadelShapes from './citadel.js';
import * as hydroShapes from './hydro.js';
import * as observatoryShapes from './observatory.js';
import * as foundryShapes from './foundry.js';
import * as locationShapes from './locations.js';
import * as airfieldShapes from './airfields.js';
import * as lampsBridgesShapes from './lamps-bridges.js';

/** Shape pass execution order: the 7 flag sites (A-G), 6 places, both HQ airfields, then global lamps & perimeter bridges. */
export const FJORD_SHAPE_SITES = Object.freeze([
  ['shipyard', shipyardShapes],
  ['village', villageShapes],
  ['viaduct', viaductShapes],
  ['citadel', citadelShapes],
  ['hydro', hydroShapes],
  ['observatory', observatoryShapes],
  ['foundry', foundryShapes],
  ['locations', locationShapes],
  ['airfields', airfieldShapes],
  ['lamps-bridges', lampsBridgesShapes],
]);
