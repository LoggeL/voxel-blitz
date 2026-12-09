import * as THREE from '../../vendor/three.module.js';
import { getDandelionMaps } from './dandelion-textures.js';

// SP-9 DANDELION: a stubby cluster-seed launcher, all procedural. Deep
// teal-charcoal housing with bone accents, a fat short barrel flaring to a
// bell muzzle whose face lands exactly on T.muzzle, and a side tube on the
// camera-facing left cradling four violet-cored seed pods. The tube is the
// sole child of `mag` (the generic reload moves it whole); pod visibility is
// the ammo count, synced by syncDandelionPods in actions.js.
// Contracts: only sight parts reach the 0.155 sight line (rear notch ears and
// the front blade/bead top out there); the muzzle tip lands on T.muzzle.
// Photoreal pass: per-build MeshPhysicalMaterials over the canvas PBR maps in
// dandelion-textures.js (singleton textures, never disposed), plus a violet
// fresnel rim on the paint and pod shells. Geometry anchors unchanged.
const SIGHT_HEIGHT = 0.155;
const BONE = 0xd8cfb8;
const TEAL = 0x2f3b3a;
const GUNMETAL = 0x4a5058;
const RUBBER = 0x22252a;
const DARK = 0x1c2126;
const GLOW = 0x9a5cff;
const POD_COUNT = 4;

// Titanfall on-gun ammo counter seat (weapon-display.js): screen centre on the
// top rear of the receiver deck, behind the rear sight; `seat` stands it on
// the surface below and `pod` caps how far the housing sinks into the gun.
export const DISPLAY_MOUNT = Object.freeze({
  x: -0.015, y: 0.135, z: 0.030, w: 0.050, h: 0.040, seat: 'deck', pod: 0.05,
});

function mesh(parent, geometry, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const RIM_CACHE_KEY = 'dandelion-rim-v1';

/**
 * Violet fresnel rim on a physical material. Anchors verified in the vendor
 * three.module.js: the physical fragment shader declares vViewPosition and
 * totalEmissiveRadiance, and `normal` is in scope at emissivemap_fragment.
 */
function rimify(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: new THREE.Color(0x8f7bd8) };
    shader.uniforms.uRimStrength = { value: 0.05 };
    shader.fragmentShader = 'uniform vec3 uRimColor;\nuniform float uRimStrength;\n'
      + shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += uRimColor * pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.0) * uRimStrength;');
  };
  material.customProgramCacheKey = () => RIM_CACHE_KEY;
  return material;
}

/** cylZ with a caller-owned material (kit.cylZ only takes cached colours). */
function cylZMat(parent, radius, length, x, y, z, material, { rTop, rBot, seg = 20 } = {}) {
  const geometry = new THREE.CylinderGeometry(rTop ?? radius, rBot ?? radius, length, seg);
  geometry.rotateX(Math.PI / 2);
  return mesh(parent, geometry, material, x, y, z);
}

/** Same spacing as kit.brakeRings, with a caller-owned material. */
function brakeRingsMat(parent, radius, x, y, zTip, count, gap, ringLength, material) {
  for (let i = 0; i < count; i++) {
    cylZMat(parent, radius, ringLength, x, y,
      zTip + 0.012 + gap * (i + 1) + ringLength * i, material, { seg: 20 });
  }
}

/** Bone stencil lettering on a transparent ground; null keeps headless builds usable. */
function makeStencilTexture() {
  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, 512, 128);
    ctx.fillStyle = '#9a5cff';
    ctx.fillRect(0, 0, 14, 128);
    ctx.fillStyle = '#d8cfb8';
    ctx.font = '700 52px Rajdhani, Arial, sans-serif';
    ctx.fillText('SP-9 DANDELION', 34, 58);
    ctx.fillStyle = '#9a5cff';
    ctx.fillRect(34, 70, 300, 4);
    ctx.fillStyle = 'rgba(216,207,184,0.85)';
    ctx.font = '600 30px Rajdhani, Arial, sans-serif';
    ctx.fillText('40MM SEED LOT 07', 36, 106);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  } catch {
    return null;
  }
}

export function buildDandelion({ kit, T, groups }) {
  const { box } = kit;
  const { body, mag, bolt, trigger, extra } = groups;
  const [mx, axisY, muzzleZ] = T.muzzle;
  body.userData.displayMount = DISPLAY_MOUNT;
  body.userData.sightHeight = SIGHT_HEIGHT;

  // One owned glow material for the pod core bands and the front sight bead;
  // assemble's cache traversal registers it with the rig.
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0x7b4dff, emissive: GLOW, emissiveIntensity: 1.6,
    roughness: 0.35, metalness: 0.1,
  });
  // Photoreal skins: one physical material per surface per build over the
  // shared singleton canvas maps (null headless -> flat fallback colour).
  // bumpScale follows the vendor bump chunk (height derivative x scale); at
  // one wrap per part with low-contrast maps 0.002-0.006 stays conservative,
  // well clear of the imagegen precedent (5e-5 at high repeat).
  const maps = getDandelionMaps();
  const physical = (surface, fallback, params) => new THREE.MeshPhysicalMaterial({
    ...(surface.map ? {} : { color: fallback }),
    map: surface.map, roughnessMap: surface.roughnessMap, bumpMap: surface.bumpMap,
    ...params,
  });
  const paintMat = rimify(physical(maps.paint, TEAL, {
    bumpScale: 0.003, roughness: 1, metalness: 0.22,
    clearcoat: 0.5, clearcoatRoughness: 0.42, envMapIntensity: 1.0, flatShading: false,
  }));
  const barrelMat = physical(maps.barrel, GUNMETAL, {
    bumpScale: 0.002, roughness: 1, metalness: 0.9, envMapIntensity: 1.15,
  });
  const polymerMat = physical(maps.polymer, BONE, {
    bumpScale: 0.0035, roughness: 1, metalness: 0.05,
    clearcoat: 0.15, clearcoatRoughness: 0.5,
  });
  const rubberMat = physical(maps.rubber, RUBBER, {
    bumpScale: 0.006, roughness: 1, metalness: 0,
  });
  const podMat = rimify(physical(maps.pod, 0x17101f, {
    bumpScale: 0.0025, roughness: 1, metalness: 0.1,
    clearcoat: 1, clearcoatRoughness: 0.28,
  }));

  // --- Barrel: fat straight tube out of the housing face, bell flare, brake
  // rings and a smooth crown torus. The bell face and rim front land exactly
  // on muzzleZ; the dark bore disc sits 0.6mm proud of the bell face so it
  // renders over the capped cylinder (negligible tip overshoot).
  cylZMat(body, 0.0485, 0.34, mx, axisY, -0.43, barrelMat, { seg: 28 });
  cylZMat(body, 0.0485, 0.12, mx, axisY, -0.66, paintMat, { rTop: 0.0485, rBot: 0.062, seg: 28 });
  brakeRingsMat(body, 0.063, mx, axisY, muzzleZ, 3, 0.004, 0.010, barrelMat);
  mesh(body, new THREE.TorusGeometry(0.062, 0.005, 10, 36), barrelMat, mx, axisY, muzzleZ + 0.005);
  // Muzzle band where the straight tube meets the bell.
  cylZMat(body, 0.052, 0.016, mx, axisY, -0.60, polymerMat, { seg: 28 });
  // Cooling fins near the muzzle, a weld bead at the barrel/receiver junction,
  // and the dark bore disc inset in the muzzle face.
  for (const z of [-0.48, -0.515, -0.55]) {
    cylZMat(body, 0.0565, 0.006, mx, axisY, z, barrelMat, { seg: 28 });
  }
  mesh(body, new THREE.TorusGeometry(0.0495, 0.004, 8, 28), barrelMat, mx, axisY, -0.30);
  const bore = mesh(body, new THREE.CircleGeometry(0.021, 24), rubberMat, mx, axisY, muzzleZ - 0.0006);
  bore.rotation.y = Math.PI;

  // --- Receiver housing: teal core, bone side slabs, top spine with rail
  // ribs, cooling vents, panel seams, hex screws, and a bottom frame tying
  // the grip to the stock.
  box(body, 0.085, 0.105, 0.32, 0, 0.045, -0.14, TEAL, { mat: paintMat });
  for (const side of [-1, 1]) {
    box(body, 0.006, 0.052, 0.20, side * 0.0455, 0.048, -0.15, BONE, { mat: polymerMat });
    for (const z of [-0.09, -0.16, -0.23]) {
      box(body, 0.004, 0.010, 0.034, side * 0.049, 0.078, z, RUBBER, { mat: rubberMat });
    }
    box(body, 0.004, 0.003, 0.19, side * 0.0495, 0.026, -0.15, RUBBER, { mat: rubberMat });
    box(body, 0.004, 0.048, 0.003, side * 0.0495, 0.048, -0.245, RUBBER, { mat: rubberMat });
  }
  box(body, 0.050, 0.018, 0.30, 0, 0.104, -0.15, GUNMETAL, { mat: barrelMat });
  for (let i = 0; i < 5; i++) {
    box(body, 0.056, 0.006, 0.010, 0, 0.116, -0.05 - i * 0.045, BONE, { mat: polymerMat });
  }
  box(body, 0.052, 0.030, 0.37, 0, -0.020, -0.135, GUNMETAL, { mat: barrelMat });
  // Rear plunger cap on the receiver face, above the stock wrist.
  cylZMat(body, 0.027, 0.028, 0, axisY, 0.030, barrelMat, { seg: 20 });
  cylZMat(body, 0.018, 0.010, 0, axisY, 0.048, polymerMat, { seg: 20 });
  // Six hex screws booking the camera-side plate.
  const hexGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.005, 6);
  hexGeo.rotateZ(Math.PI / 2);
  for (const z of [-0.22, -0.15, -0.08]) {
    for (const y of [0.036, 0.062]) mesh(body, hexGeo, barrelMat, -0.0495, y, z);
  }
  // Stencil plate on the right receiver, 1mm proud of the bone slab.
  const stencilTex = makeStencilTexture();
  if (stencilTex) {
    const plateMat = new THREE.MeshStandardMaterial({
      map: stencilTex, transparent: true, roughness: 0.55, metalness: 0.25,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      depthWrite: false,
    });
    const plate = mesh(body, new THREE.PlaneGeometry(0.095, 0.024), plateMat, 0.0495, 0.048, -0.15);
    plate.name = 'dandelion_stencil';
    plate.rotation.y = Math.PI / 2;
    plate.renderOrder = 2;
  }

  // --- Stock: chunky teal butt with a tapered bone cheek riser (short,
  // narrow, top angled down) and a rubber buttpad.
  box(body, 0.068, 0.085, 0.24, 0, 0.005, 0.13, TEAL, { mat: paintMat });
  box(body, 0.036, 0.020, 0.11, 0, 0.054, 0.10, BONE, { rx: -0.06, mat: polymerMat });
  box(body, 0.075, 0.105, 0.030, 0, -0.002, 0.260, RUBBER, { mat: rubberMat });

  // --- Pistol grip hung raked from the bottom frame (HANDS.mgl.grip) in the
  // knurled rubber, bone baseplate, three finger-groove ridges across its
  // front face; the trigger blade sits just ahead of its top front face.
  box(body, 0.040, 0.115, 0.048, 0, -0.080, -0.300, RUBBER, { rx: -0.25, mat: rubberMat });
  box(body, 0.044, 0.012, 0.052, 0, -0.138, -0.285, BONE, { rx: -0.25, mat: polymerMat });
  for (const [y, z] of [[-0.060, -0.329], [-0.082, -0.3235], [-0.104, -0.318]]) {
    box(body, 0.044, 0.007, 0.006, 0, y, z, RUBBER, { rx: -0.25, mat: rubberMat });
  }
  const guard = mesh(body, new THREE.TorusGeometry(0.028, 0.004, 6, 16, Math.PI),
    barrelMat, 0, -0.015, -0.335);
  guard.rotation.set(0, Math.PI / 2, Math.PI);

  // --- Foregrip under the barrel (HANDS.mgl.support): hanger from the tube,
  // a rubber grip body and a bone cap.
  box(body, 0.030, 0.038, 0.050, 0, 0.010, -0.52, GUNMETAL, { mat: barrelMat });
  box(body, 0.042, 0.085, 0.050, 0, -0.035, -0.52, RUBBER, { rx: 0.12, mat: rubberMat });
  box(body, 0.046, 0.012, 0.054, 0, -0.080, -0.526, BONE, { rx: 0.12, mat: polymerMat });

  // --- Plunger (bolt): a top slider on the spine and a side charging handle
  // (shaft, knurled knob with three groove rings, bone end cap) riding the
  // generic bolt jerk at BOLT_HOME.
  box(bolt, 0.022, 0.012, 0.10, 0, 0.117, -0.045, BONE, { mat: polymerMat });
  box(bolt, 0.045, 0.011, 0.018, -0.058, 0.060, -0.045, GUNMETAL, { mat: barrelMat });
  const knobGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.045, 20);
  knobGeo.rotateZ(Math.PI / 2);
  mesh(bolt, knobGeo, rubberMat, -0.088, 0.060, -0.045);
  const grooveGeo = new THREE.TorusGeometry(0.0145, 0.0018, 6, 20);
  for (const x of [-0.078, -0.088, -0.098]) {
    const groove = mesh(bolt, grooveGeo, barrelMat, x, 0.060, -0.045);
    groove.rotation.y = Math.PI / 2;
  }
  const knobCapGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.006, 20);
  knobCapGeo.rotateZ(Math.PI / 2);
  mesh(bolt, knobCapGeo, polymerMat, -0.1135, 0.060, -0.045);

  // --- Trigger: blade in its own pivoting child group at TRIGGER_Z.
  const triggerGroup = new THREE.Group();
  triggerGroup.position.set(0, -0.010, -0.345);
  triggerGroup.rotation.x = -0.2;
  trigger.add(triggerGroup);
  box(triggerGroup, 0.009, 0.034, 0.011, 0, -0.018, -0.004, DARK, { mat: barrelMat });

  // --- Sights on the 0.155 line: rear notch ears over the spine, front blade
  // with a violet bead on the barrel.
  box(body, 0.044, 0.008, 0.028, 0, 0.117, -0.06, GUNMETAL, { mat: barrelMat });
  for (const side of [-1, 1]) {
    box(body, 0.009, 0.040, 0.007, side * 0.0175, 0.135, -0.06, GUNMETAL, { mat: barrelMat });
  }
  box(body, 0.018, 0.014, 0.024, 0, 0.128, -0.58, GUNMETAL, { mat: barrelMat });
  box(body, 0.005, 0.020, 0.007, 0, 0.145, -0.58, DARK, { mat: rubberMat });
  mesh(body, new THREE.SphereGeometry(0.0065, 10, 8), glowMat, 0, SIGHT_HEIGHT, -0.58);

  // --- Side tube magazine (the sole `mag` child): an open bone cradle on the
  // left flank holding the seed pods exposed to the camera, strapped over the
  // top. Booking rails stay on the receiver; the cradle slides along them.
  const tube = new THREE.Group();
  tube.name = 'dandelion_tube';
  tube.position.set(-0.085, 0.048, -0.40);
  mag.add(tube);
  box(tube, 0.008, 0.058, 0.36, 0.024, 0, 0, BONE, { mat: polymerMat });
  box(tube, 0.052, 0.007, 0.36, 0, -0.0265, 0, BONE, { mat: polymerMat });
  box(tube, 0.006, 0.030, 0.36, -0.024, -0.012, 0, GUNMETAL, { mat: barrelMat });
  for (const z of [-0.18, -0.09, 0, 0.09, 0.18]) {
    box(tube, 0.054, 0.006, 0.014, 0, 0.0245, z, GUNMETAL, { mat: barrelMat });
  }
  for (const z of [-0.12, 0, 0.12]) {
    mesh(tube, new THREE.TorusGeometry(0.031, 0.0035, 8, 28), barrelMat, 0, 0, z);
  }
  cylZMat(tube, 0.028, 0.014, 0, 0, 0.185, barrelMat, { seg: 20 });
  cylZMat(tube, 0.028, 0.014, 0, 0, -0.185, barrelMat, { seg: 20 });
  for (const capZ of [0.185, -0.185]) {
    for (const off of [-0.0035, 0.0035]) {
      mesh(tube, new THREE.TorusGeometry(0.0285, 0.0016, 6, 24), rubberMat, 0, 0, capZ + off);
    }
  }
  // Body-side booking rails the tube books onto (they stay with the receiver
  // while the tube slides rearward off them in the bespoke reload).
  for (const z of [-0.28, -0.52]) {
    box(body, 0.024, 0.018, 0.028, -0.051, 0.048, z, GUNMETAL, { mat: barrelMat });
  }
  // Hinge pin through the rear booking rail, headed outboard (rides the tube).
  const pinGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.055, 14);
  pinGeo.rotateZ(Math.PI / 2);
  mesh(tube, pinGeo, barrelMat, 0.035, 0, 0.12);
  const pinHeadGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.005, 16);
  pinHeadGeo.rotateZ(Math.PI / 2);
  mesh(tube, pinHeadGeo, barrelMat, 0.006, 0, 0.12);
  const pinTipGeo = new THREE.CylinderGeometry(0.010, 0.010, 0.004, 16);
  pinTipGeo.rotateZ(Math.PI / 2);
  mesh(tube, pinTipGeo, polymerMat, 0.064, 0, 0.12);

  // Seed pods laid along the tube, rearmost (feed end) first in pods[]: a
  // glossy violet-black pod-shell bulb, a glowing violet core band, and a
  // cone nose pointing at the muzzle.
  const pods = [];
  const bulbGeo = new THREE.SphereGeometry(0.022, 20, 14);
  const bandGeo = new THREE.CylinderGeometry(0.023, 0.023, 0.013, 20);
  bandGeo.rotateX(Math.PI / 2);
  for (let i = 0; i < POD_COUNT; i++) {
    const pod = new THREE.Group();
    pod.name = `dandelion_pod_${i}`;
    pod.position.set(0, 0, 0.135 - i * 0.09);
    tube.add(pod);
    const bulb = mesh(pod, bulbGeo, podMat, 0, 0, 0.008);
    bulb.scale.set(1, 1, 1.3);
    mesh(pod, bandGeo, glowMat, 0, 0, 0.010);
    cylZMat(pod, 0.0205, 0.024, 0, 0, -0.016, podMat, { seg: 20 });
    cylZMat(pod, 0.0205, 0.026, 0, 0, -0.030, podMat, { rTop: 0.0205, rBot: 0.007, seg: 20 });
    cylZMat(pod, 0.012, 0.008, 0, 0, 0.036, rubberMat, { seg: 16 });
    pods.push(pod);
  }
  tube.userData.homePosition = tube.position.clone();

  extra.userData.dandelion = { tube, pods, glowMats: [glowMat] };
}
