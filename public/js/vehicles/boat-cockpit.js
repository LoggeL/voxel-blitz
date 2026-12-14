// First-person patrol / assault boat helm & bow-gunner interior (boat):
// angled marine windscreen frame replacing the hidden voxel canopy, overhead
// stainless grab rail with port/starboard nav repeater LEDs, twin marine
// wipers, raised weatherproof helm console with liquid compass dome, live
// marine radar/chart MFD, live analog knots/KPH & hull gauges, animated 5-spoke
// stainless helm wheel, animated twin throttle levers, matte interior gunwale
// coaming liners, and bow-gunner reflex sight (or full 1P HMG if exterior gun
// hides in 1P).
// Built in hull metres around helm eye [-0.35, 2.1, -0.4], bow gunner mount
// eye, and aft bench passenger eyes [±0.6, 1.75, 1.55]; zero opaque geometry
// within 0.25 m of any eye.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { teamScheme } from './voxel-model/material.js';
import {
  COCKPIT_COLORS as C,
  addFirstPersonHmg,
  addSpokedWheel,
  createCockpitSolidMaterial,
  createLiveCanvas,
  createPartBuilder,
  disposeCockpit,
  drawAnalogDial,
  drawRadarMfd,
  fadedInterior,
  makeScreenMesh,
  shadeHex,
} from './cockpit-common.js';

const ATLAS_W = 512, ATLAS_H = 256;
const RECT = Object.freeze({
  sonar: [0, 0, 256, 256],
  speed: [256, 0, 128, 128],
  rpm: [384, 0, 128, 128],
  hull: [256, 128, 128, 128],
});
const BOAT_SPEEDO_MAX = 75;

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawBoatAtlas(g, state, now) {
  const row = state.row;
  const yaw = finite(row?.yaw, 0);
  const kmh = Math.abs(finite(row?.speed, 0)) * 3.6;
  const knots = Math.round(kmh * 0.54);

  drawRadarMfd(g, ...RECT.sonar, {
    headingRad: yaw,
    sweepRad: now * 1.8,
    title: 'NAV · RDR',
    rangeLabel: `${knots} KT`,
    accent: '#5be2ff',
    blips: [],
  });

  if (!state.dialsBaked) {
    state.dialsBaked = true;
    drawAnalogDial(g, 256 + 64, 64, 60, {
      label: 'KM/H', unit: 'KTS', start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 10,
      labels: ['0', '15', '30', '45', '60', '75'], bg: '#0c151c', tickColor: '#d4f2ff',
    });
    drawAnalogDial(g, 384 + 64, 64, 60, {
      label: 'RPM', unit: 'x1000', start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 10,
      labels: ['0', '2', '4', '6'], redFrac: 0.2, redStart: 0.8, bg: '#0c151c', tickColor: '#d4f2ff',
    });
    drawAnalogDial(g, 256 + 64, 128 + 64, 60, {
      label: 'HULL', start: Math.PI * 7 / 6, sweep: Math.PI * 4 / 3, marks: 8,
      redFrac: 0.35, redStart: 0, bg: '#0c151c', tickColor: '#d4f2ff',
    });
  }
}

function buildBowRingSight(material, pipMaterial) {
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  const p = createPartBuilder();
  p.box([-0.024, 0.095, -0.08], [0.024, 0.122, 0.04], C.gunmetal);
  p.ring([0, 0.168, -0.02], 0.044, 0.005, C.black, { segments: 24 });
  p.tube([-0.042, 0.168, -0.02], [-0.015, 0.168, -0.02], 0.0024, C.steel, 6);
  p.tube([0.015, 0.168, -0.02], [0.042, 0.168, -0.02], 0.0024, C.steel, 6);
  p.tube([0, 0.124, -0.02], [0, 0.15, -0.02], 0.0024, C.steel, 6);
  holder.add(p.mesh(material, 'boat-bow-sight'));
  if (pipMaterial) {
    const pip = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 10), pipMaterial);
    pip.name = 'boat-bow-pip';
    pip.position.set(0, 0.168, -0.019);
    holder.add(pip);
  }
  return holder;
}

export function makeBoatCockpit({ team = 'neutral', model = null } = {}) {
  const scheme = teamScheme(team);
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawBoatAtlas, { hz: 8, name: 'boat-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.72, metalness: 0.26, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x5be2ff, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff7034, toneMapped: false, name: 'cockpit-needle' }),
    portLed: new THREE.MeshBasicMaterial({ color: 0xff4040, toneMapped: false, name: 'cockpit-nav-port' }),
    stbdLed: new THREE.MeshBasicMaterial({ color: 0x4cff80, toneMapped: false, name: 'cockpit-nav-stbd' }),
    lamp: new THREE.MeshBasicMaterial({ color: 0x3a120c, toneMapped: false, name: 'cockpit-lamp' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-boat';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const paint = fadedInterior(scheme.body[0][0]);
  const dark = shadeHex(paint, 0.58);
  const cabShade = y => clamp(0.72 + (y - 1.35) * 0.48, 0.72, 1.06);
  const p = createPartBuilder(cabShade);

  // Angled marine windscreen frame & low overhead rail (replaces hidden voxel canopy; clears eye [-0.35, 2.1, -0.4] by >0.55 m).
  for (const side of [-1, 1]) {
    p.tube([side * 0.96, 1.56, -1.06], [side * 0.92, 2.38, -0.90], 0.022, paint, 10);
    p.tube([side * 0.93, 1.62, -1.05], [side * 0.895, 2.35, -0.90], 0.008, C.rubber, 6);
    // Side canopy stanchion rails + aft roof supports.
    p.tube([side * 0.92, 2.38, -0.90], [side * 0.92, 2.38, 0.28], 0.022, paint, 8);
    p.tube([side * 0.94, 1.42, 0.28], [side * 0.92, 2.38, 0.28], 0.022, C.gunmetal, 8);
    // Stainless interior grab rails along the gunwales + matte inner coaming liner.
    p.tube([side * 0.96, 1.46, -1.02], [side * 0.96, 1.46, 0.26], 0.014, C.chrome, 8);
    const gx0 = side < 0 ? -1.01 : 0.97, gx1 = side < 0 ? -0.97 : 1.01;
    p.box([gx0, 0.95, -1.10], [gx1, 1.40, 2.40], dark);
  }
  // Top windscreen header bar, overhead stainless grab rail, and lower sill.
  p.tube([-0.93, 2.38, -0.90], [0.93, 2.38, -0.90], 0.024, paint, 10);
  p.tube([-0.68, 2.33, -0.84], [0.68, 2.33, -0.84], 0.012, C.chrome, 8);
  for (const x of [-0.68, 0.68]) p.tube([x, 2.38, -0.90], [x, 2.33, -0.84], 0.01, C.gunmetal, 6);
  p.box([-0.97, 1.54, -1.09], [0.97, 1.61, -1.01], paint);
  p.tube([-0.94, 1.615, -1.04], [0.94, 1.615, -1.04], 0.008, C.rubber, 6);
  // Twin marine wipers parked low on the windscreen.
  for (const [ax, bx] of [[-0.08, -0.62], [0.68, 0.14]]) {
    p.tube([ax, 1.625, -1.07], [bx, 1.69, -1.06], 0.005, C.gunmetal, 6);
    p.tube([ax + (bx - ax) * 0.2, 1.64, -1.075], [bx, 1.695, -1.065], 0.0055, C.black, 6);
  }

  // Raised weatherproof marine helm console & sloped instrument face cleanly facing helmsman eye [-0.35, 2.1, -0.4].
  const dashTilt = 0.50;
  const sinD = Math.sin(dashTilt), cosD = Math.cos(dashTilt);
  const dashOrigin = [-0.38, 1.765, -0.895];
  // onDash(dx, dy, lift): dx along X, dy up along the sloped face, lift proud toward the helmsman (+Z/+Y normal).
  const onDash = (dx, dy, lift = 0) => [
    dashOrigin[0] + dx,
    dashOrigin[1] + dy * cosD + lift * sinD,
    dashOrigin[2] - dy * sinD + lift * cosD,
  ];
  const dashNormal = [0, sinD, cosD];

  p.box([-0.94, 1.38, -1.04], [0.16, 1.69, -0.76], C.panel);
  // Sloped console backing housing recessed behind lift = 0 so every gauge & MFD sits proud on top.
  p.slab(onDash(0, -0.01, -0.055), [1.10, 0.21, 0.11], C.darkSteel, dashTilt);
  // Top anti-glare brow lip perched cleanly above the sloped instrument face.
  p.slab([-0.38, 1.878, -0.975], [1.12, 0.030, 0.16], 0x262d34, 0.08);
  p.tube([-0.93, 1.886, -0.90], [0.17, 1.886, -0.90], 0.012, C.rubber, 8);
  // Liquid-filled marine magnetic compass dome perched on console brow.
  p.tube([-0.35, 1.89, -1.00], [-0.35, 1.915, -1.00], 0.042, C.coaming, 18);
  p.ball([-0.35, 1.925, -1.00], 0.034, C.black);
  p.ring([-0.35, 1.915, -1.00], 0.044, 0.0055, C.chrome, { normal: [0, 1, 0], segments: 20 });

  // Recessed marine radar/sonar MFD bezel mounted proud on port side of sloped console face.
  const sonarBase = onDash(-0.31, 0.005, 0.004);
  p.mfdFrame(sonarBase, [0.23, 0.16], { border: 0.013, depth: 0.016, tiltX: dashTilt, yawY: 0.12, hex: C.coaming, keyCount: 4 });
  // Waterproof toggle bank beside throttle quadrant.
  p.toggles(onDash(0.36, -0.01, 0.004), 3, 0.038, { tiltX: dashTilt });
  // Throttle quadrant housing on starboard edge of helm console.
  p.box([0.04, 1.66, -0.89], [0.16, 1.79, -0.71], C.gunmetal);
  for (const x of [0.075, 0.125]) p.box([x - 0.008, 1.78, -0.87], [x + 0.008, 1.798, -0.73], C.black);

  // Helm wheel column positioned cleanly below the 3 analog gauges so dials frame inside/above the wheel rim.
  const wheelPivot = [-0.35, 1.735, -0.68];
  p.tube(wheelPivot, [-0.35, 1.61, -0.86], 0.026, C.chrome, 10);

  // Live analog marine gauges (KM/H, RPM, HULL) proud on the sloped face (lift = 0.008).
  const makeGauge = (dx, dy, r, rect, name) => {
    const pos = onDash(dx, dy, 0.008);
    const holder = new THREE.Group();
    holder.name = `${name}-gauge`;
    holder.position.fromArray(pos);
    holder.rotation.x = -dashTilt;
    const dialGeo = new THREE.CircleGeometry(r, 28);
    const [rx, ry, rw, rh] = rect;
    const uv = dialGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (rx + uv.getX(i) * rw) / ATLAS_W, 1 - (ry + (1 - uv.getY(i)) * rh) / ATLAS_H);
    }
    const dial = new THREE.Mesh(dialGeo, materials.screen);
    const needle = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.88, r * 0.075).translate(r * 0.34, 0, 0), materials.needle);
    needle.name = `${name}-needle`;
    needle.position.z = 0.004;
    holder.add(dial, needle);
    group.add(holder);
    p.ring(onDash(dx, dy, 0.011), r, r * 0.11, C.chrome, { normal: dashNormal, segments: 28 });
    return needle;
  };
  const speedNeedle = makeGauge(0.03, 0.015, 0.056, RECT.speed, 'boat-speed');
  const rpmNeedle = makeGauge(-0.10, 0.005, 0.040, RECT.rpm, 'boat-rpm');
  const hullNeedle = makeGauge(0.16, 0.005, 0.040, RECT.hull, 'boat-hull');

  const lampPos = onDash(0.245, 0.035, 0.008);
  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.014, 14), materials.lamp);
  lamp.name = 'boat-hull-lamp';
  lamp.position.fromArray(lampPos);
  lamp.rotation.x = -dashTilt;
  group.add(lamp);
  p.ring(onDash(0.245, 0.035, 0.010), 0.016, 0.004, C.chrome, { normal: dashNormal, segments: 16 });

  group.add(p.mesh(materials.solid, 'cockpit-overlay-boat-frame'));

  // Live Marine Chart / Radar screen sitting cleanly inside the bezel, proud of the backing slab.
  const sonarScreenPos = onDash(-0.31, 0.005, 0.014);
  const sonar = makeScreenMesh(sonarScreenPos, [0.226, 0.156], materials.screen, RECT.sonar, [ATLAS_W, ATLAS_H], {
    tiltX: dashTilt, yawY: 0.12, name: 'cockpit-overlay-boat-displays',
  });
  group.add(sonar);

  // Port (red) and Starboard (green) overhead navigation repeater LEDs.
  const portLed = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), materials.portLed);
  portLed.position.set(-0.84, 2.355, -0.885);
  const stbdLed = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), materials.stbdLed);
  stbdLed.position.set(0.84, 2.355, -0.885);
  group.add(portLed, stbdLed);

  // Animated 5-spoke stainless marine helm wheel.
  const wheel = new THREE.Group();
  wheel.name = 'boat-helm-wheel';
  wheel.position.fromArray(wheelPivot);
  const wp = createPartBuilder();
  addSpokedWheel(wp, {
    radius: 0.165, rimRadius: 0.014, spokes: 5, leatherWraps: false,
    rimColor: C.chrome, spokeColor: C.chrome, hubColor: C.darkSteel,
  });
  // Helmsman spinner knob on rim.
  wp.tube([0.145, 0.075, 0], [0.145, 0.075, 0.038], 0.011, C.rubber, 8);
  wp.ball([0.145, 0.075, 0.04], 0.014, C.black);
  wheel.add(wp.mesh(materials.solid, 'boat-helm-wheel-mesh'));
  group.add(wheel);

  // Animated twin chrome throttle levers raised clearly above the console edge.
  const throttles = new THREE.Group();
  throttles.name = 'boat-throttles';
  throttles.position.set(0.10, 1.77, -0.80);
  const thp = createPartBuilder();
  for (const dx of [-0.025, 0.025]) {
    thp.tube([dx, 0, 0], [dx, 0.165, 0], 0.0075, C.chrome, 8);
    thp.ball([dx, 0.175, 0], 0.017, dx < 0 ? C.red : C.black);
  }
  throttles.add(thp.mesh(materials.solid, 'boat-throttles-mesh'));
  group.add(throttles);

  // Bow gunner 1P HMG or reflex ring sight.
  const bowRig = model?.mounts?.['gunner:bow'];
  let bowGun = null;
  if (bowRig?.yawNode && bowRig?.pitchNode) {
    if (model.firstPersonBowGun) {
      bowGun = new THREE.Group();
      bowGun.name = 'boat-1p-bow-gun';
      bowGun.matrixAutoUpdate = false;
      const gp = createPartBuilder();
      addFirstPersonHmg(gp, scheme, { shieldWidth: [-0.34, 0.46], shieldHeight: [-0.26, 0.34], wing: false });
      bowGun.add(gp.mesh(materials.solid, 'boat-1p-bow-gun-mesh'));
      group.add(bowGun);
    } else {
      bowGun = buildBowRingSight(materials.solid, materials.stbdLed);
      bowGun.name = 'boat-1p-bow-sight';
      group.add(bowGun);
    }
  }

  const state = { row: null, dialsBaked: false };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const steer = Number.isFinite(row?.visualSteer) ? clamp(row.visualSteer, -0.6, 0.6) : 0;
    wheel.rotation.set(-0.65, 0, -steer * 2.2);
    const signedSpeed = finite(row?.speed, 0);
    const kmh = Math.abs(signedSpeed) * 3.6;
    throttles.rotation.x = clamp(-signedSpeed / 18, -0.55, 0.4);
    speedNeedle.rotation.z = Math.PI * (1.25 - 1.5 * Math.min(1, kmh / BOAT_SPEEDO_MAX));
    const rpmFrac = clamp(0.15 + (kmh / BOAT_SPEEDO_MAX) * 0.78 + Math.sin(now * 28) * 0.012, 0.12, 0.98);
    rpmNeedle.rotation.z = Math.PI * (1.25 - 1.5 * rpmFrac);
    const maxHp = vehicleDef('boat')?.hp ?? 360;
    const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
    hullNeedle.rotation.z = Math.PI * (7 / 6 - (4 / 3) * hpFrac);
    materials.lamp.color.setHex(hpFrac < 0.35 ? 0xff3018 : 0x3a120c);

    if (bowGun && bowRig) {
      bowRig.yawNode.updateMatrix();
      bowRig.pitchNode.updateMatrix();
      bowGun.matrix.multiplyMatrices(bowRig.yawNode.matrix, bowRig.pitchNode.matrix);
      bowGun.matrixWorldNeedsUpdate = true;
    }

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
