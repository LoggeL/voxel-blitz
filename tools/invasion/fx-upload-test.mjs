#!/usr/bin/env node
// Invasion effects cost nothing while nothing happens, Node only: the loading screen builds every kind once and hidden,
// empty pools are not drawn, and buffers upload only what was written.
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import { createInvasionClient } from '../../public/js/invasion/index.js';
import { uploadRange, uploadRing } from '../../public/js/weapons/instancing.js';

const attribute = (count, size = 4) => new THREE.InstancedBufferAttribute(new Float32Array(count * size), size);
const ranges = a => a.updateRanges.map(r => [r.start / a.itemSize, r.count / a.itemSize]);

// ---- upload ranges ----------------------------------------------------------------------------------
{
  const a = attribute(100);
  uploadRange(a, 0);
  assert.equal(a.version, 0, 'an empty range would upload to the end of the buffer');
  uploadRange(a, 12, 4);
  uploadRange(a, 6);
  assert.deepEqual(ranges(a), [[0, 12]], 'ranges of one frame are joined');
  const ring = attribute(10);
  uploadRing(ring, 7, 5);
  assert.deepEqual(ranges(ring), [[7, 3], [0, 2]], 'a wrapped ring has two');
  uploadRing(ring, 2, 10);
  assert.deepEqual(ranges(ring), [[0, 10]], 'a full turn is everything');
}

// ---- the whole client -------------------------------------------------------------------------------
const errors = [], { error } = console;
console.error = (...args) => errors.push(args.map(String).join(' '));
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(75, 16 / 9, 0.1, 400);
const app = { liveEffectsGroup: new THREE.Group(), worldview: { scene }, camera, matchState: null, playersCache: [], myId: 'me', net: null };
scene.add(app.liveEffectsGroup);
const client = createInvasionClient(app), { root } = client.ctx;
const lights = () => { let n = 0; scene.traverse(o => { n += o.isLight === true; }); return n; };
const before = lights();
let pauses = 0;
// The sign of the freight train is painted on a canvas.
const pen = new Proxy({}, { get: () => () => {}, set: () => true });
globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => pen }) };
await client.prepare(async () => { pauses++; });
delete globalThis.document;
const samples = root.children.at(-1);
assert.ok(samples.visible === false && samples.children.length > 20, 'one hidden sample per kind and material');
const programs = new Set();
root.traverse(o => { for (const m of [o.material ?? []].flat()) programs.add(`${m.type}|${m.customProgramCacheKey?.()}|${m.vertexShader?.length ?? ''}|${o.isInstancedMesh === true}`); });

app.matchState = { mode: 'conquest', conquest: { invasion: { phase: 'build', wave: 1, waves: 12, front: 1, structures: [] } } };
client.ingest({ units: { t: 1000, rows: [] } });
for (let i = 0; i < 40; i++) client.update(0.05);
assert.equal(samples.parent, null, 'the samples leave with the first frame');
assert.equal(lights(), before, 'the light count, a program key, never changes');
const idle = [], elsewhere = /shard|leaders/;
root.traverse(o => {
  let shown = true;
  for (let p = o; p; p = p.parent) shown &&= p.visible;
  if (shown && !elsewhere.test(o.name) && (o.isInstancedMesh ? o.count === 0 : o.geometry?.isInstancedBufferGeometry && o.geometry.instanceCount === 0)) idle.push(o.name || o.parent.name || o.geometry.type);
});
assert.deepEqual(idle, [], 'empty pools are hidden');
client.dispose();
console.error = error;
assert.deepEqual(errors, []);
console.log(`invasion fx uploads: ok (${programs.size} kinds of material prepared, ${pauses} pauses)`);
