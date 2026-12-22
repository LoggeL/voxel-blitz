// Extra 'bestiary': hooks are documented in ../index.js.
// The three units live where units live (shared/invasion/units, units/behaviors: tithe, rosary, mimic). This module has
// what is not part of one body: the coins, the list of chains, the mimics that are planted between two waves, and the
// state for the clients (shared/invasion/extras/bestiary.js).
//   ['x_bestiary_planted', count, first]   some piece out there is not ours
import { INVASION_RULES } from '../../../../../../shared/invasion/rules.js';
import { FACING_YAW, fits, watched } from '../../units/behaviors/mimic.js';
import { createCoins } from './coins.js';

export const PLANT_RULES = Object.freeze({
  /** Before these waves, `count` pieces for a small team and one more from `team` players on. */
  fromWave: 5, count: 1, team: 3,
  /** Not in every pause: nobody should shoot at every crate as a matter of routine. */
  chance: 0.7,
  afterMs: 5000, everyMs: 600, tries: 6,
  reach: Object.freeze([2.2, 6.5]),
});
const P = PLANT_RULES;
const round2 = n => Math.round(n * 100) / 100;

export function create(policy) {
  const coins = createCoins(policy), chains = new Set();
  let plant = null, warned = false;

  function announce(count) {
    policy.fx.push(['x_bestiary_planted', count, warned ? 0 : 1]);
    warned = true;
  }

  /** One posing MIMIC next to a random piece of the front line, where nobody looks. */
  function plantOne() {
    const { units, structures, lines } = policy, api = units.api, line = lines.frontLine();
    const pieces = structures.list().filter(s => s.line === line?.def.n && s.stage < 3 && s.kind !== 'gate');
    const mate = pieces.length ? pieces[Math.floor(units.rand() * pieces.length)] : null, at = mate ?? line?.def.post;
    if (!at) return null;
    const a = units.rand() * Math.PI * 2, r = mate ? P.reach[0] + units.rand() * (P.reach[1] - P.reach[0]) : 7 + units.rand() * 8;
    const x = Math.floor(at.x + Math.cos(a) * r) + 0.5, z = Math.floor(at.z + Math.sin(a) * r) + 0.5;
    let y = null;
    for (let by = Math.floor(at.y) + 2; by >= Math.floor(at.y) - 3 && by > 0 && y === null; by--) if (api.solid(x, by - 1, z) && !api.solid(x, by, z)) y = by;
    if (y === null) return null;
    // Ours stand square to the grid. This one does not quite.
    const yaw = (mate ? FACING_YAW[mate.facing] ?? 0 : Math.PI / 2) + (units.rand() < 0.5 ? -1 : 1) * (0.16 + units.rand() * 0.14);
    if (!fits(policy, api, x, y, z, yaw) || watched(policy, api, { x, y, z })) return null;
    const bags = mate?.kind === 'sandbags' || (mate?.kind !== 'ammo' && units.rand() < 0.45);
    return units.spawn('mimic', x, y, z, { yaw, elite: false, data: { posed: true, bags } });
  }

  return {
    api: { drop: coins.drop, spill: coins.spill, knock: coins.knock, burst: coins.burst, chains },
    coins,

    reset() {
      coins.reset();
      chains.clear();
      plant = null;
      warned = false;
    },

    onWave(n, phase) {
      plant = null;
      if (phase !== 'build' || n < P.fromWave || n > INVASION_RULES.waves || policy.finale?.locked) return;
      if (policy.units.rand() > P.chance) return;
      plant = { left: P.count + (policy.humanCount() >= P.team ? 1 : 0), placed: 0, at: policy.now + P.afterMs };
    },

    onUnitSpawn(u, opts) {
      // The first one of a match walks in with a wave: the radio warns when it is there, not only when it bites.
      if (u.type === 'mimic' && !warned && !opts.data?.posed) announce(1);
    },

    tick() {
      coins.tick();
      if (chains.size) for (const chain of chains) if (chain.over || !chain.beads.some(b => b.alive)) chains.delete(chain);
      if (!plant || policy.now < plant.at) return;
      plant.at = policy.now + P.everyMs;
      if (policy.waves.phase !== 'build') { plant = null; return; }
      for (let i = 0; i < P.tries && plant.left > 0; i++) if (plantOne()) { plant.left--; plant.placed++; break; }
      if (plant.left > 0) return;
      announce(plant.placed);
      plant = null;
    },

    /** inv:debug:x:bestiary_plant | _coins | _tithe (loaded, on its way past the player) | _crate | _bags (a posed MIMIC); 6 to 14 m in front of the player */
    debug([what], player) {
      if (what === 'plant') { plant = { left: 1, placed: 0, at: policy.now }; return { ok: true }; }
      const far = what === 'crate' || what === 'bags' ? 6 : 14, x = player.x - Math.sin(player.yaw) * far, z = player.z - Math.cos(player.yaw) * far;
      if (far === 6) return { ok: !!policy.units.spawn('mimic', x, player.y, z, { force: true, yaw: player.yaw + Math.PI + 0.25, elite: false, data: { posed: true, bags: what === 'bags' } }) };
      if (what === 'coins') { for (let i = 0; i < 8; i++) coins.drop(x, player.y, z, 10); return { ok: true }; }
      if (what === 'tithe') return { ok: !!policy.units.spawn('tithe', x, player.y, z, { force: true, data: { loot: 160, home: { x: x - Math.sin(player.yaw + 1.2) * 60, z: z - Math.cos(player.yaw + 1.2) * 60 } } }) };
      return { ok: false, reason: 'arg' };
    },

    snapshot() {
      const out = {};
      if (coins.size) out.c = coins.list().map(c => [c.id, round2(c.x), round2(c.y), round2(c.z), c.value]);
      if (chains.size) out.r = [...chains].filter(c => !c.over && c.beads.length > 1).map(c => c.beads.map(b => b.n));
      if (policy.units.countOf('tithe')) {
        const t = policy.units.list().filter(u => u.type === 'tithe' && u.data.loot > 0).map(u => [u.n, Math.round(u.data.loot)]);
        if (t.length) out.t = t;
      }
      if (!out.r?.length) delete out.r;
      return Object.keys(out).length ? out : null;
    },
  };
}
