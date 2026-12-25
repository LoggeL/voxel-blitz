// LOW GRAVITY. Soldiers and machines fall at a third of the usual pull. Light walkers cross the ground in long, slow
// bounds and clear walls with them; a blast that does not kill one lifts it, and it hangs there turning. A unit in the
// air cannot dodge, shoots nothing, and takes more damage. It hangs on the GRAVITY ENGINE (../engine.js): with that gone
// whatever was up comes down hard, and whoever stood loses its footing.
import { UNIT_STATE } from '../../../../../../../shared/invasion/wire.js';

const G = 24;
const FLYING = new Set(['leap', 'hop', 'loft']);

export function create({ policy, units, api, between, act, common }, def) {
  const walker = u => common(u) && u.def.nav !== 'air' && !!def.loft.up[u.def.armor];

  function bound(u) {
    const goal = api.objective(), field = units.nav.field(u.def.nav);
    if (!field || u.squad?.hold || u.data.wreck || Math.hypot(goal.x - u.x, goal.z - u.z) < def.bound.from) return;
    const reach = between(def.bound.reach);
    let x = u.x, y = u.y, z = u.z;
    for (let k = 0; k < 10 && Math.hypot(x - u.x, z - u.z) < reach; k++) {
      const n = field.next(x, y, z), i = n && !n.arrived ? field.index(n.x, n.z) : -1;
      if (i < 0) break;
      x = n.x; z = n.z; y = field.height[i];
    }
    if (Math.hypot(x - u.x, z - u.z) < 4) return;
    api.leap(u, [x, y, z], { maxHeight: def.bound.maxHeight, durationMs: between(def.bound.ms), rise: def.bound.rise, thrown: true });
  }

  function loft(u, point, k) {
    const dx = u.x - point.x, dz = u.z - point.z, d = Math.hypot(dx, dz) || 1, g = G * def.body.gravity;
    let vx = dx / d * def.loft.away * k, vz = dz / d * def.loft.away * k, vy = def.loft.up[u.def.armor] * k, age = 0;
    api.setState(u, UNIT_STATE.STAGGER, def.loft.most);
    act(u, true);
    u.motion = { kind: 'loft', quiet: true, step(unit, dt) {
      age += dt;
      vy -= g * dt;
      const x = unit.x + vx * dt, y = unit.y + vy * dt, z = unit.z + vz * dt;
      if (api.solid(x, unit.y + 0.3, z)) { vx *= -0.3; vz *= -0.3; } else { unit.x = x; unit.z = z; }
      const landed = vy < 0 && api.solid(unit.x, y, unit.z);
      if (!landed && !(vy > 0 && api.solid(unit.x, y + unit.def.height, unit.z))) unit.y = y;
      else if (landed) unit.y = Math.floor(y) + 1;
      else vy = 0;
      unit.vx = vx; unit.vy = vy; unit.vz = vz;
      return landed || age * 1000 > def.loft.most;
    }, onLand(unit) { act(unit, false); api.stagger(unit, 450); } };
  }

  return {
    start() { units.gravityScale = def.body.gravity; },
    stop() { units.gravityScale = 1; },
    tick() {
      const now = policy.now;
      for (const u of units.units.values()) {
        const d = u.data;
        if (d._boundAt > now) continue;
        if (d._boundAt === undefined) { d._boundAt = now + between(def.bound.everyMs) * 0.5; continue; }
        d._boundAt = now + between(def.bound.everyMs);
        if (u.motion || !walker(u) || (u.state !== UNIT_STATE.MOVE && u.state !== UNIT_STATE.IDLE)) continue;
        bound(u);
      }
    },
    broken() {
      for (const u of [...units.units.values()]) {
        if (!walker(u)) continue;
        if (!FLYING.has(u.motion?.kind)) { api.stagger(u, def.fall.reelMs); continue; }
        u.motion = null;
        act(u, false);
        u.body.markHit(null, [u.x, u.y, u.z], 'he');
        if (u.body.takeDamage(u.maxHp * def.fall.share, false, null, 'fall')) units.kill(u, { weapon: 'fall' });
        else api.stagger(u, def.fall.reelMs);
      }
    },
    damage(u, info, value) {
      const flying = FLYING.has(u.motion?.kind);
      if (flying) value *= def.skeet;
      if (info.explosive && info.point && value >= def.loft.least && value < u.hp && walker(u) && (!u.motion || flying)) {
        loft(u, info.point, Math.min(1, 0.55 + value / u.maxHp));
      }
      return value;
    },
  };
}
