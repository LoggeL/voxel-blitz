// Ironfjord plan (voxel units): the third Conquest battlefield, a mega-scale
// 1024 x 112 x 1024 Nordic alpine glacial fjord. Like FRONTIER_PLAN and
// REDROCK_PLAN it is pure, dependency-free data so the client, server, bots
// and tests can read flags, HQs, places, the fjord and the crossings without
// building any terrain. Exact y values come from shared/world/fjord-terrain.js.
//
// Layout: a deep central glacial fjord runs N->S along x = 512, widening into
// a grand central basin (z 360..660) around Bastion Citadel island (flag D)
// with twin 52 m navigable channels and a western harbor inlet reaching
// Nordhavn Shipyard (flag A). Seven flags (A-G) form a 3-sector front for
// Breakthrough: [A, B] -> [C, D, E] -> [F, G].

export const FJORD_PLAN = Object.freeze({
  dimensions: Object.freeze({ sx: 1024, sy: 112, sz: 1024 }),
  center: Object.freeze([512, 512]),
  combatArea: Object.freeze({ minX: 28, maxX: 996, minZ: 28, maxZ: 996 }),
  hqs: Object.freeze({
    alpha: Object.freeze({ x: 80,  z: 512, radius: 60, name: 'Koldvik Airbase' }),
    bravo: Object.freeze({ x: 944, z: 512, radius: 60, name: 'Skarvheim Airbase' }),
  }),
  flags: Object.freeze([
    Object.freeze({ id: 'A', name: 'Nordhavn Shipyard',     site: 'shipyard',    x: 286, z: 248, radius: 26, home: 'alpha' }),
    Object.freeze({ id: 'B', name: 'Solberg Village',       site: 'village',     x: 294, z: 774, radius: 24, home: 'alpha' }),
    Object.freeze({ id: 'C', name: 'Valkyrie Viaduct',      site: 'viaduct',     x: 512, z: 236, radius: 26, home: null }),
    Object.freeze({ id: 'D', name: 'Bastion Citadel',       site: 'citadel',     x: 512, z: 512, radius: 30, home: null }),
    Object.freeze({ id: 'E', name: 'Glacier Hydro',         site: 'hydro',       x: 512, z: 788, radius: 26, home: null }),
    Object.freeze({ id: 'F', name: 'Frostpeak Observatory', site: 'observatory', x: 738, z: 248, radius: 24, home: 'bravo' }),
    Object.freeze({ id: 'G', name: 'Borealis Foundry',      site: 'foundry',     x: 730, z: 774, radius: 26, home: 'bravo' }),
  ]),
  places: Object.freeze([
    Object.freeze({ id: 'warden-depot',      name: 'Warden Depot',      x: 236, z: 512, targetY: 34 }),
    Object.freeze({ id: 'skald-crossing',    name: 'Skald Crossing',    x: 386, z: 512, targetY: 28 }),
    Object.freeze({ id: 'rime-quarry',       name: 'Rime Quarry',       x: 184, z: 332, targetY: 36 }),
    Object.freeze({ id: 'krag-depot',        name: 'Krag Depot',        x: 788, z: 512, targetY: 34 }),
    Object.freeze({ id: 'avalanche-gallery', name: 'Avalanche Gallery', x: 638, z: 512, targetY: 30 }),
    Object.freeze({ id: 'pylon-ridge',       name: 'Pylon Ridge',       x: 840, z: 692, targetY: 42 }),
  ]),
  // Deep navigable glacial fjord (waterSurface y22, water face y23, bed <= y16 -> >= 6 m depth).
  // Widens into a grand basin around Bastion Citadel island (z 360..660) with twin navigable
  // channels east and west of the island, plus a western harbor cove reaching Nordhavn Shipyard.
  river: Object.freeze({
    points: Object.freeze([[512, 0], [512, 236], [512, 512], [512, 788], [512, 1024]]),
    width: 32,
    depth: 7,
    surfaceY: 22,
    basin: Object.freeze({ z0: 360, z1: 660, halfWidth: 104, islandRx: 52, islandRz: 58 }),
    harborInlet: Object.freeze({ x0: 314, z0: 244, x1: 446, z1: 372 }),
  }),
  // All six fjord crossings are high-clearance bridges (deck y30..36 over water face y23) so
  // patrol boats sail continuously along the entire deep fjord waterway.
  crossings: Object.freeze([
    Object.freeze({ id: 'north-bridge',     kind: 'bridge', x: 512, z: 106, width: 8 }),
    Object.freeze({ id: 'valkyrie-viaduct', kind: 'bridge', x: 512, z: 236, width: 12 }),
    Object.freeze({ id: 'citadel-west',     kind: 'bridge', x: 434, z: 512, width: 10 }),
    Object.freeze({ id: 'citadel-east',     kind: 'bridge', x: 590, z: 512, width: 10 }),
    Object.freeze({ id: 'glacier-hydro',    kind: 'bridge', x: 512, z: 788, width: 12 }),
    Object.freeze({ id: 'south-bridge',     kind: 'bridge', x: 512, z: 918, width: 8 }),
  ]),
  heights: Object.freeze({
    bedrock: 0,
    fjordBed: 15,
    waterSurface: 22,
    coastMin: 25,
    valleyMin: 28,
    valleyMax: 40,
    hqPlateau: 42,
    observatoryRidge: 52,
    ridgeMax: 92,
    landmarkMax: 108,
  }),
});
