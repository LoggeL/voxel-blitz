// ASCENDED SERAPH: JUDGEMENT. An ordinary Seraph is safe to shoot at while it circles between runs.
// This one slows to a hang, turns its eye on a defender it can see and burns them with one beam:
//   LOCK   it stares; gold rings close in under the defender's feet and follow them
//   SET    the last ring stays where the defender stood at that moment: the beam will go there
//   FIRE   one heavy beam at that spot (walls stop it like any shot)
// Answers: get out of its sight during the lock (cover, a roof, smoke), step off the ring once it
// stops following, or burn a tenth of its health before it fires: that blinds it and staggers it.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';

export const JUDGEMENT = Object.freeze({
  firstMs: 4500,        // after it appears
  everyMs: 8500,        // after a beam
  retryMs: 5000,        // after a lock that was broken
  searchMs: 500,        // nobody in sight: look again
  range: 82,
  lockMs: 2100,
  setMs: 550,
  ringMs: 350,
  ring: Object.freeze({ from: 3.4, to: 1.4 }),
  graceMs: 350,         // out of sight this long breaks the lock
  blindAt: 0.1,         // share of max health that blinds it
  blindMs: 1500,
  damage: 70,           // before the elite damage factor
  speed: 0.25,
  runGapMs: 900,        // the strafing run waits until this long after the beam
});

/** Model-space front of the eye under the nose (unscaled). */
const EYE = [0, 0.79, -1.84];
const CHEST = 1.1;
const PODS = ['podL', 'podR'];
const round2 = n => Math.round(n * 100) / 100;

function release(u, api, waitMs) {
  const j = u.data.eliteJudgement;
  j.phase = null;
  j.target = null;
  j.next = api.now + waitMs;
  api.speedMul(u, 'judgement', 1);
  u.target = null;
}

function breakOff(u, api, why) {
  release(u, api, JUDGEMENT.retryMs);
  api.custom(u, 'judgement', why);
}

function flare(u, api, radius) {
  const [x, y, z] = api.localToWorld(u, EYE);
  api.fx('boom', round2(x), round2(y), round2(z), radius, 'bell');
}

function begin(u, api) {
  const J = JUDGEMENT, j = u.data.eliteJudgement, now = api.now;
  const t = api.findEnemy(u, { range: J.range, prefer: 'soldier' });
  if (!t || t.kind !== 'soldier') { j.next = now + J.searchMs; return; }
  j.phase = 'lock';
  j.target = t.ref;
  j.since = now;
  j.ringAt = now;
  j.unseen = 0;
  j.taken = 0;
  u.target = t.id;
  // The strafing run waits for the beam.
  u.data.next = Math.max(u.data.next ?? 0, now + J.lockMs + J.setMs + J.runGapMs);
  api.speedMul(u, 'judgement', J.speed);
  api.custom(u, 'judgement', 'lock');
  flare(u, api, 1.1);
}

export default {
  spawn(u, api) {
    u.data.eliteJudgement = { phase: null, target: null, next: api.now + JUDGEMENT.firstMs,
      since: 0, ringAt: 0, unseen: 0, taken: 0, at: null, fireAt: 0 };
  },

  step(u, api, dt) {
    const J = JUDGEMENT, j = u.data.eliteJudgement, now = api.now;
    if (!j || !u.alive) return;
    const free = !u.motion && u.state === UNIT_STATE.MOVE && u.data.mode === 'orbit';
    if (!j.phase) {
      // With both rocket boxes gone it owes the defenders its dive; the eye stays shut.
      if (free && now >= j.next && !PODS.every(id => api.partLost(u, id))) begin(u, api);
      return;
    }
    // Anything that knocks it out of its circle (a broken part, a crash) knocks the beam out too.
    if (!free) { breakOff(u, api, 'interrupted'); return; }
    if (j.taken >= u.maxHp * J.blindAt) {
      breakOff(u, api, 'blind');
      flare(u, api, 2.2);
      api.stagger(u, J.blindMs);
      return;
    }

    if (j.phase === 'lock') {
      const p = j.target;
      if (p.state !== 'alive' || p.vehicleId) { breakOff(u, api, 'lost'); return; }
      if (api.canSee(u, p.x, p.y + CHEST, p.z)) j.unseen = 0;
      else if ((j.unseen += dt * 1000) >= J.graceMs) { breakOff(u, api, 'cover'); return; }
      api.face(u, p.x, p.z, 12, dt);
      api.aim(u, p.x, p.y + CHEST, p.z);
      const k = Math.min(1, (now - j.since) / J.lockMs);
      if (j.unseen > 0) return;
      if (k >= 1) {
        j.phase = 'set';
        j.at = [p.x, p.y, p.z];
        j.fireAt = now + J.setMs;
        api.telegraph(p.x, p.y, p.z, J.ring.to, J.setMs, 'beam');
        api.custom(u, 'judgement', 'set');
        flare(u, api, 1.6);
      } else if (now >= j.ringAt) {
        j.ringAt = now + J.ringMs;
        api.telegraph(p.x, p.y, p.z, J.ring.from + (J.ring.to - J.ring.from) * k, J.ringMs, 'beam');
      }
      return;
    }

    const [x, y, z] = j.at;
    api.face(u, x, z, 12, dt);
    api.aim(u, x, y + CHEST, z);
    if (now < j.fireAt) return;
    if (!api.canSee(u, x, y + CHEST, z)) { breakOff(u, api, 'cover'); return; }
    api.hitscan(u, { from: api.localToWorld(u, EYE), to: [x, y + CHEST, z], damage: J.damage, style: 'beam', range: J.range + 25 });
    release(u, api, J.everyMs);
    api.custom(u, 'judgement', 'fire');
  },

  damaged(u, hit) {
    const j = u.data.eliteJudgement;
    if (j?.phase && hit.amount > 0) j.taken += hit.amount;
  },

  death(u) {
    const j = u.data.eliteJudgement;
    if (j) { j.phase = null; j.target = null; }
  },
};
