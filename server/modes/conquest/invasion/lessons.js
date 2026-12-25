// What the Choir learns. After every wave it looks at what brought its units down: mortar pits, aircraft, tanks, turrets
// or rifles. Whatever did most of it gets an answer in the next wave: part of the light screen is swapped for the
// machines that deal with it. The same answer twice in a row comes in greater number; a team that changes its ways is
// met by the wrong army. The lesson is named in the build phase before.
//
//   mortars   CARILLONS roll with every push and shoot mortar shells out of the air as long as they live
//   air       CARILLONS and rocket infantry; and an aircraft that stays up long in one wave has flak sent after it at once
//   armour    rocket infantry and suicide drones
//   guns      machines that outrange or outlast a turret
//   rifles    shields and knights
//
// fx: ['banner', ...] (setpieces/index.js)
//     ['mortar_down', tx, ty, tz, x, y, z]   the shell on its way to t is shot down at (x, y, z)
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { isAircraftType } from '../../../../shared/vehicle-defs.js';
import { mulberry32 } from '../../../../shared/noise.js';

export const LESSONS = Object.freeze({
  /** The first wave that can be learned from, and what has to have died in it (points). */
  fromWave: 3, minPoints: 90, maxDepth: 3,
  /** Share of a push that is swapped, per depth. */
  swap: 0.13,
  /** kind: [share of the kills from which it counts, the machines sent against it, what the soldiers are told]. */
  kinds: Object.freeze({
    mortars: [0.2, ['carillon'], 'CARILLONS SHOOT MORTAR SHELLS DOWN · KILL THEM FIRST'],
    air: [0.14, ['carillon', 'cantor'], 'FLAK AND ROCKETS FOR YOUR AIRCRAFT'],
    armour: [0.24, ['cantor', 'candle'], 'ROCKETS AND DRONES FOR YOUR TANKS'],
    guns: [0.42, ['censer', 'stilt', 'bellringer'], 'HEAVY MACHINES FOR YOUR TURRETS'],
    rifles: [0.42, ['templar', 'warden'], 'SHIELDS AND KNIGHTS FOR YOUR RIFLES'],
  }),
  weapons: Object.freeze({ mortarpit: 'mortars', trebuchet: 'mortars', mgturret: 'guns', atturret: 'guns', tesla: 'guns', flameturret: 'guns',
    railgun: 'guns', thresher: 'guns', wreckarm: 'guns', springplate: 'guns', mines: 'guns' }),
  /** Shells a CARILLON can stop: how near it has to stand to where they land, how often it tries, and its luck. */
  flak: Object.freeze({ reach: 42, gapMs: 420, chance: 0.6, leadMs: Object.freeze([350, 1000]) }),
  /** Time in the air within one wave after which flak is sent for an aircraft, from this wave on. */
  hunt: Object.freeze({ fromWave: 5, airMs: 40000 }),
  sayMs: Object.freeze([4400, 10000]),
});
const L = LESSONS;
const defOf = id => UNIT_DEFS.find(def => def.id === id) ?? null;
export const LESSON_IDS = Object.freeze(Object.keys(L.kinds));

/** Where a mortar shell is at k 0..1 of its flight; the client draws the same arc (fx/defences.js). */
export function lobPoint(from, to, k) {
  const apex = Math.max(14, Math.min(40, Math.hypot(to[0] - from[0], to[2] - from[2]) * 0.38));
  return [0, 1, 2].map(i => from[i] + (to[i] - from[i]) * k + (i === 1 ? apex * 4 * k * (1 - k) : 0));
}

export function createLessons(policy) {
  let points = {}, lesson = null, notes = [], airMs = 0, hunted = false, wave = -1, lastAt = 0;

  /** What kind of thing dealt the last blow. */
  function kindOf(killer, weapon) {
    const known = L.weapons[weapon];
    if (known) return known;
    if (!killer || killer.unitBody) return null;
    const hull = killer.vehicleId ? policy.engine.vehicles?.vehicles?.get(killer.vehicleId) : null;
    if (hull) return isAircraftType(hull) ? 'air' : 'armour';
    return 'rifles';
  }

  const baseDead = policy.onUnitDead?.bind(policy);
  policy.onUnitDead = (u, info) => {
    baseDead?.(u, info);
    if (info?.silent || u.def.static || policy.waves.phase !== 'assault') return;
    const kind = kindOf(info?.killer ?? u.lastHit?.attacker, info?.weapon || u.lastHit?.weapon);
    // Light units die of everything; a big one says more about what a team lives by, but no single one decides it.
    if (kind) points[kind] = (points[kind] ?? 0) + Math.min(40, u.def.cost);
  };

  /** The lesson of the wave that is over. */
  function waveOver(n) {
    const total = Object.values(points).reduce((a, b) => a + b, 0), rows = LESSON_IDS
      .map(id => ({ id, score: (points[id] ?? 0) / Math.max(1, total) / L.kinds[id][0] })).filter(row => row.score >= 1).sort((a, b) => b.score - a.score);
    const best = n >= L.fromWave && total >= L.minPoints ? rows[0] : null;
    lesson = best ? { id: best.id, depth: lesson?.id === best.id ? Math.min(L.maxDepth, lesson.depth + 1) : 1 } : null;
    points = {};
  }

  function shape(plan) {
    if (!lesson) return;
    const list = L.kinds[lesson.id][1].map(defOf).filter(def => def && def.unlockWave <= plan.wave);
    if (!list.length) return;
    const rand = mulberry32(((policy.waves.seed ?? 1) ^ Math.imul(plan.wave * 16 + 5, 0x85ebca6b)) >>> 0), H = INVASION_RULES.director.heavyCost;
    let credit = 0, turn = 0;
    for (const push of plan.pushes) {
      const cost = push.units.reduce((n, id) => n + (defOf(id)?.boss ? 0 : defOf(id)?.cost ?? 0), 0);
      credit += cost * L.swap * lesson.depth;
      for (let i = 0; i < 12; i++) {
        const def = list[turn % list.length];
        if (credit < def.cost * 0.6) break;
        turn++;
        credit -= def.cost;
        // Its price in light units leaves the push; newcomers of the wave stay.
        for (let due = def.cost; due > 0;) {
          const light = push.units.map((id, k) => [id, k]).filter(([id]) => { const d = defOf(id); return d && d.cost < H && !plan.fresh.includes(id) && !list.includes(d); });
          if (light.length < 4) break;
          const [id, k] = light[Math.floor(rand() * light.length)];
          push.units.splice(k, 1);
          due -= defOf(id).cost;
        }
        push.units.splice(Math.min(push.units.length, 2 + Math.floor(rand() * push.units.length * 0.6)), 0, def.id);
      }
    }
    plan.lesson = lesson.id;
  }

  /** Shells on their way down near a CARILLON. */
  function flak(now) {
    const F = L.flak, ordnance = policy.units.ordnance;
    let guns = null;
    for (let i = ordnance.length - 1; i >= 0; i--) {
      const o = ordnance[i], lob = o.opts?.lob, left = o.at - now;
      if (!lob || lob.tried || left < F.leadMs[0] || left > F.leadMs[1]) continue;
      guns ??= [...policy.units.units.values()].filter(u => u.type === 'carillon' && u.alive && !u.motion && !u.data._emp && !(u.data._blindUntil > now));
      if (!guns.length) return;
      const gun = guns.find(u => now >= (u.data.shellAt ?? 0) && (u.x - o.x) ** 2 + (u.z - o.z) ** 2 < F.reach ** 2);
      if (!gun) continue;
      lob.tried = true;
      gun.data.shellAt = now + F.gapMs;
      const to = [o.x, o.y, o.z], at = lobPoint(lob.from, to, 1 - left / lob.ms).map(v => Math.round(v * 100) / 100);
      policy.units.api.fx('shot', gun.n, gun.x, Math.round((gun.y + 3) * 100) / 100, gun.z, ...at, 'flak');
      if (policy.units.rand() >= F.chance) continue;
      ordnance.splice(i, 1);
      policy.fx.push(['mortar_down', ...to.map(v => Math.round(v * 100) / 100), ...at]);
    }
  }

  /** Somebody has been up there for a while: flak walks in for them, once a wave. */
  function hunt(now) {
    const H = L.hunt, waves = policy.waves;
    if (hunted || waves.phase !== 'assault' || waves.wave < H.fromWave) return;
    for (const v of policy.engine.vehicles?.vehicles?.values?.() ?? []) {
      if (v.hp > 0 && v.occupantId && isAircraftType(v) && !v.grounded) { airMs += now - lastAt; break; }
    }
    if (airMs < H.airMs) return;
    const line = policy.lines.frontLine()?.def, open = (line?.spawns ?? []).filter(r => policy.outposts?.sideOpen(line.n, r.side) !== false);
    hunted = true;
    if (!open.length) return;
    let sent = 0;
    for (let i = 0; i < 2; i++) if (waves.spawnOne('carillon', line, open[i % open.length])) sent++;
    waves.total += sent;
    if (sent) policy.fx.push(['banner', `hunt:${waves.wave}`, 'FLAK IS COMING FOR YOUR AIRCRAFT', 'CARILLONS ON THE ROAD · STOP THEM ON THE GROUND', 'warn', 4200, null, null, 0, 4]);
  }

  return {
    get current() { return lesson; },
    get points() { return points; },
    /** Tests and debug: take this lesson for the next plan. */
    learn(id, depth = 1) { lesson = L.kinds[id] ? { id, depth } : null; return !!lesson; },
    reset() { points = {}; lesson = null; notes = []; airMs = 0; hunted = false; wave = -1; lastAt = 0; },
    waveOver, shape,
    onBuild(plan) {
      notes = [];
      if (!plan?.lesson) return;
      const text = L.kinds[plan.lesson][2];
      notes.push({ at: policy.now + L.sayMs[plan.pushes.some(p => p.heavy) ? 1 : 0], row: ['banner', `lesson:${plan.wave}`, 'THE CHOIR HAS LEARNED', text, 'warn', 5200, null, null, 0, 4] });
    },
    tick() {
      const now = policy.now;
      if (policy.waves.wave !== wave) { wave = policy.waves.wave; airMs = 0; hunted = false; }
      if (notes.length && now >= notes[0].at) policy.fx.push(notes.shift().row);
      // The lesson is what makes the crews look up: without it a CARILLON leaves shells alone.
      if (lesson?.id === 'mortars' && policy.units.ordnance.length) flak(now);
      hunt(now);
      lastAt = now;
    },
  };
}
