// Structure kind registry: one module per kind of shared/invasion/build.js.
// A kind: { id, build(s, ctx), stage(s, stage, ctx), remove(s, ctx), tick(s, dt, ctx) }.
// ctx: { engine, policy, system, units, api, setBlock(x, y, z, id), fx(kind, ...args) }.
import ammo from './ammo.js';
import atturret from './atturret.js';
import flame from './flame.js';
import gate from './gate.js';
import mgturret from './mgturret.js';
import mines from './mines.js';
import mortar from './mortar.js';
import railgun from './railgun.js';
import sandbags from './sandbags.js';
import steelwall from './steelwall.js';
import tesla from './tesla.js';
import traps from './traps.js';
import wall from './wall.js';
import wire from './wire.js';
import springplate from './springplate.js';
import thresher from './thresher.js';
import trebuchet from './trebuchet.js';
import wreckarm from './wreckarm.js';

const KINDS = { sandbags, wall, steelwall, gate, wire, traps, mines, mgturret, atturret, ammo, tesla, flame, mortar, railgun,
  springplate, thresher, wreckarm, trebuchet };

export function kindFor(kind) {
  return KINDS[kind] ?? wire;
}
