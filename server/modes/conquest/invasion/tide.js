// The tide: the longer one line holds, the harder the Choir leans on it. Nobody is thrown off a line, but every wave it
// has held brings more of the next one, a quicker battery and one HEAVY ASSAULT: a push that comes down a single lane
// behind a rolling barrage, with the breakers in front. Its side is named in the build phase before, so a team can dig
// in there. Stopping it pays. When the line does fall the tide is out: the next line starts calm, behind ready-made guns
// (fieldworks.js), and the count begins again.
//
//   level      0..TIDE.max, from the waves the front has held (TIDE.from)
//   shape(plan)      Director._plan: more units, and the heavy assault as `push.heavy` = its side
//   waveOver(held)   Director.step, before the next plan is made
//   called(push, at) Director._startPush
//
// fx: ['banner', ...] rows only (setpieces/index.js); ['supply', paid, 'heavy'] when it is broken.
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { INVASION_RULES, waveBudget } from '../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../shared/noise.js';

export const TIDE = Object.freeze({
  /** Level 1, 2, 3, 4 once the front has held this many waves. */
  from: Object.freeze([2, 3, 5, 7]),
  /** Per level: the share of units on top of the plan, how much shorter the pause of the batteries, the pace of the pushes. */
  more: 0.1, barrage: 0.12, pace: 0.15,
  heavy: Object.freeze({
    /** Points of the assault as a share of the wave's budget: base and per level; how much of it the breakers may cost. */
    share: Object.freeze([0.08, 0.04]), breakers: 0.6,
    /** What breaks lines, strongest first, and what runs beside it. Only what the wave has unlocked. */
    front: Object.freeze(['plowshare', 'templar', 'sexton', 'bellringer']), mob: Object.freeze(['zealot', 'scythe', 'hound', 'warden']),
    /** The barrage walks down the lane this long after the push begins to enter, just ahead of it. */
    creepMs: Object.freeze([24000, 31000]),
    /** Supply for stopping it. */
    pay: Object.freeze({ base: 150, perWave: 45 }),
  }),
  /** The word in the build phase comes after the one for the cleared wave. */
  sayMs: 4200,
});
const T = TIDE, H = T.heavy, D = INVASION_RULES.director;
const defOf = id => UNIT_DEFS.find(def => def.id === id) ?? null;
const WORDS = Object.freeze({ north: 'NORTH', center: 'EAST', south: 'SOUTH' });

export function createTide(policy) {
  let line = 0, held = 0, heavy = null, notes = [], creeps = [];

  /** The front moved: whatever moved it, the count starts over. */
  function sync() {
    if (policy.lines.front === line) return;
    line = policy.lines.front;
    held = 0;
  }
  const level = () => { sync(); return T.from.filter(n => held >= n).length; };

  function banner(key, title, detail, tone, ms, at = null, priority = 4) {
    policy.fx.push(['banner', key, title, detail, tone, ms, at?.x ?? null, at?.z ?? null, 0, priority]);
  }

  /** The middle of the entry of `side`, for the arrow. */
  function entry(side) {
    const rect = policy.lines.frontLine()?.def.spawns?.find(r => r.side === side);
    return rect ? { x: rect.x + (rect.w ?? 20) / 2, z: rect.z + (rect.d ?? 20) / 2 } : null;
  }

  /** The units of the heavy assault, in the order they come: breakers in front, the mob around them. */
  function column(wave, points, rand) {
    const known = ids => ids.map(defOf).filter(def => def && def.unlockWave <= wave);
    const breakers = known(H.front), mob = known(H.mob), out = [], count = new Map();
    let forBreakers = points * H.breakers, left = points;
    for (let i = 0; breakers.length && i < 12; i++) {
      const def = breakers[i % breakers.length], n = count.get(def.id) ?? 0;
      // One plowshare is a plow, two are a traffic jam: no more than half of what may live at once.
      if (def.cost > forBreakers || n >= Math.ceil(def.maxAlive / 2)) continue;
      count.set(def.id, n + 1);
      out.push(def.id);
      forBreakers -= def.cost;
      left -= def.cost;
    }
    while (mob.length && out.length < 40) {
      const can = mob.filter(def => def.cost <= left);
      if (!can.length) break;
      const def = can[Math.floor(rand() * can.length)];
      out.splice(1 + Math.floor(rand() * out.length), 0, def.id);
      left -= def.cost;
    }
    return out;
  }

  /** The push the assault rides on: the last one without a boss in it that is not the first. */
  function carrier(plan) {
    for (let i = plan.pushes.length - 1; i > 0; i--) {
      if (!plan.pushes[i].units.some(id => id === D.miniboss || defOf(id)?.boss)) return i;
    }
    return -1;
  }

  function shape(plan) {
    const k = level();
    plan.tide = k;
    if (!k) return;
    const rand = mulberry32(((policy.waves.seed ?? 1) ^ Math.imul(plan.wave * 8 + line, 0x9e3779b1)) >>> 0);
    let room = D.maxUnits - plan.pushes.reduce((n, push) => n + push.units.length, 0);
    for (const push of plan.pushes) {
      const pool = push.units.filter(id => { const def = defOf(id); return def && !def.boss && id !== D.miniboss && !def.static; });
      for (let n = Math.min(room, Math.round(pool.length * T.more * k)); n > 0; n--, room--) {
        push.units.splice(Math.min(push.units.length, 3 + Math.floor(rand() * push.units.length)), 0, pool[Math.floor(rand() * pool.length)]);
      }
    }
    const index = carrier(plan);
    if (index < 0) return;
    const push = plan.pushes[index], shut = policy.outposts?.closedSides(line) ?? [];
    // A shut side feeds nobody, and with all of them shut there is no assault.
    const open = side => !shut.includes(side), has = (policy.lines.frontLine()?.def.spawns ?? []).map(r => r.side);
    const sides = push.sides.filter(open).length ? push.sides.filter(open) : has.filter(open);
    if (!sides.length) return;
    const side = sides[Math.floor(rand() * sides.length)];
    const budget = waveBudget(plan.wave, policy.humanCount(), policy.allyCount?.() ?? 0, INVASION_RULES, policy.difficultyRules?.budget ?? 1);
    push.units = [...column(plan.wave, budget * (H.share[0] + H.share[1] * k), rand).slice(0, Math.max(0, room)), ...push.units];
    push.sides = [side];
    push.heavy = side;
  }

  /** The assault is stopped. */
  function broken() {
    heavy = null; creeps = [];
    const paid = policy.economy.income(H.pay.base + H.pay.perWave * policy.waves.wave);
    policy.fx.push(['supply', paid, 'heavy']);
    banner(`broken:${policy.waves.wave}`, 'ASSAULT BROKEN', `LINE ${line} STANDS · +${paid} SUPPLY`, 'own', 4000, null, 5);
  }

  return {
    get level() { return level(); },
    get held() { sync(); return held; },
    /** The assault that is on: { line, side, state: 'coming' | 'on' }, or null. */
    get heavy() { return heavy; },
    /** Kill supply per unit falls as their number grows: the tide is no gold mine. */
    get pay() { return 1 / (1 + T.more * level()); },
    get barrage() { return 1 - T.barrage * level(); },
    get pace() { return T.pace * level(); },
    reset() { line = held = 0; heavy = null; notes = []; creeps = []; },
    shape,
    waveOver(kept) {
      sync();
      // As the last push of its wave it ends with the wave, before the next tick could see it.
      if (kept && heavy?.state === 'on') broken();
      heavy = null; creeps = [];
      held = kept ? held + 1 : 0;
    },
    /** A build phase begins: who comes harder this time, and down which lane. */
    onBuild(plan) {
      const push = plan?.pushes.find(p => p.heavy);
      notes = [];
      if (!push) return;
      const first = level() === 1 && held === T.from[0];
      notes.push({ at: policy.now + T.sayMs, say: () => banner(`tide:${plan.wave}`, `HEAVY ASSAULT FROM THE ${WORDS[push.heavy]}`,
        first ? `LINE ${line} HOLDS TOO WELL FOR THEM · DIG IN THERE` : `WAVE ${plan.wave} · DIG IN THERE`, 'warn', 5200, entry(push.heavy)) });
    },
    called(push, at) {
      if (!push.heavy) return;
      heavy = { line, side: push.heavy, state: 'coming', at };
      creeps = H.creepMs.map(ms => at + ms);
      notes.push({ at: policy.now, say: () => banner(`heavy:${policy.waves.wave}`, 'HEAVY ASSAULT', `FROM THE ${WORDS[push.heavy]} · STOP IT AND LINE ${line} STANDS`, 'danger', 4200, entry(push.heavy), 5) });
    },
    /** The front fell: the assault, if one was on, has done what it came for. */
    onLineLost() { heavy = null; creeps = []; notes = []; sync(); },
    tick() {
      const now = policy.now, waves = policy.waves;
      if (notes.length) { const due = notes.filter(n => now >= n.at); if (due.length) { notes = notes.filter(n => now < n.at); for (const n of due) n.say(); } }
      if (!heavy) return;
      if (waves.phase !== 'assault' || heavy.line !== policy.lines.front) { heavy = null; creeps = []; return; }
      while (creeps.length && now >= creeps[0]) { creeps.shift(); policy.barrage.fire('creep', heavy.side); }
      const running = waves.plan?.pushes[waves.pushIndex]?.heavy;
      let alive = 0;
      for (const u of policy.units.units.values()) if (u.data.heavy && u.alive) alive++;
      if (alive) heavy.state = 'on';
      if (heavy.state !== 'on' || alive || (running && (waves.pushLeft > 0 || waves.pods.length))) return;
      broken();
    },
  };
}
