// ASCENDED STILT: FLUSH. Cover is no longer the end of it. Whoever ducks out of its sight after it has
// settled its gun on them is shelled where they vanished: the walker plants, cranks the gun up at the
// sky (embers at the muzzle) and lobs one heavy shell over the cover, with a ring on the spot for the
// whole flight. Answers: break sight and keep running, step out of the ring, put fire into the belly
// core while it cranks (no shell, long stagger), take a knee (it cannot brace on one leg).
import { UNIT_STATE as S } from '../../../../../../shared/invasion/wire.js';
import { TUNING as BASE, gunPoint } from '../behaviors/stilt.js';

export const FLUSH = Object.freeze({
  hideMs: 750, watchMs: 5000, lookMs: 150,
  crankMs: 1100, raiseMs: 450, holdMs: 500, pitch: 0.82,
  flightMs: 1600, radius: 4.5, damage: 50, structureDamage: 320,
  lead: 3, minRange: 9, range: 48, cooldownMs: 10000,
});

const KNEES = ['kneeL', 'kneeR'];
const MUZZLE = [1.3, 5.02, -3.6];
const living = t => (t.kind === 'soldier' ? t.ref.state === 'alive' : t.ref.hp > 0);
const eye = t => (t.kind === 'vehicle' ? 1.4 : 1.1);

function plant(u, api, f, w) {
  const d = u.data, now = api.now;
  // Past the spot they vanished at, the way they were running: that is where the cover is.
  const speed = Math.hypot(w.vx, w.vz), lead = speed > 0.5 ? Math.min(FLUSH.lead, speed * 0.6) / speed : 0;
  const x = w.x + w.vx * lead, z = w.z + w.vz * lead;
  const dist = Math.hypot(x - u.x, z - u.z);
  f.watch = null;
  if (dist < FLUSH.minRange || dist > FLUSH.range) return;
  f.readyAt = now + FLUSH.cooldownMs;
  // Borrows the behavior's kick phase with nothing left to strike: it stands, faces the spot, then marches on.
  const hold = { x, z, id: null, at: Infinity, until: now + FLUSH.crankMs + FLUSH.holdMs, turnUntil: now + FLUSH.crankMs, done: true };
  d.phase = 'kick';
  d.lock = d.aim = null;
  d.kick = hold;
  d.fireAt = Math.max(d.fireAt ?? 0, hold.until + 900);
  f.crank = { hold, x, y: w.y, z, since: now, at: now + FLUSH.crankMs, fired: false, punish: 0 };
  api.setState(u, S.WINDUP, FLUSH.crankMs);
}

function crankStep(u, api, f) {
  const d = u.data, c = f.crank, now = api.now;
  // A stagger, a lost knee or the fall takes the stance away, and the shell with it; so does the gun.
  if (d.kick !== c.hold || u.state === S.STAGGER || d.crippled || api.partsLost(u, KNEES) > 0 || api.partLost(u, 'gun')) {
    f.crank = null;
    return;
  }
  api.aim(u, c.x, c.y, c.z);
  u.aimPitch = FLUSH.pitch * Math.min(1, (now - c.since) / FLUSH.raiseMs);
  if (c.fired || now < c.at) return;
  c.fired = true;
  api.setState(u, S.ATTACK, FLUSH.holdMs);
  api.lob(u, { from: api.localToWorld(u, gunPoint(u, MUZZLE)), to: [c.x, c.y, c.z], flightMs: FLUSH.flightMs,
    damage: FLUSH.damage, radius: FLUSH.radius, structureDamage: FLUSH.structureDamage, style: 'mortar' });
}

export default {
  spawn(u) {
    u.data.flush = { watch: null, crank: null, readyAt: 0, lookAt: 0 };
  },
  step(u, api) {
    const d = u.data, f = d.flush, now = api.now;
    if (!f || !u.alive) return;
    if (f.crank) return crankStep(u, api, f);
    if (d.crippled || api.partsLost(u, KNEES) > 0 || api.partLost(u, 'gun')) { f.watch = null; return; }
    // It remembers whoever it last settled its gun on.
    const t = d.phase === 'windup' || d.phase === 'burst' ? d.lock : null;
    if (t && living(t)) {
      if (f.watch?.t.ref !== t.ref) f.watch = { t, x: t.ref.x, y: t.ref.y, z: t.ref.z, vx: 0, vz: 0, seenAt: now, until: 0 };
      f.watch.until = now + FLUSH.watchMs;
    }
    const w = f.watch;
    if (!w) return;
    if (!living(w.t) || now > w.until) { f.watch = null; return; }
    if (now < f.lookAt) return;
    f.lookAt = now + FLUSH.lookMs;
    const r = w.t.ref;
    if (api.canSee(u, r.x, r.y + eye(w.t), r.z)) {
      const s = (now - w.seenAt) / 1000;
      if (s > 0 && s < 0.6) { w.vx = (r.x - w.x) / s; w.vz = (r.z - w.z) / s; }
      w.x = r.x; w.y = r.y; w.z = r.z; w.seenAt = now;
      return;
    }
    if (now - w.seenAt < FLUSH.hideMs || now < f.readyAt) return;
    if (d.phase === 'kick' || u.motion || u.state === S.STAGGER) return;
    plant(u, api, f, w);
  },
  damaged(u, hit, api) {
    const c = u.data.flush?.crank;
    if (!c || c.fired || hit.zone !== 'core' || !(hit.amount > 0)) return;
    c.punish += hit.amount;
    if (c.punish < BASE.breakDamage) return;
    u.data.flush.crank = null;
    u.data.phase = 'march';
    u.data.kick = null;
    api.stagger(u, BASE.breakStunMs);
  },
};
