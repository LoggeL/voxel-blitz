// Shaped cells & 1:1 lattice-parts twin for BOTH Redrock Canyon HQ Airbases
// (Alpha West HQ + Bravo East HQ). Shares the exact HQ airfield geometry with
// Frontier (`shared/world/frontier-sites/shapes/hq.js`) and applies warm desert
// sandstone/rust trim accents fitting Redrock Canyon.
//
// Generator / shape-pass code: NEVER import `worlddata.js` or `templates.js`.

import { DUST_SANDSTONE, PALE, RUST } from '../../blocks.js';
import {
  BOX, HANGAR_ROOF_BOXES, HQ_BOXES, hqPartGroups, hqParts, shapeHqWorld,
} from '../../frontier-sites/shapes/hq.js';

export const ENABLED = true;
export { BOX, HANGAR_ROOF_BOXES, HQ_BOXES, hqPartGroups, hqParts };

const REDROCK_HQ_THEME = Object.freeze({
  towerSill: DUST_SANDSTONE,
  towerLintel: DUST_SANDSTONE,
  towerQuoin: DUST_SANDSTONE,
  corniceTrim: DUST_SANDSTONE,
  bunkerTrim: DUST_SANDSTONE,
  accentTrim: RUST,
  paleTrim: PALE,
});

export function shapeSite(pass, kit) {
  shapeHqWorld(pass, kit, REDROCK_HQ_THEME);
}
