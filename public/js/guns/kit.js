// Shared procedural gun-building resources. Kept independent of defs.js so its fixed export
// surface remains private to the viewmodel facade.
import * as THREE from '../vendor/three.module.js';
import { createBlenderParts, imagegenMap } from '../engine/blender-assets.js';

// Per-silhouette identity palette. These values are part of the visual contract.
export const COL = {
  steel: 0x3c4046, polyDark: 0x22252a, wood: 0x4b3621, amber: 0xff8c1a,
  tan: 0xb09a72, polymer: 0x15171a, blued: 0x2b3038, walnut: 0x5a3d24,
  cerakote: 0x37413a, greenSteel: 0x2e3830, fluteDark: 0x232b25,
  olive: 0x4a5137, parkerized: 0x343a34, gunmetal: 0x454b52,
  brake: 0x24282e, brass: 0xc9a227, shellRed: 0xa33327, flash: 0xffd977,
};

export const GLOW_ACCENT = {
  rifle: 0xffa03c, smg: 0x59e8ff, shotgun: 0xff7433, sniper: 0x7dfcff,
  minigun: 0xff9f32, lmg: 0xffb02e, revolver: 0xff6f45, longarc: 0x35e0ff, rocket: 0xff7a1c,
  lance: 0xc9a2ff, knife: 0xb8c4d4, flamethrower: 0xff7518, glaive: 0xff3fd0,
  bubble: 0x9fe9ff, mgl: 0xa678ff, stinger: 0x9cff6b,
  chargerifle: 0xff5a3c, archer: 0x4ee6ff, thunderbolt: 0x7aa8ff, kraber: 0xffc04a,
  doppler: 0xffa54a,
  selvedge: 0xff985b,
};

// Materials are shared across every rig, while each MaterialCache instance represents one rig's
// ownership. This preserves both cross-rig identity and one reference per material per rig.
const MATERIALS = new Map();
const MATERIAL_REFS = new Map();
const MATERIAL_KEYS = new Map();
const EMPTY_OPTIONS = Object.freeze({});
const TEN_SEGMENTS = Object.freeze({ seg: 10 });

// Gun-space placement of the Blender-authored gloves (HANDS study). The
// geometry is authored glove-local: back of the hand +y, knuckles -z, thumb
// -x, forearm +z. `pose` picks the authored hand, `back` is where the back of
// the hand faces in gun space, `fingers` the wrist-to-knuckle direction
// (orthogonalised against `back`), `offset` a palm-centre nudge from the
// shared anchor sheet. A support glove is the same right-hand geometry
// mirrored in x before this frame applies, so its thumb side is +x_local.
const BLENDER_HAND_STYLES = Object.freeze({
  // Dominant hand on a pistol grip, index reaching along the trigger.
  trigger: { pose: 'trigger', back: [0.90, 0.25, 0.35], fingers: [0.05, 0.40, -0.91], offset: [-0.030, -0.085, -0.010] },
  // A full fist for what has no trigger (the pickaxe stick).
  fist: { pose: 'grip', back: [0.90, 0.25, 0.35], fingers: [0.05, 0.40, -0.91], offset: [-0.030, -0.085, -0.010] },
  // Support hand clamping the fore-end from its near side: knuckles toward the eye, fingers curled over it.
  // (A palm-under cradle disappears behind its own forearm from the eye.)
  cradle: { pose: 'cradle', back: [-0.95, -0.15, 0.25], fingers: [0.20, 0.45, -0.87], offset: [-0.010, -0.010, 0.020] },
  // Support fist around a vertical foregrip or the handle under a launch tube.
  handle: { pose: 'grip', back: [-0.92, 0.16, 0.34], fingers: [-0.06, 0.34, -0.94], offset: [0.030, -0.070, -0.004] },
  // The hidden second glove of guns without a support anchor: it only appears to carry rounds on reload.
  carry: { pose: 'support', back: [-0.60, -0.62, 0.30], fingers: [0.42, 0.70, -0.58], offset: [0.012, -0.028, 0.0] },
});

// Support hands that wrap a vertical handle instead of clamping a fore-end.
const SUPPORT_STYLES = Object.freeze({ glaive: 'handle', bubble: 'handle' });

// Support glove x offsets: how far each fore-end's near face sits from the shared anchor.
const SUPPORT_REACH = Object.freeze({
  smg: -0.020, shotgun: -0.006, sniper: -0.020, lmg: -0.036, minigun: -0.044, selvedge: -0.018,
  flamethrower: 0.012, rocket: -0.022, lance: -0.026, mgl: -0.046, stinger: -0.022, archer: 0.016,
  thunderbolt: 0.012, doppler: 0.004, kraber: -0.002,
});

// Per-weapon palm-centre offsets (gun-local, from the anchor the assembler passes), fitted to each
// model's own fore-end and grip. A role without an entry takes its style's offset.
const BLENDER_HAND_OFFSETS = Object.freeze({
  revolver: { grip: [-0.025, -0.045, 0.0] },
  selvedge: { grip: [-0.010, -0.024, 0.005] },
  knife: { grip: [-0.012, -0.100, 0.050] },
});
// Per-weapon glove scale: the one-handed pick reads as a big fist on a small item.
const BLENDER_HAND_SCALES = Object.freeze({ knife: { grip: 1.3 } });

// Per-weapon basis overrides. The IRON PICK stick leans 20 degrees forward of
// vertical (models/iron-pickaxe.js PICKAXE_TILT), so the fist turns its wrap
// axis onto the stick instead of the raked pistol grip (a 47 degree turn).
const BLENDER_HAND_WEAPON_FRAMES = Object.freeze({
  knife: { grip: { back: [0.926, 0.127, 0.349], fingers: [0.204, -0.333, -0.916] } },
});

// Character-skin palette keys per HANDS material (see cosmetics/skins.js);
// the procedural mitt exposes the same three colours through its palette.
const BLENDER_HAND_PALETTE = Object.freeze({
  'glove leather': 0x22252a, 'ceramic armor': 0x15171a, webbing: 0xb09a72,
});

function handStyle(role, weaponId, carry) {
  if (role === 'grip') return weaponId === 'knife' ? 'fist' : 'trigger';
  return carry ? 'carry' : SUPPORT_STYLES[weaponId] || 'cradle';
}

function orientBlenderHand(group, style, role, weaponId) {
  const frame = BLENDER_HAND_WEAPON_FRAMES[weaponId]?.[role] || BLENDER_HAND_STYLES[style];
  const z = new THREE.Vector3().fromArray(frame.fingers).normalize().negate();
  const y = new THREE.Vector3().fromArray(frame.back);
  y.addScaledVector(z, -y.dot(z)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  const offset = (style !== 'carry' && BLENDER_HAND_OFFSETS[weaponId]?.[role]) || BLENDER_HAND_STYLES[style].offset;
  group.position.x += style === 'cradle' ? SUPPORT_REACH[weaponId] ?? offset[0] : offset[0];
  group.position.y += offset[1];
  group.position.z += offset[2];
}

function refMaterial(material, sharedMaterials) {
  if (!MATERIAL_REFS.has(material) || sharedMaterials.has(material)) return;
  sharedMaterials.add(material);
  MATERIAL_REFS.set(material, MATERIAL_REFS.get(material) + 1);
}

export class MaterialCache {
  constructor() {
    this.sharedMaterials = new Set();
  }

  mat(hex, rough = 0.78, metal = 0.22) {
    const key = hex + '|' + rough + '|' + metal;
    let material = MATERIALS.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: hex,
        flatShading: true,
        roughness: rough,
        metalness: metal,
      });
      MATERIALS.set(key, material);
      MATERIAL_REFS.set(material, 0);
      MATERIAL_KEYS.set(material, key);
    }
    return material;
  }

  /** Register all cached materials in a newly built model, once for this rig. */
  refModel(root, sharedMaterials = this.sharedMaterials) {
    root.traverse((object) => {
      if (Array.isArray(object.material)) {
        for (const material of object.material) refMaterial(material, sharedMaterials);
      } else {
        refMaterial(object.material, sharedMaterials);
      }
    });
    return sharedMaterials;
  }

  /** Release a rig's cached-material ownership. Safe to call repeatedly after the Set is cleared. */
  releaseRig(sharedMaterials = this.sharedMaterials) {
    for (const material of sharedMaterials) {
      const refs = MATERIAL_REFS.get(material);
      if (refs > 1) {
        MATERIAL_REFS.set(material, refs - 1);
        continue;
      }
      if (refs === undefined) continue;
      MATERIALS.delete(MATERIAL_KEYS.get(material));
      MATERIAL_REFS.delete(material);
      MATERIAL_KEYS.delete(material);
      material.dispose();
    }
    sharedMaterials.clear();
  }
}

/** Create the procedural primitives bound to one rig's material owner. */
export function makeKit(cache) {
  const mat = (hex, rough = 0.78, metal = 0.22) => cache.mat(hex, rough, metal);

  /** One rig owns the mutable material; the decoded ImageGen map belongs to the page. */
  function imagegenMat(name, color, rough = 0.78, metal = 0.22) {
    const map = imagegenMap(name);
    const material = new THREE.MeshStandardMaterial({
      color: map ? 0xffffff : color,
      flatShading: true,
      roughness: rough,
      metalness: metal,
      map,
      bumpMap: map,
      bumpScale: map ? 0.00005 : 0,
    });
    material.name = name;
    material.userData.paletteColor = color;
    material.userData.imagegenTexture = name;
    return material;
  }

  function box(parent, w, h, d, x, y, z, color, options = EMPTY_OPTIONS) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      options.mat || cache.mat(color, options.rg ?? 0.78, options.mt ?? 0.22),
    );
    mesh.position.set(x, y, z);
    if (options.rx) mesh.rotation.x = options.rx;
    if (options.ry) mesh.rotation.y = options.ry;
    if (options.rz) mesh.rotation.z = options.rz;
    parent.add(mesh);
    return mesh;
  }

  /** Cylinder aligned to local Z (the bore direction). */
  function cylZ(parent, radius, length, x, y, z, color, options = EMPTY_OPTIONS) {
    const geometry = new THREE.CylinderGeometry(
      options.rTop ?? radius,
      options.rBot ?? radius,
      length,
      options.seg ?? 10,
      1,
      options.open === true,
    );
    geometry.rotateX(Math.PI / 2);
    const mesh = new THREE.Mesh(
      geometry,
      cache.mat(color, options.rg ?? 0.65, options.mt ?? 0.45),
    );
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  function brakeRings(parent, radius, x, y, zTip, count, gap, ringLength, color) {
    for (let i = 0; i < count; i++) {
      const z = zTip + 0.012 + gap * (i + 1) + ringLength * i;
      cylZ(parent, radius, ringLength, x, y, z, color ?? COL.brake, TEN_SEGMENTS);
    }
  }

  /**
   * Build a readable rear notch and front blade around one shared sight line.
   * `height` is the local-space aim point; ADS profiles place that point on the camera axis.
   */
  function ironSights(parent, {
    rearZ,
    frontZ,
    height,
    width = 0.046,
    gap = 0.014,
    color = COL.polyDark,
    accent = COL.amber,
  }) {
    parent.userData.sightHeight = height;
    const sights = new THREE.Group(); sights.name = "factory-optic";
    parent.add(sights); parent = sights;
    const earWidth = Math.max(0.008, (width - gap) / 2);
    const earX = gap / 2 + earWidth / 2;
    const earHeight = 0.032;
    const bladeHeight = 0.030;
    box(parent, width, 0.008, 0.018, 0, height - earHeight, rearZ, color);
    box(parent, earWidth, earHeight, 0.018, -earX, height - earHeight / 2, rearZ, color);
    box(parent, earWidth, earHeight, 0.018, earX, height - earHeight / 2, rearZ, color);
    box(parent, 0.030, 0.008, 0.014, 0, height - bladeHeight, frontZ, color);
    box(parent, 0.008, bladeHeight, 0.014, 0, height - bladeHeight / 2, frontZ, accent);
  }

  /** Static glove pose: deliberately no runtime IK or per-frame work. `kind` is the hand's role. */
  function glove(parent, anchorX, anchorY, anchorZ, kind, mirror, weaponId = null, { carry = false } = {}) {
    const group = new THREE.Group();
    group.position.set(anchorX, anchorY, anchorZ);
    group.rotation.set(
      kind === 'support' ? -1.35 : -1.15,
      mirror * 0.22,
      kind === 'support' ? 0.15 : 0.05,
    );
    const role = kind === 'support' ? 'support' : 'grip';
    const style = handStyle(role, weaponId, carry);
    const { pose } = BLENDER_HAND_STYLES[style];
    const blenderNode = createBlenderParts('hands', { names: [pose] })?.[pose];
    if (blenderNode) {
      // Blender-authored glove hand: the meshes are cloned straight in and the
      // group takes the pose's own gun-space basis instead of the mitt's
      // Euler angles. Negative X scale mirrors the right-hand pose for the
      // left hand (three.js flips frontFace for negative determinants). The
      // delivered materials stay as exported (their maps and tints are the
      // design); only the skin-palette key is attached so character skins can
      // recolour leather, armor and webbing exactly like the mitt. The
      // procedural body below stays as the offline fallback. The meshes live
      // inside the hand group, so remote-avatar hiding is unaffected.
      group.userData.blenderAsset = 'hands';
      group.userData.handPose = pose;
      if (mirror < 0) group.scale.x = -1;
      group.scale.multiplyScalar(BLENDER_HAND_SCALES[weaponId]?.[role] || 1);
      orientBlenderHand(group, style, role, weaponId);
      for (const mesh of blenderNode.children) {
        for (const material of [].concat(mesh.material)) {
          const key = BLENDER_HAND_PALETTE[material.userData.partMaterial];
          if (key !== undefined) material.userData.paletteColor = key;
        }
      }
      group.add(...blenderNode.children);
      parent.add(group);
      return group;
    }
    box(group, 0.05, 0.03, 0.06, 0, 0, 0, COL.polyDark, { rg: 0.9, mt: 0.05 });
    for (let i = 0; i < 3; i++) {
      box(
        group,
        0.011,
        0.011,
        0.045,
        (i - 1) * 0.014 * mirror,
        -0.014,
        -0.035 + i * 0.004 * mirror,
        COL.polymer,
        { rg: 0.95, mt: 0.02 },
      );
    }
    box(group, 0.014, 0.012, 0.032, mirror * -0.024, -0.004, 0.012, COL.polymer);
    box(group, 0.052, 0.02, 0.02, 0, 0.004, 0.036, COL.tan, { rg: 0.95, mt: 0.03 });
    // Forearm: wrist plus a short tapered sleeve from the cuff toward the
    // elbow (gun-space down-back). The hand group is pitched steeply, so local
    // +z points skyward — aim a subgroup along the true elbow direction
    // instead. Lives inside the hand group, so remote avatars (which hide
    // hand_l/hand_r) are unaffected; the assemble glove-map pass textures it
    // like the mitt. Static geometry only.
    const elbow = new THREE.Vector3(0, -0.85, 0.5).normalize()
      .applyQuaternion(new THREE.Quaternion().setFromEuler(group.rotation).invert());
    const arm = new THREE.Group();
    arm.position.set(0, 0.004, 0.036);
    arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), elbow);
    box(arm, 0.044, 0.024, 0.04, 0, 0, 0.02, COL.polyDark, { rg: 0.9, mt: 0.05 });
    box(arm, 0.054, 0.032, 0.11, 0, 0, 0.085, COL.tan, { rg: 0.95, mt: 0.03 });
    box(arm, 0.056, 0.034, 0.022, 0, 0, 0.145, COL.polyDark, { rg: 0.9, mt: 0.05 });
    group.add(arm);
    parent.add(group);
    return group;
  }

  // mat is exposed to builders that need a cached material for a custom THREE primitive.
  return { mat, imagegenMat, box, cylZ, brakeRings, glove, ironSights };
}

const FX_VERTEX_SHADER = `varying vec3 vN; varying vec3 vW;
void main(){
  vN = normalize(normalMatrix * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vW = wp.xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FX_FRAGMENT_SHADER = `uniform float uGlow; uniform float uHeat; uniform float uT;
uniform vec3 uAccent; uniform vec3 uBase;
varying vec3 vN; varying vec3 vW;
void main(){
  float rim = pow(1.0 - abs(normalize(vN).z), 1.5) * 0.35;
  vec3 col = uBase * 0.2 + uAccent * (uGlow * (0.75 + rim));
  float shim = 0.60 + 0.40 * sin(uT * 22.0 + vW.y * 140.0);
  vec3 ember = mix(vec3(0.02, 0.0, 0.0), vec3(0.85, 0.12, 0.03), clamp(uHeat * shim, 0.0, 1.0));
  col += ember * uHeat;
  gl_FragColor = vec4(col, clamp(uGlow + uHeat, 0.0, 1.0));
}`;

export function makeFx(id, accent = GLOW_ACCENT[id]) {
  const uniforms = {
    uGlow: { value: 0 },
    uHeat: { value: 0 },
    uT: { value: 0 },
    uAccent: { value: new THREE.Color(accent) },
    uBase: { value: new THREE.Color(COL.polyDark) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FX_VERTEX_SHADER,
    fragmentShader: FX_FRAGMENT_SHADER,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return { uniforms, material };
}

// Muzzle-flash pixel atlas: FLASH_FRAMES columns of 32 px cells, row 0 the front star
// (plane A, across the bore) and row 1 the side plume (plane B, along the bore, base at
// v=0). Palette levels are sRGB: 1 orange rim, 2 amber, 3 near-white core.
export const FLASH_FRAMES = 4;
const FLASH_CELL = 32;
// Neutral linear gain applied to the atlas. The palette is authored against it so
// only the core lands above 1.0 (~2.6, 2.4, 2.05: it blooms on HDR tiers); the amber
// (~1.55, 0.65, 0.1) and rim (~0.95, 0.22, 0.03) keep their hue through the
// highlight roll-off instead of washing pink. LDR tiers clip to white/amber/orange.
export const FLASH_GAIN = 2.6;
const FLASH_PALETTE = [null, [163, 82, 25, 190], [203, 137, 55, 230], [255, 246, 230, 255]];
// Per frame: core radius, 4 axis spike lengths, 4 diagonal spike lengths, plume length,
// plume belly, prong height. Hand-picked so consecutive shots never repeat a silhouette.
const FLASH_SHAPES = [
  [2.6, [14, 11, 15, 12], [10, 7, 11, 6], 29, 5.0, 9],
  [3.2, [12, 15, 11, 14], [7, 11, 6, 10], 24, 6.0, 6],
  [2.2, [15, 13, 13, 15], [11, 6, 9, 8], 31, 4.0, 12],
  [3.0, [13, 14, 15, 11], [6, 10, 10, 7], 27, 5.5, 8],
];
let flashAtlas = null;

/** RGBA8 pixels of the flash atlas; pure so tools can dump or hash it. */
export function flashAtlasPixels() {
  const width = FLASH_CELL * FLASH_FRAMES;
  const height = FLASH_CELL * 2;
  const levels = new Uint8Array(width * height);
  const mark = (x, y, level) => {
    const index = y * width + x;
    if (level > levels[index]) levels[index] = level;
  };
  const level = v => (v > 0.6 ? 3 : v > 0.3 ? 2 : v > 0.05 ? 1 : 0);
  const half = FLASH_CELL / 2 - 0.5;
  for (let frame = 0; frame < FLASH_FRAMES; frame++) {
    const [core, axes, diagonals, plumeLength, belly, prong] = FLASH_SHAPES[frame];
    const x0 = frame * FLASH_CELL;
    for (let y = 0; y < FLASH_CELL; y++) {
      for (let x = 0; x < FLASH_CELL; x++) {
        // Front star: hot core plus tapering spikes on the axes and diagonals.
        const dx = x - half;
        const dy = y - half;
        const radius = Math.hypot(dx, dy);
        let v = 1.05 - radius / (core * 1.35);
        for (let spike = 0; spike < 8; spike++) {
          const angle = spike * Math.PI / 4;
          const length = spike % 2 ? diagonals[spike >> 1] : axes[spike >> 1];
          const along = dx * Math.cos(angle) + dy * Math.sin(angle);
          if (along <= 0 || along >= length) continue;
          const across = Math.abs(-dx * Math.sin(angle) + dy * Math.cos(angle));
          const taper = 1 - along / length;
          const halfWidth = 0.6 + (spike % 2 ? 1.0 : 1.5) * taper;
          if (across < halfWidth) v = Math.max(v, taper * (spike % 2 ? 0.8 : 1.1) - across / halfWidth * 0.3 + 0.08);
        }
        mark(x0 + x, y, level(v));
        // Side plume: a tongue that bellies out past the crown, then tapers to a point,
        // with a pair of short prongs raking forward off the crown.
        const along = y / plumeLength;
        let p = 0;
        if (along < 1) {
          const bellyAt = 0.28;
          const profile = along < bellyAt
            ? 2.2 + (belly - 2.2) * (along / bellyAt)
            : belly * (1 - (along - bellyAt) / (1 - bellyAt)) ** 0.8;
          const across = Math.abs(dx);
          if (across < profile + 0.5) p = (1 - along * 0.85) * (1.1 - across / (profile + 0.5) * 0.7);
        }
        const prongAlong = y - prong;
        if (prongAlong > 0 && prongAlong < 9) {
          const offset = Math.abs(Math.abs(dx) - (belly + 0.5 + prongAlong * 0.55));
          if (offset < 1.1 - prongAlong / 10) p = Math.max(p, 0.28 - prongAlong * 0.02);
        }
        mark(x0 + x, FLASH_CELL + y, level(p));
      }
    }
  }
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < levels.length; i++) {
    const color = FLASH_PALETTE[levels[i]];
    if (color) pixels.set(color, i * 4);
  }
  return { pixels, width, height };
}

/** The one shared flash atlas (page-owned; clones and the world flash batch sample it). */
export function flashAtlasTexture() {
  if (flashAtlas) return flashAtlas;
  const { pixels, width, height } = flashAtlasPixels();
  flashAtlas = new THREE.DataTexture(pixels, width, height);
  flashAtlas.colorSpace = THREE.SRGBColorSpace;
  flashAtlas.magFilter = THREE.NearestFilter;
  flashAtlas.minFilter = THREE.LinearFilter;
  flashAtlas.userData.pageOwned = true;
  flashAtlas.needsUpdate = true;
  return flashAtlas;
}

/**
 * Two additive planes on one flash group, local -z along the bore: plane A the front
 * star across the bore, plane B a cross plane along the bore rolled toward the eye.
 * Each plane owns a clone of the shared atlas (one GPU upload) so frames are UV offsets
 * only; `pose()` changes uniforms, never the program.
 */
export function makeFlash() {
  const group = new THREE.Group();
  const atlas = flashAtlasTexture();
  const makePlane = (geometry, row) => {
    const map = atlas.clone();
    // clone() copies userData; the clone belongs to this gun, so gun disposal
    // must release it (the shared Source stays alive through the page-owned atlas).
    delete map.userData.pageOwned;
    map.repeat.set(1 / FLASH_FRAMES, 0.5);
    map.offset.set(0, row * 0.5);
    return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      color: new THREE.Color().setScalar(FLASH_GAIN),
      map,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      // Additive needs no back-then-front split: one draw and one program per plane.
      forceSinglePass: true,
      toneMapped: false,
    }));
  };
  // Star: a hand-width ahead of the crown so suppressors and brakes never swallow it.
  const starGeometry = new THREE.PlaneGeometry(0.26, 0.26);
  starGeometry.translate(0, 0, -0.025);
  const first = makePlane(starGeometry, 0);
  // Plume: XY plane laid into XZ (normal +y), base at the crown, tip forward.
  const plumeGeometry = new THREE.PlaneGeometry(0.11, 0.32);
  plumeGeometry.rotateX(-Math.PI / 2);
  plumeGeometry.translate(0, 0, -0.155);
  const second = makePlane(plumeGeometry, 1);
  // Default roll stands the plume upright so a third-person barrel shows it side-on.
  second.rotation.z = Math.PI / 2;
  group.add(first);
  group.add(second);
  const light = new THREE.PointLight(COL.flash, 0, 6);
  // Illumination is copied into the fixed scene pool; this source never renders.
  light.visible = false;
  group.add(light);
  group.visible = false;
  const pose = (frame, spin, plumeRoll = Math.PI / 2) => {
    const column = ((frame % FLASH_FRAMES) + FLASH_FRAMES) % FLASH_FRAMES / FLASH_FRAMES;
    first.material.map.offset.x = column;
    second.material.map.offset.x = column;
    first.rotation.z = spin;
    second.rotation.z = plumeRoll;
  };
  return { grp: group, mats: [first.material, second.material], light, planes: [first, second], pose };
}

/** Procedural circle-and-mildot texture; null keeps headless model construction usable. */
export function makeReticleTexture() {
  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.clearRect(0, 0, 64, 64);
    context.strokeStyle = 'rgba(136,255,204,0.55)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(32, 32, 22, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = 'rgba(136,255,204,0.65)';
    const dotX = [32, 32, 18, 46];
    const dotY = [18, 46, 32, 32];
    for (let i = 0; i < 4; i++) {
      context.beginPath();
      context.arc(dotX[i], dotY[i], 1.6, 0, Math.PI * 2);
      context.fill();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.minFilter = THREE.LinearFilter;
    texture.generateMipmaps = false;
    return texture;
  } catch (_error) {
    return null;
  }
}
