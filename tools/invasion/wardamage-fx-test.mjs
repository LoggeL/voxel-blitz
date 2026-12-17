#!/usr/bin/env node
// Invasion war-damage presentation against a three.js scene without WebGL:
// node tools/invasion/wardamage-fx-test.mjs
import assert from 'node:assert/strict';
const repo = process.argv[2] ?? new URL('../..', import.meta.url).pathname.replace(/\/$/, '');
const THREE = await import(`${repo}/public/js/vendor/three.module.js`);
const { create, WAR_FX_CAPS } = await import(`${repo}/public/js/invasion/fx/wardamage.js`);
const { CameraShake } = await import(`${repo}/public/js/engine/camera-shake.js`);
const started = performance.now();

// A flat world with a 6 m house at x 100..108, z 100..108 (roof at y 36, ground top at y 29).
let house = true;
const getBlock = (x, y, z) => (y < 30 ? 1 : house && x >= 100 && x <= 108 && z >= 100 && z <= 108 && y <= 36 ? 2 : 0);
const sectors = [{ sector: 'dornfeld', line: 1, pieces: [
  { id: 'house', box: [100, 30, 100, 108, 37, 108], anchor: [104, 37, 104], stages: [
    { fire: 1, ops: [['erode', 0.1]] },
    { fire: 2, ops: [['cut', [100, 33, 100, 108, 36, 108]]] },
    { fire: 3, ops: [['topple', 'west']] },
  ] },
] }];

function harness(tier = 'high', state = { wave: 0, phase: 'build' }) {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x8a7466, 0.002);
  const root = new THREE.Group();
  scene.add(root);
  const camera = new THREE.PerspectiveCamera(75, 1.6, 0.05, 3400);
  camera.position.set(120, 32, 104);
  const cameraShake = new CameraShake();
  const sparks = [];
  const ctx = {
    THREE, root, scene, camera, cameraShake, state, getBlock,
    groundAt(x, y, z) {
      for (let by = Math.floor(y + 1), i = 0; i < 96 && by >= 0; i++, by--) if (getBlock(Math.floor(x), by, Math.floor(z))) return by + 1;
      return y;
    },
    fx: { shake: a => cameraShake.add(a), sparks: (...a) => sparks.push(a) },
    worldview: { graphics: { tier }, palette: { fog: '#8a7466' } },
  };
  const fx = create(ctx, { sectors });
  const run = (seconds, dt = 1 / 30) => { for (let t = 0; t < seconds; t += dt) fx.update(dt, { state: ctx.state }); };
  const war = (key, stage, fire, x, y, z) => fx.onEvent(['war', key, stage, fire, x, y, z]);
  const draws = () => {
    let n = 0;
    scene.traverseVisible(o => {
      if (!o.isMesh) return;
      const count = o.isInstancedMesh ? o.count : o.geometry.isInstancedBufferGeometry ? o.geometry.instanceCount : 1;
      if (count > 0) n++;
    });
    return n;
  };
  const mesh = name => root.getObjectByName(`invasion-war-${name}`);
  return { ctx, fx, scene, root, camera, cameraShake, sparks, run, war, draws, mesh };
}

// ---- idle: nothing drawn, a fixed light pool ---------------------------------------------------------
let h = harness();
await h.fx.loaded;
h.run(1);
assert.equal(h.draws(), 0, 'no draw calls before anything burns');
const lamps = () => h.scene.children.filter(o => o.isPointLight);
assert.equal(lamps().length, WAR_FX_CAPS.high.lights);
assert.ok(lamps().every(l => l.intensity === 0));

// ---- stage 1: flames on the roofline, smoke, embers, a modest burst ----------------------------------
h.war('dornfeld:house', 1, 1, 104, 37, 104);
h.run(0.2);
let s = h.fx.stats();
assert.equal(s.pieces, 1);
assert.ok(s.dust > 0 && s.debris > 0, 'a fresh stage throws dust and debris');
assert.ok(h.sparks.length > 0);
h.run(5);
s = h.fx.stats();
assert.ok(s.flames >= 2 && s.puffs > 5 && s.embers > 2, `fire 1 burns: ${JSON.stringify(s)}`);
const one = { ...s };
const flames = h.mesh('flames').geometry;
const ys = () => Array.from({ length: flames.instanceCount }, (_, i) => flames.getAttribute('iPos').array[i * 3 + 1]);
assert.ok(ys().some(y => y === 37), 'tongues stand on the roof');
assert.ok(ys().every(y => y >= 30 && y <= 38), 'no tongue floats or sinks');
assert.ok(lamps().some(l => l.intensity > 10), 'a lamp lights the fire');

// Flicker.
const seen = new Set();
for (let i = 0; i < 20; i++) { h.run(0.04); seen.add(Math.round(Math.max(...lamps().map(l => l.intensity)))); }
assert.ok(seen.size > 4, 'the light flickers');

// ---- fire scales with the level; a topple shakes the camera ------------------------------------------
h.run(8);
h.cameraShake.reset();
house = false;
h.war('dornfeld:house', 3, 3, 104, 37, 104);
h.run(0.1);
assert.ok(h.cameraShake.trauma > 0.25, `collapse 12 m away shakes: ${h.cameraShake.trauma}`);
assert.ok(h.fx.stats().dust >= 38 + 26, 'a collapse brings the landing cloud too');
h.run(7);
s = h.fx.stats();
assert.ok(s.flames > one.flames && s.puffs > one.puffs && s.embers > one.embers, `fire 3 > fire 1: ${JSON.stringify({ one, s })}`);
assert.ok(ys().every(y => y === 30), 'after the house is gone the flames sit on the ground');

// Resends of the same stage do nothing.
h.run(20);
for (let i = 0; i < 3; i++) { h.war('dornfeld:house', 3, 3, 104, 37, 104); h.run(5); }
h.cameraShake.reset();
h.war('dornfeld:house', 3, 3, 104, 37, 104);
h.run(0.5);
assert.equal(h.fx.stats().bursts, 0);
assert.equal(h.cameraShake.trauma, 0, 'a resend does not shake');

// ---- far collapse: no shake, no debris ---------------------------------------------------------------
h.run(25);
h.war('dornfeld:house', 3, 3, 104, 37, 104);
h.camera.position.set(900, 40, 160);
h.cameraShake.reset();
h.run(0.1);
const debrisBefore = h.fx.stats().debris;
h.war('keep:gate', 3, 3, 140, 30, 160);
h.run(0.3);
assert.equal(h.cameraShake.trauma, 0, 'a collapse 750 m away does not shake');
assert.ok(h.fx.stats().debris <= debrisBefore, 'no debris that far away');
assert.ok(h.fx.stats().dust > 0, 'its dust is still there');

// ---- 60 pieces burning: draw calls, caps, finite buffers ---------------------------------------------
h.camera.position.set(120, 32, 104);
const keys = [];
for (let i = 0; i < 60; i++) {
  keys.push([`forge:p${i}`, 140 + (i % 10) * 80, 30, 20 + Math.floor(i / 10) * 50]);
  h.war(keys[i][0], 2, 1 + (i % 3), keys[i][1], keys[i][2], keys[i][3]);
}
h.run(4);
for (const [key, x, y, z] of keys) h.war(key, 3, 3, x, y, z);
h.war('dornfeld:house', 3, 3, 104, 37, 104);
h.war('keep:gate', 3, 3, 140, 30, 160);
h.run(13);
s = h.fx.stats();
assert.ok(s.pieces >= 60);
assert.ok(h.draws() <= 8, `at most 8 draw calls, got ${h.draws()}`);
assert.ok(h.draws() >= 3);
const caps = WAR_FX_CAPS.high;
for (const kind of ['flames', 'puffs', 'embers', 'dust', 'debris']) assert.ok(s[kind] <= caps[kind], `${kind} within cap`);
assert.equal(lamps().length, caps.lights, 'the light count never changes');
{
  // A full map at fire 3 is a few big fires among smouldering ruins, not a field of equal flames.
  const a = h.mesh('flames').geometry.getAttribute('iSize').array, heights = [];
  for (let i = 0; i < s.flames; i++) if (a[i * 4 + 3] === 0) heights.push(a[i * 4 + 1]);
  assert.ok(heights.length < s.pieces * 6, `${heights.length} tongues on ${s.pieces} burning pieces`);
  heights.sort((x, y) => x - y);
  assert.ok(heights.at(-1) > heights[0] * 4, 'their sizes vary');
}
for (const name of ['flames', 'smoke', 'embers', 'dust']) {
  const g = h.mesh(name).geometry;
  for (const [key, attribute] of Object.entries(g.attributes)) assert.ok(attribute.array.every(Number.isFinite), `${name}.${key} is finite`);
}
const worstDraws = h.draws();

// CPU cost of a settled frame with 60 fires.
h.run(8);
let t0 = performance.now();
for (let i = 0; i < 300; i++) h.fx.update(1 / 60, { state: h.ctx.state });
const perFrame = (performance.now() - t0) / 300;
for (const [key, x, y, z] of keys) h.war(key, 3, 3, x, y, z);
assert.ok(perFrame < 1.5, `settled frame cost ${perFrame.toFixed(2)} ms`);

// ---- a piece the server no longer reports goes out while the match runs, but not on the end screen ---
h.ctx.state = { wave: 12, phase: 'victory' };
h.run(40, 0.1);
assert.ok(h.fx.stats().pieces >= 60, 'fires stay for the victory screen');
h.ctx.state = { wave: 12, phase: 'assault' };
h.run(45, 0.1);
assert.equal(h.fx.stats().pieces, 0, 'silent pieces expire');
h.run(12, 0.1);
assert.equal(h.draws(), 0, 'and nothing is drawn any more');
assert.ok(lamps().every(l => l.intensity === 0));

// ---- a new match puts everything out -----------------------------------------------------------------
h.war('dornfeld:house', 2, 2, 104, 37, 104);
h.run(3);
h.ctx.state = { wave: 0, phase: 'build' };
h.run(16, 0.1);
assert.equal(h.fx.stats().pieces, 0, 'match reset clears the fires');

// Malformed rows are ignored.
h.fx.onEvent(['war', null, 1, 1, 0, 0, 0]);
h.fx.onEvent(['war', 'a:b', 0, 1, 0, 0, 0]);
h.fx.onEvent(['war', 'a:b', 1, 1, NaN, 0, 0]);
h.fx.onEvent(['boom', 1, 2, 3, 4, 'shell']);
assert.equal(h.fx.stats().pieces, 0);

// ---- dispose -----------------------------------------------------------------------------------------
let disposedResources = 0, resources = 0;
h.root.traverse(o => {
  for (const r of [o.geometry, o.material]) if (r) { resources++; r.addEventListener('dispose', () => disposedResources++); }
});
assert.equal(resources, 10, 'five meshes');
h.fx.dispose();
assert.equal(disposedResources, resources, 'every geometry and material is disposed');
assert.equal(h.root.children.length, 0);
assert.equal(lamps().length, 0, 'the lamps leave the scene');
h.fx.update(0.1, {});
h.fx.onEvent(['war', 'a:b', 1, 1, 1, 1, 1]);
h.fx.dispose();

// ---- late joiner: existing damage burns at once, without bursts --------------------------------------
house = true;
h = harness('high', { wave: 7, phase: 'assault' });
await h.fx.loaded;
h.run(1);
h.war('dornfeld:house', 3, 3, 104, 37, 104);
h.run(0.3);
s = h.fx.stats();
assert.ok(s.flames >= 2 && s.puffs >= 15, `late joiner sees full fire at once: ${JSON.stringify(s)}`);
assert.equal(s.dust + s.debris, 0, 'and no burst');
assert.equal(h.cameraShake.trauma, 0);
h.run(7);
h.war('dornfeld:barn', 1, 1, 130, 30, 130);
h.run(0.3);
assert.ok(h.fx.stats().dust > 0, 'after the first resend period new damage bursts');
h.fx.dispose();

// ---- fire 0: smoulder only ---------------------------------------------------------------------------
h = harness();
await h.fx.loaded;
h.run(1);
h.war('dornfeld:house', 1, 0, 104, 37, 104);
h.run(12);
s = h.fx.stats();
assert.ok(s.puffs > 0 && s.flames === 0 && s.embers === 0, `fire 0 smoulders: ${JSON.stringify(s)}`);
h.fx.dispose();

// ---- low tier: no lights -----------------------------------------------------------------------------
h = harness('low');
assert.equal(lamps().length, 0);
h.fx.dispose();

console.log(`wardamage-fx ok: ${worstDraws} draw calls with 60 pieces burning, ${perFrame.toFixed(3)} ms per settled frame, ${Math.round(performance.now() - started)} ms`);
