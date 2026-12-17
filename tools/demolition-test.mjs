import assert from 'node:assert/strict';
import { Vector3 } from '../public/js/vendor/three.module.js';
import { initPhysics, Yard } from '../public/js/demolition/simulation.js';
import { buildYard, STATIONS } from '../public/js/demolition/shipyard.js';
import { fracture, area } from '../public/js/demolition/fracture.js';
import { fractureBurst } from '../public/js/fx/fracture-burst.js';

for (const kind of ['stone', 'glass', 'wood', 'metal']) {
  for (const [x, y] of [
    [0, 0],
    [1.999, -1.49],
    [-0.5, 0.4],
  ]) {
    const patch = fracture(4, 3, x, y, kind, 219);
    assert.ok(patch.every(s => area(s.poly) > 0));
    const total = patch.reduce((a, s) => a + area(s.poly), 0);
    assert.ok(Math.abs(total - 12) < 0.00015, 'a fractured face keeps its area');
    const connected = new Set(patch.filter(s => s.anchored && !s.loose));
    for (const s of connected) for (const n of s.neighbours) if (!n.loose) connected.add(n);
    assert.ok(
      patch.every(s => s.loose || connected.has(s)),
      'no floating islands'
    );
    assert.ok(patch.some(s => s.loose));
    if (kind === 'glass') assert.ok(patch.every(s => s.loose));
  }
  for (const budget of [0, 1, 3, 7, 21]) {
    const bursts = [];
    const spent = fractureBurst(
      { emit: (name, _, p) => bursts.push([name, p.count]) },
      kind,
      [1, 1, 1],
      [0, 0, 1],
      1.3,
      budget
    );
    assert.equal(
      spent,
      bursts.reduce((a, b) => a + b[1], 0)
    );
    assert.ok(spent <= budget);
    if (budget) assert.equal(bursts[0][0], ['stone', 'wood'].includes(kind) ? 'smoke' : 'spark');
  }
}

await initPhysics();
const expected = ['wall', 'window', 'plank', 'post', 'hazard', 'floorGlass'];
const counts = [];
for (const [i, [x, y, z, , pitch]] of STATIONS.entries()) {
  const yard = new Yard();
  const { tower, decks } = buildYard(yard);
  yard.teleport(x, y, z);
  const step = (n, walk = 0) => {
    for (let frame = 0; frame < n; frame++) {
      yard.walk(0, walk, false);
      yard.step();
    }
  };
  step(20);
  assert.equal(yard.falls, 0);
  const dir = new Vector3(0, Math.sin(pitch), -Math.cos(pitch));
  const contact = yard.hit(yard.eye, dir);
  assert.equal(contact.part.finish, expected[i]);
  assert.ok(yard.debris.size > 0);
  if (i === 2)
    assert.ok(
      [...yard.parts].some(p => p.cell && !p.moving),
      'ends remain nailed to shutter'
    );
  step(240);
  if (i === 0 || i === 1) {
    assert.ok(
      [...yard.debris].every(p => p.body.translation().y < 0.85),
      'no shards jam the opening'
    );
    step(90, -3);
    assert.ok(yard.eye.z < -1, 'player walks through the actual breach');
  }
  if (i === 3) {
    assert.ok(decks.at(-1).removed && yard.cascades > 0, 'canopy breaks when it hits the quay');
    assert.equal(tower.moving, false, 'only the compromised bay is released');
  }
  if (i === 4) {
    assert.ok(tower.body.translation().y < 2 && Math.abs(tower.body.rotation().x) > 0.45);
    assert.ok(decks.some(p => p.removed) && yard.cascades > 0, 'tower knocks another structure down');
  }
  if (i === 5) {
    step(60, -3);
    assert.ok(yard.grounded && yard.eye.y < 1.7, 'player falls through the opened floor');
  }
  assert.ok(yard.debris.size <= 260);
  counts.push(yard.debris.size);
  yard.dispose();
}
console.log(
  'West Quay: six sites, support loss, linked impacts, walkable openings and broken glass. Settled shard counts:',
  counts.join(', ')
);

// Stress repeated fracture in one world, including a second strike on
// the same face and evicting older bodies while others remain in motion.
{
  const yard = new Yard();
  buildYard(yard);
  const dir = new Vector3(0, 0, -1);
  const wall = [...yard.parts].find(p => p.finish === 'wall');
  yard.smash(wall, new Vector3(-4.3, 1.55, 0.16), dir);
  const rim = [...yard.parts].find(p => p.finish === 'wall' && !p.moving);
  const before = yard.debris.size;
  yard.smash(rim, new Vector3().copy(rim.body.translation()), dir);
  assert.ok(yard.debris.size > before, 'a second strike widens the breach');
  for (const pane of [...yard.parts].filter(p => p.kind === 'glass' && !p.cell).slice(0, 10)) {
    yard.smash(pane, new Vector3().copy(pane.body.translation()), dir);
    yard.step();
  }
  assert.equal(yard.debris.size, 260);
  assert.equal(yard.world.bodies.len(), yard.parts.size, 'eviction also releases physics bodies');
  yard.dispose();
}
