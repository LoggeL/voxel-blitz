// Support call registry. A call: { id, execute(call, ctx) -> keepRunning, tick?(call, dt, ctx) -> keepRunning,
// onBlast?(call, [x, y, z], blast, ctx) for every blast on the map while it runs, end?(call, ctx) when a match is reset }.
// call: { id, x, y, z, yaw (radians), by (the calling soldier), at, data }.
// ctx: { engine, policy, units, api, fx(kind, ...args), running(id) -> calls of that id on the field }.
import airstrike from './airstrike.js';
import bell from './bell.js';
import decoys from './decoys.js';
import emp from './emp.js';
import freight from './freight.js';
import hornets from './hornets.js';
import lance from './lance.js';
import napalm from './napalm.js';
import resupply from './resupply.js';
import sentry from './sentry.js';

const CALLS = { airstrike, lance, resupply, sentry, napalm, emp, bell, freight, decoys, hornets };

export function callFor(id) {
  return CALLS[id] ?? null;
}
