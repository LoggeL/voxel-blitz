// ASCENDED CANTOR: DA CAPO, he sings it twice.
// When his five rockets are out and he still sees the soldier or crew he shelled, he does not pump down: he braces
// again, the pipes relight and five more come down on a new ring where the target is by then. Stepping out of the
// first ring is only half the dodge.
// Tell: straight out of the volley he re-braces and the pipe mouths burn (client file), then the second ring.
// Counters: break his line of sight while the pipes relight, get inside his minimum range before the volley ends,
// or hit the rack: it is loaded again and cooks off. An encore, sung or broken off, overheats him for a long reload.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { CANTOR as C } from '../behaviors/cantor.js';

const { WINDUP, SPECIAL2 } = UNIT_STATE;

export const DA_CAPO = Object.freeze({
  relightMs: 2100,     // second brace; the ring appears CANTOR.lockMs before its end
  blindMs: 450,        // out of his sight this long before the ring is up and the encore is off
  overheatMs: 6200,    // the reload after an encore (an ordinary one takes CANTOR.reloadMs)
});

const alive = t => (t.kind === 'soldier' ? t.ref.state === 'alive' : t.ref.hp > 0);

function mayRepeat(u, api, s) {
  const t = s.target;
  if (s.encore || t.kind === 'structure' || u.motion || api.partLost(u, 'rack') || !alive(t)) return false;
  t.x = t.ref.x; t.y = t.ref.y; t.z = t.ref.z;
  const dist = Math.hypot(t.x - u.x, t.z - u.z);
  if (dist < C.minRange[t.kind] || dist > C.far) return false;
  return api.canSee(u, t.x, t.y + (t.kind === 'vehicle' ? 1.4 : 1.1), t.z);
}

function overheat(u, api) {
  const d = u.data;
  d.salvo = null;
  d.salvoAt = api.now + DA_CAPO.overheatMs + C.pauseMs[0] + api.rand() * (C.pauseMs[1] - C.pauseMs[0]);
  api.setState(u, SPECIAL2, DA_CAPO.overheatMs);
}

export default {
  scale: 1.3,
  damage: 1.15, // below the default: he fires twice

  spawn(u) {
    u.data.eliteCapo = { last: null, blindSince: 0 };
  },

  step(u, api) {
    const d = u.data, m = d.eliteCapo;
    if (!m || !u.alive) return;
    // The behavior drops `salvo` when it is over, so the one seen on the previous step is kept.
    const last = m.last, s = d.salvo;
    m.last = s ?? null;

    if (s) {
      if (!s.encore || s.locked || u.state !== WINDUP) return;
      // `seen` is the behavior's own line-of-sight check of the braced salvo.
      if (s.seen !== false && alive(s.target)) { m.blindSince = 0; return; }
      m.blindSince ||= api.now;
      if (api.now - m.blindSince < DA_CAPO.blindMs) return;
      m.last = null;
      return overheat(u, api);
    }

    // Only a volley that ran to its end leads anywhere: a stagger or a lost rack ends it in another state.
    if (!last || last.fired < C.fireAtMs.length || u.state !== SPECIAL2) return;
    if (last.encore) return overheat(u, api);
    if (!mayRepeat(u, api, last)) return;
    const t = last.target;
    d.side = null;
    d.salvo = m.last = { target: t, aim: [t.x, t.y + (t.kind === 'vehicle' ? 1.2 : 0.7), t.z],
      fireAt: api.now + DA_CAPO.relightMs, locked: false, fired: 0, points: null, encore: true };
    m.blindSince = 0;
    api.setState(u, WINDUP, DA_CAPO.relightMs);
  },
};
