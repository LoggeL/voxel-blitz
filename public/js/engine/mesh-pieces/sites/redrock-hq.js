// Mesh pieces of Redrock Canyon HQ Airbases (Alpha West HQ + Bravo East HQ):
// Reuses `addHqPieces` from `frontier-hq.js` (identical HQ airfield geometry,
// 1:1 smooth barrel-vault roof + curved steel ribs + cylindrical fuel tanks + masts).

import { addHqPieces } from './frontier-hq.js';

export const ENABLED = true;

export function* addPieces(b, tier) {
  yield* addHqPieces(b, tier);
}
