// First-person Mobile AA SPAAG turret cupola & fire-control deck (aa):
// mounted directly in `model.turret` frame (`frame: 'turret'`) so it turns with
// the Gepard-style twin 35mm turret. Replaces the harsh flat recognition roof
// under the driver's chin with a matte bolted armored roof cowl, periscope
// coaming, low angled cheek plates, slanted 3-screen SPAAG fire-control console
// (live 360° search radar scope, twin-barrel thermal & radar track status,
// azimuth/elevation/smoke/hull readout), translucent green collimator hood, and
// a commander RWS reflex ring sight.
// Coordinates are turret-local (relative to AA_TURRET_PIVOT [0, 1.5, -0.19]):
// driver eye sits at turret-local [0, 1.75, 0.89]; roof deck at y = 1.50;
// everything stays below y = 1.66 and z = -0.58..0.44 so +77° sky elevation
// and commander eye clearance are 100% unobstructed.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { AA_RADAR } from '../../../shared/vehicle-handling/aa.js';
import { teamScheme } from './voxel-model/material.js';
import {
  COCKPIT_COLORS as C,
  createCockpitGlassMaterial,
  createCockpitSolidMaterial,
  createLiveCanvas,
  createPartBuilder,
  disposeCockpit,
  drawCautionMfd,
  drawRadarMfd,
  drawWeaponMfd,
  fadedInterior,
  makeScreenMesh,
  shadeHex,
} from './cockpit-common.js';

const ATLAS_W = 512, ATLAS_H = 256;
const RECT = Object.freeze({
  radar: [0, 0, 256, 256],
  flak: [256, 0, 256, 148],
  caution: [256, 148, 256, 108],
});

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawAaAtlas(g, state, now) {
  const row = state.row;
  const turretYaw = finite(row?.turretYaw, finite(row?.yaw, 0));
  const turretPitch = finite(row?.turretPitch, 0);
  const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
  const heat = clamp(finite(mounts[0]?.[3], 0) / 100, 0, 1);
  const overheated = heat >= 0.99;
  const maxHp = vehicleDef('aa')?.hp ?? 600;
  const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
  const smokeReady = finite(row?.cmr, 100) >= 100;
  const locked = (row?.lk | 0) > 0;
  const elDeg = Math.round((turretPitch * 180) / Math.PI);
  const azDeg = Math.round((((-turretYaw * 180) / Math.PI) % 360 + 360) % 360) % 360;
  const sweep = (now / AA_RADAR.sweepSeconds) * Math.PI * 2;

  drawRadarMfd(g, ...RECT.radar, {
    headingRad: turretYaw,
    sweepRad: sweep,
    title: 'AA RDR',
    rangeLabel: `${AA_RADAR.range}M`,
    accent: '#7ef29a',
    blips: [],
  });

  drawWeaponMfd(g, ...RECT.flak, {
    title: '35MM TWIN FLAK',
    mode: overheated ? 'OVERHEAT' : heat > 0.72 ? 'HOT' : 'PROX ARM',
    accent: overheated ? '#ff4b4b' : '#7ef29a',
    barFrac: heat,
    barColor: overheated ? '#ff4b4b' : heat > 0.72 ? '#ff9f43' : '#7ef29a',
    lines: [
      ['AZ / ELEV', `${String(azDeg).padStart(3, '0')}° · ${elDeg >= 0 ? '+' : ''}${elDeg}°`, '#d8ffe6'],
      ['BARREL TEMP', `${Math.round(heat * 100)}%`, overheated ? '#ff4b4b' : '#ffcf5c'],
    ],
  });

  const blink = Math.floor(now * 5) % 2 === 0;
  drawCautionMfd(g, ...RECT.caution, [
    ['RDR', '#7ef29a', true],
    ['SMK', smokeReady ? '#7ef29a' : '#ffcf5c', true],
    ['HULL', hpFrac > 0.5 ? '#7ef29a' : hpFrac > 0.25 ? '#ffcf5c' : '#ff4b4b', true],
    ['LOCK', locked ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', locked],
  ], { cols: 4, title: 'SPAAG SYS' });
}

function buildCommanderSight(material) {
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  const p = createPartBuilder();
  p.box([-0.022, 0.095, -0.06], [0.022, 0.12, 0.04], C.gunmetal);
  p.ring([0, 0.165, -0.01], 0.04, 0.0045, C.black, { segments: 24 });
  p.tube([-0.038, 0.165, -0.01], [-0.014, 0.165, -0.01], 0.0022, C.steel, 6);
  p.tube([0.014, 0.165, -0.01], [0.038, 0.165, -0.01], 0.0022, C.steel, 6);
  holder.add(p.mesh(material, 'aa-cmdr-sight'));
  return holder;
}

export function makeAaCockpit({ team = 'neutral', model = null } = {}) {
  const scheme = teamScheme(team);
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawAaAtlas, { hz: 10, name: 'aa-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.74, metalness: 0.25, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x7ef29a, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    glass: createCockpitGlassMaterial({ color: 0x7ef29a, opacity: 0.13, name: 'cockpit-hud-glass' }),
    warn: new THREE.MeshBasicMaterial({ color: 0x261412, toneMapped: false, name: 'cockpit-warn' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-aa';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const paint = fadedInterior(scheme.body[0][0]);
  const dark = shadeHex(paint, 0.58);
  const worn = shadeHex(paint, 1.26);
  const p = createPartBuilder();

  // Matte bolted armored turret roof deck covering the bright blue recognition roof in 1P
  // (turret-local y = 1.505, x = -0.82..0.82, z = -0.63..0.46; clear of EO sensor at z=-0.77 and eyes at z>=0.89).
  p.box([-0.82, 1.502, -0.63], [0.82, 1.520, 0.46], paint);
  for (const z of [-0.58, -0.22, 0.14, 0.42]) p.tube([-0.80, 1.524, z], [0.80, 1.524, z], 0.007, dark, 6);
  for (let x = -0.74; x <= 0.75; x += 0.185) {
    for (const z of [-0.54, -0.18, 0.38]) p.ball([x, 1.526, z], 0.0075, C.steel);
  }
  // Low armored cheek coaming rails framing the left and right edges of the cupola roof.
  for (const side of [-1, 1]) {
    p.box([side * 0.76 - 0.04, 1.520, -0.58], [side * 0.76 + 0.04, 1.61, 0.38], dark);
    p.tube([side * 0.76, 1.615, -0.58], [side * 0.76, 1.615, 0.38], 0.012, worn, 8);
    // Twin gun-cradle shoulder sight-hood guards ahead of the cheeks.
    p.slab([side * 0.54, 1.545, -0.44], [0.22, 0.045, 0.24], C.gunmetal, 0.12);
  }
  // Armored vision-block brow bar along the forward lip of the turret roof.
  p.box([-0.74, 1.520, -0.61], [0.74, 1.558, -0.52], C.darkSteel);
  p.tube([-0.74, 1.560, -0.54], [0.74, 1.560, -0.54], 0.009, C.rubber, 6);

  // Slanted low-profile SPAAG fire-control console directly ahead of the driver & commander cupolas
  // (backing recessed behind lift = 0 so all 3 live MFDs face cleanly toward turret-local eye [0, 1.75, 0.89]).
  const conTilt = 0.28;
  const sinC = Math.sin(conTilt), cosC = Math.cos(conTilt);
  const conOrigin = [0, 1.592, 0.05];
  const onCon = (dx, dy, lift = 0) => [
    conOrigin[0] + dx,
    conOrigin[1] + dy * cosC + lift * sinC,
    conOrigin[2] - dy * sinC + lift * cosC,
  ];
  p.slab(onCon(0, -0.015, -0.055), [0.92, 0.175, 0.11], C.panel, conTilt);
  // Thin top anti-glare visor cleanly above the MFD bezels (never overhangs the screens).
  p.slab([0, 1.682, -0.025], [0.94, 0.022, 0.12], 0x242a30, 0.06);
  p.tube([-0.46, 1.690, 0.032], [0.46, 1.690, 0.032], 0.008, C.rubber, 8);
  // Three proud MFD bezels (left 360° radar, right top 35mm flak telemetry, right bottom SPAAG SYS strip).
  p.mfdFrame(onCon(-0.24, 0.002, 0.003), [0.25, 0.135], { border: 0.011, depth: 0.014, tiltX: conTilt, yawY: 0.08, hex: C.coaming, keyCount: 4 });
  p.mfdFrame(onCon(0.16, 0.026, 0.003), [0.33, 0.082], { border: 0.010, depth: 0.014, tiltX: conTilt, yawY: -0.06, hex: C.coaming, keyCount: 3 });
  p.mfdFrame(onCon(0.16, -0.044, 0.003), [0.33, 0.042], { border: 0.007, depth: 0.012, tiltX: conTilt, yawY: -0.06, hex: C.darkSteel, keyCount: 0 });
  // Compact green optical collimator frame perched centrally on console brow (stays below horizon y=1.75).
  for (const x of [-0.085, 0.085]) p.tube([x, 1.688, -0.03], [x, 1.742, -0.055], 0.006, C.gunmetal, 6);
  p.tube([-0.085, 1.742, -0.055], [0.085, 1.742, -0.055], 0.0045, C.gunmetal, 6);
  // Warning lamp housing.
  p.slab([0, 1.692, 0.022], [0.11, 0.016, 0.014], C.black, 0.22);

  group.add(p.mesh(materials.solid, 'cockpit-overlay-aa-frame'));

  // Live SPAAG fire-control screens mounted cleanly proud of the console slab inside each bezel.
  const displays = new THREE.Group();
  displays.name = 'cockpit-overlay-aa-displays';
  displays.add(
    makeScreenMesh(onCon(-0.24, 0.002, 0.012), [0.246, 0.131], materials.screen, RECT.radar, [ATLAS_W, ATLAS_H], { tiltX: conTilt, yawY: 0.08, name: 'aa-mfd-radar' }),
    makeScreenMesh(onCon(0.16, 0.026, 0.012), [0.326, 0.078], materials.screen, RECT.flak, [ATLAS_W, ATLAS_H], { tiltX: conTilt, yawY: -0.06, name: 'aa-mfd-flak' }),
    makeScreenMesh(onCon(0.16, -0.044, 0.011), [0.326, 0.038], materials.screen, RECT.caution, [ATLAS_W, ATLAS_H], { tiltX: conTilt, yawY: -0.06, name: 'aa-mfd-sys' }),
  );
  group.add(displays);

  // Translucent collimator combiner glass.
  const opticGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.165, 0.054), materials.glass);
  opticGlass.name = 'cockpit-overlay-aa-glass';
  opticGlass.position.set(0, 1.715, -0.043);
  opticGlass.rotation.x = -0.32;
  opticGlass.renderOrder = 3;
  group.add(opticGlass);

  const warnLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.010), materials.warn);
  warnLamp.name = 'aa-warn-lamp';
  warnLamp.position.set(0, 1.692, 0.031);
  warnLamp.rotation.x = -0.22;
  group.add(warnLamp);

  // Commander RWS reflex ring sight (follows rwsYaw * rwsPitch inside turret frame).
  const rwsRig = model?.mounts?.['commander:rws'];
  let cmdrSight = null;
  if (rwsRig?.yawNode && rwsRig?.pitchNode) {
    cmdrSight = buildCommanderSight(materials.solid);
    cmdrSight.name = 'aa-cmdr-rws-sight';
    group.add(cmdrSight);
  }

  const state = { row: null };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
    const heat = clamp(finite(mounts[0]?.[3], 0) / 100, 0, 1);
    const locked = (row?.lk | 0) > 0;
    const blink = Math.floor(now * 6) % 2 === 0;
    materials.warn.color.setHex((locked || heat >= 0.99) ? (blink ? 0xff3b2c : 0x6b1410) : heat > 0.72 ? 0xffaa2a : 0x221816);

    if (cmdrSight && rwsRig) {
      rwsRig.yawNode.updateMatrix();
      rwsRig.pitchNode.updateMatrix();
      cmdrSight.matrix.multiplyMatrices(rwsRig.yawNode.matrix, rwsRig.pitchNode.matrix);
      cmdrSight.matrixWorldNeedsUpdate = true;
    }

    mfd.update(state, now, !row);
  };
  update(null, { time: 0 });

  return {
    frame: 'turret',
    group,
    update,
    dispose() {
      disposeCockpit(group, materials, [mfd]);
    },
  };
}
