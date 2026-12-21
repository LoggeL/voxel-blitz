// Frag grenades into a crowd at the wall, and smoke over a fallen player: thrown
// along a predicted path that must end where it is meant to and away from soldiers
// and our own walls. One throw in fragSquadMs for the whole squad.
import { GRENADE_TYPE_IDS, GRENADE_TYPES, grenadeFuseAfterCook, grenadeLaunch, predictGrenadePath } from '../../../../../shared/grenade-rules.js';
import { flat, hashOf, isLight } from './rules.js';

const FRAG = GRENADE_TYPE_IDS.indexOf('frag'), SMOKE = GRENADE_TYPE_IDS.indexOf('smoke');
/** The frag leaves the hand cooked: it goes off soon after it lands. */
const COOK_MS = 3300;
/** Flat throws that roll in, and one lob over a wall. */
const CHARGES = [0, 0.2, 0.45, 0.75, 1], PITCHES = [-0.2, -0.05, 0.1, 1];

export function createGrenades(squad) {
  const { policy, engine, rules, solid } = squad;
  const inside = (x, y, z) => solid(Math.floor(x), Math.floor(y), Math.floor(z));
  let squadAt = -Infinity;
  /** bot id -> { next, lookAt, at, lives, cap } */
  const pouches = new Map();
  const crowd = [];

  function pouchOf(p, now) {
    const id = String(p.id);
    let row = pouches.get(id);
    if (!row || row.lives !== p.lives) {
      row = { next: now + 1500 + hashOf(id) % 3000, lookAt: 0, at: now, lives: p.lives, cap: p.grenades ? [...p.grenades] : [] };
      pouches.set(id, row);
    }
    return row;
  }

  /** Would a blast at `at` hurt a soldier or tear up our own wall? */
  function safe(at, big) {
    for (const e of engine.entities.values()) if (e.state === 'alive' && flat(e, at) < rules.fragFriend) return false;
    for (const b of policy.roles?.downedBodies?.() ?? []) if (flat(b, at) < rules.fragFriend) return false;
    return big || !policy.structures.anyNear(at.x, at.z, rules.fragWall);
  }

  /** Aim and strength that land a grenade of `type` within `slack` of `target`, or null. */
  function solve(p, type, target, cookMs, slack) {
    const yaw = Math.atan2(-(target.x - p.x), -(target.z - p.z));
    const fuseMs = grenadeFuseAfterCook(cookMs, GRENADE_TYPES[type]);
    let best = null, bestOff = slack;
    for (const pitch of PITCHES) for (const charge of CHARGES) {
      const cp = Math.cos(pitch);
      const launch = grenadeLaunch({ x: p.x, y: p.y, z: p.z, eyeY: p.eyeY ?? p.y + 1.6, vx: p.vx || 0, vy: 0, vz: p.vz || 0,
        dir: { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp }, charge, type, solidAt: solid });
      const end = predictGrenadePath(launch, inside, { fuseMs, stepSeconds: 1 / 25, maxPoints: 4 }).landing;
      const off = Math.hypot(end[0] - target.x, end[2] - target.z) + Math.abs(end[1] - target.y) * 0.5;
      if (off < bestOff) { bestOff = off; best = { yaw, pitch, charge, at: { x: end[0], y: end[1], z: end[2] } }; }
    }
    return best;
  }

  const order = (inp, slot, shot, cook) => Object.assign(inp, { throwGrenade: true, grenadeType: slot, grenadeCharge: shot.charge,
    grenadeCook: cook, grenadeAim: { yaw: shot.yaw, pitch: shot.pitch } });

  return {
    /** Fill `inp` with a throw when there is one worth making. */
    use(p, inp, now) {
      if (!p.grenades || p.vehicleId || p.reloading || inp.throwGrenade) return false;
      const row = pouchOf(p, now);
      if (now < row.lookAt || now < row.next) return false;
      row.lookAt = now + 400 + hashOf(p.id) % 150;
      const cover = squad.jobs.smokeFor(p);
      if (cover && p.grenades[SMOKE] > 0) {
        const shot = solve(p, 'smoke', cover, 0, 4.5);
        if (shot) { row.next = now + 4000; order(inp, SMOKE, shot, 0); return true; }
      }
      if (!(p.grenades[FRAG] > 0) || now - squadAt < rules.fragSquadMs || policy.units.mobileCount < rules.fragGroup) return false;
      crowd.length = 0;
      let best = null, bestN = rules.fragGroup - 1;
      for (const u of policy.units.grid.query(p.x, p.z, rules.fragMax, crowd)) {
        const d = flat(u, p);
        if (u.def.nav === 'air' || d < rules.fragMin || Math.abs(u.y - p.y) > 6) continue;
        const n = squad.targeting.groupAt(u) + (isLight(u.def) ? 0 : -1);
        if (n > bestN) { bestN = n; best = u; }
      }
      if (!best) return false;
      // Where the group will be when it goes off, not where it is now.
      const lead = 1.3, target = { x: best.x + (best.vx || 0) * lead, y: best.y, z: best.z + (best.vz || 0) * lead };
      const big = bestN >= rules.fragGroup + 3;
      if (!safe(target, big)) return false;
      const shot = solve(p, 'frag', target, COOK_MS, 3.2);
      if (!shot || !safe(shot.at, big)) return false;
      squadAt = now;
      row.next = now + rules.fragSelfMs;
      order(inp, FRAG, shot, COOK_MS);
      squad.voice.say(p, 'frag');
      return true;
    },
    /** Pouches fill up again slowly, up to what the kit was issued. */
    trickle(p, now) {
      if (!p.grenades) return;
      const row = pouchOf(p, now);
      if (now - row.at < rules.grenadeEveryMs) return;
      row.at = now;
      for (const slot of [FRAG, SMOKE]) if (p.grenades[slot] < (row.cap[slot] ?? 0)) p.grenades[slot]++;
    },
    forget(id) { pouches.delete(id); },
    reset() { squadAt = -Infinity; pouches.clear(); },
  };
}
