// Client side of the fabricators' defence, their wrecks, the drop pods and the burning country, against a
// three.js scene without WebGL.   node tools/invasion/forge-fx-test.mjs
import assert from 'node:assert/strict';
import * as THREE from '../../public/js/vendor/three.module.js';
import * as outposts from '../../public/js/invasion/fx/outposts.js';
import * as droppods from '../../public/js/invasion/fx/droppods.js';
import * as battlefires from '../../public/js/invasion/fx/battlefires.js';
import * as ambience from '../../public/js/invasion/fx/ambience.js';
import { COLLAPSE } from '../../public/js/invasion/fx/fabricator/collapse.js';
import { shieldText } from '../../public/js/invasion/fx/fabricator/markers.js';
import { createUnitMaterial } from '../../public/js/invasion/units/kit.js';
import { SHIELD_STATE } from '../../shared/invasion/fabricator.js';
import { UNIT_STATE } from '../../shared/invasion/wire.js';
import { getMapMeta } from '../../shared/worlddata.js';

const INVASION_MAP_META = getMapMeta('longwatch');
let checks = 0;
const ok = (v, m) => { assert.ok(v, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };

const root = new THREE.Group(), camera = new THREE.PerspectiveCamera(75, 1.6, 0.1, 3000);
camera.position.set(60, 34, 100);
const calls = { tracer: 0, explosion: 0 };
const pylon = { def: { id: 'aegis' }, present: true, state: UNIT_STATE.IDLE, x: 88, y: 30, z: 100 };
const ctx = {
  THREE, root, camera, scene: new THREE.Scene(), mapMeta: INVASION_MAP_META, worldview: { graphics: { tier: 'high' }, palette: {} },
  state: { wave: 1, waves: 12, phase: 'assault', front: 1 }, serverTime: () => 5000,
  getBlock: (x, y) => (y < 30 ? 1 : 0), groundAt: () => 30,
  units: { units: new Map([[1, pylon]]), material: createUnitMaterial().material, partPoint: () => [90, 33, 92], shot() {} },
  fx: { tracer: () => calls.tracer++, explosion: () => calls.explosion++, registerStyle() {}, sparks() {}, shards() {}, emit() {}, shakeAt() {} },
};
const step = (m, s, dt = 1 / 30) => { for (let t = 0; t < s; t += dt) m.update(dt, { state: ctx.state, camera }); };

// --- dome, point defence, collapse, wreck ------------------------------------------------
const op = outposts.create(ctx);
const keyframe = () => op.onEvent(['outpost', 7, 1, 'center', 1, 100, 30, 100]);
const shield = (charge, feeding, state, backAt = 0) => op.onEvent(['op_shield', 7, charge, feeding, 2, state, backAt]);
keyframe();
shield(1, 2, SHIELD_STATE.UP);
step(op, 2);
const dome = op.domes.get('7');
ok(dome.part.mesh.visible && dome.rise === 1 && dome.part.mesh.position.y === 31, 'the dome stands over the fabricator');
eq(root.getObjectByName('invasion-outpost-domes').children.find(o => o.isInstancedMesh).count, 1, 'its pylon feeds it');
eq(shieldText(dome, 5000), 'SHIELD · 2 PYLONS', 'the marker says so');
op.onEvent(['op_dome', 7, 89, 31, 100, 1]);
ok(dome.part.u.uHits.value[0].x < -0.99 && dome.part.u.uHits.value[0].w === 0, 'a hit ripples from where it landed');
op.onEvent(['op_pd', 3, 80, 40, 100, 2]);
eq([calls.tracer, calls.explosion], [4, 1], 'a gun fires its barrels at what it shot down');
op.onEvent(['op_dome', 7, 89, 31, 100, 2]);
shield(0, 2, SHIELD_STATE.BROKEN, 17000);
step(op, 1.5);
ok(!dome.part.mesh.visible, 'burst, it is gone');
eq(shieldText(dome, 5000), 'SHIELD DOWN 12 S', 'and the marker counts down');
keyframe();
op.onEvent(['outpost_down', 7, 100, 30, 100, 3]);
eq(op.domes.size, 0, 'no dome without a fabricator');
step(op, 1.8);
op.onEvent(['outpost_wreck', 7, 1, 'center', 100, 30, 100, 3]);
const wreck = op.wrecks.get('7');
step(op, 0.1);
ok(!wreck.mesh.visible, 'the wreck waits for the pieces in the air');
step(op, 4);
ok(wreck.mesh.visible && op.collapses[0].settled, 'and takes over where they came down');
{
  // Same places: the crown as it landed and the crown of the wreck.
  wreck.mesh.geometry.computeBoundingBox();
  const box = wreck.mesh.geometry.boundingBox;
  ok(box.max.y > 9 && box.max.y < 13 && box.max.x > 5 && box.min.x < -10, `one tower up, the rest down (${box.max.y.toFixed(1)} m high)`);
}
op.onEvent(['outpost_wreck', 7, 1, 'center', 100, 30, 100, 3]);
step(op, COLLAPSE.seconds - 12);
op.onEvent(['outpost_wreck', 7, 1, 'center', 100, 30, 100, 3]);
step(op, 10);
ok(op.wrecks.size === 1 && op.collapses.length === 0, 'it stays after the fires of the blast');
step(op, 20);
eq(op.wrecks.size, 0, 'and goes with the match');
op.dispose();

// --- drop pods -----------------------------------------------------------------------------
const pods = droppods.create(ctx);
pods.onEvent(['telegraph', 50, 30, 60, 4.5, 3200, 'pod', 'pod:1']);
pods.onEvent(['telegraph', 50, 30, 60, 4.5, 3200, 'shell', 'x']);
step(pods, 1);
eq(pods.beams.length, 1, 'only a pod gets the beam');
step(pods, 3);
eq(pods.beams.length, 0, 'until it is down');
pods.onEvent(['pod_shell', 1, 50, 30, 60, 64]);
pods.onEvent(['pod_shell', 1, 50, 30, 60, 64]);
step(pods, 0.1);
eq([pods.shells.size, root.getObjectByName('invasion:pod-shell:hull').count], [1, 1], 'an empty shell is drawn once');
pods.onEvent(['pod_gone', 1]);
step(pods, 0.1);
eq(root.getObjectByName('invasion:pod-shell:hull').count, 0, 'and removed when it falls apart');
pods.dispose();

// --- the burning country ----------------------------------------------------------------------
const lanes = INVASION_MAP_META.invasion.lines.flatMap(l => l.lanes.flatMap(a => a.points.slice(1).map((b, i) => [a.points[i], b])));
const laneDistance = p => Math.min(...lanes.map(([a, b]) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], k = Math.max(0, Math.min(1, ((p.x - a[0]) * dx + (p.z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p.x - a[0] - dx * k, p.z - a[1] - dz * k);
}));
const places = battlefires.firePlaces(INVASION_MAP_META.invasion, battlefires.BATTLE_FIRES.high);
ok(places.length > 55, `fires all over the country (${places.length})`);
ok(places.every(p => laneDistance(p) >= battlefires.LANE_CLEAR), 'none of them on a lane');
const fires = battlefires.create(ctx);
const burning = () => fires.places.filter(p => p.burning).length;
step(fires, 2);
const early = burning();
ctx.state = { wave: 6, waves: 12, phase: 'assault', front: 2 };
step(fires, 2);
const mid = burning();
ctx.state = { wave: 11, waves: 12, phase: 'assault', front: 3 };
step(fires, 2);
ok(early > 3 && mid > early * 1.6 && burning() > mid, `more of it burns with the waves and the lost lines (${early}, ${mid}, ${burning()})`);
ok(fires.places.filter(p => p.line === 1 || p.line === 2).every(p => p.burning), 'all of it behind a lost line');
const buffers = ['smoke', 'flames', 'embers'].map(n => root.getObjectByName(`invasion-war-${n}`).geometry);
ok(buffers.every(g => Object.values(g.attributes).every(a => a.array.every(Number.isFinite))), 'finite instance data');
fires.dispose();

// --- far life ------------------------------------------------------------------------------------
const far = ambience.create(ctx);
const { error } = console; let errors = 0; console.error = () => errors++;
step(far, 40);
console.error = error;
eq(errors, 0, 'forty seconds of war without an error');
far.dispose();
eq(root.children.length, 0, 'everything cleans up after itself');
console.log(`forge-fx-test: ${checks} checks passed`);
