import assert from 'node:assert/strict';
import * as THREE from '../public/js/vendor/three.module.js';
import { createQuarryCore, quarryTile } from '../public/js/weapons/quarry-core.js';
import { ProjectileFX } from '../public/js/weapons/projectiles.js';
import { Effects, attachMuzzleBridge, attachRemoteMuzzleBridge } from '../public/js/weapons/effects.js';
import { TILE, TILE_PX, tileColor } from '../public/js/engine/atlas.js';
import { DETAIL_PX } from '../public/js/engine/terrain-detail.js';
import { canQuarryBlock, quarryLaunch, quarryProfile, stepQuarry } from '../shared/quarry-rules.js';
import { AIR, BEDROCK, BRICK, DIRT, GLASS, GRASS, METAL, SAND, STONE, WOOD } from '../shared/world/blocks.js';

const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' expected ' + b);
const eye = [0, 7, 0];
const dir = [0, 0, -1];
const launch = (pid, block = BRICK, chaos = 0) => {
  const shot = quarryLaunch({ x: eye[0], y: eye[1], z: eye[2], dir, block, chaos });
  return { type: 'quarry', pid, id: 'me', block, chaos, o: eye, v: [shot.vx, shot.vy, shot.vz] };
};
const transform = new THREE.Matrix4();
const head = new THREE.Vector3();
function centre(mesh) {
  mesh.getMatrixAt(0, transform);
  return head.setFromMatrixPosition(transform);
}

// Both rigs use the map's own top, side and bottom paint, with detailed
// normals only for the close-up. The same strip is reused on repeated catches.
{
  const held = createQuarryCore();
  const rock = held.getObjectByName('quarry-material');
  const pose = held.userData.pose;
  assert.equal(held.visible, false);
  pose(BRICK, 0);
  assert(held.visible && held.getObjectByName('quarry-suspended-grains'));
  assert.equal(rock.scale.x, .082);
  const { material } = rock;
  const brick = material.map, normal = material.normalMap;
  assert.equal(brick.image.width, DETAIL_PX);
  assert.equal(normal.image.height, DETAIL_PX);
  assert.equal(normal.repeat.y, 3);
  pose(GRASS, 0);
  assert.equal(material.map.image.height, 3 * DETAIL_PX);
  pose(BRICK, 0);
  assert.equal(normal.colorSpace, THREE.NoColorSpace);
  assert(normal.image.data.some((v, i) => i % 4 === 0 && Math.abs(v - 128) > 4));
  for (const attr of Object.values(rock.geometry.attributes)) assert(attr.array.every(Number.isFinite));
  const points = rock.geometry.attributes.position;
  assert(points.array.every(v => Math.abs(v) <= .5));
  assert(points.array.some(v => Math.abs(v) > .49));
  const rotation = rock.rotation.clone();
  pose(BRICK, 1);
  assert(!rock.rotation.equals(rotation));
  pose(BRICK, 1, true);
  assert(rock.rotation.equals(rotation));
  pose(GLASS, 0);
  assert(material.transparent && material.opacity < 1);
  pose(METAL, 0);
  assert(!material.transparent && material.metalness > .5);
  pose(BRICK, 0);
  assert.equal(material.map, brick);
  assert.equal(material.normalMap, normal);
  pose(SAND, 0, false, 'redrock');
  assert.equal(quarryTile(SAND, 0, 'redrock'), TILE.REDROCK_SAND);
  const red = material.map;
  pose(SAND, 0);
  assert.notEqual(material.map, red);
  pose(BEDROCK, 0);
  assert(!held.visible);
  const avatar = createQuarryCore({ world: true });
  for (let b = 1; b < 256; b++) if (canQuarryBlock(b)) {
    avatar.userData.pose(b, 1);
    const far = avatar.getObjectByName('quarry-material');
    assert(avatar.visible && far.material.map, 'missing atlas for ' + b);
    assert.equal(far.material.map.image.width, TILE_PX);
    assert.equal(far.material.normalMap, null);
    assert(far.geometry.attributes.position.count < points.count);
  }
  assert.notEqual(quarryTile(GRASS, 0), quarryTile(GRASS, 2));
}

// A short tap is predicted once. If the harvest reached authority on the
// release tick, the existing shot becomes the correct heavy arc at that age.
{
  const camera = new THREE.PerspectiveCamera();
  camera.position.fromArray(eye);
  const scene = new THREE.Scene();
  const sheet = new THREE.Texture();
  let released = false;
  sheet.addEventListener('dispose', () => { released = true; });
  const fx = new Effects(scene, camera, () => AIR, { atlas: { texture: () => sheet } });
  const projectiles = fx.projectiles;
  let socketX = .1;
  attachMuzzleBridge(fx, { getMuzzleWorldPos: out => out.set(socketX, 6.85, -.6) });
  attachRemoteMuzzleBridge(fx, () => ({ muzzleWorldPos: (id, out) => id === 'other' ? out.set(3, 5, 0) : null }));
  assert.equal(projectiles.quarry, null);
  const grab = { id: 'me', o: [0, 6.85, -8.5], block: BRICK };
  fx.quarryGrab(grab, { fromSelf: true });
  const q = projectiles.quarry;
  assert.equal(q.cores.material.map, sheet);
  fx.update(.025);
  assert.equal(q.cores.count, 10);
  const first = centre(q.cores).z;
  socketX = 1;
  fx.update(.05);
  close(centre(q.cores).x, .5);
  assert(head.z > first && head.y > 6.85);
  fx.update(.05, .2);
  assert(!q.pulls.length && !q.cores.visible, 'no second block after slow frame');
  fx.quarryGrab({ ...grab, id: 'other' });
  fx.update(.05);
  fx.update(.025);
  close(centre(q.cores).x, 1.5);
  fx.update(.05, .15);
  socketX = .1;
  const shot = { w: 'quarry', id: 'me', o: eye, d: dir, block: AIR };
  fx.shoot(shot);
  assert.equal(fx.stats.projectiles, 0, 'remote shot waits for launch');
  fx.shoot(shot, { local: true });
  assert.equal(fx.stats.shots, 0, 'no hitscan tracer or muzzle flash');
  assert.equal(projectiles.pendingLocal, 1);
  fx.update(0);
  close(centre(q.fronts).x, socketX);
  close(head.z, -.6);
  fx.update(.05);
  assert.equal(q.cores.count, 0);
  assert.equal(q.fronts.count, 2);
  const p = [...projectiles.projectiles.values()][0];
  close(p.z, -quarryProfile(0).speed * .05);
  fx.quarryGrab(grab, { fromSelf: true });
  const accepted = launch('q1', BRICK, 3);
  assert(projectiles.launch(accepted, { fromSelf: true }));
  assert(!projectiles.launch(accepted, { fromSelf: true }));
  assert.equal(projectiles.pendingLocal, 0);
  assert.equal(fx.stats.projectiles, 1);
  assert.equal(projectiles.projectiles.get('q1'), p);
  assert.equal(q.pulls.length, 0);
  assert.equal(p.block, BRICK);
  fx.update(.041);
  const expected = stepQuarry(quarryLaunch({ x: 0, y: 7, z: 0, dir, block: BRICK, chaos: 3 }), .091);
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'gravity', 'radius']) close(p[key], expected[key]);
  close(centre(q.cores).z, p.z);
  assert.equal(q.cores.count, 1);
  assert.equal(q.fronts.count, 1);
  const wake = q.wake.geometry;
  assert(wake.drawRange.count > 0);
  for (let i = 0; i < wake.drawRange.count; i++) {
    // At 91 ms the old streak could nearly cross the eye plane.
    const z = wake.attributes.position.getZ(wake.index.getX(i));
    assert(z < p.z * .61, 'local wake stays out in front of the camera');
  }
  const particles = fx.stats.particlesSpawned;
  fx.projectileExplode({ type: 'quarry', pid: 'q1', x: 0, y: 6, z: -5, block: BRICK, n: [0, 0, 1] });
  fx.update(.01);
  assert.equal(fx.stats.projectiles, 0);
  assert.equal(projectiles.blasts.length, 0);
  assert(fx.stats.particlesSpawned > particles && q.fronts.visible && !q.cores.visible && !q.wake.visible);
  assert.equal(fx._trauma, 0);
  fx.shoot({ ...shot, block: WOOD, chaosLevel: 3 }, { local: true });
  close([...projectiles.projectiles.values()][0].vz, -quarryProfile(WOOD, 3).speed);
  fx.dispose();
  assert(!released, 'the world still owns its atlas after replay or FX disposal');
  sheet.dispose();
  assert(!scene.children.some(o => o.name.startsWith('quarry-')));
}

// Swept collision hides speculative contacts. Only an authoritative surface
// response emits the right fragment family, biased toward the struck normal.
{
  const calls = [];
  const impacts = { spawnParticles: (...args) => calls.push(args) };
  const scene = new THREE.Scene();
  const fx = new ProjectileFX(scene, (_x, _y, z) => z === -4 ? STONE : AIR, { impacts });
  assert(!fx.quarryGrab({ id: 1, o: [0, NaN, 0], block: WOOD }));
  assert(!fx.quarryGrab({ id: 1, o: eye, block: BEDROCK }));
  assert(!fx.launch({ ...launch('q'), v: [1, 0] }));
  assert(fx.launch(launch('q', GLASS)));
  fx.update(.05);
  fx.update(.05);
  const p = fx.projectiles.get('q');
  assert(p.parked && !fx.quarry.cores.visible && !fx.quarry.fronts.visible);
  assert(p.z > -3 && p.z < -2.7 && calls.length === 0);
  assert(!fx.updateAuthority({ pid: 'q', o: eye, v: [] }));
  assert(fx.updateAuthority(launch('q', GLASS)));
  fx.update(.01);
  assert(!p.parked && fx.quarry.cores.visible);
  const end = { pid: 'q', type: 'quarry', x: 1, y: 6, z: -3, n: [0, 0, 1] };
  assert(fx.explode({ ...end, expired: true }));
  assert(!calls.length && !fx.quarry.ripples.length);
  for (const block of [GLASS, METAL, WOOD, BRICK, DIRT, AIR]) {
    calls.length = 0;
    fx.explode({ ...end, block });
    const [x, y, z, , color, opts] = calls[0];
    close(x, 1); close(y, 6);
    assert(z > -3 && opts.outward[2] > 0);
    if (!block) {
      assert(calls.length === 1 && opts.sparks && !opts.debris);
    } else {
      assert.equal(color, tileColor(quarryTile(block, 0)));
      assert(opts.debris && opts.gravity > 0);
      assert.equal(opts.thin, block === WOOD || block === GLASS);
      const plume = calls[1][5];
      assert(block === METAL || block === GLASS ? plume.sparks : plume.softness);
    }
  }
  for (let i = 0; i < 6; i++) fx.update(.05);
  assert.equal(fx.quarry.ripples.length, 0);
  assert(!fx.quarry.fronts.visible && !fx.blasts.length);
  fx.dispose();
  assert.equal(scene.children.length, 0);
}
console.log('ok - QUARRY material geometry, retrieval timing, pulse/core adoption, gravity, swept stops, wakes, impacts and disposal');
