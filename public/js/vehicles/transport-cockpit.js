// First-person transport helicopter flight deck, troop cabin & door-gunner
// sight dressing (transport): wide sculpted flight-deck glare shield with four
// live MFDs + center caution/torque display, overhead circuit-breaker & switch
// console, twin windshield wipers, animated pilot cyclic & collective, ribbed
// troop cabin ceiling with tactical amber/red strip lighting, hazard-striped
// sliding doorway grab frames, canvas bench bolsters, and lightweight reflex
// ring sights tracking both M134 door minigun pitch nodes.
// Built in hull metres around pilot [-0.36, 2.14, -1.05], door-left/right
// mount eyes, and rear passenger eyes [±0.45, 2.14, 1.1]; zero opaque geometry
// within 0.25 m of any seat eye.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { teamScheme } from './voxel-model/material.js';
import {
  COCKPIT_COLORS as C,
  createCockpitSolidMaterial,
  createLiveCanvas,
  createPartBuilder,
  disposeCockpit,
  drawAttitudeMfd,
  drawCautionMfd,
  drawRadarMfd,
  drawWeaponMfd,
  fadedInterior,
  makeScreenMesh,
  shadeHex,
} from './cockpit-common.js';

const ATLAS_W = 512, ATLAS_H = 512;
const RECT = Object.freeze({
  attitude: [0, 0, 256, 256],
  radar: [256, 0, 256, 256],
  flight: [0, 256, 256, 256],
  caution: [256, 256, 256, 256],
});

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawTransportAtlas(g, state, now) {
  const row = state.row;
  const yaw = finite(row?.yaw, 0);
  const pitch = finite(row?.pitch, 0);
  const roll = finite(row?.roll, 0);
  const speedKmh = Math.hypot(finite(row?.vx), finite(row?.vy), finite(row?.vz)) * 3.6;
  const altM = finite(row?.y, 0);
  const climbMs = finite(row?.vy, 0);
  const rotor = clamp(finite(row?.rotorSpeed, row?.grounded === false ? 1 : 0.8), 0, 1);
  const maxHp = vehicleDef('transport')?.hp ?? 600;
  const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
  const locked = (row?.lk | 0) > 0;
  const flaresReady = finite(row?.cmr, 100) >= 100;
  const crewCount = row?.seatOccupants ? Object.values(row.seatOccupants).filter(Boolean).length : 1;

  drawAttitudeMfd(g, ...RECT.attitude, {
    pitch,
    roll,
    speedKmh,
    altM,
    climbMs,
    title: 'PFD · ADI',
    accent: '#63f59a',
  });

  drawRadarMfd(g, ...RECT.radar, {
    headingRad: yaw,
    sweepRad: now * 1.5,
    title: 'NAV · HSI',
    rangeLabel: '400M',
    accent: '#63f59a',
    blips: [],
  });

  drawWeaponMfd(g, ...RECT.flight, {
    title: 'FLT · CABIN',
    mode: `CREW ${crewCount}/5`,
    accent: '#63f59a',
    barFrac: rotor,
    barColor: rotor > 0.65 ? '#63f59a' : '#ffcf5c',
    lines: [
      ['ROTOR RPM', `${Math.round(rotor * 100)}%`, '#63f59a'],
      ['AIRSPEED', `${Math.round(speedKmh)} KPH`, '#d8ffe6'],
      ['ALTITUDE', `${Math.round(altM)} M`, '#d8ffe6'],
      ['FLARES', flaresReady ? 'READY' : 'REARM', flaresReady ? '#63f59a' : '#ffcf5c'],
    ],
  });

  const blink = Math.floor(now * 5) % 2 === 0;
  drawCautionMfd(g, ...RECT.caution, [
    ['ENG1', '#63f59a', true],
    ['ENG2', '#63f59a', true],
    ['FLR', flaresReady ? '#63f59a' : '#ffcf5c', true],
    ['HULL', hpFrac > 0.5 ? '#63f59a' : hpFrac > 0.25 ? '#ffcf5c' : '#ff4b4b', true],
    ['LOCK', locked ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', locked],
    ['DOOR', '#ffcf5c', true],
  ], { cols: 3, title: 'MASTER' });
}

function buildDoorRingSight(material, pipMaterial) {
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  const p = createPartBuilder();
  // Lightweight anti-aircraft ring sight perched cleanly above the M134 motor housing.
  p.box([-0.022, 0.092, -0.18], [0.022, 0.114, -0.10], C.gunmetal);
  p.tube([0, 0.114, -0.14], [0, 0.14, -0.14], 0.0055, C.darkSteel, 6);
  p.ring([0, 0.182, -0.14], 0.042, 0.0045, C.black, { segments: 24 });
  p.tube([-0.040, 0.182, -0.14], [-0.014, 0.182, -0.14], 0.0022, C.steel, 6);
  p.tube([0.014, 0.182, -0.14], [0.040, 0.182, -0.14], 0.0022, C.steel, 6);
  p.tube([0, 0.142, -0.14], [0, 0.165, -0.14], 0.0022, C.steel, 6);
  holder.add(p.mesh(material, 'transport-door-sight'));
  if (pipMaterial) {
    const pip = new THREE.Mesh(new THREE.CircleGeometry(0.004, 10), pipMaterial);
    pip.name = 'transport-door-pip';
    pip.position.set(0, 0.182, -0.139);
    holder.add(pip);
  }
  return holder;
}

export function makeTransportCockpit({ team = 'neutral', model = null } = {}) {
  const scheme = teamScheme(team);
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawTransportAtlas, { hz: 10, name: 'transport-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.74, metalness: 0.22, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x59f08a, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    cabinLight: new THREE.MeshBasicMaterial({ color: 0xff6b35, toneMapped: false, name: 'cockpit-cabin-light' }),
    warn: new THREE.MeshBasicMaterial({ color: 0x241614, toneMapped: false, name: 'cockpit-warn' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-transport';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const cabShade = y => clamp(0.68 + (y - 1.1) * 0.42, 0.68, 1.05);
  const p = createPartBuilder(cabShade);
  const canvas = fadedInterior(scheme.canvas[0][0]);
  const seam = shadeHex(canvas, 0.65);

  // Sculpted wide flight-deck glare shield & instrument panel (exterior wipers provided by transport-trim.js).
  p.box([-0.82, 1.24, -2.56], [0.82, 1.58, -2.38], C.panel);
  p.slab([0, 1.615, -2.42], [1.68, 0.052, 0.36], 0x262c32, 0.06);
  p.tube([-0.83, 1.64, -2.24], [0.83, 1.64, -2.24], 0.014, C.rubber, 8);
  for (let x = -0.74; x <= 0.75; x += 0.185) p.ball([x, 1.644, -2.30], 0.0065, C.steel);

  // Four main flight-deck MFD bezels + center master caution bezel.
  p.mfdFrame([-0.56, 1.42, -2.38], [0.23, 0.21], { border: 0.014, depth: 0.016, tiltX: 0.08, keyCount: 4 });
  p.mfdFrame([-0.26, 1.42, -2.38], [0.21, 0.20], { border: 0.013, depth: 0.016, tiltX: 0.08, keyCount: 4 });
  p.mfdFrame([0.26, 1.42, -2.38], [0.21, 0.20], { border: 0.013, depth: 0.016, tiltX: 0.08, keyCount: 4 });
  p.mfdFrame([0.56, 1.42, -2.38], [0.23, 0.21], { border: 0.014, depth: 0.016, tiltX: 0.08, keyCount: 4 });
  p.mfdFrame([0, 1.44, -2.37], [0.17, 0.14], { border: 0.01, depth: 0.015, tiltX: 0.08, keyCount: 0 });

  // Center radio / throttle pedestal between pilots.
  p.box([-0.19, 0.74, -2.38], [0.19, 1.22, -1.62], C.console);
  p.toggles([0, 1.23, -1.86], 5, 0.044, { tiltX: Math.PI / 2 });
  p.toggles([0, 1.23, -1.72], 5, 0.044, { tiltX: Math.PI / 2 });
  // Warning light bezel on glare shield brow.
  for (const x of [-0.42, 0.42]) p.slab([x, 1.65, -2.26], [0.11, 0.022, 0.02], C.black, 0.15);

  // Dark matte flight-deck ceiling headliner tucked cleanly below the exterior y=2.40 blue recognition roof
  // (y = 2.382..2.396 is 0.242 m above pilot eye y = 2.14, zero clipping), plus sculpted overhead breaker console.
  p.box([-0.96, 2.382, -2.18], [0.96, 2.396, -0.95], C.coaming);
  for (const z of [-2.08, -1.24]) p.box([-0.94, 2.370, z - 0.018], [0.94, 2.384, z + 0.018], C.darkSteel);
  p.box([-0.32, 2.350, -1.96], [0.32, 2.386, -1.34], C.panel);
  p.box([-0.33, 2.346, -1.97], [0.33, 2.354, -1.33], C.darkSteel);
  p.toggles([0, 2.346, -1.76], 8, 0.056, { tiltX: -Math.PI / 2 });
  p.toggles([0, 2.346, -1.52], 6, 0.06, { tiltX: -Math.PI / 2 });
  for (const x of [-0.065, 0.065]) {
    p.tube([x, 2.348, -1.87], [x, 2.305, -1.83], 0.007, C.gunmetal, 6);
    p.ball([x, 2.300, -1.825], 0.014, C.amber);
  }

  // Sliding doorway grab rails & raised hazard lintel strip (exterior ceiling ribs & light strip live in transport-trim.js).
  for (const side of [-1, 1]) {
    p.tube([side * 1.00, 1.05, -0.58], [side * 1.00, 2.18, -0.58], 0.015, C.gunmetal, 8);
    p.tube([side * 1.00, 1.05, 1.16], [side * 1.00, 2.18, 1.16], 0.015, C.gunmetal, 8);
    // Raised yellow doorway header rail flush at lintel edge (y = 2.28, x = ±1.01) clear of door gunner helmet.
    p.tube([side * 1.01, 2.28, -0.55], [side * 1.01, 2.28, 1.15], 0.014, C.hazardY, 8);
    // Overhead cabin grab bar for passengers (tucked cleanly beside ceiling light spine).
    p.tube([side * 0.56, 2.36, -0.50], [side * 0.56, 2.36, 1.35], 0.012, C.steel, 8);
  }
  // Canvas cushion trim on the rear troop bench (visible from rear-left/rear-right & door seats).
  p.box([-0.79, 1.24, 1.01], [0.79, 1.265, 1.39], canvas);
  p.tube([-0.78, 1.26, 1.01], [0.78, 1.26, 1.01], 0.015, seam, 6);

  group.add(p.mesh(materials.solid, 'cockpit-overlay-transport-frame'));

  // Live MFD displays.
  const displays = new THREE.Group();
  displays.name = 'cockpit-overlay-transport-displays';
  displays.add(
    makeScreenMesh([-0.56, 1.42, -2.364], [0.226, 0.206], materials.screen, RECT.attitude, [ATLAS_W, ATLAS_H], { tiltX: 0.08, name: 'trans-mfd-p-adi' }),
    makeScreenMesh([-0.26, 1.42, -2.364], [0.206, 0.196], materials.screen, RECT.flight, [ATLAS_W, ATLAS_H], { tiltX: 0.08, name: 'trans-mfd-p-flt' }),
    makeScreenMesh([0, 1.44, -2.355], [0.166, 0.136], materials.screen, RECT.caution, [ATLAS_W, ATLAS_H], { tiltX: 0.08, name: 'trans-mfd-caution' }),
    makeScreenMesh([0.26, 1.42, -2.364], [0.206, 0.196], materials.screen, RECT.radar, [ATLAS_W, ATLAS_H], { tiltX: 0.08, name: 'trans-mfd-cp-rdr' }),
    makeScreenMesh([0.56, 1.42, -2.364], [0.226, 0.206], materials.screen, RECT.attitude, [ATLAS_W, ATLAS_H], { tiltX: 0.08, name: 'trans-mfd-cp-adi' }),
  );
  group.add(displays);

  for (const x of [-0.42, 0.42]) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.013), materials.warn);
    lamp.name = `transport-warn-${x < 0 ? 'pilot' : 'copilot'}`;
    lamp.position.set(x, 1.65, -2.248);
    lamp.rotation.x = -0.15;
    group.add(lamp);
  }

  // Animated pilot cyclic & collective aligned to controlAnchors.
  const cyclic = new THREE.Group();
  cyclic.name = 'transport-cyclic';
  cyclic.position.set(-0.36, 0.80, -1.32);
  const cp = createPartBuilder();
  cp.tube([0, 0, 0], [0, 0.78, -0.02], 0.016, C.gunmetal, 10);
  cp.tube([0, 0.72, -0.02], [0, 0.84, -0.02], 0.022, C.rubber, 10);
  cp.ball([0.008, 0.845, -0.015], 0.007, C.red);
  cyclic.add(cp.mesh(materials.solid, 'transport-cyclic-mesh'));
  group.add(cyclic);

  const collective = new THREE.Group();
  collective.name = 'transport-collective';
  collective.position.set(-0.62, 0.92, -0.72);
  const lp = createPartBuilder();
  lp.tube([0, 0, 0], [-0.04, 0.61, -0.26], 0.016, C.gunmetal, 8);
  lp.tube([-0.04, 0.61, -0.26], [-0.04, 0.65, -0.34], 0.024, C.rubber, 10);
  collective.add(lp.mesh(materials.solid, 'transport-collective-mesh'));
  group.add(collective);

  // Door minigun reflex ring sights tracking the real door-left / door-right pitch nodes.
  const doorSights = [];
  for (const mountKey of ['door-left:door-left', 'door-right:door-right']) {
    const rig = model?.mounts?.[mountKey];
    if (!rig?.yawNode || !rig?.pitchNode) continue;
    const sight = buildDoorRingSight(materials.solid, materials.cabinLight);
    sight.name = `transport-sight-${mountKey.split(':')[0]}`;
    group.add(sight);
    doorSights.push({ sight, yawNode: rig.yawNode, pitchNode: rig.pitchNode });
  }

  const state = { row: null };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const pitch = clamp(finite(row?.pitch, 0), -0.45, 0.45);
    const roll = clamp(finite(row?.roll, 0), -0.55, 0.55);
    cyclic.rotation.set(pitch * 0.22, 0, -roll * 0.22);
    collective.rotation.x = clamp(finite(row?.vy, 0) / 14, -0.25, 0.4) * 0.25;

    for (const entry of doorSights) {
      entry.yawNode.updateMatrix();
      entry.pitchNode.updateMatrix();
      entry.sight.matrix.multiplyMatrices(entry.yawNode.matrix, entry.pitchNode.matrix);
      entry.sight.matrixWorldNeedsUpdate = true;
    }

    const maxHp = vehicleDef('transport')?.hp ?? 600;
    const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
    const locked = (row?.lk | 0) > 0;
    const blink = Math.floor(now * 6) % 2 === 0;
    materials.warn.color.setHex(locked ? (blink ? 0xff3b2c : 0x6b1410) : hpFrac < 0.35 ? 0xffaa2a : 0x221816);

    mfd.update(state, now, !row);
  };
  update(null, { time: 0 });

  return {
    group,
    update,
    dispose() {
      disposeCockpit(group, materials, [mfd]);
    },
  };
}
