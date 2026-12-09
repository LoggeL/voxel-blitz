// Static vehicle capture page for muted CDP screenshots: one hull (or a
// WEST/EAST pair at range) on a sunlit field, posed from fixed angles in a
// chosen damage state. No audio, no network: rows are synthetic snapshot
// rows run through the real VehicleView, VehicleFx and ParticleField.
//
// Less-blocky vehicle rig (docs/graphics.md, plan _meta/veh-study section 5), on top of the classic shots:
//   ?vehgeo=0|round|full|low  geometry profile override (read by voxel-model/geometry-profile.js itself)
//   ?tier=low|medium|high|ultra [&touch=1]  geometry profile of that graphics tier (lighting stays the page's)
//   ?skin=0|1                 skin off/on inside the profile; ?skinMode=smooth|bevel ?skinClamp= ?skinSigma=
//                             are handed to voxel-model/skin.js when it offers setSkinOverride (K2), else ignored
//   angle=range&dist=30|60|150  WEST/EAST pair at that distance (default 150 m)
//   angle=ortho-top|ortho-side|ortho-front  orthographic view framed from the vehicle defs (same frame A and B),
//                             guns centred (aim=0), rotors parked and FX off unless ?aim= ?rotor= ?fx= say otherwise
//   angle=orbit&dist=60[&orbitDeg=20]  window.__vehicleOrbit(i, n) poses frame i of a slow orbit (1/30 s per frame)
//   angle=bench               six hulls at 8-30 m; window.__vehicleBench(n) times n GPU-closed frames
//   state=destroy&t=0.3[&blast=0][&prewarm=1]  the real kill: wreck swap + fragments, t seconds later
//   ?mask=hull                draw the opaque-hull mask (white on black) instead of the shaded frame
//   ?field=0 ?label=0 ?shadow=0 ?env=1  no ground, no label, no sun shadow map, baked match IBL
// Published on <html data-*>: captureTriangles/Draws, captureBuildMs, captureDestroyMs, captureFragments,
// captureGeoKey, captureGeoHash (vertex hash of the intact hull), capturePerf (performance measures), hue*.
import * as THREE from '../vendor/three.module.js';
import { VehicleView } from '../engine/vehicle-view.js';
import { resolveGraphicsProfile } from '../engine/graphics-quality.js';
import { VEHICLE_STATUS, seatWeaponList, vehicleMountOrder } from '../../../shared/conquest-contract.js';
import { VEHICLE_WEAPONS, vehicleDef } from '../../../shared/vehicle-defs.js';
import { VEHICLE_RULES } from '../../../shared/vehicles.js';

const params = new URLSearchParams(location.search);
const type = params.get('type') || 'tank';
const team = params.get('team') || 'alpha';
const angle = params.get('angle') || 'hero';
const state = params.get('state') || 'intact';
const crew = params.get('crew') === '1';
// Orthographic plate views default to no FX and parked rotors (no blur disc or dust over the badges).
const orthoView = (params.get('angle') || '').startsWith('ortho-');
const fx = params.get('fx') ? params.get('fx') !== '0' : !orthoView;
const destroy = state === 'destroy';
const rotor = Number(params.get('rotor') ?? (state === 'wreck' || orthoView ? 0 : 1));
// Seat views (?seat=driver&view=cockpit): the real VehicleCamera poses the shot.
// ?optic=1 holds RMB; ?hud=1 draws the seat's real reticle (and the gimbal
// sensor look) over the shot instead of the debug centre / weapon marks.
const seatId = params.get('seat');
const optic = params.get('optic') === '1', hud = params.get('hud') === '1';
const seatView = params.get('view');
const seatShot = !!(seatId && seatView);
const num = (key, fallback) => { const value = Number(params.get(key)); return params.has(key) && Number.isFinite(value) ? value : fallback; };
const aimOffset = num('aim', orthoView ? 0 : null), aimPitch = num('aimPitch', 0), altitude = num('alt', 6), speed = num('speed', 0);
if (!vehicleDef(type)) throw new Error(`unknown vehicle type ${type}`);
// A boat floats on a river channel (its face at GROUND_Y) between grass banks.
const afloat = vehicleDef(type).handling === 'boat';
const ortho = angle.startsWith('ortho-') ? angle.slice(6) : null;
const orbit = angle === 'orbit', bench = angle === 'bench', range = angle === 'range';
// Distance shots: the range pair (default 150 m) and the slow orbit (default 60 m).
const dist = Math.max(8, Math.min(220, num('dist', range ? 150 : 60)));
const far = range || orbit;
const maskOnly = params.get('mask') === 'hull';
const showField = params.get('field') !== '0';

// Geometry profile, before VehicleView builds its first model (the shader warm-up jeep included).
// ?vehgeo= is read by geometry-profile.js itself and wins over everything set here. Both modules are
// optional so the same page also renders a base tree without them (vehicle-study-capture.mjs --root).
const [geometryProfile, vehicleSkin] = await Promise.all([
  import('../vehicles/voxel-model/geometry-profile.js').catch(() => null),
  import('../vehicles/voxel-model/skin.js').catch(() => null),
]);
const setVehicleGeometryProfile = profile => geometryProfile?.setVehicleGeometryProfile(profile);
const vehicleGeometryProfile = kind => geometryProfile?.vehicleGeometryProfile(kind) ?? { key: 'base', roundDetail: 'full' };
const tier = params.get('tier');
if (tier) {
  const graphics = resolveGraphicsProfile(tier, { touch: params.get('touch') === '1' });
  // The tier row (plan D6) when graphics-quality.js carries one; else D6 itself: LOW and touch get
  // round parts at low detail without skin, MEDIUM and up the full set.
  const low = graphics.tier === 'low' || params.get('touch') === '1';
  setVehicleGeometryProfile(graphics.vehicleGeometry ?? { round: true, roundDetail: low ? 'low' : 'full', skin: !low });
}
if (params.has('skin')) setVehicleGeometryProfile({ skin: params.get('skin') !== '0' });
let skinOverride = null;
if (params.has('skinMode') || params.has('skinClamp') || params.has('skinSigma')) {
  skinOverride = { mode: params.get('skinMode') || null, clamp: num('skinClamp', undefined), sigma: num('skinSigma', undefined) };
  if (typeof vehicleSkin?.setSkinOverride === 'function') vehicleSkin.setSkinOverride(skinOverride);
  else { console.warn('vehicle capture: skin.js offers no setSkinOverride; skin parameters ignored'); skinOverride = null; }
}

// Deterministic page: no clock-driven randomness leaks into the capture.
let seed = 0x5eed;
Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const canvas = document.getElementById('capture');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
const shadows = params.get('shadow') !== '0';
renderer.shadowMap.enabled = shadows;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const sky = new THREE.Color(0xa9c4dc);
const scene = new THREE.Scene();
scene.background = sky;
scene.fog = ortho ? null : new THREE.FogExp2(0xb8cad6, far ? 0.0022 : 0.006);
scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x5a4a36, 1.15));
const sun = new THREE.DirectionalLight(0xfff0d6, 2.3);
sun.position.set(-30, 46, 22);
sun.castShadow = shadows;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 140 });
scene.add(sun, sun.target);

// Voxel field: grass blocks with a few dirt patches and a gravel road strip.
const GROUND_Y = 10;
const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
const fieldSize = range ? 260 : orbit ? Math.min(480, Math.ceil(dist * 2 + 60)) : seatShot ? 320 : 64;
const fieldShift = range ? 100 : 0;
const field = new THREE.InstancedMesh(blockGeometry, new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), fieldSize * fieldSize);
const color = new THREE.Color(), matrix = new THREE.Matrix4();
let index = 0;
for (let x = 0; x < fieldSize; x++) for (let z = 0; z < fieldSize; z++) {
  const wx = x - fieldSize / 2, wz = z - fieldSize / 2 - fieldShift;
  const bank = afloat && Math.abs(wx + Math.sin(wz * 0.05) * 3) >= (far ? 40 : 13);
  matrix.makeTranslation(wx + 0.5, GROUND_Y - 0.5 + (bank ? 1 : 0), wz + 0.5);
  field.setMatrixAt(index, matrix);
  const road = !afloat && Math.abs(wx + 9) < 3;
  const n = Math.sin(wx * 0.37) * Math.cos(wz * 0.29) + Math.sin(wx * 0.11 + wz * 0.07);
  const river = afloat && Math.abs(wx + Math.sin(wz * 0.05) * 3) < (far ? 40 : 13);
  if (river) color.setHex(0x2f7a78).offsetHSL(0, (Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.04);
  else if (road) color.setHex(0x8a8579).offsetHSL(0, 0, (Math.random() - 0.5) * 0.04);
  else if (n > 1.1) color.setHex(0x6b5235);
  else color.setHex(n > 0.2 ? 0x5f8a3a : 0x6f9840).offsetHSL(0, 0, (Math.random() - 0.5) * 0.05);
  field.setColorAt(index++, color);
}
field.receiveShadow = true;
field.visible = showField;
scene.add(field);
const getBlock = (x, y, z) => (y < GROUND_Y && y >= GROUND_Y - 4 ? 1 : 0);

// ?env=1: the match's baked image-based light (WorldView does this on MEDIUM and up), so metal and
// glass read as in game.
if (params.get('env') === '1') {
  const [{ bakeEnvironment }, { mapAtmosphere }] = await Promise.all([import('../engine/environment-map.js'), import('../engine/map-atmosphere.js')]);
  const atmosphere = mapAtmosphere('frontier');
  const environment = bakeEnvironment(renderer, atmosphere, new THREE.Vector3(...atmosphere.sunDir).normalize());
  scene.environment = environment.texture;
  scene.environmentIntensity = atmosphere.envIntensity ?? 0.45;
}

const def = vehicleDef(type);
const aircraft = ['rotor', 'fixedwing'].includes(def.handling);
const flying = aircraft && params.get('air') === '1';
const aspect = innerWidth / innerHeight;
// Orthographic frame from the shared defs only, so base and upgraded hulls share it pixel for pixel.
const orthoHalf = Math.max(def.collider.halfLength, def.collider.halfWidth, def.height) * 1.1 + (aircraft ? 2.2 : 0.6);
// Portrait screens (390x844) fit the hull across the narrow width instead of the height.
const orthoX = aspect >= 1 ? orthoHalf * aspect : orthoHalf, orthoY = aspect >= 1 ? orthoHalf : orthoHalf / aspect;
// Perspective close-ups back off on narrow screens so the whole hull stays in frame (1 on 16:10 and wider).
const narrowFit = aspect < 1.25 ? 1.25 / aspect : 1;
const camera = ortho
  ? new THREE.OrthographicCamera(-orthoX, orthoX, orthoY, -orthoY, 0.1, 400)
  : new THREE.PerspectiveCamera(far ? 40 : 45, aspect, seatShot ? 0.05 : 0.1, 900);
const view = new VehicleView({ getBlock });
scene.add(view.group);

const maxHp = def.hp;
const hpByState = { intact: maxHp, damaged: Math.round(maxHp * 0.42), burning: Math.round(maxHp * 0.2), wreck: 0, destroy: maxHp };
const stByState = {
  intact: VEHICLE_STATUS.engine, damaged: VEHICLE_STATUS.engine, destroy: VEHICLE_STATUS.engine,
  burning: VEHICLE_STATUS.engine | VEHICLE_STATUS.disabled | VEHICLE_STATUS.burning, wreck: VEHICLE_STATUS.wreck,
};

function rowFor(id, rowTeam, x, z, yaw) {
  const occupants = Object.fromEntries(def.seats.map(seat => [seat.id, crew && state !== 'wreck' ? `${id}-${seat.id}` : null]));
  // Mount aims: tilt every articulated gun a little so the rigs read. The tank's ammo is
  // what the server sends (a full magazine, or -1 for a weapon without one), so its driver
  // display shows no made-up round counts; other hulls keep their 2-round placeholder
  // (`ammo=n` overrides it: the heli's 3-round EXTRA MISSILE rack).
  const mounts = vehicleMountOrder(type).map((key, i) => {
    const [seatId, mountId] = key.split(':');
    const mount = def.mounts[mountId];
    const centre = mount.yawLimit ? mount.yawLimit[0] : 0;
    const ammo = type !== 'tank' ? num('ammo', 2)
      : seatWeaponList(type, seatId).filter(w => w.mount === mountId).map(w => VEHICLE_WEAPONS[w.weapon]?.magazine).find(Number.isFinite) ?? -1;
    if (aimOffset !== null) return [yaw + centre + (mount.fixed ? 0 : aimOffset), mount.fixed ? 0 : aimPitch, ammo, 0, 0];
    // A high-angle tube (the mortar, 45..85 degrees) shows mid-band.
    const rest = mount.pitchLimit && mount.pitchLimit[0] > 0.5 ? (mount.pitchLimit[0] + mount.pitchLimit[1]) / 2 : 0.12;
    return [yaw + centre + (mount.fixed ? 0 : 0.35 - i * 0.15), mount.fixed ? 0 : rest, ammo, 0, 0];
  });
  return {
    id, type, team: rowTeam, x, y: GROUND_Y + (flying ? altitude : 0) - (afloat ? VEHICLE_RULES[type].draft : 0), z, yaw, pitch: aircraft ? num('pitch', 0) : 0, roll: aircraft ? num('roll', 0) : 0,
    vx: -Math.sin(yaw) * speed, vy: 0, vz: -Math.cos(yaw) * speed, speed,
    hp: hpByState[state] ?? maxHp, st: (stByState[state] ?? VEHICLE_STATUS.engine) | (flying ? 0 : VEHICLE_STATUS.grounded),
    turretYaw: yaw + (aimOffset ?? 0.35), turretPitch: aimOffset !== null ? aimPitch : 0.06, mounts, seatOccupants: occupants, occupantId: occupants.driver,
    speed: num('rowSpeed', 0), cmr: num('cmr', 100), rotorSpeed: rotor, grounded: !flying, enginePower: state === 'wreck' ? 0 : 0.6, wreck: state === 'wreck',
  };
}

const players = [];
let rows;
if (range) {
  // 9 m either side of the view axis, closer together when a narrow (portrait) view would cut them off.
  const halfView = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect;
  const lateral = Math.min(9, halfView * 0.55);
  rows = [rowFor('west', 'alpha', -lateral, -dist, 0.9), rowFor('east', 'bravo', lateral, -dist, 0.9)];
} else if (bench) {
  // Frame-time bench: six hulls of the type at 8-30 m in front of the camera, both teams.
  rows = [[-7, -8], [0, -10], [7, -8], [-9, -22], [0, -26], [9, -22]].map(([x, z], i) => rowFor(`bench-${i}`, i % 2 ? 'bravo' : 'alpha', x, z, 0.6 + i));
} else {
  rows = [rowFor('hull', team, 0, 0, 0)];
}
for (const row of rows) for (const [seatId, id] of Object.entries(row.seatOccupants)) {
  if (id) players.push({ id, name: seatId.toUpperCase(), team: row.team, state: 'alive', hp: 100, vehicleId: row.id, vehicleSeatId: seatId });
}
const self = { id: 'capture', team: 'alpha' };
// Build time of the hulls' models (first sync builds them; caches are cold except the warm-up jeep).
performance.mark('vehicle-capture-build-start');
view.sync(rows, players, self);
performance.mark('vehicle-capture-build-end');
const buildMs = performance.measure('vehicle-capture-build', 'vehicle-capture-build-start', 'vehicle-capture-build-end').duration;

let seatCamera = null;
if (seatShot) {
  const { VehicleCamera } = await import('../session/vehicle-camera.js');
  seatCamera = new VehicleCamera({ camera, storage: null, getBaseFov: () => num('fov', 75) });
  seatCamera.setView(type, seatId, seatView, { remember: false });
  seatCamera.begin();
  // As main.js: first person drops the own head, a mount sight hides the own hull.
  const sight = seatCamera.sightFor(type, seatId, optic);
  view.setLocalView((seatCamera.firstPerson || sight) && params.get('head') !== '1' ? { id: rows[0].id, seatId, sight } : null);
}
const poseSeat = (step, move = false) => {
  if (!seatCamera) return;
  if (move) for (const row of rows) { row.x += row.vx * step; row.z += row.vz * step; }
  const row = view.presentedRow(rows[0].id);
  const mountAim = def.seats.find(seat => seat.id === seatId)?.mounts?.length ? rows[0].mounts[vehicleMountOrder(type).indexOf(`${seatId}:${def.seats.find(seat => seat.id === seatId).mounts[0]}`)] : null;
  const aimYaw = type === 'tank' && seatId === 'driver' ? rows[0].turretYaw : mountAim ? mountAim[0] : rows[0].yaw + (aimOffset ?? 0);
  const look = type === 'tank' && seatId === 'driver' ? rows[0].turretPitch : mountAim ? mountAim[1] : aimPitch;
  seatCamera.update(step, { row, seatId, aimYaw, aimPitch: look, freeLook: false, optic });
  if (params.has('look')) { seatCamera.addFreeLook(-num('look', 0), 0); }
};

// Camera framings per angle, scaled by the hull size.
const radius = Math.max(def.collider.halfLength, def.collider.halfWidth) + (aircraft ? 2.5 : 1.2);
const target = new THREE.Vector3(0, GROUND_Y + def.height * 0.45 + (flying ? 6 : 0), 0);
const framings = {
  hero: [-1.05, 0.55, -1.35], front: [0, 0.35, -1.9], side: [-1.95, 0.32, 0], rear: [0.55, 0.5, 1.8],
  top: [-0.25, 2.3, 0.35], chase: [0, 0.75, 2.1], low: [-1.35, 0.08, -1.05], wide: [-1.7, 0.95, -2.2],
};
// The slow orbit starts at the hero bearing and sweeps `orbitDeg` (default 20) over its frames.
const orbitStart = Math.atan2(framings.hero[0], framings.hero[2]), orbitSweep = THREE.MathUtils.degToRad(num('orbitDeg', 20));
const orbitHeight = Math.max(2.2, dist * 0.09);
// (The orbit keeps its distance on every screen: it is a distance study, not a framing.)
function poseOrbit(fraction) {
  const a = orbitStart + orbitSweep * fraction;
  camera.position.set(target.x + Math.sin(a) * dist, target.y + orbitHeight, target.z + Math.cos(a) * dist);
  camera.lookAt(target);
}
if (seatShot) {
  poseSeat(0);
} else if (ortho) {
  // Def-framed orthographic views (badge and plate masks): top looks down with the nose up the screen.
  const away = 80;
  if (ortho === 'top') { camera.position.set(target.x, target.y + away, target.z); camera.up.set(0, 0, -1); }
  else if (ortho === 'front') camera.position.set(target.x, target.y, target.z - away);
  else camera.position.set(target.x - away, target.y, target.z);
  camera.lookAt(target);
} else if (orbit) {
  poseOrbit(0);
} else if (bench) {
  camera.position.set(0, GROUND_Y + 3.5, 6);
  camera.lookAt(0, GROUND_Y + 1, -16);
} else if (range) {
  camera.position.set(0, GROUND_Y + 6, 0);
  camera.lookAt(0, GROUND_Y + 1.5, -dist);
} else {
  const f = framings[angle] || framings.hero;
  const reach = radius * 1.35 * narrowFit;
  camera.position.set(target.x + f[0] * reach, target.y + f[1] * reach, target.z + f[2] * reach);
  camera.lookAt(target);
}
camera.updateProjectionMatrix();

// Optional FX layer: damage smoke, fire, wreck column and lights.
let vehicleFx = null, particles = null;
if (fx) {
  try {
    const [{ ParticleField }, { VehicleFx }] = await Promise.all([import('../fx/particle-field.js'), import('../vehicles/vehicle-fx.js')]);
    particles = new ParticleField({ scene, capacity: 4096 });
    vehicleFx = new VehicleFx({ fx: particles, vehicleView: view, getBlock });
  } catch (error) {
    console.warn('vehicle capture: FX layer unavailable', error);
  }
}

// Wheel and track contact blobs, as the match frame draws them (strength 0.8
// next to the sun shadow map), so hulls sit on the field instead of hovering.
const { ContactShadows } = await import('../engine/contact-shadows.js');
const contactShadows = new ContactShadows(getBlock, { strength: 0.8 });
contactShadows.mesh.visible = showField;
scene.add(contactShadows.mesh);

// Advance a fixed number of fixed steps: settles smoothing, rotors and FX.
const STEP = 1 / 60;
for (let i = 0; i < 150; i++) {
  view.sync(rows, players, self);
  view.update(STEP, camera);
  poseSeat(STEP, params.get('move') === '1');
  vehicleFx?.update(STEP, camera, rows);
  particles?.update(STEP, camera);
}

// Vertex hash of the intact hull (?vehgeo=0 must equal the base tree's), before any destruction.
function geometryHash(object) {
  let hash = 0x811c9dc5, vertices = 0;
  const meshes = [];
  // Crew avatars (their groups carry userData.playerId) are not hull geometry.
  const visit = node => {
    if (node.userData?.playerId != null) return;
    if (node.isMesh && node.geometry?.attributes?.position) meshes.push(node);
    for (const child of node.children) visit(child);
  };
  visit(object);
  meshes.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  for (const mesh of meshes) {
    const position = mesh.geometry.attributes.position;
    const array = position.array;
    for (let i = 0; i < array.length; i++) {
      hash = Math.imul(hash ^ (Math.round(array[i] * 4096) | 0), 0x01000193) >>> 0;
    }
    vertices += position.count;
  }
  return { hash: hash.toString(16).padStart(8, '0'), vertices, meshes: meshes.length };
}
const intactHash = geometryHash(view.item(rows[0].id).model.group);
const stats = view.item(rows[0].id).model.stats;

// The real kill (?state=destroy): the authoritative event drives VehicleView's wreck swap and
// VehicleDestructionFX's fragments (the turret toss included); `t` seconds later the frame is taken.
let destroyMs = null, fragmentCount = null, prewarmStats = null;
if (destroy) {
  if (params.get('prewarm') === '1' && typeof view.prewarmGeometry === 'function') prewarmStats = await view.prewarmGeometry([type]);
  const [{ VehicleDestructionFX }, projectiles] = await Promise.all([
    import('../vehicles/vehicle-destruction-fx.js'),
    params.get('blast') === '0' ? null : import('../weapons/projectiles.js'),
  ]);
  const projectileFx = projectiles ? new projectiles.ProjectileFX(scene, getBlock, { camera }) : null;
  projectileFx?.explosions?.seed?.(0x5eed);
  const destruction = new VehicleDestructionFX(scene, {
    explosions: projectileFx?.explosions ?? null, camera, getBlock, fx: particles,
    quality: params.get('touch') === '1' || vehicleGeometryProfile(type).roundDetail === 'low' ? 'low' : 'high',
    getFragments: (id, options) => view.destructionFragments(id, options),
  });
  const live = rows[0];
  const event = { kind: 'vehicle_destroyed', seq: 1, vehicleId: live.id, vehicleType: type, pos: [live.x, live.y, live.z], velocity: [0, 0, 0] };
  const wreck = { ...live, hp: 0, st: VEHICLE_STATUS.wreck | (live.st & VEHICLE_STATUS.grounded), wreck: true, enginePower: 0, rotorSpeed: 0,
    seatOccupants: Object.fromEntries(Object.keys(live.seatOccupants).map(key => [key, null])), occupantId: null };
  rows = [wreck];
  performance.mark('vehicle-capture-destroy-start');
  view.sync(rows, [], self, { events: [event], snapSeq: 1 });
  destruction.handleEvent(event);
  performance.mark('vehicle-capture-destroy-end');
  destroyMs = performance.measure('vehicle-capture-destroy', 'vehicle-capture-destroy-start', 'vehicle-capture-destroy-end').duration;
  fragmentCount = destruction.fragments.filter(particle => particle.active).length;
  const steps = Math.max(0, Math.round(num('t', 0.3) / STEP));
  for (let i = 0; i < steps; i++) {
    view.sync(rows, [], self, { snapSeq: 2 + i });
    view.update(STEP, camera);
    destruction.update(STEP);
    projectileFx?.update(STEP);
    vehicleFx?.update(STEP, camera, rows);
    particles?.update(STEP, camera);
  }
}

contactShadows.begin(camera.position);
view.addContactShadows(contactShadows);
contactShadows.end();

const root = document.documentElement;
// Hull mask for the range check: only opaque hull voxels (no crew, glass,
// rotor blur, particles, ground or contact shadows), drawn flat white on black.
// `keep` leaves the mask on the canvas (?mask=hull) instead of restoring the shaded frame.
function renderHullMask(keep = false) {
  const toggled = [];
  scene.traverse(object => {
    if (!(object.isMesh || object.isPoints || object.isSprite || object.isLine)) return;
    const hull = !!object.geometry?.userData?.vehicleVoxel && !object.material?.transparent;
    toggled.push([object, object.visible]);
    object.visible = object.visible && hull;
  });
  const background = scene.background, fog = scene.fog, override = scene.overrideMaterial;
  scene.background = new THREE.Color(0x000000); scene.fog = null;
  scene.overrideMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
  renderer.render(scene, camera);
  const gl = renderer.getContext();
  const mask = new Uint8Array(canvas.width * canvas.height * 4);
  gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, mask);
  scene.overrideMaterial.dispose();
  scene.background = background; scene.fog = fog; scene.overrideMaterial = override;
  for (const [object, visible] of toggled) object.visible = visible;
  return mask;
}
const hullMask = range ? renderHullMask() : null;
if (maskOnly) renderHullMask(true);
else renderer.render(scene, camera);
if (seatShot && hud) {
  // The live HUD's reticle code, CSS and seat sight dressing (gimbal sensor, driver periscope) over the real seat camera.
  const [{ Reticles }, { reticleModel }, { createProjector, cameraAngles }, { raycastVoxels }] = await Promise.all([
    import('../ui/conquest/reticles.js'), import('../ui/conquest-hud-state.js'), import('../ui/conquest/projection.js'), import('../../../shared/raycast.js')]);
  const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: './styles/conquest.css' });
  await new Promise(resolve => { link.onload = link.onerror = resolve; document.head.appendChild(link); });
  canvas.dataset.sensorGrade = 'true';
  const layer = document.createElement('section');
  layer.className = 'vb-conquest-hud';
  document.body.appendChild(layer);
  const sensor = document.createElement('div');
  sensor.className = 'cq-sensor';
  layer.appendChild(sensor);
  const scope = document.createElement('div');
  scope.className = 'cq-scope';
  layer.appendChild(scope);
  const reticles = new Reticles(layer);
  camera.updateMatrixWorld();
  const row = view.presentedRow(rows[0].id);
  const seat = def.seats.find(entry => entry.id === seatId);
  const angles = cameraAngles(camera);
  const sight = seatCamera.sight ? { x: camera.position.x, y: camera.position.y, z: camera.position.z, ...angles, zoom: seatCamera.zoom } : null;
  const raycast = (o, d, max) => raycastVoxels((x, y, z) => getBlock(x, y, z) === 1, o.x, o.y, o.z, d.x, d.y, d.z, max);
  // The tank driver's DRIVER periscope: the gun keeps aiming at the turret's aim while the camera looks along the hull.
  const periscope = seatCamera.view === 'driver' && !seatCamera.sight;
  const model = reticleModel({ row, seat }, { projector: createProjector(camera, innerWidth, innerHeight), raycast, sight,
    viewYaw: angles.yaw, hullYaw: row.yaw, view: periscope ? 'driver' : null,
    driverAim: periscope ? { yaw: rows[0].turretYaw, pitch: rows[0].turretPitch } : null });
  sensor.hidden = !model?.sensor;
  scope.hidden = !model?.periscope;
  document.body.dataset.vehicleSight = model?.sensor ? 'sensor' : model?.periscope ? 'periscope' : '';
  reticles.draw(model, null, innerWidth, innerHeight, { touch: params.get('touch') === '1' });
  root.dataset.reticleKind = model?.kind ?? '';
  root.dataset.sensorRange = String(model?.sensor?.range ?? '');
} else if (seatShot) {
  // Reticle check: the screen centre (white) and where the weapons hit
  // (green: the aircraft boresight at 160 m, or the seat's mount 100 m out).
  const { aircraftBoresight } = await import('../session/vehicle-camera.js');
  const { mountPose } = await import('../../../shared/vehicle-defs.js');
  const row = view.presentedRow(rows[0].id);
  const seat = def.seats.find(entry => entry.id === seatId);
  let point = null;
  const bore = seat?.drives ? aircraftBoresight(row) : null;
  if (bore) point = bore.origin.map((v, i) => v + bore.dir[i] * 160);
  else if (seat?.mounts?.length) {
    const pose = mountPose(row, seatId, seat.mounts[0]);
    if (pose) point = pose.origin.map((v, i) => v + pose.dir[i] * 100);
  }
  const overlay = document.createElement('canvas');
  overlay.width = innerWidth; overlay.height = innerHeight;
  Object.assign(overlay.style, { position: 'fixed', inset: '0', pointerEvents: 'none' });
  document.body.appendChild(overlay);
  const g = overlay.getContext('2d');
  g.strokeStyle = '#ffffffcc'; g.lineWidth = 1.5;
  const cx = innerWidth / 2, cy = innerHeight / 2;
  g.beginPath(); g.moveTo(cx - 8, cy); g.lineTo(cx + 8, cy); g.moveTo(cx, cy - 8); g.lineTo(cx, cy + 8); g.stroke();
  if (point) {
    const p = new THREE.Vector3(...point).project(camera);
    const px = (p.x * 0.5 + 0.5) * innerWidth, py = (0.5 - p.y * 0.5) * innerHeight;
    g.strokeStyle = '#46ff7a'; g.lineWidth = 2;
    g.beginPath(); g.arc(px, py, 11, 0, Math.PI * 2); g.stroke();
    root.dataset.reticleOffset = String(Math.round(Math.hypot(px - cx, py - cy)));
  }
}

// Team hue check at range: saturation-weighted mean hue of the hull pixels
// (hull mask) inside each hull's projected box.
function hueOfRegion(row) {
  const item = view.item(row.id);
  const box = new THREE.Box3().setFromObject(item.model.body);
  const corners = [];
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    corners.push(new THREE.Vector3(x, y, z).project(camera));
  }
  const xs = corners.map(p => (p.x * 0.5 + 0.5) * canvas.width), ys = corners.map(p => (0.5 - p.y * 0.5) * canvas.height);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(canvas.width, Math.ceil(Math.max(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(canvas.height, Math.ceil(Math.max(...ys)));
  const gl = renderer.getContext();
  const width = Math.max(1, x1 - x0), height = Math.max(1, y1 - y0);
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(x0, canvas.height - y1, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
  let sx = 0, sy = 0, count = 0;
  const skyHsl = {}; sky.getHSL(skyHsl);
  for (let i = 0; i < pixels.length; i += 4) {
    const px = (i / 4) % width, py = Math.floor(i / 4 / width);
    if (hullMask[((canvas.height - y1 + py) * canvas.width + x0 + px) * 4] < 128) continue;
    const c = new THREE.Color(pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255);
    const hsl = {}; c.getHSL(hsl);
    if (hsl.s < 0.08 || Math.abs(hsl.h - skyHsl.h) < 0.03) continue;
    sx += Math.cos(hsl.h * Math.PI * 2) * hsl.s; sy += Math.sin(hsl.h * Math.PI * 2) * hsl.s; count++;
  }
  const hue = ((Math.atan2(sy, sx) / (Math.PI * 2)) + 1) % 1;
  return { hue: Math.round(hue * 360), pixels: count, box: [x0, y0, x1, y1] };
}
if (range && !maskOnly) {
  const west = hueOfRegion(rows[0]), east = hueOfRegion(rows[1]);
  root.dataset.hueWest = String(west.hue);
  root.dataset.hueEast = String(east.hue);
  root.dataset.huePixels = `${west.pixels},${east.pixels}`;
  root.dataset.hueBoxes = JSON.stringify([west.box, east.box]);
  // Woodland reads green (> 60 deg), desert reads tan/orange (< 55 deg).
  root.dataset.hueSeparated = String(west.hue - east.hue >= 20 && west.pixels > 4 && east.pixels > 4);
}

// Slow orbit (V8 thin parts): frame i of n poses the camera, advances 1/30 s (rotors keep spinning)
// and renders; the driver screenshots after every call.
if (orbit) {
  const ORBIT_STEP = 1 / 30;
  window.__vehicleOrbit = (i = 0, n = 60) => {
    poseOrbit(n > 1 ? i / (n - 1) : 0);
    for (let k = 0; k < 2; k++) {
      view.sync(rows, players, self);
      view.update(ORBIT_STEP / 2, camera);
      vehicleFx?.update(ORBIT_STEP / 2, camera, rows);
      particles?.update(ORBIT_STEP / 2, camera);
    }
    contactShadows.begin(camera.position);
    view.addContactShadows(contactShadows);
    contactShadows.end();
    renderer.render(scene, camera);
    return { frame: i, frames: n, bearing: Math.round(THREE.MathUtils.radToDeg(orbitStart + orbitSweep * (n > 1 ? i / (n - 1) : 0))) };
  };
}

// Bench: median GPU-synchronised render time of `n` frames (a 1-pixel readback closes each frame).
window.__vehicleBench = (n = 120) => {
  const gl = renderer.getContext(), pixel = new Uint8Array(4), times = [];
  for (let i = 0; i < n; i++) {
    const t0 = performance.now();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { median: times[n >> 1], p90: times[Math.floor(n * 0.9)], calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
};
window.__vmixBench = window.__vehicleBench; // the VMIX study bench's name (vmix-bench.mjs ports)

const profile = vehicleGeometryProfile(type);
root.dataset.captureDraws = String(stats.draws);
root.dataset.captureTriangles = String(stats.triangles);
root.dataset.captureBuildMs = buildMs.toFixed(2);
root.dataset.captureGeoKey = profile.key;
root.dataset.captureGeoHash = intactHash.hash;
root.dataset.captureGeoVertices = String(intactHash.vertices);
if (skinOverride) root.dataset.captureSkinOverride = JSON.stringify(skinOverride);
if (destroy) {
  root.dataset.captureDestroyMs = destroyMs.toFixed(2);
  root.dataset.captureFragments = String(fragmentCount);
  if (prewarmStats) root.dataset.capturePrewarm = JSON.stringify(prewarmStats);
}
// Every performance measure of the page (the build and destroy marks above, plus any the engine sets).
const perf = performance.getEntriesByType('measure').map(entry => [entry.name, Number(entry.duration.toFixed(2))]);
root.dataset.capturePerf = JSON.stringify(perf);
window.__vehiclePerf = perf;
const label = document.getElementById('label');
label.hidden = maskOnly || !!ortho || params.get('label') === '0';
const where = range ? `WEST vs EAST @${dist} m` : orbit ? `orbit @${dist} m` : team === 'bravo' ? 'EAST (desert)' : 'WEST (woodland)';
label.textContent = seatShot ? `${type.toUpperCase()} · ${seatId.toUpperCase()} · ${seatView.toUpperCase()}` :
  `${type.toUpperCase()} · ${where} · ${state.toUpperCase()} · ${stats.draws} draws · ${stats.triangles} tris · geo ${profile.key}`;
root.dataset.captureType = type;
root.dataset.captureAngle = angle;
root.dataset.captureState = state;
root.dataset.captureReady = 'true';
