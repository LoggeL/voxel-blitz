import * as THREE from '../vendor/three.module.js';
import { WEAPONS } from '../../../shared/combatmath.js';
import { weaponWithAttachments } from '../../../shared/weapon-attachments.js';
import { findWeaponCaptureShot } from '../../../shared/weapon-capture-shots.js';
import { ImpactFX } from '../weapons/impacts.js';
import { ChunkStore } from '../engine/chunks.js';
import { buildAtlas } from '../engine/atlas.js';
import { RailBeamFX } from '../weapons/rail-beam.js';
import { FlameFX } from '../weapons/flame.js';
import { Effects } from '../weapons/effects.js';
import { ViewmodelRig } from '../guns/viewmodel.js';
import { buildGun } from '../guns/assemble.js';
import { MaterialCache } from '../guns/kit.js';
import { quarryProfile, canQuarryBlock } from '../../../shared/quarry-rules.js';
import { BRICK } from '../../../shared/world/blocks.js';
import { QuarryMotion } from '../guns/quarry-presentation.js';
import { PICKAXE_LIFT_AT, PICKAXE_STRIKE_AT, PICKAXE_SWING_SECONDS } from '../guns/pickaxe-swing.js';
import { createSniperScope, updateScopeOptics } from '../ui/sniper-scope.js';
import { TracerFX } from '../weapons/ballistics.js';
import { ballisticProfile } from '../../../shared/bullet-ballistics.js';

const params = new URLSearchParams(location.search);
const weapon = params.get('weapon') || 'rifle';
const state = params.get('state') || 'held';
const angle = params.get('angle');
const shot = findWeaponCaptureShot(weapon, state);

if (!shot) throw new Error(`unknown weapon capture: ${weapon}/${state}`);
if (angle && (!['quarry', 'stinger', 'rocket'].includes(weapon) || !['held', 'quarry-loaded'].includes(state) ||
  !['hero', 'front', 'left', 'right', 'rear', 'top'].includes(angle))) {
  throw new Error(`unknown weapon inspection angle: ${weapon}/${state}/${angle}`);
}

const canvas = document.getElementById('capture');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
const weaponDef = weaponWithAttachments(WEAPONS[weapon], {
  optic: params.get('optic'), grip: params.get('grip'), counter: params.get('counter'),
});

const camera = new THREE.PerspectiveCamera(
  state === 'scoped' || state === 'quarry-scoped' ? weaponDef.adsFov : 75,
  innerWidth / innerHeight,
  0.01,
  100,
);
camera.position.set(0, 1.62, 0);
camera.lookAt(0, 1.62, -10);
camera.updateProjectionMatrix();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x263c52);
scene.fog = new THREE.Fog(0x263c52, 12, 28);
scene.add(camera);
scene.add(new THREE.HemisphereLight(0xc9e0ff, 0x463a30, 0.75));
const keyLight = new THREE.DirectionalLight(0xfff0d8, 1.65);
keyLight.position.set(-3, 6, 4);
scene.add(keyLight);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 30),
  new THREE.MeshStandardMaterial({ color: 0x334a55, roughness: 0.92, metalness: 0.04 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.set(0, 0, -8);
scene.add(floor);

const backstop = new THREE.Mesh(
  new THREE.BoxGeometry(18, 8, 0.25),
  new THREE.MeshStandardMaterial({ color: 0x536778, roughness: 0.82, metalness: 0.18 }),
);
backstop.position.set(0, 3.5, -16);
scene.add(backstop);

const targetMaterial = new THREE.MeshBasicMaterial({ color: 0xffa031 });
for (const [width, height, x, y] of [
  [1.8, 0.08, 0, 1.62],
  [0.08, 1.8, 0, 1.62],
  [0.55, 0.55, 0, 1.62],
]) {
  const marker = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.04), targetMaterial);
  marker.position.set(x, y, -15.82);
  scene.add(marker);
}

const inspectionFill = new THREE.PointLight(0xfff1dc, 2.4, 3.5, 1.4);
inspectionFill.position.set(-0.35, 0.45, 0.25);
camera.add(inspectionFill);

const rig = new ViewmodelRig(camera);
rig.setWeapon(state.startsWith('swap-') ? (weapon === 'rifle' ? 'revolver' : 'rifle') : weapon);
const ammoPreview = Number(params.get('ammo'));
const requestedBlock = Number(params.get('block'));
const quarryBlock = canQuarryBlock(requestedBlock) ? requestedBlock : BRICK;
const quarryLoaded = state === 'quarry-loaded' || state === 'quarry-scoped' || state === 'quarry-flight';
const previewMag = state === 'empty' ? 0 : params.has('ammo') && Number.isFinite(ammoPreview)
  ? Math.max(0, Math.min(WEAPONS[weapon].magSize, Math.trunc(ammoPreview)))
  : weapon === 'quarry' && state.startsWith('reload-') ? 0 : WEAPONS[weapon].magSize - Number(quarryLoaded);
if (weapon === 'quarry') rig.setQuarry({ mag: previewMag });
if (weapon === 'stinger') {
  rig.setStinger({ mag: state === 'empty' || state.startsWith('reload-') ? 0 : 1,
    lockProgress: state === 'lock-acquire' ? 0.6 : state === 'lock-ready' || state === 'scoped' ? 1 : 0,
    reloading: state.startsWith('reload-') });
}
if (weapon === 'rocket') {
  rig.setRocket({ mag: state === 'empty' || state.startsWith('reload-') ? 0 : 1 });
}

const stablePose = Object.freeze({
  weaponDef,
  speed: 0,
  vaulting: state === 'vaulting',
  grounded: true,
  aimSwayScale: 0,
});
switch (state) {
  case 'pickaxe-lift':
  case 'pickaxe-impact':
  case 'mining-low':
  case 'mining-high':
  case 'swap-stow':
  case 'swap-draw':
  case 'swap-ready':
  case 'reload-open':
  case 'reload-eject':
  case 'reload-load':
  case 'reload-charge':
  case 'reload-incoming':
  case 'reload-lift':
  case 'reload-slide':
  case 'reload-seated':
  case 'charge-low':
  case 'charge-high':
  case 'vaulting':
  case 'held':
  case 'lock-acquire':
  case 'lock-ready':
  case 'empty':
    rig.ads(0);
    break;
  case 'scoped':
  case 'quarry-scoped':
    rig.ads(1);
    break;
  case 'firing':
  case 'quarry-loaded':
  case 'quarry-flight':
  case 'quarry-pulse':
    rig.ads(0);
    break;
  default:
    throw new Error(`weapon capture state is not implemented: ${state}`);
}
for (let frame = 0; frame < 300; frame++) rig.update(1 / 60, stablePose);

if (state.startsWith('pickaxe-')) {
  rig.fire();
  // Named swing phases: the cocked anticipation and the head crossing the aim point.
  const seconds = (state === 'pickaxe-lift' ? PICKAXE_LIFT_AT : PICKAXE_STRIKE_AT) * PICKAXE_SWING_SECONDS;
  for (let frame = 0; frame < Math.round(seconds * 100); frame++) rig.update(0.01, stablePose);
}
if (state.startsWith('mining-')) {
  const progress = state === 'mining-low' ? 0.2 : 0.9;
  const chunks = new ChunkStore(scene, buildAtlas(),
    (x, y, z) => x === 1 && y === 1 && z === 1 ? 3 : 0, () => progress);
  chunks.rebuildChunk(0, 0);
  chunks.group.position.set(-2, 0, -4);
  const fx = new ImpactFX(scene, camera, () => 3);
  fx.mine({ x: -1, y: 1, z: -3, nx: 0, ny: 0, nz: 1, from: 3,
    progress });
  // Chips are only written into the instance matrices by update(); a few
  // frames show them leaving the face.
  for (let frame = 0; frame < 4; frame++) fx.update(1 / 60);
}

if (state.startsWith('swap-')) {
  rig.equipWeapon(weapon);
  const seconds = { 'swap-stow': 0.18, 'swap-draw': 0.8, 'swap-ready': 1.6 }[state];
  for (let frame = 0; frame < Math.round(seconds * 100); frame++) rig.update(0.01, stablePose);
}

if (state === 'scoped' && weapon === 'sniper') {
  rig.root.visible = false;
  const scope = createSniperScope(document.getElementById('hud'));
  // The mil marks at the stock 5× optic over the game's default 75° view.
  const scopedFov = 2 * Math.atan(Math.tan(37.5 * Math.PI / 180) / WEAPONS.sniper.zoom) * 180 / Math.PI;
  updateScopeOptics(scope, scopedFov, ballisticProfile(WEAPONS.sniper));
  scope.classList.add('active');
  scope.style.opacity = '1';
  scope.style.transform = 'scale(1)';
}

if (state.startsWith('charge-')) {
  rig.setCharge(state === 'charge-low' ? 0.2 : 0.95);
  for (let frame = 0; frame < 30; frame++) rig.update(1 / 60, stablePose);
}

if (quarryLoaded) {
  rig.setQuarry({ mag: previewMag, block: quarryBlock, charge: 1 });
  for (let frame = 0; frame < 39; frame++) rig.update(1 / 60, stablePose);
}

if (weapon === 'quarry' && state.startsWith('reload-')) {
  const fraction = { 'reload-open': 0.18, 'reload-eject': 0.335, 'reload-load': 0.645, 'reload-charge': 0.85 }[state];
  const duration = WEAPONS.quarry.reloadTime;
  rig.reload(duration, 'magswap');
  const frames = Math.ceil(duration * fraction * 200);
  for (let frame = 0; frame < frames; frame++) rig.update(duration * fraction / frames, stablePose);
} else if (state.startsWith('reload-')) {
  // Fractions of the one-second reload: cylinder work for the revolver, the
  // belt gun's cover-open / box-drop / lead-laid / handle-rack beats for the LMG,
  // and the rocket's gate-swing and tube-mouth shove for the RX-8 rear load.
  const belt = weapon === 'lmg';
  const doppler = weapon === 'doppler';
  if (doppler) rig.setDoppler({ mag: 4, magSize: WEAPONS.doppler.magSize });
  rig.reload(1, belt || doppler ? 'magswap' : 'cylinder');
  const fraction = weapon === 'stinger'
    ? { 'reload-open': 0.2, 'reload-eject': 0.45, 'reload-load': 0.73, 'reload-charge': 0.90 }[state]
    : weapon === 'rocket'
    ? { 'reload-open': 0.33, 'reload-load': 0.76, 'reload-charge': 0.90 }[state]
    : doppler
      ? { 'reload-eject': 0.36, 'reload-load': 0.66, 'reload-charge': 0.93 }[state]
    : belt
      ? { 'reload-open': 0.14, 'reload-eject': 0.28, 'reload-load': 0.875, 'reload-charge': 0.965 }[state]
      : { 'reload-open': 0.26, 'reload-eject': 0.40, 'reload-load': 0.64 }[state];
  for (let frame = 0; frame < Math.round(fraction * 200); frame++) rig.update(0.005, stablePose);
}

if (state === 'firing') {
  if (weapon === 'minigun') rig.setMinigun({ heat: 0.82, spin: 1, overheated: false });
  if (weapon === 'flamethrower') rig.setFlame(true, 0.7);
  if (!rig.fire()) throw new Error(`weapon capture could not fire: ${weapon}`);
  if (WEAPONS[weapon].mode === 'pump') rig.pumpAnim();
  if (WEAPONS[weapon].mode === 'bolt') rig.boltAnim();
  if (weapon === 'quarry') {
    rig.setQuarry({ mag: Math.max(0, previewMag - 1) });
    for (let frame = 0; frame < 7; frame++) rig.update(0.005, stablePose);
  } else {
    rig.update(1 / 60, stablePose);
  }
  if (weapon === 'flamethrower') {
    const flame = new FlameFX(scene, (_x, _y, z) => z <= -16 ? 3 : 0);
    flame.muzzleProvider = out => rig.getMuzzleWorldPos(out);
    for (let frame = 0; frame < 72; frame++) {
      rig.update(1 / 120, stablePose);
      scene.updateMatrixWorld(true);
      if (frame % 6 === 0) flame.shoot({ o: [0, 1.62, 0], d: [0, 0, -1] }, { local: true });
      flame.setLocalStream(true, [0, 0, -1], [0, 1.62, 0]);
      flame.update(1 / 120);
    }
  }
  if (weapon === 'sniper') {
    // The flying round 18 ms out: the streak leaves the barrel and eases onto the arc.
    const tracers = new TracerFX(scene, (_x, _y, z) => z <= -16 ? 3 : 0, () => {});
    scene.updateMatrixWorld(true);
    tracers.setMuzzleProvider(out => rig.getMuzzleWorldPos(out));
    tracers.shoot({ w: 'sniper', o: [0, 1.62, 0], d: [0, 0, -1], spread: [0, 0, -1] }, { local: true });
    tracers.update(0.018);
  }
  if (weapon === 'lance') {
    const beam = new RailBeamFX(scene, (_x, _y, z) => z <= -16 ? 3 : 0);
    scene.updateMatrixWorld(true);
    beam.muzzleProvider = (out) => rig.getMuzzleWorldPos(out);
    beam.shoot({ o: [0, 1.62, 0], d: [0, 0, -1], charge: 1 }, { local: true });
    beam.update(0.04);
  }
}


let quarryFx = null;
if (state === 'quarry-flight' || state === 'quarry-pulse') {
  const block = quarryLoaded ? quarryBlock : 0;
  const flight = 3.2 / quarryProfile(block).speed;
  rig.setCharge(0);
  rig.fire();
  rig.setQuarry({ mag: quarryLoaded ? previewMag : Math.max(0, previewMag - 1), block: 0 });
  quarryFx = new Effects(scene, camera, () => 0);
  quarryFx.muzzleProvider = out => rig.getMuzzleWorldPos(out);
  quarryFx.shoot({ id: 'capture', w: 'quarry', block, o: camera.position.toArray(), d: [0, 0, -1] },
    { local: true });
  const steps = Math.ceil(flight * 120);
  for (let frame = 0; frame < steps; frame++) {
    rig.update(flight / steps, stablePose);
    quarryFx.update(flight / steps);
  }
}

let renderScene = scene;
let inspectionBounds = null;
let inspectionVisibleCells = null;
if (angle) {
  // The same runtime model bundle as the match, shown without hands so the
  // housing and moving parts can be inspected on every side.
  rig.root.visible = false;
  const model = buildGun(weapon, new MaterialCache());
  if (weapon === 'quarry') {
    const motion = new QuarryMotion(model);
    motion.setState(previewMag, quarryLoaded ? quarryBlock : 0);
    for (let frame = 0; frame < 39; frame++) motion.update(1 / 60, quarryLoaded ? 1 : 0);
    inspectionVisibleCells = motion.parts.cells.filter(cell => cell.visible).length;
  }
  model.root.traverse((part) => {
    if (part.name === 'hand_l' || part.name === 'hand_r') part.visible = false;
  });
  model.flash.grp.visible = false;
  model.root.updateMatrixWorld(true);
  const bounds = new THREE.Box3();
  model.root.traverseVisible((part) => {
    if (!part.geometry) return;
    part.geometry.computeBoundingBox();
    bounds.union(part.geometry.boundingBox.clone().applyMatrix4(part.matrixWorld));
  });
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  inspectionBounds = { center: center.toArray(), size: size.toArray() };
  const direction = {
    hero: ['stinger', 'quarry'].includes(weapon) ? [-1, 0.45, -0.55] : [-1, 0.6, -1], front: [0, 0.25, -1], left: [-1, 0.1, 0],
    right: [1, 0.1, 0], rear: [0, 0.15, 1], top: [0, 1, 0],
  }[angle];
  renderScene = new THREE.Scene();
  renderScene.background = new THREE.Color(0x263c52);
  renderScene.add(new THREE.HemisphereLight(0xd8e8ff, 0x443022, 2.5));
  for (const [color, intensity, position] of [
    [0xffdda9, 4, [2, 4, 3]], [0x8ab9ff, 3, [-3, 2, -2]],
    [0xffffff, 2, [-2, 0, 3]],
  ]) {
    const light = new THREE.DirectionalLight(color, intensity);
    light.position.set(...position);
    renderScene.add(light);
  }
  renderScene.add(model.root, camera);
  camera.fov = 40;
  camera.near = 0.01;
  camera.far = 100;
  camera.up.set(0, 0, angle === 'top' ? -1 : 0);
  if (angle !== 'top') camera.up.set(0, 1, 0);
  const distance = Math.max(size.length() * (['stinger', 'quarry'].includes(weapon) ? 1.18 : 1.7), 0.8);
  camera.position.copy(center).add(new THREE.Vector3(...direction).normalize().multiplyScalar(distance));
  camera.lookAt(center);
  camera.updateProjectionMatrix();
}

renderer.render(renderScene, camera);
renderer.render(renderScene, camera);

// Probe the actual rendered geometry. The projection of a hidden core would
// otherwise pass the same composition checks as a clearly visible one.
function quarryVisibility(core) {
  if (!core.visible || angle) return null;
  const material = core.getObjectByName('quarry-material');
  const meshes = [];
  rig.root.traverseVisible(o => { if (o.isMesh && o.material.opacity > 0.5) meshes.push(o); });
  const ray = new THREE.Raycaster();
  const cameraRay = point => {
    ray.setFromCamera(point, camera);
    return ray.intersectObjects(meshes, false)[0]?.object;
  };
  const center = material.getWorldPosition(new THREE.Vector3());
  const ndc = center.clone().project(camera);
  const reach = 0.29 * material.getWorldScale(new THREE.Vector3()).y;
  const radius = center.clone().add(new THREE.Vector3(0, reach, 0)).project(camera).y - ndc.y;
  let visible = 0;
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) {
    const point = { x: ndc.x + x * radius / camera.aspect, y: ndc.y + y * radius };
    if (cameraRay(point) === material) visible++;
  }
  // A mounted optic has a tiny illuminated dot on the aim axis.
  const aim = cameraRay({ x: 0, y: 0 });
  return { visible, clear: !aim || aim.geometry.type === 'CircleGeometry', radius };
}

document.documentElement.dataset.captureReady = 'true';
document.documentElement.dataset.captureWeapon = weapon;
document.documentElement.dataset.captureState = state;
const quarry = weapon === 'quarry' ? rig._models.quarry?.extra.userData.quarry : null;
const stinger = weapon === 'stinger' ? rig._models.stinger?.extra.userData.stinger : null;
window.__vbWeaponCapture = Object.freeze({ weapon, state,
  renderInfo: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles },
  stinger: stinger ? { canister: { position: stinger.canister.position.toArray(),
    visible: stinger.canister.visible }, cover: stinger.frontCover.visible,
    clamps: stinger.clamps.map(clamp => clamp.rotation.z),
    lamps: stinger.lamps.map(lamp => lamp.material.emissiveIntensity),
    surfaces: (() => { const maps = new Map(); rig._models.stinger.root.traverse(part => {
      const material = part.material;
      if (material?.map?.name?.startsWith('stinger/')) maps.set(material.map.name,
        { name: material.map.name, width: material.map.image?.width || 0,
          height: material.map.image?.height || 0, bump: material.bumpScale });
    }); return [...maps.values()]; })(),
    finite: (() => { let finite = true; rig._models.stinger.root.updateMatrixWorld(true);
      rig._models.stinger.root.traverse(part => { if (!part.matrixWorld.elements.every(Number.isFinite)) finite = false; });
      return finite; })() } : null,
  angle, inspectionBounds, inspectionVisibleCells,
  ammo: weapon === 'quarry' ? rig._quarryMag : null,
  modelAsset: rig._models[weapon]?.body.userData.blenderAsset ?? null,
  quarry: quarry ? {
    cells: quarry.cells.map(cell => cell.visible),
    spread: [quarry.leftFork.rotation.y, quarry.rightFork.rotation.y],
    core: quarry.core.visible,
    block: rig._quarry.block,
    coreNdc: quarry.core.getWorldPosition(new THREE.Vector3()).project(camera).toArray(),
    visibility: quarryVisibility(quarry.core),
    needle: quarry.needle.rotation.z,
    latch: quarry.latch.rotation.x,
    cartridge: quarry.mag.position.toArray(),
    rotor: quarry.rotor.rotation.x,
    projectiles: quarryFx?.projectiles.projectiles.size ?? 0,
    finite: (() => {
      let finite = true;
      rig._models.quarry.root.updateMatrixWorld(true);
      rig._models.quarry.root.traverse(part => {
        if (!part.matrixWorld.elements.every(Number.isFinite)) finite = false;
      });
      return finite;
    })(),
  } : null,
});
