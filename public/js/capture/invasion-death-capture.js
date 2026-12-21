// Film strip of an Iron Choir unit being shot apart: the real UnitView, router, death and damage effects on a
// small test ground with a step, a pit and a wall. Driven by capture-unit.mjs --death, through URL parameters:
//   cause=bullet|blast|fire|crush over=0.3 zone=head dir=<deg> speed=<m/s> hits=<n before the kill> times=0,0.1,...
//   dist=<camera metres> crowd=<n> state=alive (hits only, no kill)
import * as THREE from '../vendor/three.module.js';
import { UnitView } from '../invasion/units/view.js';
import { UNIT_STATE, encodeUnit } from '../../../shared/invasion/wire.js';
import { unitCode, unitDef } from '../../../shared/invasion/units/index.js';
import { ParticleField } from '../fx/particle-field.js';
import { ImpactFX } from '../weapons/impacts.js';
import { ExplosionFX } from '../weapons/explosion-fx.js';
import * as router from '../invasion/fx/router.js';
import * as destruction from '../invasion/fx/destruction.js';
import * as unitDamage from '../invasion/fx/unit-damage.js';
import * as weakpoints from '../invasion/fx/weakpoints.js';

const GROUND = 10;

export async function deathStrip(q) {
  const id = q.get('id'), def = unitDef(id);
  if (!def) throw new Error(`unknown unit '${id}'`);
  const width = Number(q.get('width')) || 1600, height = Number(q.get('height')) || 1100;
  const times = (q.get('times') || '0.03,0.12,0.25,0.45,0.7,1,1.5,2.5,5').split(',').map(Number);
  const cols = Math.ceil(Math.sqrt(times.length)), rows = Math.ceil(times.length / cols);
  const cw = Math.floor(width / cols), ch = Math.floor(height / rows);
  const canvas = document.getElementById('view');
  canvas.width = width; canvas.height = height;
  const paper = canvas.getContext('2d');
  const gl = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas: gl, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(cw, ch, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x9aa4ad);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x70685c, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
  scene.add(sun, sun.target);

  const wall = 4 + def.radius * 2;
  const block = (x, y, z) => (y < GROUND ? (x <= -5 && x >= -8 && z >= 2 && y >= GROUND - 2 ? 0 : 1) : y < GROUND + 1 && z < -4 && z > -7 ? 1 : x === Math.floor(wall + 3) && y < GROUND + 5 && z < 4 ? 1 : 0);
  const geometry = new THREE.BoxGeometry(1, 1, 1), soil = new THREE.MeshStandardMaterial({ color: 0x8a8172, roughness: 1 });
  const span = 34, boxes = [];
  for (let x = -span; x < span; x++) for (let z = -span; z < span; z++) for (let y = GROUND + 5; y >= GROUND - 3; y--) if (block(x, y, z) && !block(x, y + 1, z)) boxes.push([x, y, z]);
  const floor = new THREE.InstancedMesh(geometry, soil, boxes.length), m = new THREE.Matrix4(), tint = new THREE.Color();
  boxes.forEach(([x, y, z], i) => { floor.setMatrixAt(i, m.makeTranslation(x + 0.5, y + 0.5, z + 0.5)); floor.setColorAt(i, tint.setScalar(0.86 + 0.14 * ((x + z) & 1))); });
  floor.receiveShadow = floor.castShadow = true;
  scene.add(floor);
  const groundAt = (x, y, z) => { for (let by = Math.floor(y + 1), i = 0; i < 96 && by >= 0; i++, by--) if (block(Math.floor(x), by, Math.floor(z))) return by + 1; return y; };

  const reach = Number(q.get('dist')) || Math.max(5.5, def.height * 2.3 + def.radius * 1.5);
  const camera = new THREE.PerspectiveCamera(q.get('dist') ? 26 : 48, cw / ch, 0.05, 900);
  const look = new THREE.Vector3(0.3, GROUND + def.height * 0.42, 0);
  camera.position.set(look.x + reach * 0.62, look.y + reach * 0.36, look.z - reach * 0.7);
  camera.lookAt(look);
  camera.updateMatrixWorld();
  const box = Math.max(10, reach);
  sun.position.set(-box * 0.5, GROUND + box * 1.4, -box);
  sun.target.position.set(0, GROUND, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -box, right: box, top: box, bottom: -box, near: 0.1, far: box * 5 });

  const root = new THREE.Group();
  scene.add(root);
  const view = new UnitView({ parent: root, groundAt });
  const particles = new ParticleField({ scene, capacity: 4096 });
  const impacts = new ImpactFX(scene, camera, (x, y, z) => block(x, y, z));
  const explosions = new ExplosionFX(scene, (x, y, z) => !!block(Math.floor(x), Math.floor(y), Math.floor(z)));
  const ctx = { THREE, root, units: view, camera, groundAt, particles, effects: { impacts, projectiles: { explosions } }, cameraShake: { add() {}, addExplosion() {} } };
  const modules = [router, weakpoints, unitDamage, destruction].map(module => module.create(ctx));
  let now = 1000;
  const speed = Number(q.get('speed')) || 0, crowd = Number(q.get('crowd')) || 1;
  const place = i => (i ? [((i % 7) - 3) * (def.radius * 2 + 1.4), Math.floor(i / 7) * (def.radius * 2 + 1.8) + 1] : [0, 0]);
  const row = (n, hp) => { const [x, z] = place(n - 1); return encodeUnit({ id: `choir:${n}`, code: unitCode(id), x, y: GROUND + (def.flyHeight ? Math.min(4, def.flyHeight) : 0), z: z + speed * (1 - (now - 1000) / 1000), yaw: 0,
    state: speed ? UNIT_STATE.MOVE : UNIT_STATE.IDLE, hp, maxHp: 1, parts: Number(q.get('parts')) || 0, aimYaw: 0, aimPitch: 0 }); };
  const step = dt => {
    view.update(dt, { serverTime: now, camera });
    for (const module of modules) module.update?.(dt, { camera, serverTime: now, dt });
    particles.update(dt, camera); impacts.update(dt); explosions.update(dt, camera.position);
  };
  const hits = q.has('hits') ? Number(q.get('hits')) : 3, alive = q.get('state') === 'alive';
  const zone = def.zones.find(z => z.id === (q.get('zone') || 'body')) ?? def.zones[0];
  const dir = (Number(q.get('dir')) || 0) * Math.PI / 180;
  for (let i = 0; i < 60; i++) {
    now += 1000 / 60;
    const hp = 1 - 0.85 * Math.max(0, Math.min(1, (i - 20) / 36)) * (hits ? 1 : 0);
    if (i % 3 === 0) view.ingest({ t: now + 40, rows: Array.from({ length: crowd }, (_, n) => row(n + 1, hp)) });
    if (hits && i >= 20 && i % Math.max(1, Math.round(36 / hits)) === 0) {
      for (let n = 1; n <= crowd; n++) {
        const u = view.get(n);
        if (!u) continue;
        const k = [0, 1, 2].map(a => zone.min[a] + (zone.max[a] - zone.min[a]) * (0.2 + 0.6 * Math.random()));
        const event = { kind: 'hit', victim: `choir:${n}`, dmg: def.hp * 0.8 / hits, vx: u.x + k[0], vy: u.y + k[1], vz: u.z + zone.min[2] };
        view.hit(event.victim, event);
        for (const module of modules) module.onGameEvent?.(event);
      }
    }
    step(1 / 60);
  }
  if (!alive) {
    for (let n = 1; n <= crowd; n++) {
      const u = view.get(n);
      const entry = ['death', n, u.code, u.x, u.y, u.z, 0, Math.round(dir / (Math.PI * 2) * 256) & 255, q.get('cause') || 'bullet', Number(q.get('over')) || 0, q.get('zone') || ''];
      for (const module of modules) module.onEvent?.(entry);
    }
    view.ingest({ t: now + 60, rows: [] });
  }
  let t = 0;
  const seen = [];
  times.forEach((at, i) => {
    while (t < at - 1e-6) {
      const dt = Math.min(1 / 60, at - t);
      t += dt; now += dt * 1000;
      if (alive) view.ingest({ t: now + 40, rows: Array.from({ length: crowd }, (_, n) => row(n + 1, 0.15)) });
      step(dt);
    }
    renderer.render(scene, camera);
    paper.drawImage(gl, (i % cols) * cw, Math.floor(i / cols) * ch);
    paper.fillStyle = 'rgba(255,255,255,0.75)';
    paper.fillRect((i % cols) * cw + 6, Math.floor(i / cols) * ch + 6, 178, 20);
    paper.fillStyle = '#111';
    paper.font = '600 13px ui-monospace, Menlo, monospace';
    paper.fillText(`${at.toFixed(2)} s  ${view.stats.bodies} awake ${view.stats.draws}dc`, (i % cols) * cw + 11, Math.floor(i / cols) * ch + 20);
    seen.push({ at, ...view.stats });
  });
  window.__captureInfo = { id, seen };
  requestAnimationFrame(() => { window.__captureReady = true; });
}
