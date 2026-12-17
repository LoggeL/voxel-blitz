// First-person attack helicopter gunship cockpit (helicopter): angled armored
// canopy A-pillars, slim center divider with overhead magnetic compass and
// eyebrow switch beam, parked windshield wipers, multi-tier riveted glare
// shield with reactive caution lamps, pilot HUD combiner glass, live dual MFDs
// per crew station (radar, artificial horizon, caution/torque, TADS/ATGM
// ordnance), animated pilot cyclic & collective, and low-profile gunner TADS
// optical grip unit.
// Built in hull metres around pilot eye [-0.36, 2.14, -1.05] and gunner cockpit
// eye [0.36, 2.14, -1.05]; zero opaque geometry within 0.25 m of either eye.
import * as THREE from '../vendor/three.module.js';
import { vehicleDef } from '../../../shared/vehicle-defs.js';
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
  ordnance: [0, 256, 256, 256],
  caution: [256, 256, 256, 256],
});

const finite = (v, fb = 0) => (Number.isFinite(v) ? v : fb);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function drawHeliAtlas(g, state, now) {
  const row = state.row;
  const yaw = finite(row?.yaw, 0);
  const pitch = finite(row?.pitch, 0);
  const roll = finite(row?.roll, 0);
  const speedKmh = Math.hypot(finite(row?.vx), finite(row?.vy), finite(row?.vz)) * 3.6;
  const altM = finite(row?.y, 0);
  const climbMs = finite(row?.vy, 0);
  const rotor = clamp(finite(row?.rotorSpeed, row?.grounded === false ? 1 : 0.8), 0, 1);
  // The Invasion gunship's mounts lead with the chin (chin, pods, atgm); the attack helicopter's with the pods.
  const gunship = row?.type === 'gunship';
  const maxHp = vehicleDef(gunship ? 'gunship' : 'helicopter')?.hp ?? 650;
  const hpFrac = Number.isFinite(row?.hp) ? clamp(row.hp / maxHp, 0, 1) : 1;
  const mounts = Array.isArray(row?.mounts) ? row.mounts : [];
  const pods = mounts[gunship ? 1 : 0], chin = mounts[gunship ? 0 : 1];
  const podAmmo = Number.isFinite(pods?.[2]) ? pods[2] : 14;
  const chinHeat = clamp(finite(chin?.[3], 0) / 100, 0, 1);
  const atgmAmmo = Number.isFinite(mounts[2]?.[2]) ? mounts[2][2] : 2;
  const locked = (row?.lk | 0) > 0;
  const flaresReady = finite(row?.cmr, 100) >= 100;

  drawRadarMfd(g, ...RECT.radar, {
    headingRad: yaw,
    sweepRad: now * 1.9,
    title: 'TAC RDR',
    rangeLabel: '500M',
    accent: '#63f59a',
    blips: locked ? [[-0.2, -0.5, '#ff5252'], [0.35, -0.25, '#ffcf5c']] : [[0.28, -0.36, '#63f59a']],
  });

  drawAttitudeMfd(g, ...RECT.attitude, {
    pitch,
    roll,
    speedKmh,
    altM,
    climbMs,
    title: 'FLT ADI',
    accent: '#63f59a',
  });

  drawWeaponMfd(g, ...RECT.ordnance, {
    title: 'TADS · WPN',
    mode: atgmAmmo > 0 ? 'ATGM RDY' : '25MM CHIN',
    accent: '#ffcf5c',
    barFrac: 1 - chinHeat,
    barColor: chinHeat > 0.75 ? '#ff5252' : '#ffcf5c',
    lines: [
      ['ROCKETS', `${podAmmo} / 14`, podAmmo > 0 ? '#63f59a' : '#ffcf5c'],
      ['25MM HEAT', `${Math.round(chinHeat * 100)}%`, chinHeat > 0.75 ? '#ff5252' : '#d8ffe6'],
      ['GUIDED MSL', `${atgmAmmo}`, atgmAmmo > 0 ? '#ffcf5c' : '#96a89c'],
      ['ROTOR RPM', `${Math.round(rotor * 100)}%`, rotor > 0.7 ? '#63f59a' : '#ffcf5c'],
    ],
  });

  const blink = Math.floor(now * 5) % 2 === 0;
  drawCautionMfd(g, ...RECT.caution, [
    ['RPM', rotor > 0.7 ? '#63f59a' : '#ffcf5c', true],
    ['TADS', '#63f59a', true],
    ['FLR', flaresReady ? '#63f59a' : '#ffcf5c', true],
    ['HULL', hpFrac > 0.5 ? '#63f59a' : hpFrac > 0.25 ? '#ffcf5c' : '#ff4b4b', true],
    ['LOCK', locked ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', locked],
    ['MSTR', hpFrac < 0.35 ? (blink ? '#ff4b4b' : '#ff9f43') : '#28343a', hpFrac < 0.35],
  ], { cols: 3, title: 'ENG · WARN' });
}

export function makeHelicopterCockpit() {
  const mfd = createLiveCanvas(ATLAS_W, ATLAS_H, drawHeliAtlas, { hz: 12, name: 'helicopter-cockpit-mfd' });
  const materials = {
    solid: createCockpitSolidMaterial({ roughness: 0.72, metalness: 0.24, name: 'cockpit-frame' }),
    screen: new THREE.MeshBasicMaterial({ color: mfd.texture ? 0xffffff : 0x59f08a, map: mfd.texture, toneMapped: false, name: 'cockpit-displays' }),
    glass: createCockpitGlassMaterial({ color: 0x8dffb8, opacity: 0.13, name: 'cockpit-hud-glass' }),
    warn: new THREE.MeshBasicMaterial({ color: 0x261412, toneMapped: false, name: 'cockpit-warn' }),
  };

  const group = new THREE.Group();
  group.name = 'cockpit-overlay-helicopter';
  group.userData.cockpitOverlay = true;
  group.userData.characterNear = true;

  const cabShade = y => clamp(0.68 + (y - 1.4) * 0.65, 0.68, 1.05);
  const p = createPartBuilder(cabShade);

  // Overhead cockpit switch pod, grab handles & standby wet compass tucked flush beneath the
  // exterior watertight canopy brow (models/helicopter-trim.js supplies A-pillars & mullion at x=±0.725, z=-1.48).
  for (const side of [-1, 1]) {
    p.tube([side * 0.66, 2.46, -1.46], [side * 0.66, 2.46, -1.12], 0.011, C.gunmetal, 6);
    // Low-profile parked wiper blades neatly resting along the glare-shield lip below the HUD glass.
    p.tube([side * 0.14, 1.825, -2.035], [side * 0.48, 1.855, -2.015], 0.0045, C.black, 6);
  }
  p.box([-0.24, 2.44, -1.49], [0.24, 2.50, -1.33], C.panel);
  p.toggles([0, 2.435, -1.41], 6, 0.048, { tiltX: Math.PI / 2 });
  // Standby magnetic compass housing under center brow.
  p.tube([0, 2.41, -1.52], [0, 2.46, -1.52], 0.024, C.black, 12);

  // Full-width gunship instrument panel & sculpted riveted anti-glare coaming (forward of exterior dash z <= -2.04).
  p.box([-0.71, 1.40, -2.03], [0.71, 1.78, -1.93], C.panel);
  p.slab([0, 1.795, -1.94], [1.46, 0.044, 0.26], 0x262c32, 0.06);
  p.tube([-0.71, 1.815, -1.81], [0.71, 1.815, -1.81], 0.012, C.rubber, 8);
  for (let x = -0.66; x <= 0.67; x += 0.165) p.ball([x, 1.818, -1.86], 0.006, C.steel);

  // Pilot HUD combiner frame mounted above pilot glare shield (x = -0.36; frames rocket CCIP cleanly).
  p.box([-0.465, 1.81, -1.96], [-0.255, 1.842, -1.85], C.darkSteel);
  for (const dx of [-0.098, 0.098]) {
    p.tube([-0.36 + dx, 1.838, -1.87], [-0.36 + dx, 2.045, -1.93], 0.0075, C.gunmetal, 8);
  }
  p.tube([-0.458, 2.045, -1.93], [-0.262, 2.045, -1.93], 0.005, C.gunmetal, 6);

  // Recessed MFD bezels across pilot & gunner stations.
  p.mfdFrame([-0.52, 1.60, -1.93], [0.20, 0.20], { border: 0.012, depth: 0.016, tiltX: 0.1, keyCount: 4 });
  p.mfdFrame([-0.24, 1.60, -1.93], [0.20, 0.20], { border: 0.012, depth: 0.016, tiltX: 0.1, keyCount: 4 });
  p.mfdFrame([0, 1.61, -1.925], [0.15, 0.15], { border: 0.01, depth: 0.015, tiltX: 0.1, keyCount: 0 });
  p.mfdFrame([0.24, 1.60, -1.93], [0.20, 0.20], { border: 0.012, depth: 0.016, tiltX: 0.1, keyCount: 4 });
  p.mfdFrame([0.52, 1.60, -1.93], [0.20, 0.20], { border: 0.012, depth: 0.016, tiltX: 0.1, keyCount: 4 });

  // Center avionics pedestal between pilot & gunner.
  p.box([-0.14, 1.04, -1.91], [0.14, 1.42, -1.16], C.console);
  p.toggles([0, 1.425, -1.56], 4, 0.048, { tiltX: Math.PI / 2 });
  p.toggles([0, 1.425, -1.34], 4, 0.048, { tiltX: Math.PI / 2 });

  // Low-profile sculpted gunner TADS hand-controller cradle (cleanly below gunner's sightline).
  p.box([0.26, 1.48, -1.62], [0.46, 1.64, -1.44], C.darkSteel);
  for (const dx of [-0.14, 0.14]) {
    p.tube([0.36 + dx * 0.5, 1.54, -1.46], [0.36 + dx, 1.57, -1.40], 0.013, C.gunmetal, 8);
    p.tube([0.36 + dx, 1.55, -1.40], [0.36 + dx, 1.67, -1.40], 0.019, C.rubber, 10);
  }
  // Warning light bezel on glare shield brow.
  for (const x of [-0.36, 0.36]) p.slab([x, 1.822, -1.83], [0.11, 0.022, 0.02], C.black, 0.18);

  group.add(p.mesh(materials.solid, 'cockpit-overlay-helicopter-frame'));

  // Live MFD screen planes.
  const displays = new THREE.Group();
  displays.name = 'cockpit-overlay-helicopter-displays';
  displays.add(
    makeScreenMesh([-0.52, 1.60, -1.916], [0.194, 0.194], materials.screen, RECT.radar, [ATLAS_W, ATLAS_H], { tiltX: 0.1, name: 'heli-mfd-p-left' }),
    makeScreenMesh([-0.24, 1.60, -1.916], [0.194, 0.194], materials.screen, RECT.attitude, [ATLAS_W, ATLAS_H], { tiltX: 0.1, name: 'heli-mfd-p-right' }),
    makeScreenMesh([0, 1.61, -1.911], [0.145, 0.145], materials.screen, RECT.caution, [ATLAS_W, ATLAS_H], { tiltX: 0.1, name: 'heli-mfd-caution' }),
    makeScreenMesh([0.24, 1.60, -1.916], [0.194, 0.194], materials.screen, RECT.ordnance, [ATLAS_W, ATLAS_H], { tiltX: 0.1, name: 'heli-mfd-g-left' }),
    makeScreenMesh([0.52, 1.60, -1.916], [0.194, 0.194], materials.screen, RECT.radar, [ATLAS_W, ATLAS_H], { tiltX: 0.1, name: 'heli-mfd-g-right' }),
  );
  group.add(displays);

  // Pilot HUD combiner glass.
  const hudGlass = new THREE.Mesh(new THREE.PlaneGeometry(0.19, 0.182), materials.glass);
  hudGlass.name = 'cockpit-overlay-helicopter-glass';
  hudGlass.position.set(-0.36, 1.946, -1.902);
  hudGlass.rotation.x = -0.26;
  hudGlass.renderOrder = 3;
  group.add(hudGlass);

  // Warning lamps on glare shield brow.
  for (const x of [-0.36, 0.36]) {
    const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.013), materials.warn);
    lamp.name = `heli-warn-${x < 0 ? 'pilot' : 'gunner'}`;
    lamp.position.set(x, 1.822, -1.818);
    lamp.rotation.x = -0.18;
    group.add(lamp);
  }

  // Animated pilot cyclic stick (aligned to controlAnchors.right [-0.36, 1.6, -1.35]).
  const cyclic = new THREE.Group();
  cyclic.name = 'heli-cyclic';
  cyclic.position.set(-0.36, 1.08, -1.34);
  const cp = createPartBuilder();
  cp.tube([0, 0, 0], [0, 0.48, -0.01], 0.015, C.gunmetal, 10);
  cp.tube([0, 0.44, -0.01], [0, 0.56, -0.01], 0.022, C.rubber, 10);
  cp.box([-0.025, 0.53, -0.028], [0.025, 0.57, 0.012], C.darkSteel);
  cp.ball([0.008, 0.572, 0.002], 0.007, C.red);
  cyclic.add(cp.mesh(materials.solid, 'heli-cyclic-mesh'));
  group.add(cyclic);

  // Animated pilot collective lever (aligned to controlAnchors.left [-0.66, 1.55, -1.0]).
  const collective = new THREE.Group();
  collective.name = 'heli-collective';
  collective.position.set(-0.62, 1.2, -0.72);
  const lp = createPartBuilder();
  lp.tube([0, 0, 0], [-0.04, 0.33, -0.26], 0.016, C.gunmetal, 8);
  lp.tube([-0.04, 0.33, -0.26], [-0.04, 0.36, -0.34], 0.024, C.rubber, 10);
  lp.box([-0.07, 0.34, -0.36], [-0.01, 0.39, -0.31], C.darkSteel);
  collective.add(lp.mesh(materials.solid, 'heli-collective-mesh'));
  group.add(collective);

  const state = { row: null };
  let fallbackClock = 0;

  const update = (row, ctx = null) => {
    state.row = row;
    const now = Number.isFinite(ctx?.time) ? ctx.time : Number.isFinite(ctx?.clock) ? ctx.clock : (fallbackClock += 1 / 60);
    const pitch = clamp(finite(row?.pitch, 0), -0.5, 0.5);
    const roll = clamp(finite(row?.roll, 0), -0.6, 0.6);
    cyclic.rotation.set(pitch * 0.25, 0, -roll * 0.25);
    const climb = clamp(finite(row?.vy, 0) / 14, -0.3, 0.45);
    collective.rotation.x = climb * 0.28;

    const maxHp = vehicleDef(row?.type === 'gunship' ? 'gunship' : 'helicopter')?.hp ?? 650;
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
