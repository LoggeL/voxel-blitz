// ASCENDED ACOLYTE: its one new trick. Hooks and a worked example: ./README.md
//
// CENSURE. Ducking behind cover aborts an ordinary acolyte's volley; this one answers it with an ember
// shell over the cover, onto the spot you ducked to.
//   tell     it raises again, rifle pointed at the sky, embers gathering at the muzzle (WINDUP), and the
//            shell then draws its ring on the ground for the whole flight
//   counter  hit the chest core while the rifle is up (the behavior's own interrupt) and there is no shell;
//            otherwise leave the ring, or be under a roof: the shell lands on top of the column
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';

export const CENSURE = Object.freeze({
  range: Object.freeze([7, 48]),
  cooldownMs: 7500,
  windupMs: 950,
  recoverMs: 500,
  /** Rifle elevation during the tell, radians. The client effect keys on it. */
  pitch: 0.9,
  flightMs: 1400,
  radius: 3.6,
  damage: 38,
  structureDamage: 120,
});

const aimingAtSoldier = d => (d.phase === 'raise' || d.phase === 'kneel') && d.target?.kind === 'soldier' && !d.locked;

function begin(u, api, c, target) {
  const p = target.ref, d = u.data, now = api.now;
  const at = [p.x, api.topY(p.x, p.z), p.z];
  // The behavior plays it as a raise without bolts: locked already (no sight check), zero shots.
  const volley = { windupMs: CENSURE.windupMs, lockMs: 0, shots: 0, gapMs: 0, damage: 0, spread: 0, tailMs: CENSURE.recoverMs };
  Object.assign(d, { phase: 'raise', target, volley, locked: at.slice(), shot: 0, waitSince: 0,
    fireAt: now + CENSURE.windupMs, doneAt: now + CENSURE.windupMs + CENSURE.recoverMs,
    // The tell can always be answered, also right after an earlier interrupt.
    interruptAt: 0 });
  api.setState(u, S.WINDUP, CENSURE.windupMs);
  c.shell = { volley, at };
  c.readyAt = now + CENSURE.cooldownMs;
}

function raiseToSky(u, api, at, dt) {
  api.face(u, at[0], at[2], 7, dt);
  const flat = Math.max(1, Math.hypot(at[0] - u.x, at[2] - u.z));
  api.aim(u, at[0], u.y + u.def.height * 0.75 + flat * Math.tan(CENSURE.pitch), at[2]);
}

export default {
  spawn(u) {
    u.data.eliteCensure = { watch: null, shell: null, readyAt: 0 };
  },

  step(u, api, dt) {
    const d = u.data, c = d.eliteCensure;
    if (!c) return;
    if (c.shell) {
      // A core hit, a shot-off rifle or a dead target drops the raise, and the shell with it.
      if (d.volley !== c.shell.volley || (d.phase !== 'raise' && d.phase !== 'volley')) c.shell = null;
      else {
        raiseToSky(u, api, c.shell.at, dt);
        if (d.phase === 'volley') {
          api.lob(u, { from: api.localToWorld(u, [0.13, 2.1, -0.6]), to: c.shell.at, flightMs: CENSURE.flightMs,
            damage: CENSURE.damage, radius: CENSURE.radius, structureDamage: CENSURE.structureDamage, style: 'mortar' });
          c.shell = null;
        }
        return;
      }
    }
    const watch = c.watch;
    c.watch = aimingAtSoldier(d) ? d.target : null;
    // Only the abort of a raise leads here: it leaves the unit idle with no phase.
    if (!watch || d.phase !== null || u.state !== S.IDLE || u.motion || api.now < c.readyAt) return;
    const p = watch.ref;
    if (p.state !== 'alive' || p.vehicleId || api.partLost(u, 'gun')) return;
    const dist = Math.hypot(p.x - u.x, p.z - u.z);
    if (dist < CENSURE.range[0] || dist > CENSURE.range[1] || api.canSee(u, p.x, p.y + 1.1, p.z)) return;
    begin(u, api, c, watch);
    raiseToSky(u, api, c.shell.at, dt);
  },
};
