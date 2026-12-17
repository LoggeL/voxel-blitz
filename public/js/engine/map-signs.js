import * as THREE from '../vendor/three.module.js';
import { AIR, GLASS } from '../../../shared/world/blocks.js';
import { LONGWATCH_SIGNS } from '../../../shared/world/longwatch/plan.js';

const groundedPosts = (xs, z, top) => xs.flatMap(x =>
  Array.from({ length: top - 13 }, (_, index) => [x, 14 + index, z]));

// Signs sit flush on solid voxel faces. Their backing and authored mounts are
// tracked so destruction removes the face with its support, including on late joins.
const SIGNS = {
  harbor: [
    ['HARBOR / A', 'NORTH FREIGHT', 44.5, 24.5, 48, 12.6, 2.6, '+z', 'cyan', groundedPosts([37, 51], 47, 25)],
    ['HARBOR / B', 'EAST LOADING', 148.5, 24.5, 48, 12.6, 2.6, '+z', 'amber', groundedPosts([141, 155], 47, 25)],
    ['HARBOR / C', 'WEST LOADING', 44.5, 24.5, 96, 12.6, 2.6, '-z', 'red', groundedPosts([37, 51], 96, 25)],
    ['HARBOR / D', 'SOUTH FREIGHT', 148.5, 24.5, 96, 12.6, 2.6, '-z', 'blue', groundedPosts([141, 155], 96, 25)],
  ],
  canyon: [
    ['WEST CAMP', 'SURVEY / A', 30.5, 19.5, 62, 4.8, 1.8, '+z', 'warm', groundedPosts([27, 33], 61, 20)],
    ['EAST CAMP', 'SURVEY / B', 161.5, 19.5, 82, 4.8, 1.8, '-z', 'warm', groundedPosts([158, 164], 82, 20)],
  ],
  reactor: [
    ['REACTOR / 09', 'TURBINE CONTROL', 36.5, 21, 28, 18, 1.5, '+z'],
    ['SERVICE BAY', 'RESUPPLY / REPAIR', 64, 18, 85, 12, 1.3, '-z'],
  ],
  foundry: [
    ['NORTH FORGE', 'CASTING / 01', 60.5, 18.5, 31, 7, 0.8, '+z'],
    ['FOUNDRY', 'HEAVY LIFT', 65.5, 24.5, 47, 7, 0.8, '+z'],
  ],
  depot: [
    // The signal cabin sill on both faces and the two goods sheds.
    ['DEPOT 07', 'SIGNAL BOX', 64, 24.5, 52, 5, 0.9, '+z'],
    ['DEPOT 07', 'SIGNAL BOX', 64, 24.5, 44, 5, 0.9, '-z'],
    ['DEPOT 07', 'WEST GOODS SHED', 34.5, 20.5, 13, 7, 0.9, '+z'],
    ['DEPOT 07', 'EAST GOODS SHED', 93.5, 20.5, 83, 7, 0.9, '-z'],
  ],
  citadel: [
    ['THE KEEP', 'SOUTH COURT', 52, 22, 66, 5.6, 1.5, '+z'],
  ],
  solstice: [
    ['HELIO / 03', 'SOLAR RESEARCH', 54, 24, 46, 3.6, 1.2, '+z'],
    ['BIOME / 01', 'BOTANICAL RESEARCH', 28.5, 21.5, 68, 10, 0.8, '+z'],
  ],
  caldera: [
    ['CALDERA', 'GEOTHERMAL WORKS', 64.5, 21, 51, 4.6, 1.8, '+z'],
    ['OBSIDIAN GATE', 'WEST ACCESS', 26, 21.5, 51, 12, 0.8, '+z'],
  ],
  nuketown: [
    ['01', 'ATOMIC AVENUE', 60.5, 19.5, 61, 2.4, 0.8, '-z'],
    ['02', 'ATOMIC AVENUE', 67.5, 19.5, 35, 2.4, 0.8, '+z'],
  ],
  dust2: [
    ['A SITE', 'HOTEL AURORE', 87, 20, 11, 5.6, 1.6, '+z'],
    ['B SITE', 'KASBAH / TUNNELS', 33, 19, 9, 5.6, 1.6, '+z'],
    ['MID DOORS', 'CT SPAWN', 63, 18, 37, 3.6, 1.6, '+z'],
    ['T SPAWN', 'MID / LONG / TUNNELS', 44, 21, 91, 5.6, 1.6, '-z'],
  ],
  killhouse: [
    ['LIVE FIRE', 'KEEP DOWNRANGE CLEAR', 64, 18.5, 58, 15, 2, '+z'],
    ['THE COURSE', 'ENTRY', 15, 20.5, 50, 6.7, 0.85, '+z'],
    ['RANGE RULES', 'KEEP MUZZLE DOWNRANGE', 54, 20.5, 90, 12, 1, '-z'],
  ],
  // Painted on original wool, stone and log walls of the replica.
  minecraft_b5: [
    ['LIGHTHOUSE', 'WEST SHORE', 27.5, 60, 25, 2.6, 1.3, '+z'],
    ['NETHER PORTAL', 'OBSIDIAN GATE', 89.5, 51, 23, 2.6, 1.3, '+z'],
    ['VILLAGE', 'EAST HOUSES', 82.5, 56, 30, 2.6, 1.3, '-z'],
  ],
  // Painted on the hull panels and cubicle partitions of the leisure centre.
  waterworld: [
    ['LEITH WATERWORLD', 'POOLSIDE', 109, 12, 116, 3.6, 1.4, '+z'],
    ['FLUMES', 'TRAITOR TESTER', 105, 12, 65, 3.6, 1.4, '-z'],
    ['PLANT ROOM', 'STAFF ONLY', 175, 13, 25, 3.6, 1.4, '+z'],
    ['CHANGING ROOMS', 'LOCKERS', 16, 11, 45, 3.6, 1.4, '-z'],
  ],
  // Painted on the north rock face (z=43), clear of both north passages.
  causeway: [
    ['CAUSEWAY / 07', 'EAST GATE', 156, 20, 44, 14, 1.4, '+z'],
    ['PUMP HOUSE', 'STAGE 2', 112, 20, 44, 10, 1.2, '+z'],
    ['SLUICE YARD', 'STAGE 3', 80, 20, 44, 10, 1.2, '+z'],
    ['EXTRACTION', 'PAD 1', 16, 20, 44, 10, 1.2, '+z'],
  ],
  // Krusty Krab sign on its single-thickness PLANK gable (breakable backing),
  // the Chum Bucket gatehouse, the wheelhouse and the lifeguard hut.
  bikini_bottom: [
    ['THE KRUSTY KRAB', 'FINE UNDERSEA DINING', 25.5, 20.5, 59, 5.6, 1.6, '+z'],
    ['CHUM BUCKET', 'NOW SERVING · SITE B', 101.5, 23, 38, 7, 1.6, '-z'],
    ['BOATING SCHOOL', 'STUDENT DRIVERS AHEAD', 63.5, 22.5, 51, 5, 1.2, '+z'],
    ['GOO LAGOON', 'NO SWIMMING AFTER CHUM', 38.5, 16.5, 68, 2.6, 1.0, '-z'],
  ],
  // Ashfall: painted on the smelter hall fascia over the boulevard, lit on the Pour's
  // crucible rim beside the north runner (and their twins).
  ashfall: [
    ['SMELTER 4', 'ASHFALL COLONY', 90.5, 20.5, 36, 10, 2.2, '-z'],
    ['SMELTER 4', 'ASHFALL COLONY', 133.5, 20.5, 140, 10, 2.2, '+z'],
    ['THE POUR', 'MOLTEN SLAG · KEEP CLEAR', 109.5, 15.6, 80, 2.8, 1.1, '-z', 'warm'],
    ['THE POUR', 'MOLTEN SLAG · KEEP CLEAR', 114.5, 15.6, 96, 2.8, 1.1, '+z', 'warm'],
  ],
  // Ironfjord: flush hangar, sector, depot and gallery fascia signs verified on solid
  // non-glass walls (+z/-z) with unobstructed air in front.
  fjord: [
    ['KOLDVIK AIRBASE', 'ALPHA COMMAND · HANGAR 01', 96.5, 47.5, 383, 12, 2.2, '+z', 'cyan'],
    ['SKARVHEIM AIRBASE', 'BRAVO COMMAND · HANGAR 02', 927.5, 47.5, 641, 12, 2.2, '-z', 'amber'],
    ['NORDHAVN DOCK', 'SECTOR A · DRYDOCK 01', 298.5, 35, 274, 10, 1.8, '-z', 'cyan'],
    ['SOLBERG', 'ALPINE VILLAGE · SECTOR B', 321, 41, 785, 8.6, 1.6, '-z'],
    ['VALKYRIE VIADUCT', 'SECTOR C · NORTH SPAN', 464.5, 43, 230, 9.6, 1.8, '-z', 'amber'],
    ['BASTION CITADEL', 'SECTOR D · FJORD COMMAND', 512, 43, 521, 12, 2.0, '-z', 'cyan'],
    ['GLACIER HYDRO', 'SECTOR E · TURBINE DAM', 512, 43, 777, 11, 1.9, '-z', 'cyan'],
    ['FROSTPEAK OBS', 'SECTOR F · RADAR SUMMIT', 768, 57, 256, 11, 1.8, '-z', 'cyan'],
    ['BOREALIS FOUNDRY', 'SECTOR G · SMELTER WORKS', 708, 41, 742, 12, 2.0, '-z', 'amber'],
    ['WARDEN DEPOT', 'WEST SUPPLY & FUEL', 210, 39, 486, 8, 1.5, '+z', 'amber'],
    ['KRAG DEPOT', 'EAST SUPPLY & FUEL', 806, 40, 537, 8, 1.5, '-z', 'amber'],
    ['AVALANCHE GALLERY', 'EAST BRIDGEHEAD', 660, 41.5, 504, 10, 1.8, '-z'],
  ],
  // Authored by each sector file (shared/world/longwatch/sectors/*.js, `signs`).
  longwatch: LONGWATCH_SIGNS,
};
const COLORS = {
  harbor: ['#173239', '#b9f4ff'], canyon: ['#265452', '#f8deb1'],
  foundry: ['#273b39', '#f0c97b'], depot: ['#253744', '#ffce75'],
  citadel: ['#753c36', '#f7dfaf'], solstice: ['#25555a', '#f5e5b6'],
  caldera: ['#433b40', '#ffd1a0'], nuketown: ['#427268', '#fff0cd'],
  dust2: ['#d9bd86', '#823e2b'],
  killhouse: ['#263848', '#ffcf77'],
  minecraft_b5: ['#6b4a2a', '#f3e6c8'],
  waterworld: ['#1f4e7a', '#e9f4fb'],
  causeway: ['#1e3a4a', '#d9f2ff'],
  bikini_bottom: ['#fff1c9', '#1d5f86'],
  ashfall: ['#3a2a26', '#ffcf94'],
  fjord: ['#192d3b', '#d8f0ff'],
  longwatch: ['#2b2824', '#f0d3a2'],
};
// Lit sign frames; Harbor's match its quadrant colours.
const GLOWS = { cyan: '#b9f4ff', amber: '#ffda94', red: '#ffa892', blue: '#9ec8ff' };
const supportsPaint = type => type !== AIR && type !== GLASS;

export function buildMapSigns(mapId, getBlock) {
  const group = new THREE.Group();
  group.name = 'map-signs';
  const signs = [];
  const [paper, ink] = COLORS[mapId] || COLORS.foundry;
  for (const [title, subtitle, x, y, z, width, height, face, luminous, mounts = []] of SIGNS[mapId] || []) {
    const outward = face === '+z' ? 1 : -1;
    const supports = new Map();
    for (let dx = -width / 2 + 0.01; dx <= width / 2; dx += 0.25) {
      for (let dy = -height / 2 + 0.01; dy <= height / 2; dy += 0.25) {
        const cell = [Math.floor(x + dx), Math.floor(y + dy), Math.floor(z - outward * 0.01)];
        supports.set(cell.join(','), cell);
      }
    }
    const backing = [...supports.values()];
    const exposed = backing.map(([bx, by, bz]) => [bx, by, bz + outward]);
    // Never stretch an opaque label across a doorway, window, or destroyed wall.
    const intact = () => mounts.every(cell => supportsPaint(getBlock(...cell)))
      && backing.every(cell => supportsPaint(getBlock(...cell)))
      && exposed.every(cell => getBlock(...cell) === AIR);
    if (!intact()) continue;
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const glow = GLOWS[luminous] || GLOWS.amber;
    ctx.fillStyle = luminous ? '#16272b' : paper;
    ctx.fillRect(0, 0, 1024, 256);
    if (luminous) {
      ctx.fillStyle = glow;
      ctx.fillRect(14, 14, 996, 228);
      ctx.fillStyle = '#173139';
      ctx.fillRect(25, 25, 974, 206);
    }
    ctx.fillStyle = luminous ? glow : ink;
    ctx.fillRect(20, 20, 8, 216);
    ctx.fillRect(44, 218, 940, 3);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 100px sans-serif';
    ctx.fillText(title, 518, 100, 906);
    ctx.font = 'bold 31px monospace';
    ctx.fillText(subtitle, 518, 183, 890);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = luminous
      ? new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
      : new THREE.MeshLambertMaterial({ map: texture, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const geometry = new THREE.PlaneGeometry(width, height);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = title;
    mesh.position.set(x, y, z + outward * 0.018);
    mesh.rotation.y = outward < 0 ? Math.PI : 0;
    group.add(mesh);
    signs.push({ mesh, intact, texture });
  }
  return {
    group,
    refresh() {
      for (const { mesh, intact } of signs) mesh.visible = intact();
    },
    dispose() {
      for (const { mesh, texture } of signs) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        texture.dispose();
      }
      signs.length = 0;
      group.removeFromParent();
      group.clear();
    },
  };
}
