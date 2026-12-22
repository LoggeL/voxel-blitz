// ASCENDED ORGANIST, its one new trick: counter-battery. While it is planted it listens. A soldier who hits it
// from shelling range gets a red ring on the spot he fired from, a flare leaves a pipe, and one more shell lands
// there when the ring is full.
// Counters: shoot and move, fire from inside its minimum range, or make it misfire (or break its pipes) in the
// `leadMs` before the shell has left the pipe.
import DEF from '../../../../../../shared/invasion/units/organist.js';
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { ORGANIST } from '../behaviors/organist.js';
import { round2 } from '../util.js';

export const COUNTER = Object.freeze({
  leadMs: 1400, flightMs: 1800, cooldownMs: 6500,
  radius: 5, damage: 60, structureDamage: 300,
  style: 'flame', flareUp: 10,
});

const C = COUNTER;
const LISTENS = new Set(['plant', 'open', 'fire']);
/** Credited to a soldier, but not fired from where he stands: his defences and his support calls. */
const NOT_HIS_GUN = new Set(['mgturret', 'atturret', 'flameturret', 'tesla', 'mines', 'mortarpit', 'railgun', 'springplate', 'thresher', 'wreckarm', 'trebuchet',
  'airstrike', 'lance', 'emp', 'sentry', 'napalm']);
const mouth = (u, api) => api.localToWorld(u, DEF.volley.muzzles[1]);
const silenced = (u, api) => !u.alive || u.state === S.STAGGER || u.data.phase === 'recover' || api.partLost(u, 'pipes');

export default {
  spawn(u) {
    u.data.eliteCounter = { answer: null, readyAt: 0 };
  },

  step(u, api) {
    const d = u.data.eliteCounter, a = d?.answer;
    if (!a) return;
    if (silenced(u, api)) { d.answer = null; return; }
    if (api.now < a.launchAt) return;
    d.answer = null;
    api.lob(u, { from: mouth(u, api), to: [a.x, a.y, a.z], flightMs: Math.max(600, a.landAt - api.now),
      damage: C.damage, radius: C.radius, structureDamage: C.structureDamage, style: 'mortar', telegraph: false });
  },

  damaged(u, hit, api) {
    const d = u.data.eliteCounter, who = hit.attacker, now = api.now;
    if (!d || d.answer || now < d.readyAt || !(hit.amount > 0) || hit.amount >= u.hp) return;
    if (!who || who.unitBody || hit.cls === 'fire' || NOT_HIS_GUN.has(hit.weapon)) return;
    if (!Number.isFinite(who.x) || !Number.isFinite(who.y) || !Number.isFinite(who.z)) return;
    if (!LISTENS.has(u.data.phase) || silenced(u, api)) return;
    // The shot that breaks the pipes has no answer.
    if (hit.zone === 'pipes' && hit.amount >= u.partHp.pipes) return;
    const range = Math.hypot(who.x - u.x, who.z - u.z);
    if (range < ORGANIST.minRange || range > ORGANIST.maxRange) return;
    d.readyAt = now + C.cooldownMs;
    d.answer = { x: who.x, y: who.y, z: who.z, launchAt: now + C.leadMs, landAt: now + C.leadMs + C.flightMs };
    api.telegraph(who.x, who.y, who.z, C.radius, C.leadMs + C.flightMs, C.style);
    const [x, y, z] = mouth(u, api);
    api.fx('shot', u.n, round2(x), round2(y), round2(z), round2(x), round2(y + C.flareUp * u.scale), round2(z), C.style);
  },
};
