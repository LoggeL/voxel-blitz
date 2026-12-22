// CHOIRMASTER'S OWN: for some seconds the machines in reach of the captured bell hear the wrong note and take each other
// for the enemy. Their behavior is suspended the way EMP STRIKE does it (support/calls/emp.js), with the same record, so
// a pulse on a machine that is under the bell simply takes over.
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { hurtUnit, round2 } from '../../support/blast.js';
import { WEAPON, isBoss } from './impact.js';

export const BELL = Object.freeze({
  /** Damage of one blow against another machine by the armour of whoever deals it, and its pause in ms. */
  blow: Object.freeze({ light: 46, medium: 90, heavy: 330, siege: 620 }), everyMs: 620,
  sight: 30, melee: 3.2, bossStunMs: 3000, retargetMs: 900,
});
/** These have no gun to turn on their neighbour: they go for him. */
const HANDS = new Set(['mite', 'scythe', 'hound', 'bellringer', 'sexton', 'plowshare', 'mason']);
/** Motions the bell leaves alone: somebody aboard something, or going down with the finale. */
const ABOARD = new Set(['crash', 'powerdown', 'crew', 'pod', 'ramp', 'tray']);
/** Motions it ends. Whatever else moves a machine (a leap, a throw, a rope) is in the air: that comes down first. */
const AFOOT = new Set(['march', 'kneel']);
const STYLE = { stilt: 'shell', plowshare: 'shell', organist: 'rocket', cantor: 'rocket', censer: 'flame', templar: 'bolt', deacon: 'arc' };

export function createBell(policy) {
  const { engine } = policy;
  const ctx = { engine, policy, get units() { return policy.units; }, get api() { return policy.units.api; }, fx: (...row) => policy.fx.push(row) };
  let held = [], by = null, kills = 0, done = null;

  function victim(u, rec, now) {
    const t = rec.foe;
    if (t?.alive && now < rec.lookAt && Math.hypot(t.x - u.x, t.z - u.z) < BELL.sight) return t;
    rec.lookAt = now + BELL.retargetMs;
    let best = null, least = Infinity;
    for (const o of policy.units.api.unitsNear(u.x, u.z, BELL.sight)) {
      if (o === u || !o.alive || isBoss(o)) continue;
      // Rather one that is under the bell too: they pair off, and the ones coming up behind keep their distance.
      const d = Math.hypot(o.x - u.x, o.z - u.z, (o.y - u.y) * 0.5) * (o.data._emp?.bell ? 1 : 1.5);
      if (d < least) { least = d; best = o; }
    }
    return (rec.foe = best);
  }

  function rage(u, api, dt) {
    const rec = u.data._emp, now = engine.now;
    if (!rec?.bell) return;
    if (api.staggered?.(u, dt)) return;
    const foe = victim(u, rec, now);
    if (!foe) return;
    const d = Math.hypot(foe.x - u.x, foe.z - u.z), hands = HANDS.has(u.type), reach = u.def.radius + foe.def.radius + BELL.melee;
    api.face(u, foe.x, foe.z, 7, dt);
    api.aim(u, foe.x, foe.y + foe.def.height * 0.6, foe.z);
    if (u.def.nav !== 'air' && (hands ? d > reach * 0.8 : d > 16)) api.moveToward(u, dt, foe.x, foe.z);
    if (now < rec.blowAt || (hands && d > reach)) return;
    rec.blowAt = now + BELL.everyMs * (0.8 + 0.4 * policy.units.rand());
    const at = [foe.x, foe.y + foe.def.height * 0.6, foe.z];
    if (!hands) ctx.fx('shot', u.n, round2(u.x), round2(u.y + u.def.height * 0.75), round2(u.z), round2(at[0]), round2(at[1]), round2(at[2]), STYLE[u.type] ?? 'bolt');
    if (hurtUnit(ctx, foe, BELL.blow[u.def.armor] ?? 60, by, WEAPON, { cls: 'he', point: at, from: [u.x, u.y, u.z] })) kills++;
  }

  function release(u, rec) {
    if (u.behavior === rec.held) u.behavior = rec.inner;
    if (u.data._emp === rec) delete u.data._emp;
    if (u.alive && u.stateUntil > rec.since) u.stateUntil += engine.now - rec.since;
  }

  return {
    get busy() { return held.length > 0; },
    reset() { held = []; by = done = null; kills = 0; },
    /** Returns the numbers of the machines that turned. */
    toll(x, z, radius, ms, owner, onDone) {
      const now = engine.now;
      by = owner; kills = 0; done = onDone;
      for (const u of policy.units.list()) {
        if (!u.alive || u.def.static || u.data._emp || ABOARD.has(u.motion?.kind) || Math.hypot(u.x - x, u.z - z) > radius) continue;
        if (isBoss(u)) { policy.units.api.stagger(u, BELL.bossStunMs); continue; }
        const inner = u.behavior, rec = { bell: true, since: now, until: now + ms, inner, held: null, vy: 0, top: u.y, foe: null, lookAt: 0, blowAt: now + 300 + policy.units.rand() * 700 };
        const mad = Object.create(inner ?? null);
        mad.update = rage;
        mad.whileMotion = () => {};
        u.data._emp = rec;
        u.behavior = rec.held = mad;
        if (AFOOT.has(u.motion?.kind)) u.motion = null;
        if (!u.motion && u.state !== UNIT_STATE.IDLE && u.state !== UNIT_STATE.MOVE) policy.units.api.setState(u, UNIT_STATE.IDLE);
        held.push({ u, rec });
      }
      return held.map(h => h.u.n);
    },
    tick() {
      if (!held.length) return;
      const now = engine.now;
      held = held.filter(({ u, rec }) => {
        if (u.alive && u.data._emp === rec && now < rec.until) return true;
        release(u, rec);
        return false;
      });
      if (held.length || !done) return;
      const report = done;
      done = null;
      report(kills);
    },
  };
}
