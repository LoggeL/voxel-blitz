import { VoxelPart } from '../voxel-model/dsl.js';
import { VEHICLE_DEFS } from '../../../../shared/vehicle-defs.js';
import { AA_RADAR } from '../../../../shared/vehicle-handling/aa.js';
import { TANK_TRACK_PATH, TANK_TRACK_PERIMETER, TANK_TRACK_X, mountTrackGear, trackGearParts } from './tank.js';
import { blueprint, createKit, buildSeatAnchors, buildMounts, lightAnchor, finishModel, vehicleGeometryProfile } from './common.js';
import { barrel as roundBarrel, lamp } from './round-parts.js';
import { AA_CLEATS_PER_SIDE, AA_ROADWHEEL_Z, aaBeltParts, mountAaBelts } from './aa-tracks.js';
import { dressAaHull, dressAaTurret } from './aa-trim.js';

/**
 * Mobile AA (design docs/design/conquest/aa/aa-model-reference.png &
 * docs/design/wave-2026-12-06/vehicles/v0-armour-reference.jpg): tracked SPAAG
 * on a 30 t chassis with twin 35 mm autocannons in side-mounted armored pods,
 * a front tracking radar dish, an electro-optical sensor turret, a rotating
 * parabolic lattice search radar on the roof mast, and the commander's cupola
 * with a roof .50. Every pivot comes from VEHICLE_DEFS.aa.
 */
/** Turret ring: yaw pivot at the shared turretForward (turretLocal), on the hull roof. */
export const AA_TURRET_PIVOT = Object.freeze([0, 1.5, -(VEHICLE_DEFS.aa.rules.turretForward ?? 0.19)]);
/** Search radar mast (turret frame): the antenna spins about it. */
const RADAR_PIVOT = Object.freeze([0, 3.4, 1.1]);

const CAMO = material => material === 'paint' || material === 'panel';
// Match Tank 0.4.0 crisp chamfered armor edges while planar trim supplies sloped facets.
const AA_SKIN = Object.freeze({ clamp: 0.24, sigma: 0.48 });

/** Parabolic search radar Z profile across X (curves forward toward the tips). */
const radarZ = x => 1.15 - 0.22 * (x / 0.74) * (x / 0.74);

function buildParts() {
  const geo = vehicleGeometryProfile('aa'), detailed = geo.roundDetail === 'full';
  const main = VEHICLE_DEFS.aa.mounts.main, rws = VEHICLE_DEFS.aa.mounts.rws;

  // Legacy ?vehgeo=0 keeps the fixed voxel belt shell; round profile uses
  // animated articulated links + toothed sprockets in aa-tracks.js (0 net extra draws).
  const running = geo.round ? null : new VoxelPart('aa-running');
  if (running) for (const side of [-1, 1]) {
    const x0 = side < 0 ? -1.6 : 1.0, x1 = side < 0 ? -1.0 : 1.6;
    running.prism('x', TANK_TRACK_PATH, [x0, x1], 'track', { shell: 0.15 });
    for (const z of [-2.3, 2.3]) {
      running.cyl([side * 1.3, 0.5, z], 0.32, 0.4, 'x', 'gunmetal');
      running.cyl([side * 1.3, 0.5, z], 0.12, 0.6, 'x', 'dark');
    }
  }

  // Hull: lower tub, a short sloped glacis and a flat deck, lower than the tank's.
  const hull = new VoxelPart('aa-hull');
  hull.box([-1.0, 0.4, -2.2], [1.0, 1.0, 2.6], 'paint');
  hull.wedge([-1.0, 0.4, -2.6], [1.0, 1.0, -2.2], 'paint', { along: 'z', slope: 'y', from: 0.4, to: 1, anchor: 1 });
  hull.box([-1.6, 1.0, -2.0], [1.6, 1.5, 2.6], 'paint');
  hull.wedge([-1.6, 1.0, -2.8], [1.6, 1.5, -2.0], 'paint', { along: 'z', slope: 'y', from: 0.4, to: 1, anchor: 0 });
  hull.box([-1.6, 1.0, 2.6], [1.6, 1.4, 2.8], 'panel');
  hull.box([-1.0, 0.6, 2.6], [1.0, 1.0, 2.8], 'dark');
  for (const side of [-1, 1]) {
    const tag = side < 0 ? 'skirt-left' : null;
    const x0 = side < 0 ? -1.8 : 1.6, x1 = side < 0 ? -1.6 : 1.8;
    hull.box([x0, 0.8, -2.2], [x1, 1.4, 2.4], 'paint', { tag });
    hull.wedge([x0, 0.6, -2.6], [x1, 1.4, -2.2], 'panel', { along: 'z', slope: 'y', from: 0.5, to: 1, anchor: 1, tag });
    // Panel joints along the bottom edge: dark paint under bevel skin (carved notches sawtooth).
    for (const z of [-1.2, 0.0, 1.2]) {
      if (geo.round) hull.paint([x0, 0.8, z], [x1, 1.0, z + 0.2], 'dark');
      else hull.carve([x0, 0.8, z], [x1, 1.0, z + 0.2]);
    }
    hull.skin([x0, 1.2, -2.6], [x1, 1.4, 2.4], 'panel', { normal: [side, 0, 0], where: CAMO });
    // Exhausts and tail lamps on the rear plate, headlights in guards on the glacis.
    hull.box([side < 0 ? -1.4 : 1.0, 1.0, 2.8], [side < 0 ? -1.0 : 1.4, 1.4, 3.0], 'exhaust');
    if (geo.round) {
      hull.rounds.tube({ points: [[side * 1.5, 1.3, 2.7], [side * 1.5, 1.3, 2.93]], r: 0.085, seg: 5, material: 'dark' });
      lamp(hull.rounds, [side * 1.5, 1.3, 2.92], { dir: 1, r: 0.072, lens: 'tail', seg: 6 });
    } else hull.box([side < 0 ? -1.6 : 1.4, 1.2, 2.8], [side < 0 ? -1.4 : 1.6, 1.4, 3.0], 'tail');
    hull.box([side < 0 ? -1.6 : 1.2, 1.2, -2.6], [side < 0 ? -1.2 : 1.6, 1.4, -2.4], 'dark');
    hull.box([side < 0 ? -1.4 : 1.2, 1.2, -2.8], [side < 0 ? -1.2 : 1.4, 1.4, -2.6], geo.round ? 'dark' : 'head');
    if (geo.round) lamp(hull.rounds, [side * 1.3, 1.3, -2.8], { r: 0.088, seg: 8 });
    hull.box([side < 0 ? -1.6 : 1.4, 1.2, -2.8], [side < 0 ? -1.4 : 1.6, 1.4, -2.6], 'dark');
    if (!geo.round) hull.box([side < 0 ? -0.8 : 0.6, 0.4, -2.8], [side < 0 ? -0.6 : 0.8, 0.6, -2.6], 'dark');
    // Stowage bins on the deck aft of the turret.
    hull.box([side < 0 ? -1.6 : 1.2, 1.5, 1.4], [side < 0 ? -1.2 : 1.6, 1.7, 2.4], 'canvas', { tag: side < 0 ? 'tools-left' : 'tools-right' });
  }
  // Engine deck grilles (covered by raised radiator louvers in geo.round), driver's hatch at front left.
  if (!geo.round) for (let z = 1.4; z < 2.6; z += 0.4) hull.paint([-0.8, 1.4, z], [0.8, 1.5, z + 0.2], 'dark');
  hull.box([-1.2, 1.5, -1.8], [-0.4, 1.7, -1.2], 'panel');
  hull.box([-1.2, 1.5, -2.0], [-0.4, 1.7, -1.8], 'dark');
  // Team markings: a stripe on each skirt, and the rear plate.
  for (const side of [-1, 1]) {
    hull.skin([side < 0 ? -2.0 : 1.6, 0.8, -1.8], [side < 0 ? -1.6 : 2.0, 1.4, 1.6], 'recog', { normal: [side, 0, 0], where: CAMO });
  }
  hull.skin([-1.6, 1.0, 2.6], [1.6, 1.4, 2.8], 'recog', { normal: [0, 0, 1], where: CAMO });
  hull.userData.priority = { 'skirt-left': 55, 'tools-left': 30, 'tools-right': 30 };
  if (geo.round) {
    dressAaHull(hull, detailed);
    hull.skin('bevel', AA_SKIN);
  }

  // Turret: a tall armored SPAAG turret with faceted front cheeks, the tracking
  // dish on its face, an EO sensor turret, search radar collar and commander cupola.
  const turret = new VoxelPart('aa-turret', { pivot: AA_TURRET_PIVOT });
  turret.box([-1.0, 1.5, -1.2], [1.0, 2.8, 1.4], 'paint', { tag: 'turret' });
  turret.wedge([-1.0, 1.5, -1.6], [1.0, 2.8, -1.2], 'paint', { along: 'z', slope: 'y', from: 0.6, to: 1, anchor: 0, tag: 'turret' });
  turret.box([-0.8, 2.8, -0.8], [0.8, 3.0, 1.2], 'panel', { tag: 'turret' });
  // Commander hatch (open ring) on the right of the roof.
  turret.carve([0.4, 2.4, 0.4], [0.8, 3.0, 0.8]);
  if (!geo.round) {
    // Legacy voxel tracking radar, mast, hatch lids, smoke banks and blocky antennas.
    turret.box([-0.2, 2.2, -1.8], [0.2, 2.6, -1.6], 'gunmetal', { tag: 'radar-track' });
    turret.cyl([0, 2.4, -2.0], 0.5, 0.2, 'z', 'dark', { tag: 'radar-track' });
    turret.cyl([0, 2.4, -2.1], 0.2, 0.2, 'z', 'gunmetal', { tag: 'radar-track' });
    turret.box([-0.2, 3.0, 1.0], [0.2, 3.4, 1.2], 'gunmetal', { tag: 'turret' });
    turret.box([0.2, 3.0, 0.8], [1.0, 3.2, 1.0], 'panel', { tag: 'turret' });
    turret.box([-0.8, 3.0, 0.2], [-0.2, 3.2, 0.8], 'panel', { tag: 'turret' });
    for (const side of [-1, 1]) {
      const x0 = side < 0 ? -1.0 : 0.6, x1 = side < 0 ? -0.6 : 1.0;
      for (let i = 0; i < 2; i++) {
        const y = 1.6 + i * 0.2;
        turret.box([x0, y, -1.8], [x1, y + 0.2, -1.4], 'gunmetal', { tag: 'turret' });
        turret.box([x0, y, -2.0], [x1, y + 0.2, -1.8], 'dark', { tag: 'turret' });
      }
      for (let y = 2.8; y < 3.8; y += 0.2) turret.box([side < 0 ? -1.0 : 0.8, y, 1.2], [side < 0 ? -0.8 : 1.0, y + 0.2, 1.4], 'dark', { tag: 'turret' });
    }
  }
  for (const side of [-1, 1]) {
    // Recognition band round the turret, a roundel on the rear flank.
    turret.skin([side < 0 ? -1.2 : 0.4, 2.0, -1.6], [side < 0 ? -0.4 : 1.2, 2.4, 1.4], 'recog', { normal: [side, 0, 0], where: CAMO });
    turret.roundel([side * 1.0, 2.0, 1.0], 0.28, [side, 0, 0], { depth: 0.2 });
  }
  turret.skin([-1.0, 2.0, 1.2], [1.0, 2.4, 1.4], 'recog', { normal: [0, 0, 1], where: CAMO });
  // Air recognition: the roof panel in the team colour with a roundel.
  turret.skin([-0.8, 2.8, -0.8], [0.8, 3.0, 0.2], 'recog', { normal: [0, 1, 0], where: CAMO });
  turret.roundel([0, 3.0, -0.3], 0.34, [0, 1, 0], { depth: 0.2 });
  turret.userData.priority = { turret: 110, 'radar-track': 60 };
  if (geo.round) {
    dressAaTurret(turret, main.pivot, detailed);
    turret.skin('bevel', AA_SKIN);
  }

  // Gun boxes: one armored 35 mm cradle pod on each flank, pitching about the shared trunnion.
  const [, py, pz] = main.pivot, gx = main.sides[1][0];
  const gun = new VoxelPart('aa-gun', { pivot: main.pivot, grid: [0, py - 0.1, 0] });
  if (geo.round) {
    const gr = gun.rounds, gtag = 'gun';
    for (const side of [-1, 1]) {
      const cx = side * gx;
      // Sculpted armored pod housing (faceted 8-point profile along X: sloped brow, angled rear overhang).
      gr.prism({ axis: 'x', range: [cx - 0.27, cx + 0.27], bevel: 0, material: 'paint', tag: gtag, polygon: [
        [py - 0.37, -1.28], [py - 0.37, 0.56], [py - 0.24, 0.66], [py + 0.26, 0.66],
        [py + 0.35, 0.42], [py + 0.35, -1.06], [py + 0.20, -1.32], [py - 0.22, -1.32],
      ] });
      // Top armored access hatch lid on the gun pod.
      gr.prism({ axis: 'x', range: [cx - 0.22, cx + 0.22], bevel: 0, material: 'panel', tag: gtag, polygon: [
        [py + 0.33, -1.00], [py + 0.33, 0.44], [py + 0.42, 0.34], [py + 0.42, -0.92],
      ] });
      // Cylindrical armored elevation trunnion drum bridging cleanly into the turret flank.
      gr.lathe({ at: [side * 0.94, py, pz], axis: 'x', dir: side, seg: 8, tag: gtag, material: 'drab',
        profile: [[0, 0], [0, 0.26], [0.22, 0.26], [0.24, 0.22], [0.24, 0]] });
      // Armored ammo feed chute from the turret side + brass link strip accent.
      const xIn = side < 0 ? -gx + 0.22 : gx - 0.30, xOut = side < 0 ? -gx + 0.30 : gx - 0.22;
      gr.box({ min: [Math.min(xIn, side * 0.92), py - 0.24, 0.02], max: [Math.max(xOut, side * 0.92), py + 0.08, 0.46],
        bevel: 0, axis: 'x', material: 'gunmetal', tag: gtag });
      gr.box({ min: [Math.min(xIn, side * 0.94), py + 0.07, 0.08], max: [Math.max(xOut, side * 0.94), py + 0.115, 0.40],
        bevel: 0, axis: 'x', material: 'brass', tag: gtag });
      // Front armored barrel-exit shroud collar.
      gr.lathe({ at: [cx, py, -1.24], axis: 'z', dir: -1, seg: 8, tag: gtag, material: 'gunmetal',
        profile: [[0, 0], [0, 0.185], [0.10, 0.185, 1, 'drab'], [0.14, 0.155, 1, 'gunmetal'], [0.15, 0]] });
      // Outer shell-ejection deflector chute & armored rib.
      const ox = cx + side * 0.27;
      gr.box({ min: [Math.min(ox, ox + side * 0.04), py - 0.14, -0.76], max: [Math.max(ox, ox + side * 0.04), py + 0.08, -0.34],
        bevel: 0, axis: 'x', material: 'dark', tag: gtag });
      gr.box({ min: [Math.min(ox, ox + side * 0.028), py + 0.14, -0.96], max: [Math.max(ox, ox + side * 0.028), py + 0.20, 0.32],
        bevel: 0, axis: 'x', material: 'drab', tag: gtag });
    }
  } else {
    for (const side of [-1, 1]) {
      gun.box([side * gx - 0.3, py - 0.5, -1.3], [side * gx + 0.3, py + 0.3, 0.7], 'paint', { tag: 'gun' });
      gun.box([side * gx - 0.3, py + 0.3, -1.1], [side * gx + 0.3, py + 0.5, 0.5], 'panel', { tag: 'gun' });
      gun.box([side * (gx - 0.4), py - 0.3, 0.1], [side * (gx - 0.2), py + 0.1, 0.5], 'gunmetal', { tag: 'gun' });
      gun.skin([side * gx - 0.4, py - 0.5, -1.3], [side * gx + 0.4, py + 0.5, 0.7], 'panel', { normal: [0, 0, -1], where: CAMO });
    }
  }
  gun.userData.priority = { gun: 90 };

  // Twin 35 mm autocannon barrels: ribbed cooling sleeves, muzzle velocity radar
  // sensor rings, perforated flash suppressors and hydraulic recuperator rods.
  const barrel = new VoxelPart('aa-barrels', { pivot: main.pivot, grid: [0.1, py - 0.1, 0] });
  const tip = pz - main.muzzle;
  if (geo.round) {
    const br = barrel.rounds, btag = 'barrel';
    const z0 = -1.18, T = z0 - tip; // 1.96 m from shroud exit to exact muzzle tip
    for (const side of [-1, 1]) {
      const x = side * gx;
      roundBarrel(br, [x, py, z0], [
        [0.00, 0.112, 'panel'], [0.36, 0.112, 'panel'],
        [0.40, 0.126, 'gunmetal'], [0.48, 0.092, 'dark'], [0.60, 0.116, 'gunmetal'],
        [0.68, 0.072, 'gunmetal'], [1.08, 0.064, 'gunmetal'], [1.46, 0.058, 'gunmetal'],
        // Gepard muzzle-velocity measuring radar collar near the barrel tip.
        [1.49, 0.088, 'panel'], [1.66, 0.088, 'dark'], [1.70, 0.066, 'gunmetal'],
        // Flared perforated flash suppressor ending exactly at the muzzle anchor.
        [1.78, 0.086, 'dark'], [T, 0.074, 'gunmetal'],
      ], { tag: btag, seg: 8, bore: 0.62 });
      // Twin horizontal muzzle-brake cheek vanes around the flash suppressor.
      for (const dx of [-0.085, 0.085]) {
        br.box({ min: [x + dx - 0.022, py - 0.016, tip + 0.03], max: [x + dx + 0.022, py + 0.016, tip + 0.19],
          bevel: 0, axis: 'z', material: 'gunmetal', tag: btag });
      }
      // Underslung hydraulic recoil recuperator rod.
      br.tube({ points: [[x, py - 0.125, z0 - 0.04], [x, py - 0.125, z0 - 0.60]], r: 0.022, seg: 4, material: 'steel', tag: btag });
    }
  } else {
    for (const side of [-1, 1]) {
      const x = side * gx;
      barrel.box([x - 0.1, py - 0.1, tip + 0.4], [x + 0.1, py + 0.1, -1.2], 'gunmetal', { tag: 'barrel' });
      barrel.box([x - 0.3, py - 0.1, -1.8], [x + 0.3, py + 0.1, -1.4], 'panel', { tag: 'barrel' });
      barrel.box([x - 0.1, py - 0.3, -1.8], [x + 0.1, py + 0.3, -1.4], 'panel', { tag: 'barrel' });
      barrel.box([x - 0.3, py - 0.1, tip], [x + 0.3, py + 0.1, tip + 0.4], 'dark', { tag: 'barrel' });
      barrel.box([x - 0.1, py - 0.3, tip], [x + 0.1, py + 0.3, tip + 0.4], 'dark', { tag: 'barrel' });
      barrel.paint([x - 0.1, py - 0.1, tip], [x + 0.1, py + 0.1, tip + 0.2], 'exhaust');
    }
  }
  barrel.userData.priority = { barrel: 120 };

  // Search radar antenna: curved parabolic bar-lattice dish with forward feed
  // horn and articulated rotary mast, spun continuously by animate().
  const radar = new VoxelPart('aa-radar', { pivot: RADAR_PIVOT, grid: [0, 0, 0.1] });
  if (geo.round) {
    const rr = radar.rounds, rtag = 'radar';
    // Rotating pedestal shaft + drive gearbox housing (bottom clears turret collar at y=3.02).
    rr.lathe({ at: [0, 3.02, 1.10], axis: 'y', seg: 6, tag: rtag, material: 'gunmetal',
      profile: [[0, 0], [0, 0.095], [0.24, 0.095], [0.36, 0.075], [0.36, 0]] });
    rr.box({ min: [-0.14, 3.24, 0.99], max: [0.14, 3.48, 1.22], bevel: 0, material: 'drab', tag: rtag });
    // Twin support yoke arms bracing up into the curved reflector spine.
    for (const side of [-1, 1]) {
      rr.tube({ points: [[side * 0.08, 3.44, 1.13], [side * 0.24, 3.60, 1.14]], r: 0.024, seg: 4, material: 'gunmetal', tag: rtag });
    }
    // Parabolic curved reflector lattice (y = 3.50..3.825: clears driver eye & stays <= 3.85 m pin!).
    const xs = [-0.74, -0.37, 0, 0.37, 0.74];
    for (const y of [3.505, 3.82]) {
      rr.tube({ points: xs.map(x => [x, y, radarZ(x)]), r: 0.02, seg: 4, material: 'drab', tag: rtag });
    }
    rr.tube({ points: xs.map(x => [x, 3.66, radarZ(x)]), r: 0.012, seg: 4, material: 'dark', tag: rtag });
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i], z = radarZ(x), end = i === 0 || i === xs.length - 1;
      rr.tube({ points: [[x, 3.50, z], [x, 3.825, z]], r: end ? 0.022 : 0.014, seg: 4,
        material: end ? 'gunmetal' : 'dark', tag: rtag });
    }
    // Rear structural mounting spine behind center of dish.
    rr.box({ min: [-0.24, 3.56, 1.15], max: [0.24, 3.74, 1.21], bevel: 0, axis: 'x', material: 'gunmetal', tag: rtag });
    // Forward focal feed horn + 3 tripod boom struts pointing into the dish.
    const focus = [0, 3.66, 0.84];
    rr.lathe({ at: focus, axis: 'z', dir: 1, seg: 6, tag: rtag, material: 'radome',
      profile: [[-0.03, 0], [-0.03, 0.04], [0.02, 0.055, 1, 'gunmetal'], [0.08, 0.032, 1, 'gunmetal'], [0.08, 0]] });
    for (const anchor of [[-0.30, 3.51, radarZ(-0.30)], [0.30, 3.51, radarZ(0.30)], [0, 3.82, radarZ(0)]]) {
      rr.tube({ points: [anchor, focus], r: 0.012, seg: 4, material: 'steel', tag: rtag });
    }
    // Slim top IFF bar dipole.
    rr.tube({ points: [[-0.28, 3.83, 1.08], [0.28, 3.83, 1.08]], r: 0.01, seg: 4, material: 'steel', tag: rtag });
  } else {
    radar.box([-0.2, 3.4, 1.0], [0.2, 3.6, 1.2], 'gunmetal', { tag: 'radar' });
    radar.box([-0.8, 3.6, 1.0], [0.8, 4.2, 1.2], 'dark', { tag: 'radar' });
    for (let x = -0.6; x < 0.6; x += 0.4) for (let y = 3.8; y < 4.0; y += 0.4) radar.carve([x, y, 1.0], [x + 0.2, y + 0.2, 1.2]);
    radar.box([-1.0, 3.6, 1.0], [-0.8, 4.2, 1.2], 'gunmetal', { tag: 'radar' });
    radar.box([0.8, 3.6, 1.0], [1.0, 4.2, 1.2], 'gunmetal', { tag: 'radar' });
  }
  radar.userData.priority = { radar: 80 };

  // Roof .50: base ring (yaw) and the HMG cradle (pitch).
  // Under geo.round the circular pintle socket lives on aa-turret so adding
  // the real search radar dish keeps total draws pinned at 9.
  const rwsBasePivot = [rws.pivot[0], 3.0, rws.pivot[2]];
  const rwsBase = geo.round ? null : new VoxelPart('aa-rws-base', { pivot: rwsBasePivot, grid: [rws.pivot[0] - 0.1, 0, rws.pivot[2] - 0.1] });
  if (rwsBase) {
    rwsBase.box([rws.pivot[0] - 0.1, 2.8, rws.pivot[2] - 0.1], [rws.pivot[0] + 0.1, 2.9, rws.pivot[2] + 0.1], 'gunmetal', { tag: 'rws' });
    rwsBase.box([rws.pivot[0] - 0.1, 2.8, rws.pivot[2] - 0.5], [rws.pivot[0] + 0.1, 3.0, rws.pivot[2] - 0.1], 'gunmetal', { tag: 'rws' });
  }
  const rwsGun = new VoxelPart('aa-rws-gun', { pivot: rws.pivot, grid: [rws.pivot[0] - 0.1, rws.pivot[1] - 0.1, rws.pivot[2]] });
  const [rx, ry, rz] = rws.pivot;
  if (geo.round) {
    const rw = rwsGun.rounds, wtag = 'rws';
    // Pintle cradle yoke + receiver + top feed cover.
    rw.box({ min: [rx - 0.065, ry - 0.11, rz - 0.08], max: [rx + 0.065, ry - 0.04, rz + 0.08], bevel: 0, material: 'gunmetal', tag: wtag });
    rw.box({ min: [rx - 0.072, ry - 0.075, rz - 0.38], max: [rx + 0.072, ry + 0.08, rz + 0.22], bevel: 0, axis: 'z', material: 'dark', tag: wtag });
    rw.box({ min: [rx - 0.076, ry + 0.08, rz - 0.22], max: [rx + 0.076, ry + 0.125, rz + 0.18], bevel: 0, axis: 'z', material: 'gunmetal', tag: wtag });
    // Lathed heavy .50 barrel with cooling jacket and flash hider ending cleanly at the muzzle.
    roundBarrel(rw, [rx, ry, rz - 0.36], [
      [0.0, 0.056], [0.20, 0.056], [0.22, 0.032], [rws.muzzle - 0.56, 0.030],
      [rws.muzzle - 0.54, 0.044, 'dark'], [rws.muzzle - 0.36, 0.046, 'dark'],
    ], { tag: wtag, seg: 6, bore: 0.55 });
    // Right-side ammo can with brass belt feed + top reflex sight hood.
    rw.box({ min: [rx + 0.09, ry - 0.11, rz - 0.28], max: [rx + 0.29, ry + 0.07, rz + 0.04], bevel: 0, axis: 'x', material: 'drab', tag: wtag });
    rw.box({ min: [rx + 0.06, ry + 0.02, rz - 0.20], max: [rx + 0.11, ry + 0.065, rz - 0.04], bevel: 0, axis: 'x', material: 'brass', tag: wtag });
    rw.box({ min: [rx - 0.05, ry + 0.125, rz - 0.26], max: [rx + 0.05, ry + 0.205, rz - 0.10], bevel: 0, axis: 'z', material: 'panel', tag: wtag });
    // Rear cross-bar and twin spade grips aligned with commander grip anchors.
    rw.box({ min: [rx - 0.13, ry - 0.05, rz + 0.21], max: [rx + 0.13, ry + 0.02, rz + 0.26], bevel: 0, axis: 'x', material: 'dark', tag: wtag });
    for (const side of [-1, 1]) {
      rw.tube({ points: [[rx + side * 0.12, ry - 0.12, rz + 0.25], [rx + side * 0.12, ry + 0.02, rz + 0.25]], r: 0.02, seg: 4, material: 'dark', tag: wtag });
    }
  } else {
    rwsGun.box([rx - 0.1, ry - 0.1, rz - 0.4], [rx + 0.1, ry + 0.1, rz + 0.2], 'dark', { tag: 'rws' });
    rwsGun.box([rx - 0.1, ry - 0.1, rz - rws.muzzle + 0.2], [rx + 0.1, ry + 0.1, rz - 0.4], 'gunmetal', { tag: 'rws' });
    rwsGun.box([rx - 0.1, ry - 0.1, rz - rws.muzzle], [rx + 0.1, ry + 0.1, rz - rws.muzzle + 0.2], 'dark', { tag: 'rws' });
    rwsGun.box([rx + 0.1, ry - 0.1, rz - 0.4], [rx + 0.3, ry + 0.1, rz], 'panel', { tag: 'rws' });
  }
  rwsGun.userData.priority = { rws: 70 };

  const gear = geo.round ? aaBeltParts(detailed) : trackGearParts('aa');
  return { running, hull, turret, gun, barrel, radar, rwsBase, rwsGun, ...gear, rwsBasePivot };
}

/**
 * Mobile AA model: tracked running gear (ground frame), suspended hull, a
 * 360-degree turret with the twin 35 mm (`driver:main`, two muzzles), the
 * roof .50 (`commander:rws`) and the spinning search radar. Options: { team,
 * material, glass, blur }.
 */
export function makeAaModel(options = {}) {
  const parts = blueprint('aa', buildParts);
  const { kit } = createKit('aa', options);
  const { group } = kit;
  if (parts.running) kit.part(group, parts.running);
  const body = kit.node(group, 'aa-body', [0, 0, 0]);
  kit.part(body, parts.hull);
  const turret = kit.node(body, 'aa-turret', AA_TURRET_PIVOT);
  kit.part(turret, parts.turret);
  const main = VEHICLE_DEFS.aa.mounts.main, rws = VEHICLE_DEFS.aa.mounts.rws;
  const gun = kit.node(turret, 'aa-gun-pitch', main.pivot);
  kit.part(gun, parts.gun);
  const recoil = kit.node(gun, 'aa-barrel-recoil', main.pivot);
  kit.part(recoil, parts.barrel);
  const radar = kit.node(turret, 'aa-radar-spin', RADAR_PIVOT);
  kit.part(radar, parts.radar);
  const rwsYaw = kit.node(turret, 'aa-rws-yaw', parts.rwsBasePivot);
  if (parts.rwsBase) kit.part(rwsYaw, parts.rwsBase);
  const rwsPitch = kit.node(rwsYaw, 'aa-rws-pitch', rws.pivot);
  kit.part(rwsPitch, parts.rwsGun);
  const grips = {
    left: kit.anchor(rwsPitch, 'rws-grip-left', [rws.pivot[0] - 0.12, rws.pivot[1] - 0.05, rws.pivot[2] + 0.25]),
    right: kit.anchor(rwsPitch, 'rws-grip-right', [rws.pivot[0] + 0.12, rws.pivot[1] - 0.05, rws.pivot[2] + 0.25]),
  };

  const { wheels, cleats, animateTracks, suspension, perimeter = TANK_TRACK_PERIMETER } = parts.pulley
    ? mountAaBelts(kit, parts, TANK_TRACK_X, AA_ROADWHEEL_Z, AA_CLEATS_PER_SIDE)
    : mountTrackGear(kit, group, parts, 'aa');

  const seatAnchors = buildSeatAnchors(kit, 'aa', { body, turret });
  const mounts = buildMounts(kit, 'aa', {
    main: { yawNode: turret, pitchNode: gun, recoilNode: recoil },
    rws: { yawNode: rwsYaw, pitchNode: rwsPitch, grips },
  });
  mounts['driver:main'].recoilTravel = 0.24;
  mounts['driver:main'].recoilReturn = 0.10;
  mounts['driver:main'].hullRock = 0.12;

  const emitters = {
    exhaust: [-1.2, 1.2].map(x => ({ node: kit.anchor(body, 'exhaust', [x, 1.2, 3.05]), direction: [0, 0.2, 1] })),
    dust: [-1, 1].flatMap(side => [-2.0, 2.0].map(z => kit.anchor(group, 'track-contact', [side * TANK_TRACK_X, 0.05, z]))),
    tracks: [-1, 1].map(side => kit.anchor(group, 'track-decal', [side * TANK_TRACK_X, 0.02, 2.3])),
    lights: [
      lightAnchor(kit, body, 'head', [-1.3, 1.3, -2.85]), lightAnchor(kit, body, 'head', [1.3, 1.3, -2.85]),
      lightAnchor(kit, body, 'tail', [-1.5, 1.3, 3.05], [0, 0, 1]), lightAnchor(kit, body, 'tail', [1.5, 1.3, 3.05], [0, 0, 1]),
    ],
    smoke: [-1, 1].map(side => ({ node: kit.anchor(turret, 'smoke-bank', [side * 0.8, 1.8, -1.9]), direction: [side * 0.6, 0.55, -0.6] })),
    fire: [kit.anchor(body, 'engine-fire', [0, 1.6, 2.0]), kit.anchor(turret, 'turret-fire', [0.6, 2.9, 0.6])],
    cookoff: [kit.anchor(turret, 'ammo-cookoff', [0, 2.6, 0.6])],
  };

  const trackFront = suspension
    ? [-1, 1].map(side => kit.anchor(group, 'track-leading-edge', [side * TANK_TRACK_X, 0.02, -2.3]))
    : [emitters.dust[0], emitters.dust[2]];
  const contacts = [-1, 1].map(side => ({ x: side * TANK_TRACK_X, z: 0, radius: 0.7, stretch: 3.6, strength: 0.7 }));
  const radarRate = 2 * Math.PI / AA_RADAR.sweepSeconds;
  const animate = (dt, { leftTrackSpeed = 0, rightTrackSpeed = 0, wreck = false } = {}) => {
    if (wreck || !(dt > 0)) return;
    if (suspension?.dirty) {
      for (let side = 0; side < 2; side++) {
        const front = suspension.ends[side * 2], rear = suspension.ends[side * 2 + 1];
        emitters.dust[side * 2].position.y = 0.05 + front;
        emitters.dust[side * 2 + 1].position.y = 0.05 + rear;
        trackFront[side].position.y = 0.02 + front;
        emitters.tracks[side].position.y = 0.02 + rear;
      }
    }
    animateTracks(leftTrackSpeed * dt, rightTrackSpeed * dt);
    // The search radar turns while the hull lives (presentation only).
    radar.rotation.y = (radar.rotation.y - radarRate * dt) % (2 * Math.PI);
  };

  return finishModel(kit, {
    body, turret, gun, barrel: recoil, radar, mounts, seatAnchors, emitters, contacts,
    wheels: [wheels], trackCleats: cleats, trackFront, trackPitch: perimeter / AA_CLEATS_PER_SIDE, trackWidth: 0.64,
    animate, animateTracks, suspension,
    firstPersonHiddenBySeat: { commander: [radar] },
    muzzle: mounts['driver:main'].muzzle, muzzleLength: main.muzzle,
    gunPivotHeight: main.pivot[1], gunPivotForward: -main.pivot[2] + AA_TURRET_PIVOT[2],
    floorTop: 1.5, perimeter,
  });
}
