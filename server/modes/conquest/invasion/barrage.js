// The Choir's batteries behind the Forge. From wave `fromWave` on they shell the front line during every assault, and
// later once between the assaults. Every shell shows its ring on the ground and whistles before it lands, roofs stop
// it, and each fire mission is a pattern that can be read and beaten:
//   creep   rows of shells walk down a lane toward the post: step out of the lane, not back
//   hunt    one ranging round, a closer one, then the whole battery on whoever stayed where they were: move
//   guns    a turret or wall is taken apart: repair it afterwards, do not stand beside it
//   box     a ring of shells closes around the soldiers, one gap stays open, then the middle goes up
// A battery fires for one side of the front. Destroying that side's fabricator silences it (outposts.js); with every
// side shut there is no artillery at all.
//
// fx: ['barrage', pattern, side, x, z, shells]   the battery fires; the first ring shows `leadMs` later
//     telegraph and boom in the style 'howitzer'
import { INVASION_RULES } from '../../../../shared/invasion/rules.js';
import { mulberry32 } from '../../../../shared/noise.js';
import { laneFrom } from './fieldworks.js';
import { exposed, rattle } from './strayfire.js';

export const BARRAGE = Object.freeze({
  fromWave: 2,
  /** Seconds between two missions in the first and in the last wave, for all sides open; the first one of a wave. */
  everyS: Object.freeze([40, 16]), firstS: Object.freeze([8, 16]), jitter: Object.freeze([0.75, 1.3]),
  /** Two batteries fire at once from this wave on; a boss on the field stretches the pause. */
  twoFrom: 9, bossFactor: 1.15,
  /** One mission between the assaults, with this chance. */
  build: Object.freeze({ fromWave: 5, chance: 0.6, afterS: Object.freeze([10, 22]) }),
  leadMs: 1900,
  /** Damage on VETERAN; `rattle` is the panic of a near one. */
  shell: Object.freeze({ radius: 4.6, damage: 68, structureDamage: 240, terrain: 1.6, ms: 2400, rattle: 0.2 }),
  /** pattern: [from wave, weight]. */
  patterns: Object.freeze({ creep: Object.freeze([2, 3]), hunt: Object.freeze([2, 3]), guns: Object.freeze([3, 2.2]), box: Object.freeze([4, 2.4]) }),
  creep: Object.freeze({ from: 58, to: 14, step: 7.5, gapMs: 820, across: Object.freeze([-7, 0, 7]) }),
  hunt: Object.freeze({ campMs: 9000, camp: 9, first: 13, second: 6.5, stepMs: 2300, shells: 6, spread: 5.5, lost: 13 }),
  guns: Object.freeze({ shells: 5, spread: 4, gapMs: 260, ms: 2900, structureDamage: 420 }),
  box: Object.freeze({ radius: 12.5, shells: 9, gap: 2, centre: 4, centreMs: 1500, spread: 4.5 }),
  /** Nothing lands this near a deploy point, and nobody this far behind the post is a target. */
  deployClear: 8, rear: 70,
});
const B = BARRAGE;
const SIDES = Object.freeze(['north', 'center', 'south']);

export function createBarrage(policy) {
  const engine = policy.engine;
  let rand = mulberry32(0xba77), shells = [], missions = 0, dueAt = null, key = '', camps = new Map(), lastPattern = null;
  const between = ([a, b]) => a + (b - a) * rand();
  const api = () => policy.units.api;
  const front = () => policy.lines.frontLine();

  /** Sides of the front whose battery can still fire. */
  function openSides() {
    const line = front();
    if (!line) return [];
    const shut = policy.outposts.closedSides(line.n), has = new Set((line.def.spawns ?? []).map(s => s.side));
    return SIDES.filter(side => has.has(side) && !shut.includes(side));
  }

  function targets() {
    const line = front();
    return line ? exposed(policy, engine.now).filter(p => p.x > line.def.post.x - B.rear) : [];
  }

  /** Queue one shell on (x, z), `delay` ms after the lead of its mission. */
  function shell(x, z, delay, extra = {}) {
    shells.push({ at: engine.now + B.leadMs + delay, x, z, ...extra });
  }

  function land({ x, z, ms = B.shell.ms, structureDamage = B.shell.structureDamage, check = null }) {
    if (check && !check()) return;
    const size = engine.world.dimensions;
    if (x < 2 || z < 2 || x > size.sx - 2 || z > size.sz - 2) return;
    if ((front()?.def.deploy ?? []).some(p => Math.hypot(p.x - x, p.z - z) < B.deployClear)) return;
    const y = api().topY(x, z), k = policy.difficultyRules.damage;
    api().strike(null, { x, y, z, radius: B.shell.radius, ms, damage: B.shell.damage * k, structureDamage: structureDamage * k,
      terrain: B.shell.terrain, style: 'howitzer' });
    shells.push({ rattle: true, at: engine.now + ms, x, y: y + 1, z });
  }

  const around = (x, z, spread) => { const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * spread; return [x + Math.cos(a) * r, z + Math.sin(a) * r]; };

  const plans = {
    creep(side) {
      const line = front(), lanes = line.def.lanes ?? [], lane = lanes.find(l => l.id === side) ?? lanes[0];
      if (!lane) return null;
      const path = laneFrom(lane.points, line.def.post);
      let row = 0, first = null;
      for (let s = B.creep.from; s >= B.creep.to; s -= B.creep.step) {
        const p = path.at(s);
        if (!p) continue;
        first ??= p;
        for (const w of B.creep.across) shell(p.x - p.dz * w + (rand() - 0.5) * 3, p.z + p.dx * w + (rand() - 0.5) * 3, row * B.creep.gapMs + rand() * 260);
        row++;
      }
      return first;
    },
    hunt() {
      const H = B.hunt, now = engine.now, all = targets();
      if (!all.length) return null;
      const still = p => now - (camps.get(p.id)?.since ?? now);
      let prey = all.reduce((a, b) => (still(b) > still(a) ? b : a));
      if (still(prey) < H.campMs) prey = all[Math.floor(rand() * all.length)];
      const x = prey.x, z = prey.z, a = rand() * Math.PI * 2;
      shell(x + Math.cos(a) * H.first, z + Math.sin(a) * H.first, 0);
      shell(x - Math.cos(a) * H.second, z - Math.sin(a) * H.second, H.stepMs);
      // The observer corrects once: whoever left the spot by now is lost to them, and the old place gets it.
      let aim = null;
      const spot = () => {
        const p = engine.entities.get(prey.id);
        return aim ??= p?.state === 'alive' && Math.hypot(p.x - x, p.z - z) < H.lost ? [p.x, p.z] : [x, z];
      };
      for (let i = 0; i < H.shells; i++) shells.push({ at: now + B.leadMs + 2 * H.stepMs + i * 170, aim: spot, spread: i ? H.spread : 0.5 });
      return { x, z };
    },
    guns() {
      const G = B.guns, line = front(), post = line.def.post;
      const list = policy.structures.list().filter(s => !s.building && !s.standard && s.def.block !== null && Math.abs(s.x - post.x) < 90);
      if (!list.length) return null;
      // Once the Choir has learned about the mortar pits, its batteries look for those (lessons.js).
      const pits = policy.lessons?.current?.id === 'mortars' ? list.filter(s => s.kind === 'mortar') : [];
      const guns = pits.length ? pits : list.filter(s => /turret|tesla|flame|mortar|railgun|wreckarm|trebuchet/.test(s.kind)), from = guns.length && rand() < 0.75 ? guns : list;
      const s = from[Math.floor(rand() * from.length)];
      for (let i = 0; i < G.shells; i++) {
        const [x, z] = i ? around(s.x + 0.5, s.z + 0.5, G.spread) : [s.x + 0.5, s.z + 0.5];
        shell(x, z, i * G.gapMs, { ms: G.ms, structureDamage: G.structureDamage });
      }
      return s;
    },
    box() {
      const X = B.box, all = targets();
      if (!all.length) return null;
      const p = all[Math.floor(rand() * all.length)], near = all.filter(q => Math.hypot(q.x - p.x, q.z - p.z) < 14);
      const x = near.reduce((n, q) => n + q.x, 0) / near.length, z = near.reduce((n, q) => n + q.z, 0) / near.length;
      const start = Math.floor(rand() * X.shells);
      for (let i = X.gap; i < X.shells; i++) {
        const a = (start + i) / X.shells * Math.PI * 2;
        shell(x + Math.cos(a) * X.radius, z + Math.sin(a) * X.radius, (i - X.gap) * 90);
      }
      for (let i = 0; i < X.centre; i++) { const [cx, cz] = around(x, z, i ? X.spread : 1); shell(cx, cz, X.centreMs + i * 160); }
      return { x, z };
    },
  };

  function fire(pattern = null, side = null) {
    const sides = openSides();
    if (!sides.length || !front()) return null;
    side ??= sides[Math.floor(rand() * sides.length)];
    const wave = Math.max(1, policy.waves.wave), had = shells.length;
    const open = Object.entries(B.patterns).filter(([, [from]]) => wave >= from).map(([id, [, weight]]) => [id, id === lastPattern ? weight * 0.35 : weight]);
    let at = null;
    for (let tries = 0; tries < 4 && !at; tries++) {
      let id = pattern;
      if (!id) {
        let pick = rand() * open.reduce((n, row) => n + row[1], 0);
        id = open[open.length - 1]?.[0];
        for (const [name, weight] of open) if ((pick -= weight) <= 0) { id = name; break; }
      }
      at = id ? plans[id](side) : null;
      if (at) { lastPattern = id; policy.fx.push(['barrage', id, side, Math.round(at.x), Math.round(at.z), shells.length - had]); }
    }
    return at ? lastPattern : null;
  }

  function pause() {
    const k = Math.min(1, Math.max(0, (policy.waves.wave - B.fromWave) / (INVASION_RULES.waves - B.fromWave)));
    const all = (front()?.def.spawns ?? []).length || 1, share = openSides().length / all;
    return (B.everyS[0] + (B.everyS[1] - B.everyS[0]) * k) * between(B.jitter) * 1000 / (0.4 + 0.6 * share) * (policy.units.bossSnapshot() ? B.bossFactor : 1) * (policy.tide?.barrage ?? 1);
  }

  /** Who has not left the same few metres, and since when. */
  function watch(now) {
    for (const p of targets()) {
      const c = camps.get(p.id);
      if (!c || now - c.seen > 3000 || Math.hypot(p.x - c.x, p.z - c.z) > B.hunt.camp) camps.set(p.id, { x: p.x, z: p.z, since: now, seen: now });
      else c.seen = now;
    }
  }

  return {
    reset() { rand = mulberry32(0xba77); shells = []; missions = 0; dueAt = null; key = ''; camps = new Map(); lastPattern = null; },
    tick() {
      const now = engine.now, { wave, phase } = policy.waves;
      if (policy.finale.locked || !front()) { shells.length = 0; return; }
      if (shells.length) {
        const due = shells.filter(s => now >= s.at);
        if (due.length) shells = shells.filter(s => now < s.at);
        for (const s of due) {
          if (s.rattle) { rattle(policy, s.x, s.y, s.z, B.shell.radius * 3, B.shell.rattle); continue; }
          if (s.aim) [s.x, s.z] = around(...s.aim(), s.spread);
          land(s);
        }
      }
      watch(now);
      const turn = `${phase}:${wave}:${front().n}`;
      if (turn !== key) {
        const same = key.startsWith(`${phase}:${wave}:`);
        key = turn;
        if (phase === 'assault' && wave >= B.fromWave) { if (!same || dueAt === null) dueAt = now + between(B.firstS) * 1000; }
        else if (phase === 'build' && wave >= B.build.fromWave && !same) dueAt = rand() < B.build.chance ? now + between(B.build.afterS) * 1000 : null;
        else if (!same) dueAt = null;
      }
      if (dueAt === null || now < dueAt) return;
      const fired = fire();
      if (fired) missions++;
      dueAt = phase === 'assault' ? now + (fired ? pause() : 6000) : null;
      if (fired && phase === 'assault' && wave >= B.twoFrom && openSides().length > 1 && rand() < 0.5) dueAt = now + 3500;
    },
    fire, openSides,
    get missions() { return missions; },
    get pending() { return shells.filter(s => !s.rattle).length; },
  };
}
