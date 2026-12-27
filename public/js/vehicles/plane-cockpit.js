// First-person fighter jet cockpit (plane): seamless curved bubble-canopy bow
// arch with dual canopy mirrors and sill latches, sculpted multi-tier anti-glare
// coaming with Master Caution / Lock / Stall lamps, collimated green HUD
// combiner glass with AoA indexer, live dual MFDs (radar + artificial horizon)
// and center Up-Front Controller (weapon mode / stores / throttle), side switch
// consoles, and animated HOTAS stick + throttle lever.
// Built in hull metres around pilot eye [0, 2.14, -1.27]; zero opaque geometry
// within 0.25 m of eye.
import { isFalke } from '../../../shared/invasion/flight.js';
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { seatWeaponList } from '../../../shared/conquest-contract.js';
import { teamPalette } from '../ui/team-colors.js';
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
const wrapAngle = a => Math.atan2(Math.sin(a), Math.cos(a));

function rowAoa(row) {
  if (!row) return 0;
  if (Number.isFinite(row.aoa)) return row.aoa;
  const vx = finite(row.vx), vy = finite(row.vy), vz = finite(row.vz);
  if (Math.hypot(vx, vy, vz) < 1) return 0;
  const yaw = finite(row.yaw), pitch = finite(row.pitch), roll = finite(row.roll);
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), cr = Math.cos(roll), sr = Math.sin(roll);
  const flow = Math.max(0, -sy * cp * vx + sp * vy - cy * cp * vz);
  const upFlow = (-cy * sr + sy * sp * cr) * vx + cp * cr * vy + (sy * sr + cy * sp * cr) * vz;
  return Math.atan2(-upFlow, Math.max(0.001, flow));
}

const BLIPS = teamPalette({ own: '#4cc3ff', air: '#ff5252', ground: '#ff9f43' }, { own: 'own', air: 'enemy', ground: 'enemy' });
function projectRadarContacts(row, contacts) {
  if (!row || !Array.isArray(contacts) || !contacts.length) return [];
  const ox = finite(row.x), oz = finite(row.z), yaw = finite(row.yaw);
  const cy = Math.cos(yaw), sy = Math.sin(yaw), range = 600;
  const blips = [];
  for (const c of contacts) {
    if (!c || (row.id != null && String(c.id) === String(row.id))) continue;
    if (!Number.isFinite(c.x) || !Number.isFinite(c.z)) continue;
    const dx = c.x - ox, dz = c.z - oz;
    const right = dx * cy - dz * sy, ahead = -dx * sy - dz * cy;
    let bx = right / range, by = -ahead / range;
    const mag = Math.hypot(bx, by);
    if (mag > 1.05) continue;
    if (mag > 0.92) { bx = (bx / mag) * 0.92; by = (by / mag) * 0.92; }
    const friendly = c.team && row.team && c.team === row.team;
    const air = c.type === 'plane' || c.type === 'helicopter' || c.type === 'gunship' || c.type === 'transport';
    blips.push([bx, by, friendly ? BLIPS.own : air ? BLIPS.air : BLIPS.ground]);
  }
  return blips;
}

function drawPlaneAtlas(g, state, now) {
  const row = state.row;
  const def = vehicleDef('plane');
  const rules = def?.rules ?? {};
  const yaw = finite(row?.yaw, 0);
  const pitch = finite(row?.pitch, 0);
  const roll = finite(row?.roll, 0);
  const speed = Number.isFinite(row?.airspeed) ? row.airspeed : Math.hypot(finite(row?.vx), finite(row?.vy), finite(row?.vz));
  const speedKmh = speed * 3.6;
  const altM = finite(row?.y, 0);
  const climbMs = finite(row?.vy, 0);
  const throttle = clamp(finite(row?.throttle, row?.enginePower ?? 0.5), 0, 1);
  const ab = Number.isFinite(row?.ab) ? clamp(row.ab, 0, 1) : 0;
  const brk = Number.isFinite(row?.airbrake) ? clamp(row.airbrake, 0, 1) : 0;
  const gLoad = row?.grounded === false ? finite(row?.gLoad, 1) : 1;
  const gpws = row?.grounded === false ? clamp(finite(row?.gpws, 0), 0, 1) : 0;
  const airborne = row?.grounded === false;
  const aoa = airborne ? rowAoa(row) : 0;
  const stallAngle = finite(rules.stallAngle, 0.3);
  const stallSpeed = finite(rules.stallSpeed, 20);
  const stalled = airborne && row?.stalled === true;
  const preStall = airborne && !isFalke(row) && !stalled && (Math.abs(aoa) > stallAngle * 0.72 || speed < stallSpeed * 1.25);
  const engineOn = row?.engineOn !== false;
  const selIdx = row?.sel?.driver ?? 0;
  const weapons = seatWeaponList('plane', 'driver');
  const sel = weapons[clamp(selIdx | 0, 0, Math.max(0, weapons.length - 1))] ?? { weapon: 'planeCannon' };
  const modeLabel = sel.weapon === 'aaMissile' ? 'AA MSL' : sel.weapon === 'jetBomb' ? 'BOMB CCIP' : '20MM GUN';
  const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
  const gunHeat = clamp(finite(mounts[0]?.[3], 0) / 100, 0, 1);
  const mslAmmo = Number.isFinite(mounts[1]?.[2]) ? mounts[1][2] : 2;
  const bombAmmo = Number.isFinite(mounts[2]?.[2]) ? mounts[2][2] : 2;
  const locked = (row?.lk | 0) > 0;

  drawRadarMfd(g, ...RECT.radar, {
    headingRad: yaw,
    sweepRad: now * 2.1,
    title: 'AIR RDR',
    rangeLabel: '600M',
    accent: '#63f59a',
    blips: projectRadarContacts(row, state.contacts),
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
  const thrText = ab > 0.02 ? 'AFTERBURN' : brk > 0.05 ? 'AIRBRAKE' : `${Math.round(throttle * 100)}%`;
  const thrCol = ab > 0.02 ? '#ff9f43' : brk > 0.05 ? '#ffcf5c' : '#d8ffe6';
  drawWeaponMfd(g, ...RECT.ufc, {
    title: 'UFC · SMS',
    mode: modeLabel,
    accent: '#63f59a',
    barFrac,
    barColor,
    lines: [
      ['20MM HEAT', `${Math.round(gunHeat * 100)}%`, gunHeat > 0.75 ? '#ff5a44' : '#d8ffe6'],
      ['STORES', `AA ${mslAmmo} · BMB ${bombAmmo}`, (mslAmmo + bombAmmo) > 0 ? '#63f59a' : '#ffcf5c'],
      ['G-LOAD', `${gLoad.toFixed(1)} G`, gLoad >= 5.5 ? '#ff4b4b' : gLoad >= 4.0 ? '#ffcf5c' : '#d8ffe6'],
      ['ENGINE', thrText, thrCol],
    ],
  });

  const blink = Math.floor(now * 5) % 2 === 0;
  drawCautionMfd(g, ...RECT.caution, [
    ['ENG', engineOn ? '#63f59a' : '#ff4b4b', true],
    ['AB', ab > 0.02 ? '#ff9f43' : '#28343a', ab > 0.02],
    ['BRK', brk > 0.05 ? '#ffcf5c' : '#28343a', brk > 0.05],
    ['PULL', gpws > 0.2 ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', gpws > 0.2],
    ['LOCK', locked ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', locked],
    ['STL', stalled ? (blink ? '#ff4b4b' : '#ff9f43') : preStall ? '#ffcf5c' : '#28343a', stalled || preStall],
  ], { cols: 3, title: 'CAUTION' });
}

export function makePlaneCockpit() {
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawPlaneAtlas, { hz: 24, name: 'plane-cockpit-mfd' });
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
  // Open-top wide-angle HUD combiner optical housing & twin struts aligned around 1P boresight (y ~ 2.135).
  p.box([-0.118, 1.905, -1.98], [0.118, 1.938, -1.86], C.darkSteel);
  p.tube([0, 1.925, -1.92], [0, 1.942, -1.92], 0.048, C.black, 18);
  p.ring([0, 1.942, -1.92], 0.048, 0.006, C.gunmetal, { normal: [0, 1, 0], segments: 20 });
  for (const side of [-1, 1]) {
    p.tube([side * 0.116, 1.932, -1.885], [side * 0.116, 2.225, -1.95], 0.008, C.gunmetal, 8);
    p.ball([side * 0.116, 2.225, -1.95], 0.0095, C.darkSteel);
  }
  // AoA indexer box mounted beside left HUD post.
  p.box([-0.150, 2.055, -1.925], [-0.130, 2.155, -1.905], C.black);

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

  // Collimated HUD combiner glass (centered on 1P boresight) + canopy mirrors.
  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.224, 0.23), materials.glass);
  hudGlass.name = 'cockpit-overlay-plane-glass';
  hudGlass.position.set(0, 2.115, -1.922);
  hudGlass.rotation.x = -0.22;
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
  const aoaLamp = new THREE.Mesh(new THREE.PlaneGeometry(0.011, 0.072), materials.aoa);
  aoaLamp.name = 'plane-aoa-lamp';
  aoaLamp.position.set(-0.140, 2.105, -1.904);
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

  group.userData.hotas = { stick, throttle };
  const state = { row: null, contacts: null };
  let fallbackClock = 0;
  let stickPitch = 0, stickRoll = 0, prevPitch = null, prevRoll = null, prevNow = null;

  const update = (row, ctx = null) => {
    state.row = row;
    state.contacts = Array.isArray(ctx?.contacts) ? ctx.contacts : null;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const dt = Number.isFinite(ctx?.dt) && ctx.dt > 0 ? clamp(ctx.dt, 0.001, 0.1)
      : (prevNow != null && now > prevNow ? clamp(now - prevNow, 0.001, 0.1) : 1 / 60);
    prevNow = now;
    // HOTAS stick follows live control input or angular rate (never frozen on static attitude,
    // and an inert {0, 0} mouse-stick vector never masks active aim/keyboard angular rates).
    let targetPitch = 0, targetRoll = 0;
    const rowPitch = finite(row?.pitch, 0), rowRoll = finite(row?.roll, 0);
    const hasStick = ctx?.stick && Number.isFinite(ctx.stick.x) && Number.isFinite(ctx.stick.y)
      && (Math.abs(ctx.stick.x) > 1e-3 || Math.abs(ctx.stick.y) > 1e-3);
    if (hasStick) {
      targetPitch = clamp(ctx.stick.y, -1, 1);
      targetRoll = clamp(ctx.stick.x, -1, 1);
    } else if (Number.isFinite(ctx?.pitchRate) || Number.isFinite(ctx?.rollRate)) {
      targetPitch = clamp(finite(ctx.pitchRate) / 1.4, -1, 1);
      targetRoll = clamp(-finite(ctx.rollRate) / 4.2, -1, 1);
    } else if (prevPitch != null && prevRoll != null) {
      targetPitch = clamp(wrapAngle(rowPitch - prevPitch) / dt / 1.4, -1, 1);
      targetRoll = clamp(-wrapAngle(rowRoll - prevRoll) / dt / 4.2, -1, 1);
    }
    prevPitch = rowPitch; prevRoll = rowRoll;
    const k = 1 - Math.exp(-dt * 16);
    stickPitch += (targetPitch - stickPitch) * k;
    stickRoll += (targetRoll - stickRoll) * k;
    stick.rotation.set(stickPitch * 0.28, 0, -stickRoll * 0.30);

    const thr = clamp(finite(row?.throttle, row?.enginePower ?? 0.5), 0, 1);
    const ab = Number.isFinite(row?.ab) ? clamp(row.ab, 0, 1) : 0;
    throttle.position.z = -1.42 - thr * 0.20 - ab * 0.06;

    const def = vehicleDef('plane');
    const maxHp = def?.hp ?? 450;
    const stallAngle = finite(def?.rules?.stallAngle, 0.3);
    const stallSpeed = finite(def?.rules?.stallSpeed, 20);
    const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
    const locked = (row?.lk | 0) > 0;
    const airborne = row?.grounded === false;
    const speed = Number.isFinite(row?.airspeed) ? row.airspeed : Math.hypot(finite(row?.vx), finite(row?.vy), finite(row?.vz));
    const aoa = airborne ? rowAoa(row) : 0;
    const aoaFrac = airborne ? Math.abs(aoa) / Math.max(0.05, stallAngle) : 0;
    const stalled = airborne && row?.stalled === true;
    const preStall = airborne && !isFalke(row) && !stalled && (aoaFrac > 0.72 || speed < stallSpeed * 1.25);
    const gpws = airborne ? clamp(finite(row?.gpws, 0), 0, 1) : 0;
    const blink = Math.floor(now * 6) % 2 === 0;
    materials.warn.color.setHex((locked || stalled || gpws > 0.2) ? (blink ? 0xff3b2c : 0x6b1410)
      : (preStall || hpFrac < 0.35) ? 0xffaa2a : 0x221816);
    materials.aoa.color.setHex(stalled ? (blink ? 0xff4030 : 0x701610)
      : aoaFrac > 0.72 ? 0xffcf5c : airborne && aoaFrac > 0.38 ? 0x4cc3ff : 0x5ef295);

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
