// First-person fighter jet cockpit (plane): seamless curved bubble-canopy bow
// arch with dual canopy mirrors and sill latches, sculpted multi-tier anti-glare
// coaming with Master Caution / Lock / Stall lamps, collimated green HUD
// combiner glass with AoA indexer, live dual MFDs (radar + artificial horizon)
// and center Up-Front Controller (weapon mode / stores / throttle), side switch
// consoles, and animated HOTAS stick + throttle lever.
// Built in hull metres around pilot eye [0, 2.14, -1.27]; zero opaque geometry
// within 0.25 m of eye.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { seatWeaponList } from '../../../shared/conquest-contract.js';
import {
  COCKPIT_COLORS as C,
  createCockpitGlassMaterial,
  createCockpitSolidMaterial,
  createLiveCanvas,
  createPartBuilder,
  disposeCockpit,
  drawAttitudeMfd,
  drawCautionMfd,
  drawRadarMfd,
  drawWeaponMfd,
  makeScreenMesh,
} from './cockpit-common.js';

const ATLAS_W = 512, ATLAS_H = 512;
const RECT = Object.freeze({
  radar: [0, 0, 256, 256],
  attitude: [256, 0, 256, 256],
  ufc: [0, 256, 256, 256],
  caution: [256, 256, 256, 256],
});
const WHITE = new THREE.Color(1, 1, 1);

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawPlaneAtlas(g, state, now) {
  const row = state.row;
  const yaw = finite(row?.yaw, 0);
  const pitch = finite(row?.pitch, 0);
  const roll = finite(row?.roll, 0);
  const speed = Number.isFinite(row?.airspeed) ? row.airspeed : Math.hypot(finite(row?.vx), finite(row?.vy), finite(row?.vz));
  const speedKmh = speed * 3.6;
  const altM = finite(row?.y, 0);
  const climbMs = finite(row?.vy, 0);
  const throttle = clamp(finite(row?.throttle, row?.enginePower ?? 0.5), 0, 1);
  const maxHp = vehicleDef('plane')?.hp ?? 450;
  const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
  const selIdx = row?.sel?.driver ?? 0;
  const weapons = seatWeaponList('plane', 'driver');
  const sel = weapons[clamp(selIdx | 0, 0, Math.max(0, weapons.length - 1))] ?? { weapon: 'planeCannon' };
  const modeLabel = sel.weapon === 'aaMissile' ? 'AA MSL' : sel.weapon === 'jetBomb' ? 'BOMB CCIP' : '20MM GUN';
  const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
  const gunHeat = clamp(finite(mounts[0]?.[3], 0) / 100, 0, 1);
  const mslAmmo = Number.isFinite(mounts[1]?.[2]) ? mounts[1][2] : 2;
  const bombAmmo = Number.isFinite(mounts[2]?.[2]) ? mounts[2][2] : 2;
  const locked = (row?.lk | 0) > 0;
  const stalled = row?.grounded === false && row?.stalled === true;
  const flaresReady = finite(row?.cmr, 100) >= 100;

  drawRadarMfd(g, ...RECT.radar, {
    headingRad: yaw,
    sweepRad: now * 2.1,
    title: 'AIR RDR',
    rangeLabel: '600M',
    accent: '#63f59a',
    blips: locked ? [[0.25, -0.45, '#ff5252'], [-0.38, -0.22, '#ff9f43']] : [[0.32, -0.4, '#5ef295']],
  });

  drawAttitudeMfd(g, ...RECT.attitude, {
    pitch,
    roll,
    speedKmh,
    altM,
    climbMs,
    title: 'ATT',
    accent: '#63f59a',
  });

  const barFrac = sel.weapon === 'planeCannon' ? 1 - gunHeat : sel.weapon === 'aaMissile' ? mslAmmo / 2 : bombAmmo / 2;
  const barColor = sel.weapon === 'planeCannon' && gunHeat > 0.75 ? '#ff5a44' : '#63f59a';
  drawWeaponMfd(g, ...RECT.ufc, {
    title: 'UFC · SMS',
    mode: modeLabel,
    accent: '#63f59a',
    barFrac,
    barColor,
    lines: [
      ['20MM HEAT', `${Math.round(gunHeat * 100)}%`, gunHeat > 0.75 ? '#ff5a44' : '#d8ffe6'],
      ['AA MSL', `${mslAmmo} / 2`, mslAmmo > 0 ? '#63f59a' : '#ffcf5c'],
      ['BOMBS', `${bombAmmo} / 2`, bombAmmo > 0 ? '#63f59a' : '#ffcf5c'],
      ['THROTTLE', `${Math.round(throttle * 100)}%`, throttle > 0.9 ? '#ffcf5c' : '#d8ffe6'],
    ],
  });

  const blink = Math.floor(now * 5) % 2 === 0;
  drawCautionMfd(g, ...RECT.caution, [
    ['ENG', '#63f59a', true],
    ['ARM', '#63f59a', true],
    ['FLR', flaresReady ? '#63f59a' : '#ffcf5c', true],
    ['HULL', hpFrac > 0.5 ? '#63f59a' : hpFrac > 0.25 ? '#ffcf5c' : '#ff4b4b', true],
    ['LOCK', locked ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', locked],
    ['STL', stalled ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', stalled],
  ], { cols: 3, title: 'CAUTION' });
}

export function makePlaneCockpit() {
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawPlaneAtlas, { hz: 12, name: 'plane-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.68, metalness: 0.28, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x59f08a, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    glass: createCockpitGlassMaterial({ color: 0x7effb0, opacity: 0.14, name: 'cockpit-hud-glass' }),
    mirror: new THREE.MeshBasicMaterial({ color: 0x8ea8ba, toneMapped: false, name: 'cockpit-mirror' }),
    warn: new THREE.MeshBasicMaterial({ color: 0x261210, toneMapped: false, name: 'cockpit-warn' }),
    aoa: new THREE.MeshBasicMaterial({ color: 0x5ef295, toneMapped: false, name: 'cockpit-aoa' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-plane';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const cabShade = y => clamp(0.68 + (y - 1.45) * 0.72, 0.68, 1.06);
  const p = createPartBuilder(cabShade);

  // Seamless curved bubble-canopy bow arch nested cleanly inside exterior bow (z=-2.02, rx=0.455, ry=0.73).
  p.archTube(-1.97, [0, 1.79], [0.435, 0.7], 0.022, C.darkSteel, { segments: 28, radial: 10, zBow: 0.03 });
  p.archTube(-1.95, [0, 1.79], [0.414, 0.678], 0.008, C.rubber, { segments: 24, radial: 6, zBow: 0.03 });
  // Canopy side rails, locking latches & aft canopy hoop.
  for (const side of [-1, 1]) {
    p.tube([side * 0.435, 1.79, -1.97], [side * 0.435, 1.79, -0.52], 0.022, C.darkSteel, 10);
    p.tube([side * 0.415, 1.79, -1.95], [side * 0.415, 1.79, -0.54], 0.008, C.rubber, 6);
    for (const z of [-1.72, -1.32, -0.92]) {
      p.box([side * 0.41 - 0.015, 1.765, z - 0.035], [side * 0.41 + 0.015, 1.815, z + 0.035], C.gunmetal);
      p.ball([side * 0.398, 1.79, z], 0.006, C.steel);
    }
    // Dual canopy mirrors on upper bow arch.
    const mx = side * 0.23, my = 2.38, mz = -1.91;
    p.tube([side * 0.25, 2.42, -1.95], [mx, my, mz], 0.007, C.gunmetal, 6);
    p.slab([mx, my, mz - 0.006], [0.095, 0.044, 0.014], C.coaming, -0.18, -side * 0.22);
  }
  p.archTube(-0.52, [0, 1.79], [0.44, 0.74], 0.028, C.darkSteel, { segments: 20, radial: 8 });

  // Sculpted multi-tier glare shield & instrument bulkhead.
  p.box([-0.41, 1.48, -2.06], [0.41, 1.86, -1.95], C.panel);
  p.slab([0, 1.875, -1.96], [0.84, 0.042, 0.25], 0x252b32, 0.06);
  p.slab([0, 1.902, -1.94], [0.42, 0.026, 0.22], 0x2b323a, 0.08);
  for (const side of [-1, 1]) {
    p.slab([side * 0.31, 1.882, -1.94], [0.22, 0.026, 0.2], C.darkSteel, 0.06, -side * 0.12);
    // Glare-shield warning pods.
    p.slab([side * 0.26, 1.91, -1.87], [0.085, 0.026, 0.024], C.black, 0.18);
  }
  // HUD combiner optical housing, twin struts and top edge frame (sized so boresight + gun funnel sit dead-center!).
  p.box([-0.108, 1.905, -1.98], [0.108, 1.938, -1.86], C.darkSteel);
  p.tube([0, 1.925, -1.92], [0, 1.942, -1.92], 0.048, C.black, 18);
  p.ring([0, 1.942, -1.92], 0.048, 0.006, C.gunmetal, { normal: [0, 1, 0], segments: 20 });
  for (const side of [-1, 1]) {
    p.tube([side * 0.106, 1.932, -1.885], [side * 0.106, 2.175, -1.95], 0.008, C.gunmetal, 8);
    p.ball([side * 0.106, 2.175, -1.95], 0.0095, C.darkSteel);
  }
  p.tube([-0.106, 2.175, -1.95], [0.106, 2.175, -1.95], 0.005, C.gunmetal, 8);
  // AoA indexer box mounted beside left HUD post.
  p.box([-0.138, 2.01, -1.925], [-0.118, 2.105, -1.905], C.black);

  // Recessed MFD bezels (left radar, center UFC, right ADI, lower caution).
  p.mfdFrame([-0.24, 1.71, -1.95], [0.21, 0.21], { border: 0.013, depth: 0.016, tiltX: 0.12, keyCount: 4 });
  p.mfdFrame([0.24, 1.71, -1.95], [0.21, 0.21], { border: 0.013, depth: 0.016, tiltX: 0.12, keyCount: 4 });
  p.mfdFrame([0, 1.75, -1.94], [0.16, 0.152], { border: 0.010, depth: 0.016, tiltX: 0.12, keyCount: 3 });
  p.mfdFrame([0, 1.59, -1.93], [0.15, 0.085], { border: 0.009, depth: 0.014, tiltX: 0.18, keyCount: 0 });

  // Side consoles with switches, throttle quadrant rails & arm bolsters.
  for (const side of [-1, 1]) {
    const x0 = side < 0 ? -0.43 : 0.29, x1 = side < 0 ? -0.29 : 0.43;
    p.box([x0, 1.24, -1.92], [x1, 1.51, -0.82], C.console);
    p.box([x0, 1.51, -1.92], [x1, 1.525, -0.82], C.darkSteel);
    p.toggles([side * 0.36, 1.528, -1.24], 4, 0.042, { tiltX: Math.PI / 2 - 0.1, yawY: side * Math.PI / 2 });
    p.toggles([side * 0.36, 1.528, -1.72], 3, 0.04, { tiltX: Math.PI / 2 - 0.1, yawY: side * Math.PI / 2 });
  }
  // Throttle track slot on left console.
  p.box([-0.37, 1.522, -1.76], [-0.31, 1.536, -1.36], C.black);

  group.add(p.mesh(materials.solid, 'cockpit-overlay-plane-frame'));

  // Live MFD screen planes (offset cleanly along normal so top bezels never clip titles).
  const displays = new THREE.Group();
  displays.name = 'cockpit-overlay-plane-displays';
  displays.add(
    makeScreenMesh([-0.24, 1.71, -1.932], [0.204, 0.204], materials.screen, RECT.radar, [ATLAS_W, ATLAS_H], { tiltX: 0.12, name: 'plane-mfd-left' }),
    makeScreenMesh([0.24, 1.71, -1.932], [0.204, 0.204], materials.screen, RECT.attitude, [ATLAS_W, ATLAS_H], { tiltX: 0.12, name: 'plane-mfd-right' }),
    makeScreenMesh([0, 1.75, -1.922], [0.154, 0.144], materials.screen, RECT.ufc, [ATLAS_W, ATLAS_H], { tiltX: 0.12, name: 'plane-mfd-ufc' }),
    makeScreenMesh([0, 1.59, -1.914], [0.146, 0.080], materials.screen, RECT.caution, [ATLAS_W, ATLAS_H], { tiltX: 0.18, name: 'plane-mfd-caution' }),
  );
  group.add(displays);

  // Collimated HUD combiner glass + canopy mirrors.
  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.204, 0.215), materials.glass);
  hudGlass.name = 'cockpit-overlay-plane-glass';
  hudGlass.position.set(0, 2.062, -1.922);
  hudGlass.rotation.x = -0.26;
  hudGlass.renderOrder = 3;
  group.add(hudGlass);

  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.084, 0.034), materials.mirror);
    mirror.name = `plane-mirror-${side < 0 ? 'left' : 'right'}`;
    mirror.position.set(side * 0.23, 2.38, -1.902);
    mirror.rotation.set(0.18, -side * 0.22, 0, 'YXZ');
    mirror.onBeforeRender = (_r, scene) => {
      const haze = scene.fog?.color ?? (scene.background?.isColor ? scene.background : null);
      if (haze) materials.mirror.color.copy(haze).lerp(WHITE, 0.15).multiplyScalar(0.55);
    };
    group.add(mirror);
  }

  // Master Caution / Lock indicator LEDs & AoA indexer lamp.
  for (const side of [-1, 1]) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.068, 0.015), materials.warn);
    lamp.name = `plane-warn-${side < 0 ? 'left' : 'right'}`;
    lamp.position.set(side * 0.26, 1.91, -1.856);
    lamp.rotation.x = -0.18;
    group.add(lamp);
  }
  const aoaLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 0.064), materials.aoa);
  aoaLamp.name = 'plane-aoa-lamp';
  aoaLamp.position.set(-0.128, 2.058, -1.904);
  group.add(aoaLamp);

  // Animated HOTAS stick (right console, aligned to plane-right-hand [0.27, 1.55, -1.62]).
  const stick = new THREE.Group();
  stick.name = 'plane-hotas-stick';
  stick.position.set(0.27, 1.38, -1.62);
  const sp = createPartBuilder();
  sp.tube([0, 0, 0], [0, 0.16, 0], 0.016, C.black, 10);
  sp.tube([0, 0.14, 0.008], [0, 0.21, -0.008], 0.022, C.rubber, 10);
  sp.box([-0.024, 0.19, -0.022], [0.024, 0.225, 0.015], C.gunmetal);
  sp.ball([0.008, 0.226, 0.004], 0.007, C.red);
  sp.ball([-0.01, 0.224, -0.004], 0.007, C.steel);
  stick.add(sp.mesh(materials.solid, 'plane-hotas-stick-mesh'));
  group.add(stick);

  // Animated HOTAS throttle (left console, aligned to plane-left-hand [-0.27, 1.55, -1.62]).
  const throttle = new THREE.Group();
  throttle.name = 'plane-hotas-throttle';
  throttle.position.set(-0.33, 1.52, -1.56);
  const tp = createPartBuilder();
  tp.tube([0, 0, 0], [0.02, 0.05, -0.04], 0.014, C.gunmetal, 8);
  tp.tube([-0.03, 0.055, -0.045], [0.085, 0.055, -0.045], 0.022, C.rubber, 10);
  tp.ball([0.06, 0.072, -0.045], 0.006, C.amber);
  throttle.add(tp.mesh(materials.solid, 'plane-hotas-throttle-mesh'));
  group.add(throttle);

  const state = { row: null };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const pitch = clamp(finite(row?.pitch, 0), -0.6, 0.6);
    const roll = clamp(finite(row?.roll, 0), -0.8, 0.8);
    stick.rotation.set(pitch * 0.25, 0, -roll * 0.28);
    const thr = clamp(finite(row?.throttle, row?.enginePower ?? 0.5), 0, 1);
    throttle.position.z = -1.42 - thr * 0.24;

    const maxHp = vehicleDef('plane')?.hp ?? 450;
    const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
    const locked = (row?.lk | 0) > 0;
    const stalled = row?.grounded === false && row?.stalled === true;
    const blink = Math.floor(now * 6) % 2 === 0;
    materials.warn.color.setHex((locked || stalled) ? (blink ? 0xff3b2c : 0x6b1410) : hpFrac < 0.35 ? 0xffaa2a : 0x221816);
    materials.aoa.color.setHex(stalled ? 0xff4030 : thr > 0.9 ? 0xffcf5c : 0x5ef295);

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
