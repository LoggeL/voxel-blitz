// Contact sheet of one Iron Choir unit model: front, three-quarter, side and back, each with a 1.8 m human
// reference under neutral light. Driven by tools/invasion/capture-unit.mjs through URL parameters.
import * as THREE from '../vendor/three.module.js';
import { unitDef } from '../../../shared/invasion/units/index.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';
import { UNIT_MODELS } from '../invasion/units/models/index.js';
import { createUnitMaterial } from '../invasion/units/kit.js';
import { UnitType, Poser } from '../invasion/units/view.js';
import { drawStrip } from './invasion-strip.js';

const DEFAULT_T = { IDLE: 0.5, MOVE: 0.35, WINDUP: 0.6, ATTACK: 0.12, SPECIAL: 0.5, STAGGER: 0.2, JUMP: 0.3, CLIMB: 0.3, DYING: 0.6, SPECIAL2: 0.5 };
const VIEWS = [
  { name: 'FRONT', dir: [0, 0.12, -1] },
  { name: 'THREE-QUARTER', dir: [0.78, 0.42, -0.9] },
  { name: 'SIDE', dir: [1, 0.12, 0] },
  { name: 'BACK', dir: [0, 0.12, 1] },
];

function zoneColor(zone) {
  if (zone.bullets !== undefined) return 0x2f8fff;
  if (zone.weak) return 0xff3d00;
  if (zone.hp) return 0xffc400;
  return 0x00c46a;
}

function humanReference() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x4d6b8a, roughness: 0.9 });
  const add = (geometry, x, y) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, 0);
    mesh.castShadow = true;
    group.add(mesh);
  };
  add(new THREE.SphereGeometry(0.115, 20, 14), 0, 1.685);
  add(new THREE.CapsuleGeometry(0.17, 0.42, 4, 14), 0, 1.18);
  add(new THREE.CapsuleGeometry(0.075, 0.72, 4, 10), 0.105, 0.435);
  add(new THREE.CapsuleGeometry(0.075, 0.72, 4, 10), -0.105, 0.435);
  add(new THREE.CapsuleGeometry(0.058, 0.58, 4, 10), 0.255, 1.1);
  add(new THREE.CapsuleGeometry(0.058, 0.58, 4, 10), -0.255, 1.1);
  return group;
}

function environment(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x6a6e73);
  const panel = (color, intensity, x, y, z, w, h) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(0xffffff, 3, 0, 9, 0, 14, 14);
  panel(0xfff1dc, 2, 8, 4, -6, 7, 8);
  panel(0xdde8ff, 1.3, -9, 3, 5, 7, 8);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(room, 0.06).texture;
  pmrem.dispose();
  return texture;
}

function main() {
  const q = new URLSearchParams(location.search);
  const id = q.get('id') || '';
  const def = unitDef(id), model = UNIT_MODELS[id];
  if (!def || !model) throw new Error(`unknown unit '${id}'`);
  const stateName = (q.get('state') || 'idle').toUpperCase();
  if (!(stateName in UNIT_STATE)) throw new Error(`unknown state '${stateName}' (${Object.keys(UNIT_STATE).join(', ').toLowerCase()})`);
  const state = UNIT_STATE[stateName];
  const time = q.has('t') ? Math.max(0, Number(q.get('t')) || 0) : DEFAULT_T[stateName];
  const zonesOn = q.get('zones') === '1';
  const aim = (q.get('aim') || '0,0').split(',').map(v => (Number(v) || 0) * Math.PI / 180);
  const lost = new Set((q.get('lost') || '').split(',').filter(Boolean));
  const width = Number(q.get('width')) || 1600, height = Number(q.get('height')) || 1100;

  const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('view'), antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8d9298);
  scene.environment = environment(renderer);
  scene.environmentIntensity = 0.75;
  scene.add(new THREE.HemisphereLight(0xffffff, 0x60646a, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xe4ecff, 0.7);
  fill.position.set(-6, 4, 7);
  scene.add(fill);

  const group = new THREE.Group();
  scene.add(group);
  const { material, uniforms } = createUnitMaterial();
  uniforms.unitTime.value = time;
  const type = new UnitType(def, model, material, group);
  const poser = new Poser();
  if (q.has('strip')) {
    drawStrip({ q, scene, renderer, group, type, poser, def, uniforms, key, width, height, lost, aim, stateName });
    return;
  }
  let parts = 0, bit = 0;
  for (const zone of def.zones) if (zone.hp) { if (lost.has(zone.id)) parts |= 1 << bit; bit++; }
  const moving = state === UNIT_STATE.MOVE;
  const data = {};
  const u = {
    state, stateTime: 0, speed: moving ? def.speed : 0, vy: 0, walk: 0, aimYaw: aim[0], aimPitch: aim[1], hp: 1, parts,
    seed: 0.3, yaw: 0, x: 0, y: 0, z: 0, shotTime: Infinity, hitTime: Infinity, age: 10, dist: 10, def, n: 1, id: 'choir:1', data, flags: Number(q.get('flags')) || 0,
    lost: zoneId => lost.has(zoneId),
  };
  const lift = def.flyHeight > 0 ? Math.max(0.6, def.height * 0.2) : 0;
  const steps = Math.max(1, Math.ceil(time * 60));
  for (let i = 1; i <= steps; i++) {
    const now = time * i / steps;
    u.stateTime = now;
    u.walk = moving ? def.speed * now : 0;
    u.shotTime = state === UNIT_STATE.ATTACK ? now : Infinity;
    type.evaluate(poser, u, now, 0, lift, 0, 0, q.get('elite') ? 1.3 : 1);
  }
  if (type.poseFailed) throw new Error(`pose() of ${id} threw; see console`);
  type.begin();
  let triangles = 0;
  const gone = new Set([...lost].flatMap(id => type.breakParts(id)));
  const bounds = new THREE.Box3();
  for (let i = 0; i < type.parts.length; i++) {
    const part = type.parts[i];
    triangles += part.geometry.index.count / 3;
    if (type.hidden[i] || gone.has(i)) continue;
    bounds.union(part.geometry.boundingBox.clone().applyMatrix4(type.world[i]));
    type.push(i, type.world[i], 0, poser.all * poser.g[i], 0, q.get('elite') ? 2 : 0);
  }
  type.end();
  for (const part of type.parts) part.mesh.castShadow = true;

  if (zonesOn) {
    for (const zone of def.zones) {
      const size = zone.max.map((v, i) => v - zone.min[i]);
      const geometry = new THREE.BoxGeometry(...size);
      const color = zoneColor(zone);
      const fillMesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.13, depthWrite: false }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.8 }));
      for (const object of [fillMesh, edges]) {
        object.position.set(...zone.min.map((v, i) => v + size[i] / 2));
        object.position.y += lift;
        object.renderOrder = 10;
        scene.add(object);
      }
      bounds.expandByPoint(new THREE.Vector3(zone.min[0], zone.min[1] + lift, zone.min[2]));
      bounds.expandByPoint(new THREE.Vector3(zone.max[0], zone.max[1] + lift, zone.max[2]));
    }
  }
  bounds.expandByPoint(new THREE.Vector3(0, 0, 0));

  const span = Math.max(4, bounds.getSize(new THREE.Vector3()).length());
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(span * 12, span * 12), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const cells = Math.min(80, Math.ceil(span * 3) * 2);
  const grid = new THREE.GridHelper(cells, cells, 0x767c83, 0x868c93);
  grid.position.y = 0.002;
  scene.add(grid);
  const human = humanReference();
  scene.add(human);
  key.position.set(span * 0.7, span * 1.4, -span);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02 * Math.max(1, span / 6);
  Object.assign(key.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.1, far: span * 6 });
  key.shadow.camera.updateProjectionMatrix();

  const overlay = document.getElementById('overlay');
  const label = (text, left, top) => {
    const element = document.createElement('div');
    element.className = 'label';
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.append(text);
    overlay.append(element);
    return element;
  };
  const cw = Math.floor(width / 2), ch = Math.floor(height / 2);
  const camera = new THREE.PerspectiveCamera(28, cw / ch, 0.05, span * 40);
  const tanV = Math.tan(camera.fov * Math.PI / 360), tanH = tanV * camera.aspect;
  renderer.setScissorTest(true);
  VIEWS.forEach((view, index) => {
    const d = new THREE.Vector3(...view.dir).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(d).normalize();
    const up = d.clone().cross(right);
    // The reference figure stands just right of the unit in every view.
    let reach = 0;
    const corner = new THREE.Vector3();
    const corners = [];
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? bounds.max.x : bounds.min.x, c & 2 ? bounds.max.y : bounds.min.y, c & 4 ? bounds.max.z : bounds.min.z);
      corners.push(corner.clone());
      reach = Math.max(reach, corner.x * right.x + corner.z * right.z);
    }
    human.position.set(right.x, 0, right.z).normalize().multiplyScalar(reach + 0.6);
    human.rotation.y = Math.atan2(-d.x, -d.z);
    const all = bounds.clone();
    all.expandByPoint(human.position.clone().add(new THREE.Vector3(0.35, 1.82, 0.35)));
    all.expandByPoint(human.position.clone().add(new THREE.Vector3(-0.35, 0, -0.35)));
    const target = all.getCenter(new THREE.Vector3());
    let distance = 1;
    for (let c = 0; c < 8; c++) {
      corner.set(c & 1 ? all.max.x : all.min.x, c & 2 ? all.max.y : all.min.y, c & 4 ? all.max.z : all.min.z).sub(target);
      const depth = corner.dot(d);
      distance = Math.max(distance, depth + Math.abs(corner.dot(right)) / tanH, depth + Math.abs(corner.dot(up)) / tanV);
    }
    camera.position.copy(target).addScaledVector(d, distance * 1.05);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    const col = index % 2, row = Math.floor(index / 2);
    renderer.setViewport(col * cw, height - (row + 1) * ch, cw, ch);
    renderer.setScissor(col * cw + 1, height - (row + 1) * ch + 1, cw - 2, ch - 2);
    renderer.render(scene, camera);
    label(view.name, col * cw + 10, row * ch + (row === 0 ? 38 : 10));
  });

  const size = bounds.getSize(new THREE.Vector3());
  label(`${def.name}  ${stateName.toLowerCase()} t=${time.toFixed(2)}s  ${type.parts.length} parts  ${(triangles / 1000).toFixed(1)}k tris  ` +
    `${size.x.toFixed(1)} x ${size.y.toFixed(1)} x ${size.z.toFixed(1)} m  (def h ${def.height} r ${def.radius})`, 10, 8);
  if (zonesOn) {
    const legend = label('zones:', 10, height - 30);
    for (const zone of def.zones) {
      const swatch = document.createElement('span');
      swatch.className = 'swatch';
      swatch.style.background = `#${zoneColor(zone).toString(16).padStart(6, '0')}`;
      legend.append(swatch, zone.id);
    }
  }
  window.__captureInfo = { id, state: stateName, t: time, parts: type.parts.length, triangles };
  requestAnimationFrame(() => { window.__captureReady = true; });
}

const fail = error => {
  console.error(error);
  window.__captureError = String(error?.stack || error);
};
const query = new URLSearchParams(location.search);
if (query.get('death')) import('./invasion-death-capture.js').then(module => module.deathStrip(query)).catch(fail);
else try { main(); } catch (error) { fail(error); }
