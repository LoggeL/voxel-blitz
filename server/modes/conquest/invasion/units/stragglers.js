// The end of a wave. Once nothing is left to enter and only a few units are alive, they stop
// holding range and walk at the nearest human. Close to that soldier their own behavior takes
// over again. UnitSystem asks drive() before it runs a unit's update.
import { UNIT_STATE } from '../../../../../shared/invasion/wire.js';

export const STRAGGLERS = Object.freeze({
  /** At most this many units alive, and none queued. */
  count: 5,
  /** Walking pace: def.speed * pace, at least minSpeed; flyers at least airSpeed. */
  pace: 1.3, minSpeed: 4.5, airSpeed: 10,
  /** The behavior takes over within `engage` metres (outside its weapon's dead zone) and keeps the unit up to `leash` further out. */
  engage: 14, engageAir: 26,
  engageByType: Object.freeze({ cantor: 20, censer: 26, organist: 32, abbot: 18, templar: 24, carillon: 40 }),
  leash: 16,
  /** No headway for stuckMs: try the other way of walking; after three times the behavior has it for yieldMs. */
  stuckMs: 2500, yieldMs: 5000,
  rescanMs: 500,
  /** Further out than this, and behind the soldier as seen from the post, the flow field leads. */
  flowBeyond: 40,
});

const S = STRAGGLERS;
const TIMED = new Set([UNIT_STATE.WINDUP, UNIT_STATE.ATTACK, UNIT_STATE.SPECIAL, UNIT_STATE.SPECIAL2]);
/** Bosses keep their own script; an ARK leaves by itself after its drop. */
// Bosses and the miniboss march on the post from the back of the map; they do not leave it to hunt a soldier.
const exempt = u => u.def.boss || u.def.static || u.type === 'ark' || u.type === 'abbot'
  // A thief runs home, a chain steers itself.
  || u.type === 'tithe' || u.type === 'rosary';

export class Stragglers {
  constructor(policy) {
    this.policy = policy;
    this.warned = false;
  }

  get active() {
    const waves = this.policy.waves;
    // Asked for every unit of a tick: count them only once nothing is left to enter.
    if (waves?.phase !== 'assault' || waves.queue.length) return false;
    const alive = this.policy.units.mobileCount;
    return alive > 0 && alive <= S.count;
  }

  /** `match.conquest.invasion.stragglers`: how many are left at the end of a wave, else 0. */
  get left() { return this.active ? this.policy.units.mobileCount : 0; }

  nearestHuman(u) {
    const policy = this.policy;
    let best = null, least = Infinity;
    for (const id of policy.humanIds()) {
      const p = policy.engine.entities.get(id);
      if (!p || p.state !== 'alive' || policy.roles?.isDown?.(p) === true) continue;
      const d = (p.x - u.x) ** 2 + (p.z - u.z) ** 2;
      if (d < least) { least = d; best = p; }
    }
    return best;
  }

  /** True when the unit was walked at a human this update; false leaves the update to its behavior. */
  drive(u, dt) {
    if (!this.active || exempt(u)) return false;
    try { return this._drive(u, dt); } catch (error) {
      if (!this.warned) { this.warned = true; console.error('[invasion] stragglers:', error); }
      return false;
    }
  }

  _drive(u, dt) {
    const api = u.api, now = api.now, d = u.data;
    const h = d._hunt ??= { who: null, scanAt: 0, engaged: false, at: now, x: u.x, z: u.z, flip: false, stuck: 0, yieldUntil: 0 };
    if (u.state === UNIT_STATE.STAGGER || u.state === UNIT_STATE.DYING) { h.at = now; return false; }
    // An action under way, a lit fuse or a spent charge plays out.
    if ((TIMED.has(u.state) && u.stateUntil > now) || d.fuseAt || d.blown) { h.at = now; return false; }
    if (now >= h.scanAt || (h.who && h.who.state !== 'alive')) {
      h.who = this.nearestHuman(u);
      h.scanAt = now + S.rescanMs;
    }
    const p = h.who;
    if (!p) return false;
    const air = u.def.nav === 'air';
    const dist = Math.hypot(p.x - u.x, p.z - u.z);
    const engage = S.engageByType[u.type] ?? (air ? S.engageAir : S.engage);
    if (dist <= engage) h.engaged = true;
    else if (dist > engage + S.leash) h.engaged = false;
    if (h.engaged || now < h.yieldUntil) { h.at = now; h.x = u.x; h.z = u.z; return false; }

    if (air) {
      api.hover(u, dt, { x: p.x, z: p.z, speed: Math.max(u.def.speed, S.airSpeed) });
    } else {
      if (now - h.at >= S.stuckMs) {
        if ((u.x - h.x) ** 2 + (u.z - h.z) ** 2 < 2.25) {
          h.flip = !h.flip;
          if (++h.stuck >= 3) { h.stuck = 0; h.yieldUntil = now + S.yieldMs; return false; }
          if (!api.structureAhead(u, 1.5) && api.tryClimb(u, { maxHeight: 2.2, toward: p })) { h.at = now; return true; }
        } else h.stuck = 0;
        h.at = now; h.x = u.x; h.z = u.z;
      }
      const speed = Math.max(u.def.speed * S.pace, S.minSpeed);
      const post = api.objective();
      let flow = dist > S.flowBeyond && Math.hypot(u.x - post.x, u.z - post.z) > Math.hypot(p.x - post.x, p.z - post.z) + 10;
      if (h.flip) flow = !flow;
      const move = flow ? api.advance(u, dt, { speed, stopRange: 4 }) : null;
      // A wall in the way is the behavior's business: it breaks, climbs or shoots it.
      if (move?.status === 'blocked' && move.structure) return false;
      if (!move || move.status === 'arrived') {
        api.face(u, p.x, p.z, 10, dt);
        if (api.structureAhead(u, 1)) return false;
        api.moveToward(u, dt, p.x, p.z, { speed });
      }
    }
    api.aim(u, p.x, p.y + 1.1, p.z);
    u.target = String(p.id);
    if (!u.motion && u.state !== UNIT_STATE.MOVE) api.setState(u, UNIT_STATE.MOVE);
    return true;
  }
}
