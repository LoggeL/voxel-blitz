// Static Bastion enemy capture: synthetic snapshot rows run through the real
// AvatarRoster (role gear, vehicle presenter, attack tells, damage states,
// wrecks), in a studio or in a Bastion map under its real lighting. Muted, no
// network, no game loop; frames are stepped synchronously.
//
// ?set=infantry|vehicles|crowd|<role>   what to stand up (crowd = a full wave cap)
// ?view=front|hero|side|rear|top        camera orbit around the subject
// ?hp=0..1  ?armor=0..1                 damage state (fractions of the role maximum)
// ?attack=charging|firing|ram|...       the npcAttack tell
// ?walk=<seconds>                       walk or drive into place first
// ?dead=<seconds>                       destroyed that long ago
// ?hitbox=1                             draw the authoritative hit volumes
// ?map=reactor|causeway                 real map and lighting instead of the studio
// ?yaw=<radians>  ?dist=<factor>  ?quality=low|medium|high|ultra  ?labels=1
import * as THREE from '../vendor/three.module.js';
import { WEAPON_IDS } from '../../../shared/combatmath.js';
import { BASTION_ENEMIES, BASTION_ROLES } from '../../../shared/bastion.js';
import { combatHitboxes } from '../../../shared/player-hitboxes.js';
import { AvatarRoster } from '../avatar/avatar-roster.js';
import { prepareCharacterTree } from '../engine/character-light.js';
import { bakeEnvironment } from '../engine/environment-map.js';
import { ParticleField } from '../fx/particle-field.js';
import { rendererCapabilities, resolveGraphicsProfile } from '../engine/graphics-quality.js';

const params = new URLSearchParams(location.search);
const number = (key, fallback) => (params.has(key) && Number.isFinite(Number(params.get(key))) ? Number(params.get(key)) : fallback);
const set = params.get('set') || 'vehicles';
const view = params.get('view') || 'hero';
const mapId = params.get('map');
const hpFraction = number('hp', 1);
const armorFraction = number('armor', hpFraction >= 0.99 ? 1 : 0);
const attack = params.get('attack') || 'advance';
const walk = number('walk', 0);
const deadFor = number('dead', 0);
const baseYaw = number('yaw', 0);
// Which way the cast faces: -Z in the studio, +Z (out of the north hall) on a map.
const heading = number('heading', mapId ? Math.PI : 0);

// Deterministic page: no clock-driven randomness leaks into the capture.
let seed = 0x5eed;
Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

const canvas = document.getElementById('capture');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const graphics = resolveGraphicsProfile(params.get('quality') || 'high', rendererCapabilities(renderer));
const camera = new THREE.PerspectiveCamera(number('fov', 40), innerWidth / innerHeight, 0.05, 600);

// --- stage ---------------------------------------------------------------------

let scene, worldview = null, post = null, groundY = 0, getBlock = (x, y) => (y < 0 ? 1 : 0);
const origin = new THREE.Vector3(0, 0, 0);

if (mapId) {
  const [{ createMapState }, { WorldView }, { CombatPostProcess }] = await Promise.all([
    import('../../../shared/worlddata.js'), import('../engine/worldview.js'), import('../engine/combat-post-process.js'),
  ]);
  const world = createMapState(mapId);
  getBlock = world.getBlock;
  groundY = 15;
  // Open floor of the first stage's enemy approach.
  const spots = { reactor: [68, 15, 22.5], causeway: [162, 15, 72] };
  const at = params.get('at')?.split(',').map(Number) || spots[mapId] || [64, 15, 30];
  origin.set(at[0], at[1], at[2]);
  post = new CombatPostProcess(renderer, { maxPixelRatio: 1, msaa: graphics.msaa, hdr: graphics.hdr,
    bloomLevels: graphics.bloomLevels, fxaa: graphics.msaa === 0, ssao: graphics.ssao });
  post.setSize(innerWidth, innerHeight, 1);
  worldview = new WorldView({ getBlock, meta: world.meta }, world.meta, { graphics, renderer });
  post.setGrade(worldview.palette.grade);
  worldview.setViewPosition(origin);
  await worldview.ready();
  await worldview.skyUpdate.ready;
  worldview.setGameMode('bastion');
  scene = worldview.scene;
} else {
  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x93a9bb);
  scene.fog = new THREE.Fog(0x93a9bb, 40, 90);
  const sunDir = new THREE.Vector3(-0.5, 0.75, -0.55).normalize();
  scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x5a4a36, 1.2));
  const sun = new THREE.DirectionalLight(0xfff0d6, 2.4);
  sun.position.copy(sunDir).multiplyScalar(40);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 90 });
  sun.shadow.bias = -0.0004;
  scene.add(sun, sun.target);
  const env = bakeEnvironment(renderer, { skyTop: 0x5d86b8, skyHorizon: 0xc8d4de, groundLight: 0x5a4a36, sun: 0xfff0d6 }, sunDir);
  if (env) { scene.environment = env.texture; scene.environmentIntensity = 0.55; }
  // A concrete floor with one-metre block seams, for scale.
  const size = 64, tile = document.createElement('canvas');
  tile.width = tile.height = 64;
  const ctx = tile.getContext('2d');
  ctx.fillStyle = '#7d8085'; ctx.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 260; i++) { const g = 112 + Math.floor(Math.random() * 28); ctx.fillStyle = `rgb(${g},${g + 2},${g + 5})`; ctx.fillRect(Math.random() * 64, Math.random() * 64, 3, 3); }
  ctx.strokeStyle = '#5d6065'; ctx.lineWidth = 2; ctx.strokeRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(tile);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.repeat.set(size, size); texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.92 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);
}
scene.add(camera);

// --- cast --------------------------------------------------------------------------

const isVehicle = role => !!BASTION_ENEMIES[role]?.vehicle;
const casts = {
  infantry: ['runner', 'breacher', 'heavy', 'brute', 'juggernaut'].map((role, i) => ({ role, x: (2 - i) * 1.75, z: 0 })),
  vehicles: [{ role: 'buggy', x: 5.4, z: 0 }, { role: 'apc', x: 0.6, z: 0.4 }, { role: 'walker', x: -4.9, z: 0.2 }],
  heavies: ['heavy', 'brute', 'juggernaut'].map((role, i) => ({ role, x: (1 - i) * 1.9, z: 0 })),
  // The four-player wave cap: ten enemies, two of them vehicles.
  crowd: [...['runner', 'runner', 'breacher', 'heavy', 'heavy', 'brute', 'juggernaut', 'runner']
    .map((role, i) => ({ role, x: -5 + i * 1.45, z: -2 + (i % 3) * 1.4 })),
  { role: 'apc', x: -3.2, z: 5 }, { role: 'walker', x: 3.4, z: 5.5 }],
};
const cast = casts[set] || (BASTION_ROLES.includes(set) ? [{ role: set, x: 0, z: 0 }] : casts.vehicles);

let now = 1000;
const group = new THREE.Group();
scene.add(group);
const roster = new AvatarRoster({ scene: group, getBlock, getMyId: () => 'local', now: () => now });
const particles = new ParticleField({ scene, capacity: 4096 });
roster.setVehicleFx?.(particles);

const yaw = heading + baseYaw;
const turned = (x, z) => [x * Math.cos(heading) + z * Math.sin(heading), -x * Math.sin(heading) + z * Math.cos(heading)];
const rows = cast.map((entry, i) => {
  const profile = BASTION_ENEMIES[entry.role];
  const speed = profile.vehicle ? profile.speed : 4.4 * profile.speed;
  return { entry, profile, speed, row: {
    id: `enemy-${i}`, name: profile.name, team: 'bravo', state: 'alive',
    x: origin.x + turned(entry.x, entry.z)[0], y: origin.y, z: origin.z + turned(entry.x, entry.z)[1], yaw, pitch: 0,
    hp: Math.max(1, Math.round(profile.hp * hpFraction)), armor: Math.round(profile.armor * armorFraction),
    weapon: WEAPON_IDS.indexOf(profile.weapon), npcRole: entry.role, npcAttack: attack,
    ...(profile.scale && profile.scale !== 1 ? { npcScale: profile.scale } : {}),
    ...(profile.vehicle ? { npcVehicle: true } : {}),
    grounded: true, moveSpeed: 0, mag: undefined,
  } };
});

const forward = [-Math.sin(yaw), -Math.cos(yaw)];
const step = 1 / 30;
const frames = Math.round(Math.max(walk, 0.5) / step) + 2;
const remotes = new Map(rows.map(({ row }) => [row.id, { ...row }]));
for (let f = 0; f < frames; f++) {
  now += step * 1000;
  const behind = walk > 0 ? Math.max(0, (frames - 1 - f) * step) : 0;
  for (const { row, speed } of rows) {
    const remote = remotes.get(row.id);
    remote.x = row.x - forward[0] * speed * behind; remote.z = row.z - forward[1] * speed * behind;
    remote.moveSpeed = walk > 0 && behind > 0 ? speed : 0;
  }
  roster.sync(remotes, step, now, false);
  particles.update(step, camera);
}
if (deadFor > 0) {
  for (const remote of remotes.values()) { remote.state = 'dead'; remote.hp = 0; remote.npcAttack = null; }
  for (let f = 0; f < Math.round(deadFor / step); f++) {
    now += step * 1000;
    roster.sync(remotes, step, now, false);
    particles.update(step, camera);
  }
} else {
  // Hold the pose a moment so damage smoke and idle motion form.
  for (let f = 0; f < 45; f++) {
    now += step * 1000;
    roster.sync(remotes, step, now, false);
    particles.update(step, camera);
  }
}
if (params.get('labels') !== '1') roster.hideLabels();

// --- hit volumes --------------------------------------------------------------------

if (params.get('hitbox') === '1') {
  const box = new THREE.BoxGeometry(1, 1, 1), edges = new THREE.EdgesGeometry(box);
  const material = new THREE.LineBasicMaterial({ color: 0x19e3ff, depthTest: false, transparent: true, opacity: 0.85 });
  for (const remote of remotes.values()) {
    const zones = combatHitboxes({ ...remote, bodyScale: remote.npcScale,
      combatBox: remote.npcVehicle ? BASTION_ENEMIES[remote.npcRole]?.combatBox : undefined });
    for (const zone of zones) {
      const wire = new THREE.LineSegments(edges, material);
      wire.renderOrder = 20;
      wire.position.set(...zone.center);
      wire.scale.set(...zone.half.map(v => v * 2));
      wire.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(...zone.basis.map(v => new THREE.Vector3(...v))));
      scene.add(wire);
    }
  }
}

// --- camera ----------------------------------------------------------------------------

const framing = {
  infantry: { dist: 7.6, height: 1.9, look: 1.05 },
  heavies: { dist: 5.2, height: 1.9, look: 1.15 },
  vehicles: { dist: 15.5, height: 5.2, look: 1.5 },
  crowd: { dist: 15, height: 6, look: 1.2 },
};
const single = BASTION_ROLES.includes(set) ? (isVehicle(set)
  ? { buggy: { dist: 5.6, height: 2.5, look: 0.9 }, apc: { dist: 7.2, height: 3.1, look: 1.1 }, walker: { dist: 9.2, height: 3.8, look: 2.2 } }[set]
  : { dist: 3.4, height: 1.75, look: 1.1 }) : null;
const frame = single || framing[set] || framing.vehicles;
const orbit = heading + ({ front: 0, hero: 0.62, side: Math.PI / 2, rear: Math.PI - 0.55, back: Math.PI, top: 0.3 }[view] ?? 0.62);
const distance = frame.dist * number('dist', 1);
camera.position.set(
  origin.x - Math.sin(orbit) * distance,
  origin.y + (view === 'top' ? distance * 0.85 : frame.height * number('dist', 1)),
  origin.z - Math.cos(orbit) * distance);
camera.lookAt(origin.x, origin.y + frame.look, origin.z);
// ?cam=x,y,z&look=x,y,z override the orbit (indoor map shots).
const triple = key => params.get(key)?.split(',').map(Number);
if (triple('cam')) camera.position.fromArray(triple('cam'));
if (triple('look')) camera.lookAt(...triple('look'));
camera.updateProjectionMatrix();

group.traverse(object => { if (object.isMesh) { object.castShadow = true; object.receiveShadow = true; } });
prepareCharacterTree(group, false);
if (worldview) {
  worldview.addCharacterRoots(group);
  worldview.presentCharacters({ camera, dt: 0, roster, bodyPosition: null });
  worldview.update(0);
  worldview.syncFarFog();
}
particles.update(0, camera);
const render = () => (post ? post.render(scene, camera, { time: 0, adaptInstant: true }) : renderer.render(scene, camera));
render();
render();

// Draw budget of the enemies alone (the frame with and without them).
renderer.info.autoReset = false;
const measure = () => { renderer.info.reset(); renderer.render(scene, camera); return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; };
const withEnemies = measure();
group.visible = false;
const without = measure();
group.visible = true;
renderer.info.autoReset = true;
render();

const budget = { calls: withEnemies.calls - without.calls, triangles: withEnemies.triangles - without.triangles, enemies: rows.length };
document.getElementById('label').textContent = `${set} · ${view}${mapId ? ` · ${mapId}` : ''} · hp ${Math.round(hpFraction * 100)}%`
  + `${deadFor ? ' · wreck' : ''} · ${budget.calls} draws / ${(budget.triangles / 1000).toFixed(1)}k tris for ${rows.length}`;
window.__vbBastionCapture = Object.freeze({ set, view, budget, programs: renderer.info.programs?.length || 0 });
document.documentElement.dataset.captureReady = 'true';
