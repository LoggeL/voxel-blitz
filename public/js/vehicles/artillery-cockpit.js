// First-person rocket artillery truck cab interior (artillery): heavy armored
// split windscreen frame with brow visor, twin wipers and exterior wing
// mirrors, raised riveted truck dashboard with live analog speedometer / RPM /
// hull gauges and warning lamp, animated heavy 4-spoke steering wheel, rugged
// ballistic fire-control MFD tablet showing live launcher pod telemetry
// (azimuth, elevation, loaded rockets, cluster/HE mode), interior door liners,
// and top-gunner reflex sight (or full 1P HMG if model hides exterior gun).
// Built in hull metres around driver eye [-0.5, 2.4, -2.55], launcher cab eye
// [0.5, 2.4, -2.55], and top-gunner mount eye; zero opaque geometry within
// 0.25 m of any eye.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
import { seatWeaponList } from '../../../shared/conquest-contract.js';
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
  drawWeaponMfd,
  fadedInterior,
  makeScreenMesh,
  shadeHex,
} from './cockpit-common.js';

const ATLAS_W = 512, ATLAS_H = 256;
const RECT = Object.freeze({
  tablet: [0, 0, 256, 256],
  speed: [256, 0, 128, 128],
  rpm: [384, 0, 128, 128],
  hull: [256, 128, 128, 128],
  mirror: [384, 128, 128, 128],
});
const ARTY_SPEEDO_MAX = 80;
const WHITE = new THREE.Color(1, 1, 1);

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawArtilleryAtlas(g, state, now) {
  const row = state.row;
  const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
  const pod = mounts[0];
  const podYaw = finite(pod?.[0], finite(row?.yaw, 0));
  const podPitch = finite(pod?.[1], 0);
  const podAmmo = Number.isFinite(pod?.[2]) ? pod[2] : 6;
  const podReload = clamp(finite(pod?.[4], 0) / 100, 0, 1);
  const weapons = seatWeaponList('artillery', 'launcher');
  const selIdx = row?.sel?.launcher ?? 0;
  const sel = weapons[clamp(selIdx | 0, 0, Math.max(0, weapons.length - 1))] ?? { weapon: 'artyRocket' };
  const isCluster = sel.weapon === 'artyCluster';
  const maxMag = isCluster ? 1 : 6;
  const azDeg = Math.round((((-podYaw * 180) / Math.PI) % 360 + 360) % 360) % 360;
  const elDeg = Math.round((podPitch * 180) / Math.PI);
  const status = podReload > 0 ? 'RELOAD' : elDeg < 42 ? 'STOWED' : 'LAID · RDY';

  drawWeaponMfd(g, ...RECT.tablet, {
    title: 'MLRS FIRE-CTRL',
    mode: isCluster ? 'CLUSTER' : 'HE SALVO',
    accent: '#ffcf5c',
    barFrac: podReload > 0 ? 1 - podReload : clamp(podAmmo / maxMag, 0, 1),
    barColor: podReload > 0 ? '#ffcf5c' : '#63f59a',
    lines: [
      ['POD AZIMUTH', `${String(azDeg).padStart(3, '0')}°`, '#d8ffe6'],
      ['ELEVATION', `${elDeg}°`, elDeg >= 44 ? '#63f59a' : '#ffcf5c'],
      ['ROUNDS', `${podAmmo} / ${maxMag}`, podAmmo > 0 ? '#63f59a' : '#ff5252'],
      ['POD STATUS', status, status === 'LAID · RDY' ? '#63f59a' : '#ffcf5c'],
    ],
  });

  if (!state.dialsBaked) {
    state.dialsBaked = true;
    drawAnalogDial(g, 256 + 64, 64, 60, {
      label: 'KM/H', start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 8,
      labels: ['0', '20', '40', '60', '80'], bg: '#101412',
    });
    drawAnalogDial(g, 384 + 64, 64, 60, {
      label: 'RPM', unit: 'x100', start: Math.PI * 1.25, sweep: Math.PI * 1.5, marks: 10,
      labels: ['0', '10', '20', '30'], redFrac: 0.22, redStart: 0.78, bg: '#101412',
    });
    drawAnalogDial(g, 256 + 64, 128 + 64, 60, {
      label: 'HULL', start: Math.PI * 7 / 6, sweep: Math.PI * 4 / 3, marks: 8,
      redFrac: 0.35, redStart: 0, bg: '#101412',
    });
    // Wing mirror sky/road reflection.
    const mx = 384, my = 128;
    g.fillStyle = '#bcc4ca'; g.fillRect(mx, my, 128, 66);
    g.fillStyle = '#4e5446'; g.fillRect(mx, my + 66, 128, 62);
    g.fillStyle = '#7e7d74';
    g.beginPath(); g.moveTo(mx + 56, my + 66); g.lineTo(mx + 72, my + 66); g.lineTo(mx + 114, my + 128); g.lineTo(mx + 22, my + 128); g.closePath(); g.fill();
  }
}

function buildRingSight(material, pipMaterial) {
  const holder = new THREE.Group();
  holder.matrixAutoUpdate = false;
  const p = createPartBuilder();
  p.box([-0.026, 0.095, -0.07], [0.026, 0.122, 0.05], C.gunmetal);
  // Side reflex hood guards around the HMG sight ring.
  for (const sx of [-1, 1]) {
    p.box([sx * 0.044 - 0.004, 0.122, -0.05], [sx * 0.044 + 0.004, 0.188, 0.03], C.darkSteel);
  }
  p.ring([0, 0.172, -0.01], 0.043, 0.0045, C.black, { segments: 24 });
  p.tube([-0.041, 0.172, -0.01], [-0.014, 0.172, -0.01], 0.0024, C.steel, 6);
  p.tube([0.014, 0.172, -0.01], [0.041, 0.172, -0.01], 0.0024, C.steel, 6);
  p.tube([0, 0.128, -0.01], [0, 0.154, -0.01], 0.0024, C.steel, 6);
  holder.add(p.mesh(material, 'artillery-ring-sight'));
  if (pipMaterial) {
    const pip = new THREE.Mesh(new THREE.CircleGeometry(0.0045, 10), pipMaterial);
    pip.name = 'artillery-ring-pip';
    pip.position.set(0, 0.172, -0.009);
    holder.add(pip);
  }
  return holder;
}

export function makeArtilleryCockpit({ team = 'neutral', model = null } = {}) {
  const scheme = teamScheme(team);
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawArtilleryAtlas, { hz: 8, name: 'artillery-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.76, metalness: 0.22, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x59f08a, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    mirror: new THREE.MeshBasicMaterial({ color: 0x9aa6ae, map: mfd.texture, toneMapped: false, name: 'cockpit-mirror' }),
    needle: new THREE.MeshBasicMaterial({ color: 0xff6e30, toneMapped: false, name: 'cockpit-needle' }),
    lamp: new THREE.MeshBasicMaterial({ color: 0x3a120c, toneMapped: false, name: 'cockpit-lamp' }),
    pip: new THREE.MeshBasicMaterial({ color: 0x59f08a, toneMapped: false, name: 'cockpit-sight-pip' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-artillery';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const paint = fadedInterior(scheme.body[0][0]);
  const dark = shadeHex(paint, 0.56);
  const worn = shadeHex(paint, 1.28);
  const cabShade = y => clamp(0.66 + (y - 1.75) * 0.52, 0.66, 1.04);
  const p = createPartBuilder(cabShade);

  // Heavy armored split windscreen frame (z = -3.33, framed around driver eye [-0.5, 2.4, -2.55], roof underside at y = 2.60).
  p.box([-1.16, 2.545, -3.38], [1.16, 2.60, -3.26], paint);
  p.box([-1.10, 2.532, -3.35], [1.10, 2.548, -3.28], C.rubber);
  p.box([-1.16, 1.96, -3.38], [1.16, 2.04, -3.26], paint);
  p.box([-1.10, 2.04, -3.35], [1.10, 2.06, -3.28], C.rubber);
  for (const side of [-1, 1]) {
    p.box([side * 1.11 - 0.045, 1.84, -3.38], [side * 1.11 + 0.045, 2.60, -3.26], paint);
    p.tube([side * 1.06, 2.04, -3.31], [side * 1.06, 2.55, -3.31], 0.011, C.rubber, 6);
    // Matte dark interior A-pillar & side-wall trim liner covering chunky exterior green cab pillar edge.
    const tx0 = side < 0 ? -1.04 : 0.985, tx1 = side < 0 ? -0.985 : 1.04;
    p.box([tx0, 1.96, -3.28], [tx1, 2.596, -2.96], C.coaming);
    // Cab grab handle inside A-pillar.
    p.tube([side * 0.96, 2.16, -3.22], [side * 0.96, 2.44, -3.22], 0.012, C.gunmetal, 8);
    // Exterior truck mirrors on tubular arms.
    const mx = side * 1.32, my = 2.34, mz = -3.44;
    p.tube([side * 1.15, 2.54, -3.34], [mx, my + 0.14, mz], 0.01, C.gunmetal, 6);
    p.tube([side * 1.15, 2.12, -3.34], [mx, my - 0.14, mz], 0.01, C.gunmetal, 6);
    p.box([mx - 0.065, my - 0.15, mz - 0.018], [mx + 0.065, my + 0.15, mz + 0.012], C.coaming);
    // Painted inner cab door liners covering bright recognition faces.
    const dx = side * 1.01;
    p.box([Math.min(dx, side * 1.04), 1.65, -3.26], [Math.max(dx, side * 1.04), 1.98, -2.0], dark);
  }
  // Armored center windscreen mullion, full matte cab headliner (strictly below exterior y=2.60 roof underside,
  // clear of roof hatch z >= -2.20), overhead reinforcement ribs & flip-down sun visors.
  p.box([-0.026, 2.04, -3.36], [0.026, 2.55, -3.28], dark);
  p.box([-1.06, 2.586, -3.28], [1.06, 2.596, -2.18], C.coaming);
  for (const z of [-3.14, -2.84]) p.box([-1.02, 2.574, z - 0.018], [1.02, 2.588, z + 0.018], C.darkSteel);
  for (const x of [-0.52, 0.52]) p.slab([x, 2.555, -3.20], [0.44, 0.058, 0.014], 0x262b30, 0.48);
  // Twin heavy truck wipers parked low on both panes.
  for (const [ax, bx] of [[-0.14, -0.78], [0.84, 0.22]]) {
    p.tube([ax, 2.065, -3.37], [bx, 2.13, -3.375], 0.0055, C.gunmetal, 6);
    p.tube([ax + (bx - ax) * 0.25, 2.09, -3.382], [bx - (bx - ax) * 0.06, 2.135, -3.382], 0.0065, C.black, 6);
  }

  // Heavy truck dashboard deck & slanted instrument binnacle (visible cleanly in lower 25% of 1P view).
  p.box([-1.08, 1.76, -3.34], [1.08, 1.99, -3.00], C.panel);
  p.slab([0, 2.00, -3.14], [2.18, 0.036, 0.34], 0x252b30, 0.04);
  p.tube([-1.08, 2.018, -2.98], [1.08, 2.018, -2.98], 0.014, worn, 8);
  for (let x = -0.96; x <= 0.97; x += 0.16) p.ball([x, 2.022, -3.04], 0.0065, C.steel);

  // Driver instrument binnacle raised slightly so Speedo/RPM/Hull sit cleanly framed inside the upper wheel arch.
  p.slab([-0.50, 2.10, -3.095], [0.48, 0.175, 0.08], C.darkSteel, 0.42);
  p.tube([-0.73, 2.192, -3.125], [-0.27, 2.192, -3.125], 0.012, C.black, 8);

  // Center armored toggle bank (tucked cleanly under the MLRS fire-control tablet) & passenger grab bar.
  p.slab([-0.06, 2.025, -3.03], [0.20, 0.065, 0.02], C.gunmetal, 0.45);
  p.toggles([-0.06, 2.032, -3.015], 4, 0.042, { tiltX: 0.45 });
  p.tube([0.62, 2.05, -2.96], [0.96, 2.05, -2.96], 0.016, C.gunmetal, 8);
  p.tube([0.70, 2.05, -2.96], [0.88, 2.05, -2.96], 0.019, C.rubber, 8);

  // Rugged ballistic fire-control MFD tablet positioned right of driver binnacle so 100% readable in 1P driver view!
  const tabPos = [-0.07, 2.155, -3.08];
  p.tube([-0.07, 1.99, -3.13], [-0.07, 2.065, -3.10], 0.017, C.gunmetal, 8);
  p.mfdFrame(tabPos, [0.25, 0.185], { border: 0.014, depth: 0.019, tiltX: 0.24, yawY: -0.26, hex: C.darkSteel, keyCount: 5 });

  // Steering column from dash to animated truck wheel (lowered slightly so dials frame clearly above hub).
  const wheelPivot = [-0.50, 1.975, -2.89];
  p.tube(wheelPivot, [-0.50, 1.81, -3.08], 0.030, C.gunmetal, 10);

  // Gauges (speedo, RPM, hull) with chrome bezels & live needles.
  const makeGauge = (x, y, z, r, rect, name) => {
    const tilt = 0.42;
    const holder = new THREE.Group();
    holder.name = `${name}-gauge`;
    holder.position.set(x, y, z);
    holder.rotation.x = -tilt;
    const dialGeo = new THREE.CircleGeometry(r, 28);
    const [rx, ry, rw, rh] = rect;
    const uv = dialGeo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (rx + uv.getX(i) * rw) / ATLAS_W, 1 - (ry + (1 - uv.getY(i)) * rh) / ATLAS_H);
    }
    const dial = new THREE.Mesh(dialGeo, materials.screen);
    const needle = new THREE.Mesh(new THREE.PlaneGeometry(r * 0.88, r * 0.075).translate(r * 0.34, 0, 0), materials.needle);
    needle.name = `${name}-needle`;
    needle.position.z = 0.003;
    holder.add(dial, needle);
    group.add(holder);
    const normal = [0, Math.sin(tilt), Math.cos(tilt)];
    p.ring([x, y + normal[1] * 0.002, z + normal[2] * 0.002], r, r * 0.1, C.chrome, { normal, segments: 28 });
    return needle;
  };
  const speedNeedle = makeGauge(-0.50, 2.11, -3.048, 0.056, RECT.speed, 'arty-speed');
  const rpmNeedle = makeGauge(-0.625, 2.10, -3.048, 0.038, RECT.rpm, 'arty-rpm');
  const hullNeedle = makeGauge(-0.375, 2.10, -3.048, 0.038, RECT.hull, 'arty-hull');

  const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.015, 14), materials.lamp);
  lamp.name = 'arty-hull-lamp';
  lamp.position.set(-0.305, 2.14, -3.064);
  lamp.rotation.x = -0.42;
  group.add(lamp);
  p.ring([-0.305, 2.14, -3.062], 0.017, 0.004, C.chrome, { normal: [0, Math.sin(0.42), Math.cos(0.42)], segments: 16 });

  group.add(p.mesh(materials.solid, 'cockpit-overlay-artillery-frame'));

  // Live fire-control MFD tablet screen (cleanly inside bezel, zero edge clipping).
  const tablet = makeScreenMesh([tabPos[0] - 0.005, tabPos[1] + 0.004, tabPos[2] + 0.015], [0.244, 0.180], materials.screen, RECT.tablet, [ATLAS_W, ATLAS_H], {
    tiltX: 0.24, yawY: -0.26, name: 'cockpit-overlay-artillery-displays',
  });
  group.add(tablet);

  // Exterior wing mirror glass planes.
  for (const side of [-1, 1]) {
    const mirror = makeScreenMesh([side * 1.32, 2.34, -3.425], [0.11, 0.27], materials.mirror, RECT.mirror, [ATLAS_W, ATLAS_H], {
      name: `arty-mirror-${side < 0 ? 'left' : 'right'}`,
    });
    mirror.onBeforeRender = (_r, scene) => {
      const haze = scene.fog?.color ?? (scene.background?.isColor ? scene.background : null);
      if (haze) materials.mirror.color.copy(haze).lerp(WHITE, 0.1).multiplyScalar(0.48);
    };
    group.add(mirror);
  }

  // Animated heavy 4-spoke military truck steering wheel.
  const wheel = new THREE.Group();
  wheel.name = 'artillery-steering-wheel';
  wheel.position.fromArray(wheelPivot);
  const wp = createPartBuilder();
  addSpokedWheel(wp, {
    radius: 0.185, rimRadius: 0.018, spokeAngles: [0.3, Math.PI - 0.3, Math.PI + 0.55, -0.55],
    leatherWraps: false, rimColor: C.rubber, spokeColor: C.darkSteel, hubColor: C.gunmetal,
  });
  wheel.add(wp.mesh(materials.solid, 'artillery-steering-wheel-mesh'));
  group.add(wheel);

  // Top-gunner 1P roof HMG (full replacement if model hides it, else crisp reflex ring sight).
  const ringRig = model?.mounts?.['top-gunner:ring'];
  let topGun = null;
  if (ringRig?.yawNode && ringRig?.pitchNode) {
    if (model.firstPersonRingGun) {
      topGun = new THREE.Group();
      topGun.name = 'artillery-1p-ring-gun';
      topGun.matrixAutoUpdate = false;
      const gp = createPartBuilder();
      addFirstPersonHmg(gp, scheme, { shieldWidth: [-0.46, 0.46], shieldHeight: [-0.14, 0.46], wing: false });
      topGun.add(gp.mesh(materials.solid, 'artillery-1p-ring-gun-mesh'));
      group.add(topGun);
    } else {
      topGun = buildRingSight(materials.solid, materials.pip);
      topGun.name = 'artillery-1p-ring-sight';
      group.add(topGun);
    }
  }

  const state = { row: null, dialsBaked: false };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const steer = Number.isFinite(row?.visualSteer) ? clamp(row.visualSteer, -0.6, 0.6) : 0;
    wheel.rotation.set(-0.58, 0, -steer * 2.0);
    const speed = Math.abs(finite(row?.speed, 0));
    const kmh = speed * 3.6;
    speedNeedle.rotation.z = Math.PI * (1.25 - 1.5 * Math.min(1, kmh / ARTY_SPEEDO_MAX));
    const rpmFrac = clamp(0.18 + (kmh / ARTY_SPEEDO_MAX) * 0.72 + Math.sin(now * 24) * 0.012, 0.12, 0.96);
    rpmNeedle.rotation.z = Math.PI * (1.25 - 1.5 * rpmFrac);
    const maxHp = vehicleDef('artillery')?.hp ?? 520;
    const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
    hullNeedle.rotation.z = Math.PI * (7 / 6 - (4 / 3) * hpFrac);
    materials.lamp.color.setHex(hpFrac < 0.35 ? 0xff3018 : 0x3a120c);

    if (topGun && ringRig) {
      ringRig.yawNode.updateMatrix();
      ringRig.pitchNode.updateMatrix();
      topGun.matrix.multiplyMatrices(ringRig.yawNode.matrix, ringRig.pitchNode.matrix);
      topGun.matrixWorldNeedsUpdate = true;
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
