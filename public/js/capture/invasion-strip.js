// Film strip of one Iron Choir unit: N frames of a state sequence, simulated at 60 Hz with the motion layer on, over a
// ground grid that stands still (a foot that slides is seen sliding). Options: tools/invasion/capture-unit.mjs.
import * as THREE from '../vendor/three.module.js';
import { UNIT_STATE } from '../../../shared/invasion/wire.js';
import { stepMotion } from '../invasion/units/motion.js';

const VIEWS = { side: [1, 0.1, 0], front: [0, 0.12, -1], back: [0, 0.12, 1], quarter: [0.8, 0.35, -0.85], rear: [0.8, 0.35, 0.85] };
const STEP = 1 / 60;
const RAD = Math.PI / 180;

/** 'move@2:1.5,windup:0.5' -> [{ state, speed, seconds }] */
export function parseSequence(text, def) {
  return text.split(',').filter(Boolean).map(entry => {
    const [head, seconds] = entry.split(':'), [name, speed] = head.split('@');
    const state = UNIT_STATE[name.toUpperCase()];
    if (state === undefined) throw new Error(`unknown state '${name}'`);
    return { name, state, seconds: Number(seconds) || 1, speed: speed !== undefined ? Number(speed) : state === UNIT_STATE.MOVE ? def.speed : 0 };
  });
}

/**
 * Plays a sequence on one unit record the way UnitView does. `step()` advances 1/60 s and poses the unit.
 * `events`: hits [{ at, dir }] and an impact, both by heading relative to the unit's facing.
 */
export function createPlayer({ type, poser, sequence, turn = 0, strafe = 0, seed = 0.3, hits = [], impact = null, aim = [0, 0], lost = new Set(), scale = 1 }) {
  let bits = 0, bit = 0;
  for (const zone of type.def.zones) if (zone.hp) { if (lost.has(zone.id)) bits |= 1 << bit; bit++; }
  const unit = { n: 1, def: type.def, type, scale, seed, mot: null };
  const u = {
    state: sequence[0].state, stateTime: 0, speed: sequence[0].speed / scale, vy: 0, walk: 0, aimYaw: aim[0], aimPitch: aim[1], hp: 1, parts: bits, seed,
    yaw: 0, x: 0, y: type.def.flyHeight > 0 ? Math.max(0.6, type.def.height * 0.2) : 0, z: 0, mot: null, shotTime: Infinity, hitTime: Infinity,
    age: 10, dist: 10, def: type.def, n: 1, id: 'choir:1', data: {}, lost: id => lost.has(id),
  };
  const ground = u.y;
  let clock = 0, left = sequence[0].seconds, index = 0;
  const player = {
    u, unit,
    get time() { return clock; },
    get name() { return sequence[index].name; },
    pose() { type.evaluate(poser, u, clock, u.x, u.y, u.z, u.yaw, scale); },
    step() {
      clock += STEP; u.age += STEP; left -= STEP;
      if (left <= 1e-6 && index < sequence.length - 1) {
        left += sequence[++index].seconds;
        if (sequence[index].state !== u.state) { u.state = sequence[index].state; u.stateTime = 0; }
        if (u.state === UNIT_STATE.JUMP) u.vy = 6;
        if (u.state === UNIT_STATE.DYING && impact) unit.impact = { ...impact, dir: u.yaw + impact.dir };
      } else u.stateTime += STEP;
      const want = sequence[index].speed;
      if (u.state !== UNIT_STATE.DYING) u.yaw += turn * STEP;
      u.speed += (want / scale - u.speed) * (1 - Math.exp(-STEP * 10));
      const heading = u.yaw + strafe, moved = u.speed * scale * STEP;
      u.x -= Math.sin(heading) * moved; u.z -= Math.cos(heading) * moved; u.walk += moved / scale;
      if (u.y > ground || u.vy > 0) { u.vy -= 16 * STEP; u.y = Math.max(ground, u.y + u.vy * STEP); if (u.y === ground) u.vy = 0; }
      u.shotTime = u.state === UNIT_STATE.ATTACK ? u.stateTime : Infinity;
      u.hitTime = Infinity;
      for (const hit of hits) if (clock >= hit.at) { u.hitTime = clock - hit.at; unit.hitDir = u.yaw + hit.dir; }
      stepMotion(unit, u, STEP);
      player.pose();
    },
  };
  return player;
}

export function drawStrip({ q, scene, renderer, type, poser, def, uniforms, key, width, height, lost, aim, stateName }) {
  const count = Math.max(1, Math.min(40, Number(q.get('strip')) || 8));
  const sequence = parseSequence(q.get('seq') || `${stateName.toLowerCase()}:${q.get('span') || 1.2}`, def);
  const total = sequence.reduce((sum, entry) => sum + entry.seconds, 0);
  const from = Number(q.get('from')) || 0, span = Number(q.get('span')) || total - from;
  const hits = (q.get('hit') || '').split(',').filter(Boolean).map(h => h.split('@').map(Number)).map(([at, dir]) => ({ at, dir: (dir || 0) * RAD }));
  const blow = q.get('impact')?.split(',');
  const player = createPlayer({ type, poser, sequence, hits, aim, lost, turn: (Number(q.get('turn')) || 0) * RAD, strafe: (Number(q.get('strafe')) || 0) * RAD,
    seed: q.has('seed') ? Number(q.get('seed')) : 0.3, scale: q.get('elite') ? 1.3 : 1,
    impact: blow ? { dir: Number(blow[0]) * RAD, cause: blow[1] || 'bullet', over: Number(blow[2]) || 0 } : null });

  const size = Math.max(def.height * 1.25, type.bounds.getSize(new THREE.Vector3()).length() * 0.72) * player.unit.scale;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const cell = size > 6 ? 1 : 0.5;
  const grid = new THREE.GridHelper(80 * cell, 80, 0x3c4650, 0x6d747b);
  grid.position.y = 0.004;
  scene.add(ground, grid);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -size * 1.5, right: size * 1.5, top: size * 1.5, bottom: -size * 1.5, near: 0.1, far: size * 8 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.normalBias = 0.02;
  for (const part of type.parts) part.mesh.castShadow = true;

  // Wide cells for long units seen from the side; as many columns as fill the sheet.
  const dir = new THREE.Vector3(...(VIEWS[q.get('view') || 'side'] ?? VIEWS.side)).normalize();
  let columns = count;
  for (let c = 1; c <= count; c++) if ((width / c) / (height / Math.ceil(count / c)) < 1.25) { columns = c; break; }
  const rows = Math.ceil(count / columns), cw = Math.floor(width / columns), ch = Math.floor(height / rows);
  const camera = new THREE.PerspectiveCamera(24, cw / ch, 0.05, 2000);
  const distance = size * 0.62 / Math.tan(12 * RAD) / Math.min(1, cw / ch);
  const overlay = document.getElementById('overlay');
  renderer.setScissorTest(true);
  const gone = new Set([...lost].flatMap(id => type.breakParts(id)));
  const steps = Math.max(1, Math.round(total / STEP));
  let shot = 0;
  for (let i = 0; i <= steps && shot < count; i++) {
    if (i) player.step(); else player.pose();
    if (player.time + 1e-6 < from + (count > 1 ? span * shot / (count - 1) : 0) && i < steps) continue;
    const { u } = player;
    uniforms.unitTime.value = player.time;
    type.begin();
    for (let n = 0; n < type.parts.length; n++) {
      if (type.hidden[n] || gone.has(n)) continue;
      type.push(n, type.world[n], u.hitTime < 0.16 ? 0.7 * (1 - u.hitTime / 0.16) : 0, poser.all * poser.g[n], 0, q.get('elite') ? 2 : 0);
    }
    type.end();
    const centre = new THREE.Vector3(u.x, u.y * 0.5 + size * 0.42, u.z);
    camera.position.copy(centre).addScaledVector(dir, distance);
    camera.lookAt(centre);
    camera.updateMatrixWorld();
    key.target.position.copy(centre);
    key.position.set(u.x + size * 1.2, size * 2.6, u.z - size * 1.4);
    const col = shot % columns, row = Math.floor(shot / columns);
    renderer.setViewport(col * cw, height - (row + 1) * ch, cw, ch);
    renderer.setScissor(col * cw + 1, height - (row + 1) * ch + 1, cw - 2, ch - 2);
    renderer.render(scene, camera);
    const label = document.createElement('div');
    label.className = 'label';
    label.style.left = `${col * cw + 4}px`;
    label.style.top = `${row * ch + 4}px`;
    label.append(`${shot ? '' : `${def.name}  `}${player.time.toFixed(2)} ${player.name} ${u.stateTime.toFixed(2)}`);
    overlay.append(label);
    shot++;
  }
  if (type.poseFailed) throw new Error(`pose() of ${def.id} threw; see console`);
  window.__captureInfo = { id: def.id, frames: shot, total };
  requestAnimationFrame(() => { window.__captureReady = true; });
}
