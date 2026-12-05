import { clearGunCosmetics } from '../cosmetics/skins.js';
// Model registry and shared first-person gun composition root.
import * as THREE from '../vendor/three.module.js';
import { disposeObjectTrees } from '../engine/dispose.js';
import { imagegenMap } from '../engine/blender-assets.js';
import { HANDS, timerFor } from './defs.js';
import { makeFlash, makeFx, makeKit } from './kit.js';
import {
  BARREL_R,
  BOLT_HOME,
  BREACH_Z,
  HIP,
  PUMP_REST,
} from './models/common.js';
import { build as buildRifle } from './models/rifle.js';
import { build as buildSmg } from './models/smg.js';
import { build as buildShotgun } from './models/shotgun.js';
import { build as buildSniper } from './models/sniper.js';
import { build as buildMinigun } from './models/minigun.js';
import { build as buildLmg } from './models/lmg.js';
import { build as buildRevolver } from './models/revolver.js';
import { build as buildLongarc } from './models/longarc.js';
import { build as buildRocket } from './models/rocket.js';
import { build as buildLance } from './models/lance.js';
import { build as buildFlamethrower } from './models/flamethrower.js';
import { build as buildKnife } from './models/knife.js';
import { build as buildGlaive } from './models/glaive.js';
import { build as buildBubble } from './models/bubble.js';
import { buildSkipjack } from './models/skipjack.js';
import { build as buildStinger } from './models/stinger.js';
import { build as buildChargerifle } from './models/chargerifle.js';
import { build as buildArcher } from './models/archer.js';
import { build as buildThunderbolt } from './models/thunderbolt.js';
import { build as buildKraber } from './models/kraber.js';
import { build as buildDoppler } from './models/doppler.js';
import { build as buildSelvedge } from './models/selvedge.js';

const MODELS = Object.freeze({
  rifle: buildRifle,
  smg: buildSmg,
  shotgun: buildShotgun,
  sniper: buildSniper,
  lmg: buildLmg,
  minigun: buildMinigun,
  revolver: buildRevolver,
  longarc: buildLongarc,
  rocket: buildRocket,
  lance: buildLance,
  knife: buildKnife,
  flamethrower: buildFlamethrower,
  glaive: buildGlaive,
  bubble: buildBubble,
  mgl: buildSkipjack,
  stinger: buildStinger,
  chargerifle: buildChargerifle,
  archer: buildArcher,
  thunderbolt: buildThunderbolt,
  kraber: buildKraber,
  doppler: buildDoppler,
  selvedge: buildSelvedge,
});

// First-person only: the SMG's short barrel shroud takes a support glove on screen. The shared
// anchor sheet keeps it one-handed for remote avatars and their hitboxes (shared/avatar-hands.js).
const VIEW_SUPPORT = Object.freeze({ smg: { x: -0.045, y: 0.0, z: -0.285, on: 'body' } });

/**
 * Melee bundles have no ballistic muzzle flash, but the flash object is part of the model
 * contract: the rig (revealFlash/flashOff/_decayFx), the avatar mount, and HUD capture all
 * dereference `flash.grp/mats/light` unconditionally. A stub with an empty group and an
 * inert light stand-in keeps every consumer honest while never rendering anything.
 */
function makeInertFlash() {
  return { grp: new THREE.Group(), mats: [], light: { intensity: 0 } };
}

/**
 * Assemble one model bundle. MaterialCache is rig-owned; registering the completed hierarchy
 * preserves one shared-material reference per rig even when every model is built lazily.
 * `lod: 'world'` asks a builder for its reduced third-person mesh where it ships one
 * (the SP-2 DOPPLER); every other builder ignores it.
 */
export function buildGun(id, cache, { lod = null } = {}) {
  const buildModel = MODELS[id];
  if (!buildModel) throw new RangeError(`Unknown gun model: ${id}`);
  if (!cache || typeof cache.refModel !== 'function') {
    throw new TypeError('buildGun requires a MaterialCache');
  }

  const T = timerFor(id);
  const melee = T.melee === true;
  const hands = HANDS[id];
  const kit = makeKit(cache);
  const root = new THREE.Group();
  root.name = `gun_${id}`;

  const body = new THREE.Group();
  body.name = 'body';
  const mag = new THREE.Group();
  mag.name = 'mag';
  const bolt = new THREE.Group();
  bolt.name = 'bolt';
  const trigger = new THREE.Group();
  trigger.name = 'triggerGroup';
  const pump = id === 'shotgun' ? new THREE.Group() : null;
  if (pump) pump.name = 'pump';
  const extra = new THREE.Group();
  extra.userData.cartridges = [];

  buildModel({
    kit,
    T,
    groups: { body, mag, bolt, pump, trigger, extra },
    lod,
  });

  const muzzleMarker = new THREE.Object3D();
  muzzleMarker.name = 'muzzle';
  muzzleMarker.position.set(T.muzzle[0], T.muzzle[1], T.muzzle[2]);
  body.add(muzzleMarker);

  // TB-4 discharges through its arc cage; a powder-flash sprite hides the orb.
  const flash = melee || id === 'thunderbolt' || id === 'selvedge' ? makeInertFlash() : makeFlash();
  flash.grp.position.copy(muzzleMarker.position).add(new THREE.Vector3(0, 0, -0.01));
  body.add(flash.grp);

  const fx = makeFx(id);
  const uni = fx.uniforms;
  const glow = fx.material;
  // The glaive's bolt is the open flywheel drum and the bubble's plunger sits outside
  // any receiver: nothing would hide the cap there. SKIPJACK's closed chamber has only
  // the external charging pawl; its rounded stock would leave the cap in plain view.
  // ARCHER opens the receiver during loading; a generic cap would fill its trough.
  // FURNACE's open stock likewise exposes it; heat belongs to its six barrels.
  // VOLTLANCE uses its fitted induction strips; the cap floats beside PIKE's open rail.
  // DOPPLER's carrier is seen through its ejection window; a cap would hang in the open frame.
  if (!melee && id !== 'selvedge' && id !== 'doppler' && id !== 'revolver' && id !== 'glaive' && id !== 'bubble' && id !== 'mgl' && id !== 'thunderbolt' && id !== 'archer' && id !== 'stinger' && id !== 'minigun' && id !== 'lance' && id !== 'rocket') {
    const capZ = BOLT_HOME[id];
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.012), glow);
    cap.name = 'bolt_glow';
    cap.position.set(-0.02, 0.07, capZ + 0.052);
    bolt.add(cap);
  }

  // The minigun heats its rotating barrels, and TB-4 pulses its open arc cage.
  // A central sleeve would fill either open mechanism with a glowing rod.
  if (!melee && id !== 'minigun' && id !== 'thunderbolt' && id !== 'selvedge') {
    const span = (T.heatLen[1] - T.heatLen[0]) * T.barrelLen;
    const startZ = BREACH_Z[id] - T.heatLen[0] * T.barrelLen;
    const heatGeometry = new THREE.CylinderGeometry(
      BARREL_R[id], BARREL_R[id], span, 10, 1, true,
    );
    heatGeometry.rotateX(Math.PI / 2);
    const heat = new THREE.Mesh(heatGeometry, glow);
    heat.position.set(T.muzzle[0], T.muzzle[1], startZ - span / 2);
    // The AX-9 exchanges the whole launch tube, including its scorched mouth.
    (id === 'stinger' ? mag : body).add(heat);
  }

  const rightHand = kit.glove(
    body,
    hands.grip.x - 0.005,
    hands.grip.y - 0.01,
    hands.grip.z,
    'grip',
    1,
    id,
  );
  rightHand.name = 'hand_r';
  const support = hands.support || VIEW_SUPPORT[id] || null;
  if (support) {
    const target = support.on === 'pump' && pump ? pump : body;
    const lx = support.x - (target === pump ? PUMP_REST.x : 0);
    const ly = support.y - (target === pump ? PUMP_REST.y : 0);
    const lz = support.z - (target === pump ? PUMP_REST.z : 0);
    const leftHand = kit.glove(target, lx, ly, lz, 'support', -1, id);
    leftHand.name = 'hand_l';
  } else if (!melee) {
    const leftHand = kit.glove(extra, -0.10, -0.12, -0.14, 'support', -1, id, { carry: true });
    leftHand.name = 'hand_l';
    leftHand.visible = false;
  }

  root.add(body);
  root.add(mag);
  root.add(bolt);
  root.add(trigger);
  root.add(extra);
  if (pump) root.add(pump);
  // Register the kit palette before replacing hand materials with owned copies.
  // This gives even hand-only cached colors an owner that will release them.
  cache.refModel(root);
  if (imagegenMap('worn-rubber')) {
    const gloveMaterials = new Map();
    for (const name of ['hand_l', 'hand_r']) root.getObjectByName(name)?.traverse(object => {
      // Blender-authored gloves ship their own maps, tints and palette keys.
      if (object.userData.blenderAsset === 'hands') return;
      if (object.parent?.userData.blenderAsset === 'hands') return;
      const original = object.material;
      if (!original?.color) return;
      if (!gloveMaterials.has(original)) {
        const material = original.clone();
        material.userData.paletteColor = original.color.getHex();
        material.map = imagegenMap(material.userData.paletteColor === 0xb09a72 ? 'tan-webbing' : 'worn-rubber');
        material.color.setHex(0xffffff);
        gloveMaterials.set(original, material);
      }
      object.material = gloveMaterials.get(original);
    });
  }
  cache.refModel(root);

  return {
    root,
    body,
    mag,
    bolt,
    pump,
    triggerGroup: trigger,
    extra,
    muzzleMarker,
    flash,
    uni,
    T,
    magazines: mag.children.length,
    conditionPhase:
      (id.charCodeAt(0) * 0.017 + id.charCodeAt(id.length - 1) * 0.031) % (Math.PI * 2),
    pivotCam: new THREE.Vector3(
      (T.hipOffset || HIP).x + hands.grip.x,
      (T.hipOffset || HIP).y + hands.grip.y,
      (T.hipOffset || HIP).z + hands.grip.z,
    ),
  };
}

/** Dispose one rig owner's built gun bundles without releasing shared materials twice. */
export function disposeGunModels(models, cache) {
  const bundles = Array.isArray(models) ? models : Object.values(models || {});
  for (const bundle of bundles) if (bundle) clearGunCosmetics(bundle);
  disposeObjectTrees(bundles.map(bundle => bundle?.root), { excludedMaterials: cache?.sharedMaterials });
  for (const bundle of bundles) {
    bundle?.root?.removeFromParent();
    bundle?.root?.clear();
  }
  cache?.releaseRig();
}
