// Bastion enemy models against the server hit volumes (docs/pve-bastion.md):
// what is drawn can be hit and what can be hit is drawn.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../public/js/vendor/three.module.js';
import { BASTION_ENEMIES } from '../shared/bastion.js';
import { combatHitboxes, playerHitboxes, rayPlayerHitboxes } from '../shared/player-hitboxes.js';
import { sweepPlayers } from '../server/sim/projectile-contact.js';
import { WEAPON_IDS } from '../shared/combatmath.js';

globalThis.document = { createElement: () => ({ getContext: () => new Proxy({}, { get: (object, key) => object[key] ?? (() => {}) }) }) };
const { makeVehicleAvatar, bastionWarmupRig } = await import('../public/js/avatar/bastion-vehicle.js');
const { makeAvatar, updateAvatarWeaponPose, updateAvatarStancePose, disposeAvatar } = await import('../public/js/avatar/avatar.js');
const { updateBastionAvatar } = await import('../public/js/avatar/bastion-avatar.js');
const { armorKit, ARMOR_REPLACES } = await import('../public/js/avatar/bastion-armor.js');

const { prepareCharacterTree } = await import('../public/js/engine/character-light.js');
const { programVariant } = await import('../public/js/engine/shader-warmup.js');

// Every enemy paint program must already be among the loading screen's warm-up variants.
const warmed = new Set(), rig = bastionWarmupRig();
prepareCharacterTree(rig.group, false);
rig.group.traverse(o => { if (o.isMesh) warmed.add(programVariant(o, o.material)); });
function assertWarmed(root, label) {
  prepareCharacterTree(root, false);
  let paint = 0;
  root.traverse(o => {
    if (!o.isMesh || !o.material.name?.startsWith('bastion-')) return;
    paint++;
    assert.ok(warmed.has(programVariant(o, o.material)), `${label} ${o.name} is not covered by the shader warm-up`);
  });
  assert.ok(paint > 0, `${label} uses the shared enemy paint`);
}

const point = new THREE.Vector3(), instance = new THREE.Matrix4();
function vertices(root, include = () => true) {
  const out = [];
  root.updateMatrixWorld(true);
  root.traverseVisible(object => {
    if (!object.isMesh || !include(object)) return;
    const position = object.geometry.attributes.position;
    for (let k = 0; k < (object.isInstancedMesh ? object.count : 1); k++) {
      if (object.isInstancedMesh) object.getMatrixAt(k, instance); else instance.identity();
      instance.premultiply(object.matrixWorld);
      for (let i = 0; i < position.count; i += 3) out.push(point.fromBufferAttribute(position, i).applyMatrix4(instance).toArray());
    }
  });
  return out;
}
function gap(p, box) {
  const o = [p[0] - box.center[0], p[1] - box.center[1], p[2] - box.center[2]];
  return Math.hypot(...[0, 1, 2].map(i => Math.max(0,
    Math.abs(o[0] * box.basis[i][0] + o[1] * box.basis[i][1] + o[2] * box.basis[i][2]) - box.half[i])));
}
function outside(points, boxes, tolerance) {
  let count = 0, worst = 0;
  for (const p of points) {
    let nearest = Infinity;
    for (const box of boxes) { nearest = Math.min(nearest, gap(p, box)); if (nearest === 0) break; }
    if (nearest > tolerance) count++;
    worst = Math.max(worst, nearest);
  }
  return { share: count / points.length, worst };
}

/** Share of sight lines that agree: hitting the volume and seeing the model. */
function agreement(avatar, row) {
  const meshes = [];
  avatar.group.traverseVisible(o => { if (o.isMesh) meshes.push(o); });
  for (const mesh of meshes) if (!mesh.isInstancedMesh) mesh.geometry.computeBoundingSphere();
  const ray = new THREE.Raycaster(), origin = new THREE.Vector3(), direction = new THREE.Vector3();
  let volume = 0, model = 0, both = 0;
  for (const angle of [0, Math.PI / 4, Math.PI / 2, Math.PI]) {
    const forward = [-Math.sin(row.yaw + angle), -Math.cos(row.yaw + angle)];
    for (let u = -2.4; u <= 2.4; u += 0.12) for (let h = 0.06; h < 4.4; h += 0.12) {
      origin.set(row.x + forward[0] * 12 + forward[1] * u, row.y + h, row.z + forward[1] * 12 - forward[0] * u);
      direction.set(-forward[0], 0, -forward[1]);
      ray.set(origin, direction);
      const seen = ray.intersectObjects(meshes, false).length > 0;
      const hit = !!rayPlayerHitboxes(origin.toArray(), direction, row, 30);
      if (hit) volume++;
      if (seen) model++;
      if (hit && seen) both++;
    }
  }
  return { volumeSeen: both / volume, modelHit: both / model };
}

// 1. Vehicles: drawn geometry stays in the hit boxes while parked, driving and turning.
for (const kind of ['buggy', 'apc', 'walker']) {
  const profile = BASTION_ENEMIES[kind];
  const avatar = makeVehicleAvatar(`v-${kind}`, kind);
  avatar.alive = true;
  const row = { x: 40, y: 15, z: 30, yaw: 0.7, pitch: 0, npcVehicle: true, npcRole: kind, combatBox: profile.combatBox,
    hp: profile.hp, npcAttack: 'advance', moveSpeed: 0 };
  const step = (move, turn = 0) => {
    row.yaw += turn;
    row.x -= Math.sin(row.yaw) * move; row.z -= Math.cos(row.yaw) * move;
    avatar.group.position.set(row.x, row.y, row.z); avatar.group.rotation.set(0, row.yaw, 0);
    avatar.update(1 / 60, row);
  };
  // The APC whip antenna is the one thin part left unhittable.
  const antenna = p => {
    if (kind !== 'apc') return false;
    const local = avatar.group.worldToLocal(new THREE.Vector3(...p));
    return local.y > 1.9 && Math.abs(local.x + 0.69) < 0.03 && Math.abs(local.z - 1.46) < 0.07;
  };
  const check = (label, tolerance) => {
    const drawn = vertices(avatar.group).filter(p => !antenna(p));
    const { share, worst } = outside(drawn, combatHitboxes(row), tolerance);
    assert.ok(share < 0.004 && worst < tolerance + 0.09, `${kind} ${label}: ${(share * 100).toFixed(2)}% outside, worst ${worst.toFixed(3)} m`);
  };
  step(0);
  assertWarmed(avatar.group, kind);
  check('parked', 0.05);
  const { volumeSeen, modelHit } = agreement(avatar, row);
  console.log(`  ${kind}: ${(volumeSeen * 100).toFixed(0)}% of hitting sight lines show the model, ${(modelHit * 100).toFixed(0)}% of seen model is hittable`);
  assert.ok(volumeSeen > { buggy: 0.68, apc: 0.8, walker: 0.66 }[kind] && modelHit > 0.97,
    `${kind} silhouette agreement ${volumeSeen.toFixed(2)}/${modelHit.toFixed(2)}`);
  // Server rows report no speed for hulls: the gait comes from their positions.
  const pose = () => vertices(avatar.group, o => o.isInstancedMesh).map(p => avatar.group.worldToLocal(new THREE.Vector3(...p)).toArray());
  const before = pose();
  for (let frame = 0; frame < 90; frame++) {
    step(profile.speed / 60, frame > 45 ? 0.01 : 0);
    if (frame % 9 === 0) check(`driving frame ${frame}`, 0.09);
  }
  assert.ok(pose().some((p, i) => Math.hypot(p[0] - before[i][0], p[1] - before[i][1], p[2] - before[i][2]) > 0.08), `${kind} wheels or legs move`);
  // Damage thirds shed panels; the wreck stays and burns out.
  const shown = () => avatar.parts.panels.filter(panel => panel.visible).length;
  assert.equal(shown(), 2);
  row.hp = profile.hp * 0.5; step(0); assert.equal(avatar.damageStage, 1); assert.equal(shown(), 1);
  row.hp = profile.hp * 0.2; step(0); assert.equal(avatar.damageStage, 2); assert.equal(shown(), 0);
  assert.ok(avatar.beginDeath()); for (let i = 0; i < 60; i++) avatar.update(1 / 60, null);
  assert.ok(avatar.hull.position.y < -0.1, `${kind} wreck sags`);
  avatar.reset(); assert.equal(shown(), 2); assert.equal(avatar.hull.position.y, 0);
  // Joining late, a battered hull appears battered: no panels flying off on first sight.
  const bursts = [];
  avatar.fx = { emit: name => bursts.push(name) };
  step(0);
  assert.equal(avatar.damageStage, 2); assert.ok(!bursts.includes('debris'), `${kind} late join bursts`);
  avatar.dispose();
}

// 2. The server damages the same hull: rotated, with open air between the walker legs.
{
  const walker = { x: 0, y: 0, z: 0, yaw: 0, npcVehicle: true, npcRole: 'walker', combatBox: BASTION_ENEMIES.walker.combatBox };
  const along = (x, y, p = walker) => !!rayPlayerHitboxes([x, y, -9], { x: 0, y: 0, z: 1 }, p, 20);
  assert.equal(along(0, 0.9), false, 'between the walker legs is open air');
  assert.ok(along(1.36, 2.88) && along(0, 3.5) && along(1.33, 0.2), 'gun pod, hull and foot are hits');
  const apc = { x: 0, y: 0, z: 0, yaw: 0, npcVehicle: true, npcRole: 'apc', combatBox: BASTION_ENEMIES.apc.combatBox };
  const across = (z, p) => !!rayPlayerHitboxes([-9, 1.0, z], { x: 1, y: 0, z: 0 }, p, 20);
  assert.ok(across(-1.95, apc), 'the APC nose is a hit');
  assert.equal(across(-2.4, apc), false);
  assert.ok(across(0, { ...apc, yaw: Math.PI / 2 }) && along(-1.9, 1.0, { ...apc, yaw: Math.PI / 2 }), 'the hit hull turns with the yaw');
  // Flying rounds reach hull parts higher than the infantry broad-phase envelope.
  const targets = new Map([['w', walker]]);
  assert.ok(sweepPlayers({ x: 0, y: 3.5, z: -6 }, { x: 0, y: 3.5, z: 0 }, 0.1, targets, () => true), 'a rocket at the cupola connects');
}

// 3. Infantry role armour stays on the shared body zones.
for (const role of ['runner', 'breacher', 'heavy', 'brute', 'juggernaut']) {
  const profile = BASTION_ENEMIES[role], weapon = WEAPON_IDS.indexOf(profile.weapon);
  const avatar = makeAvatar(`npc-${role}`, role, 'bravo');
  const row = { x: 3, y: 1, z: -2, yaw: 0.6, pitch: 0, weapon, bodyScale: profile.scale, npcRole: role, npcScale: profile.scale,
    hp: profile.hp, armor: profile.armor, npcAttack: 'advance' };
  updateBastionAvatar(avatar, row);
  avatar.group.scale.setScalar(profile.scale);
  avatar.group.position.set(row.x, row.y, row.z); avatar.group.rotation.y = row.yaw;
  for (let i = 0; i < 90; i++) { updateAvatarWeaponPose(avatar, { weapon, dt: 1 / 30, blend: 1 }); updateAvatarStancePose(avatar, {}); }
  assertWarmed(avatar.group, role);
  const plates = vertices(avatar.group, o => o.name.startsWith('bastion_'));
  const { share, worst } = outside(plates, playerHitboxes(row), 0.04 * profile.scale);
  assert.ok(share < 0.03 && worst < 0.1 * profile.scale, `${role} armour: ${(share * 100).toFixed(1)}% over 4 cm outside, worst ${worst.toFixed(3)} m`);
  if (profile.armor) {
    const count = () => vertices(avatar.group, o => o.name.startsWith('bastion_')).length;
    const full = count();
    updateBastionAvatar(avatar, { ...row, armor: 0 });
    assert.ok(count() < full, `${role} sheds plates when the armour pool is spent`);
  }
  disposeAvatar(avatar);
}
// 4. No armour floats: every plate, strap and pack touches the delivered operator
// (or another part that does). Node avatars use a stand-in, so read the asset.
{
  const asset = name => new URL(`../public/assets/blender/${name}`, import.meta.url);
  const gltf = JSON.parse(await readFile(asset('rivet.gltf'), 'utf8')), bin = await readFile(asset('rivet.bin'));
  const view = new DataView(bin.buffer, bin.byteOffset);
  const read = (index, type) => {
    const accessor = gltf.accessors[index], source = gltf.bufferViews[accessor.bufferView];
    assert.equal(accessor.componentType, type, 'operator asset layout');
    return { accessor, start: (source.byteOffset || 0) + (accessor.byteOffset || 0), stride: source.byteStride };
  };
  const operator = (name, offset = [0, 0, 0]) => {
    const node = gltf.nodes.find(n => n.name === name && n.mesh != null);
    return gltf.meshes[node.mesh].primitives.flatMap(primitive => {
      const p = read(primitive.attributes.POSITION, 5126), i = read(primitive.indices, 5123);
      const corner = k => {
        const at = p.start + view.getUint16(i.start + k * 2, true) * (p.stride || 12);
        return new THREE.Vector3(...offset.map((o, axis) => o + view.getFloat32(at + axis * 4, true)));
      };
      return Array.from({ length: i.accessor.count / 3 }, (_, t) => new THREE.Triangle(corner(t * 3), corner(t * 3 + 1), corner(t * 3 + 2)));
    });
  };
  // The pieces of a merged mesh: triangles that share corners.
  const pieces = geometry => {
    const position = geometry.attributes.position, owner = [], seen = new Map();
    const find = i => { while (owner[i] !== i) i = owner[i] = owner[owner[i]]; return i; };
    for (let i = 0; i < position.count; i++) {
      owner[i] = i;
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map(v => Math.round(v * 1e5)).join();
      if (seen.has(key)) owner[find(i)] = find(seen.get(key)); else seen.set(key, i);
      if (i % 3) owner[find(i)] = find(i - 1);
    }
    const out = new Map();
    for (let i = 0; i < position.count; i++) {
      const piece = out.get(find(i)) || out.set(find(i), { points: [], box: new THREE.Box3() }).get(find(i));
      const p = new THREE.Vector3().fromBufferAttribute(position, i);
      piece.points.push(p); piece.box.expandByPoint(p);
    }
    return [...out.values()];
  };
  const nearest = new THREE.Vector3(), reach = 0.012;
  for (const role of ['runner', 'breacher', 'heavy', 'brute', 'juggernaut']) {
    const joints = new Map();
    for (const layer of Object.values(armorKit(role))) for (const [joint, geometry] of Object.entries(layer)) {
      joints.set(joint, (joints.get(joint) || []).concat(pieces(geometry)));
    }
    for (const [joint, parts] of joints) {
      const body = operator(joint);
      if (joint === 'torso' && !ARMOR_REPLACES[role].pack) body.push(...operator('pack', [0, 0.2, 0.18]));
      if (joint === 'torso' && !ARMOR_REPLACES[role].pouches) body.push(...operator('pouches', [0, -0.075, -0.19]));
      for (const part of parts) {
        const around = part.box.clone().expandByScalar(reach);
        const close = body.filter(t => around.intersectsTriangle(t));
        part.held = part.points.some((p, i) => i % 2 === 0 && close.some(t => t.closestPointToPoint(p, nearest).distanceTo(p) <= reach));
      }
      for (let grew = true; grew;) {
        grew = false;
        for (const part of parts) {
          if (part.held) continue;
          const around = part.box.clone().expandByScalar(reach * 0.7);
          if (parts.some(other => other.held && around.intersectsBox(other.box))) part.held = grew = true;
        }
      }
      const loose = parts.filter(part => !part.held).map(part => part.box.getCenter(nearest).toArray().map(v => v.toFixed(2)).join(','));
      assert.equal(loose.length, 0, `${role} ${joint} armour floats off the operator at ${loose.join(' | ')}`);
    }
  }
}
console.log('ok: Bastion enemy models match their server hit volumes, walk, break and burn');
