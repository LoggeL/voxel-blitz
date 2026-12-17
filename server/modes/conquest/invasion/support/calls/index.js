// Support call registry. A call: { id, execute(call, ctx) -> keepRunning, tick?(call, dt, ctx) -> keepRunning }.
// call: { id, x, y, z, yaw (radians), by (the calling soldier), at, data }.
// ctx: { engine, policy, units, api, fx(kind, ...args) }.
import airstrike from './airstrike.js';
import emp from './emp.js';
import lance from './lance.js';
import napalm from './napalm.js';
import resupply from './resupply.js';
import sentry from './sentry.js';

const CALLS = { airstrike, lance, resupply, sentry, napalm, emp };

export function callFor(id) {
  return CALLS[id] ?? null;
}
