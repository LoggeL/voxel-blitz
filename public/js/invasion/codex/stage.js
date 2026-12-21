// Codex 3D stage. One WebGL context renders every view (the big turntable and the 18 roster tiles) into
// an offscreen canvas and copies the result into ordinary 2D canvases. Models, material and posing are
// the game's own (units/models, kit.js, view.js), so the codex shows whatever the match shows.
import * as THREE from '../../vendor/three.module.js';
import { createUnitMaterial, UNIT_STATE } from '../units/kit.js';
import { UnitType, Poser } from '../units/view.js';
import { stepMotion } from '../units/motion.js';
import { UNIT_MODELS } from '../units/models/index.js';
import { zoneKind } from './data.js';

const FOV = 27;
const ELEVATION = 0.27;
const ZONE_COLORS = { weak: 0xff4a08, part: 0xffc400, shield: 0x3fa0ff };

function environment(renderer) {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x3b4149);
  const panel = (color, intensity, x, y, z, w, h) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    mesh.position.set(x, y, z);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel(0xffffff, 2.6, 0, 9, 0, 14, 14);
  panel(0xfff1dc, 2, 7, 4, 7, 7, 8);
  panel(0xffa24a, 1.6, -9, 3, -6, 6, 8);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(room, 0.06).texture;
  pmrem.dispose();
  return texture;
}

function scaleFigure() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ color: 0x5b7d9e, roughness: 0.85, emissive: 0x16283a });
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

function pedestal() {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.07, 1, 96),
    new THREE.MeshStandardMaterial({ color: 0x171c22, roughness: 0.55, metalness: 0.55 }));
  base.position.y = -0.5;
  const glow = (inner, outer, opacity) => {
    const mesh = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 128),
      new THREE.MeshBasicMaterial({ color: 0xffa21f, transparent: true, opacity, toneMapped: false, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    return mesh;
  };
  const rim = glow(0.955, 0.975, 0.9), inner = glow(0.66, 0.668, 0.28);
  rim.position.y = inner.position.y = 0.004;
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.ShadowMaterial({ opacity: 0.5 }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.receiveShadow = true;
  shadow.position.y = 0.002;
  group.add(base, rim, inner, shadow);
  group.userData.base = base;
  return group;
}

/** One playback of a unit: the big view and its roster tile run their own clocks and motion. */
function playState(type, def) {
  return { type, def, seed: 0.3, scale: 1, mot: null, walk: 0, mode: '', since: 0, u: {
    state: UNIT_STATE.IDLE, stateTime: 0, speed: 0, vy: 0, walk: 0, aimYaw: 0, aimPitch: 0, hp: 1, parts: 0, seed: 0.3,
    yaw: 0, x: 0, y: 0, z: 0, shotTime: Infinity, hitTime: Infinity, age: 10, dist: 10,
    def, n: 1, id: 'choir:1', data: {}, lost: () => false,
  } };
}

export class Stage {
  constructor() {
    this.canvas = document.createElement('canvas');
    const renderer = this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setScissorTest(true);
    this.width = 0;
    this.height = 0;

    const scene = this.scene = new THREE.Scene();
    scene.environment = environment(renderer);
    scene.environmentIntensity = 0.7;
    scene.add(new THREE.HemisphereLight(0xf2f5ff, 0x3c4048, 1.15));
    const key = this.key = new THREE.DirectionalLight(0xfff3e2, 2.7);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0005;
    scene.add(key, key.target);
    const rim = new THREE.DirectionalLight(0xff9a3c, 1.5);
    rim.position.set(-6, 4, -7);
    scene.add(rim);

    this.pedestal = pedestal();
    this.figure = scaleFigure();
    this.zones = new THREE.Group();
    this.zoneMaterials = [];
    this.zonesFor = null;
    scene.add(this.pedestal, this.figure, this.zones);

    const { material, uniforms } = createUnitMaterial();
    this.material = material;
    this.uniforms = uniforms;
    this.poser = new Poser();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 600);
    this.units = new Map();
    this._v = new THREE.Vector3();
  }

  /** Build one unit's model. Returns false when the model is missing or throws (the rest keeps working). */
  build(def) {
    if (this.units.has(def.id)) return !this.units.get(def.id).failed;
    const group = new THREE.Group();
    group.visible = false;
    this.scene.add(group);
    const entry = { def, group, type: null, failed: false, frame: null, main: null, tile: null };
    this.units.set(def.id, entry);
    try {
      const model = UNIT_MODELS[def.id];
      if (!model) throw new Error('no model registered');
      entry.type = new UnitType(def, model, this.material, group);
      for (const part of entry.type.parts) part.mesh.castShadow = true;
      entry.main = playState(entry.type, def);
      entry.tile = playState(entry.type, def);
      entry.frame = this._measure(entry);
    } catch (error) {
      console.error(`[codex] model ${def.id} failed`, error);
      entry.failed = true;
    }
    return !entry.failed;
  }

  /** Radius around the turntable axis and height range of the idle pose. */
  _measure(entry) {
    const { type, def } = entry;
    type.evaluate(this.poser, entry.main.u, 0, 0, 0, 0, 0, 1);
    let r2 = 0, minY = Infinity, maxY = -Infinity;
    const v = this._v;
    for (let i = 0; i < type.parts.length; i++) {
      if (type.hidden[i]) continue;
      const position = type.parts[i].geometry.getAttribute('position');
      for (let k = 0; k < position.count; k++) {
        v.fromBufferAttribute(position, k).applyMatrix4(type.world[i]);
        r2 = Math.max(r2, v.x * v.x + v.z * v.z);
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
      }
    }
    if (!Number.isFinite(minY)) { r2 = def.radius * def.radius; minY = 0; maxY = def.height; }
    const radius = Math.max(0.25, Math.sqrt(r2));
    const flying = def.flyHeight > 0;
    const lift = flying ? Math.max(0.35, radius * 0.3) - Math.min(0, minY) : 0;
    return { radius, minY, maxY, lift, flying };
  }

  _pose(entry, play, t, dt, yaw, mode) {
    const { u, def } = play;
    if (play.mode !== mode) { play.mode = mode; play.since = t; }
    const since = t - play.since;
    u.aimYaw = 0; u.aimPitch = 0; u.shotTime = Infinity;
    if (mode === 'march') {
      play.walk += def.speed * dt;
      u.state = UNIT_STATE.MOVE; u.stateTime = since; u.speed = def.speed; u.walk = play.walk;
    } else if (mode === 'attack') {
      const phase = since % 2.1;
      u.speed = 0;
      if (phase < 0.8) { u.state = UNIT_STATE.WINDUP; u.stateTime = phase; }
      else { u.state = UNIT_STATE.ATTACK; u.stateTime = phase - 0.8; u.shotTime = (phase - 0.8) % 0.45; }
    } else {
      u.state = UNIT_STATE.IDLE; u.stateTime = since; u.speed = 0;
    }
    const f = entry.frame;
    const lift = f.lift + (f.flying ? Math.sin(t * 1.6) * f.radius * 0.045 : 0);
    // It walks on straight ahead for its own motion; only the drawing stays on the turntable.
    u.yaw = 0; u.y = lift; u.z = -u.walk; u.age += dt;
    const type = entry.type, poser = this.poser;
    stepMotion(play, u, Math.min(dt, 0.1));
    type.begin();
    type.evaluate(poser, u, t, 0, lift, 0, yaw, 1);
    for (let i = 0; i < type.parts.length; i++) {
      if (type.hidden[i]) continue;
      type.push(i, type.world[i], 0, poser.all * poser.g[i], 0, 0);
    }
    type.end();
    return lift;
  }

  _buildZones(entry) {
    for (const child of [...this.zones.children]) { this.zones.remove(child); child.geometry.dispose(); child.material.dispose(); }
    this.zoneMaterials = [];
    this.zonesFor = entry.def.id;
    for (const zone of entry.def.zones ?? []) {
      const kind = zoneKind(zone);
      if (!kind) continue;
      const size = zone.max.map((value, i) => value - zone.min[i]);
      const centre = zone.min.map((value, i) => value + size[i] / 2);
      const box = new THREE.BoxGeometry(...size);
      const color = ZONE_COLORS[kind];
      const fill = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.2,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color,
        transparent: true, opacity: 0.75, depthTest: false, toneMapped: false }));
      for (const object of [fill, edges]) {
        object.position.set(...centre);
        object.renderOrder = 10;
        this.zones.add(object);
      }
      this.zoneMaterials.push({ fill: fill.material, edges: edges.material });
    }
  }

  _ensureSize(w, h) {
    if (w <= this.width && h <= this.height) return;
    this.width = Math.max(this.width, w);
    this.height = Math.max(this.height, h);
    this.renderer.setSize(this.width, this.height, false);
  }

  /**
   * Draw one unit into the 2D context `target` (w x h device pixels).
   * opts: { t, dt, yaw, mode, main, zones, figure }. Returns the lift of the unit above the floor.
   */
  draw(id, target, w, h, opts) {
    const entry = this.units.get(id);
    if (!entry || entry.failed || w < 2 || h < 2) return null;
    this._ensureSize(w, h);
    for (const other of this.units.values()) other.group.visible = other === entry;
    this.uniforms.unitTime.value = opts.t;
    const lift = this._pose(entry, opts.main ? entry.main : entry.tile, opts.t, opts.dt, opts.yaw, opts.mode);
    const f = entry.frame, main = !!opts.main;

    let radius = f.radius, minY = f.minY + f.lift, maxY = f.maxY + f.lift;
    const floor = radius * 1.14;
    this.pedestal.visible = main;
    this.figure.visible = main && !!opts.figure;
    this.zones.visible = main && !!opts.zones;
    if (main) {
      const thick = Math.min(0.7, floor * 0.1);
      this.pedestal.scale.set(floor, 1, floor);
      this.pedestal.userData.base.scale.y = thick;
      this.pedestal.userData.base.position.y = -thick / 2;
      radius = floor;
      minY = -thick;
      if (this.figure.visible) {
        const fx = floor + 0.55;
        this.figure.position.set(fx * 0.86, 0, fx * 0.5);
        radius = Math.max(radius, fx + 0.3);
        maxY = Math.max(maxY, 1.85);
      }
      if (this.zonesFor !== id) this._buildZones(entry);
      this.zones.position.y = lift;
      this.zones.rotation.y = opts.yaw;
      const pulse = 0.5 + 0.5 * Math.sin(opts.t * 3.2);
      for (const m of this.zoneMaterials) { m.fill.opacity = 0.1 + 0.2 * pulse; m.edges.opacity = 0.5 + 0.4 * pulse; }
      const s = Math.max(radius, maxY) * 1.25, key = this.key;
      key.position.set(s * 0.8, s * 1.5, s);
      key.shadow.normalBias = 0.015 * Math.max(1, s / 5);
      const cam = key.shadow.camera;
      cam.left = cam.bottom = -s; cam.right = cam.top = s; cam.near = 0.1; cam.far = s * 5;
      cam.updateProjectionMatrix();
    }

    const camera = this.camera;
    camera.aspect = w / h;
    const tanV = Math.tan(FOV * Math.PI / 360), tanH = tanV * camera.aspect;
    const half = (maxY - minY) / 2, cos = Math.cos(ELEVATION), sin = Math.sin(ELEVATION);
    const vertical = (half * cos + radius * sin * (main ? 0.75 : 0.55)) / tanV;
    const horizontal = radius * (main ? 1.02 : 0.9) / tanH;
    const distance = Math.max(vertical, horizontal) * (main ? 1.2 : 1.04) + radius * cos * 0.7;
    const midY = (maxY + minY) / 2 + (main ? half * 0.08 : 0);
    camera.position.set(0, midY + distance * sin, distance * cos);
    camera.lookAt(0, midY, 0);
    camera.near = Math.max(0.02, distance / 200);
    camera.far = distance + radius * 6 + 20;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    const r = this.renderer;
    r.setViewport(0, 0, w, h);
    r.setScissor(0, 0, w, h);
    r.clear();
    r.render(this.scene, camera);
    target.clearRect(0, 0, w, h);
    target.drawImage(this.canvas, 0, this.height - h, w, h, 0, 0, w, h);
    return lift;
  }

  /**
   * Screen position (0..1 of the last drawn view) of a unit-space point, plus its depth relative to the
   * turntable axis (> 0: on the far side).
   */
  project(point, yaw, lift) {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const x = point[0] * c + point[2] * s, z = -point[0] * s + point[2] * c;
    const v = this._v.set(x, point[1] + lift, z).project(this.camera);
    return { x: v.x * 0.5 + 0.5, y: 0.5 - v.y * 0.5, depth: -z };
  }
}
