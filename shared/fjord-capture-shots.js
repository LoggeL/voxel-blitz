import { FJORD_PLAN } from './world/fjord-plan.js';
import { fjordSurfaceY, fjordWaterY } from './world/fjord-terrain.js';

// Ironfjord cameras for map-capture-shots.js, placed from FJORD_PLAN anchors
// like Frontier and Redrock: each end is [x, z, lift] and stands `lift` metres
// above the planned surface (dry terrain, bridge deck, or fjord water face y23),
// so the heightfield is only built when a Fjord shot is read.

const flag = (id) => FJORD_PLAN.flags.find((entry) => entry.id === id);
const [A, B, C, D, E, F, G] = ['A', 'B', 'C', 'D', 'E', 'F', 'G'].map(flag);
const HQ = FJORD_PLAN.hqs.alpha;
const BR = FJORD_PLAN.hqs.bravo;

/** Planned standing/water surface the Ironfjord anchors stand on (water face = waterY + 1 = 23). */
export const fjordCaptureSurface = (x, z) => Math.max(fjordSurfaceY(x, z), (fjordWaterY(x, z) || 0) + 1);

export function fjordCaptureShots({ groundShot, headShot, airShot, overview }) {
  const shot = (id, from, to, fov, options) => groundShot(id, from, to, fov, { ...options, map: 'fjord', surface: 'fjord' });
  const head = (id, range, at, from, to, fov) => headShot('fjord', id, range, at, from, to, fov);
  void head;
  return [
    // --- Panoramic vistas ----------------------------------------------------------------------
    // Eastern rim of Koldvik HQ plateau (y42) looking east down the axis across Warden Depot,
    // central glacial fjord basin, Bastion Citadel, Valkyrie Viaduct (left), Glacier Hydro (right)
    // and the snow-capped alpine peaks beyond.
    shot('vista', [HQ.x + 72, HQ.z - 28, 12], [D.x, D.z - 20, 18], 62),
    // Reverse panorama from Skarvheim HQ plateau edge looking west across Krag Depot & Citadel.
    shot('vista-east', [BR.x - 72, BR.z + 24, 12], [D.x, D.z + 10, 18], 62),

    // --- Flag hero views (all 7 flags A-G) -----------------------------------------------------
    // A: Nordhavn Shipyard across the western harbor inlet — gantry crane, drydock hall, quay & boat.
    shot('shipyard', [352, 294, 13], [286, 256, 12], 66),
    // B: Solberg City West — Nordlys glass tower, civic clock spire and the Central Transit Plaza.
    shot('village', [B.x + 48, B.z - 46, 13], [B.x - 8, B.z - 4, 10], 66),
    // C: Valkyrie Viaduct from over the open south fjord channel framing stone piers, boat arch & gatehouse.
    shot('viaduct', [500, 304, 10], [512, 236, 15], 66),
    // D: Downtown Island High-Rise Plaza — Command Spire, Harborview tower, skybridges & twin bridges.
    shot('citadel', [416, 588, 18], [512, 512, 16], 64),
    // D west approach: Skald Crossing & citadel-west steel-truss causeway into the island bastions.
    shot('citadel-bridges', [388, 534, 9], [476, 512, 10], 68),
    // E: Glacier Hydro from over the open south fjord channel framing the boat arch, turbine hall & ice shelves.
    shot('hydro', [512, 858, 12], [512, 784, 13], 66),
    // F: Frostpeak Observatory — geodesic dome, radar mast & snow peaks up the ridge switchback.
    shot('observatory', [F.x - 52, F.z + 44, 14], [F.x + 8, F.z - 6, 14], 64),
    // G: Borealis Metro East — corporate HQ, clock spire, heritage smokestacks & avenue skybridges.
    shot('foundry', [G.x - 54, G.z + 46, 14], [G.x, G.z - 16, 18], 66),

    // --- High-rise district skylines (Downtown Island, Solberg City West, Borealis Metro East) ---
    // Downtown Island from over the open NE basin: Nordic Exchange & Command Spire towers, skybridges, lighthouse.
    shot('citadel-skyline', [604, 428, 22], [512, 508, 30], 60),
    // Solberg City West from the SW hillside: Nordlys tower, Vest apartments, civic spire & East Boulevard skywalks.
    shot('village-skyline', [B.x - 74, B.z + 72, 32], [B.x + 8, B.z - 6, 22], 60),
    // Borealis Metro East from the SE: Glacier Trade, Metro Exchange, corp HQ, clock spire & smokestacks.
    shot('foundry-skyline', [G.x + 74, G.z + 74, 26], [G.x - 6, G.z - 10, 24], 60),

    // --- Head-height close shots (one per flag, standing on cleared road approaches) -----------
    shot('shipyard-close', [A.x + 12, A.z - 6, 1.8], [A.x - 2, A.z + 16, 10], 70),
    shot('village-close', [B.x + 14, B.z + 2, 1.8], [B.x - 18, B.z - 18, 12], 72),
    shot('viaduct-close', [C.x - 30, C.z + 1, 1.8], [C.x + 16, C.z, 6], 72),
    shot('citadel-close', [D.x - 24, D.z + 2, 1.8], [D.x, D.z - 18, 14], 72),
    shot('hydro-close', [E.x - 30, E.z + 1, 1.8], [E.x + 16, E.z - 6, 8], 72),
    shot('observatory-close', [F.x - 10, F.z + 9, 1.8], [F.x + 10, F.z - 9, 12], 70),
    shot('foundry-close', [G.x - 14, G.z + 2, 1.8], [G.x + 2, G.z - 18, 14], 72),

    // --- HQ airbase, outposts, boats, aircraft & aerial scale showcases ------------------------
    // Koldvik Airbase (Alpha HQ): 328 m arctic runway, control tower, hangar & staged fleet.
    shot('airfield', [HQ.x + 48, HQ.z + 126, 14], [HQ.x - 16, HQ.z - 90, 8], 64),
    // Avalanche Gallery: oblique eastern axis approach clearly framing the snow-shed portals, roof & road.
    shot('avalanche-gallery', [694, 530, 5.5], [644, 512, 5], 66),
    // Warden Depot: mid-valley supply yard, fuel racks and depot pylon.
    shot('warden-depot', [204, 548, 8], [236, 512, 6], 68),
    // Patrol boat moored in the sheltered SW fjord basin cove (framed from off its starboard bow).
    shot('boats', [400, 619, 5], [383.5, 620, 1.4], 64,
      { subject: Object.freeze({ vehicle: 'alpha-boat-south', from: Object.freeze([12, 5, -12]), to: Object.freeze([0, 1.4, 0]) }) }),
    // Open fjord waterway: sailing north along the deep boat-lane toward Bastion Citadel & viaduct.
    shot('fjord-waterway', [434, 650, 9], [480, 500, 14], 64),
    // Attack helicopter staged hovering over the central glacial fjord beside Bastion Citadel.
    shot('heli-fjord', [444, 412, 22], [492, 466, 26], 62,
      { stage: Object.freeze({ vehicle: 'alpha-helicopter', at: Object.freeze([484, 456, 26]), yaw: 2.3 }) }),
    // High panoramic aerial view capturing the full 1024 x 1024 fjord sweep from south to north.
    airShot('fjord-aerial', [180, 195, 920], [560, 32, 420], 58),
    // From the northern airspace apron looking south down the frozen fjord channel into the combat zone.
    airShot('airspace-north', [540, 175, -140], [512, 34, 480], 60),
    // North-up 1024 x 1024 orthographic map for minimap, deploy screen and big map.
    overview(),
  ];
}
