// Invasion multiplayer scaling: miniboss and boss health by humans present at spawn,
// start supply per human seat (paid once per match, reset on a rematch).
//   node tools/invasion/scaling-test.mjs
import assert from 'node:assert/strict';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { INVASION_DIFFICULTIES, INVASION_RULES as R } from '../../shared/invasion/rules.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';

let checks = 0;
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const spot = (x, z) => ({ x: x + 0.5, y: 2, z: z + 0.5 });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: 420, sy: 40, sz: 120 },
  spawns: { conquest: { alpha: [spot(30, 60)], bravo: [spot(400, 60)] } },
  invasion: { forge: null, lines: [{
    n: 1, name: 'LINE 1', flag: 'E', post: { ...spot(290, 60), radius: 12 }, buildZone: { x0: 290, z0: 20, x1: 360, z1: 100 },
    spawns: [{ side: 'center', x: 390, z: 52, w: 16, d: 14 }], deploy: [spot(265, 60)], airEntry: [{ x: 400, y: 26, z: 60 }], vehiclePads: [],
  }] },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: 418, minZ: 2, maxZ: 118 }, vehicleSpawns: [],
    flags: [{ id: 'E', name: 'Flag E', ...spot(290, 60), radius: 12, home: 'alpha', spawns: [spot(265, 60)] }] },
};
const world = {
  dimensions: mapMeta.dimensions,
  getBlock: (x, y, z) => (y < 2 ? 1 : 0),
  setBlock: () => true,
  findSpawns: () => [spot(20, 20)],
};
const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
const policy = game.mode.policy, { units, economy } = policy;
const tick = () => game.step(TICK_MS);
const join = (...ids) => { for (const id of ids) game.addClient(id, id); tick(); };
const leave = (...ids) => { for (const id of ids) game.removeClient(id); tick(); };
const start = R.startSupply, seat = R.startSupplyPerHuman;

// --- start supply -----------------------------------------------------------------------
join('a');
eq([policy.waves.phase, policy.waves.wave], ['build', 0], 'the first build phase runs');
eq(economy.supply, start, 'solo gets the plain start supply');
join('b', 'c');
eq(policy.humanCount(), 3, 'three humans');
eq(economy.supply, start + 2 * seat, 'each human beyond the first adds their share');
tick();
eq(economy.supply, start + 2 * seat, 'once, not per tick');
leave('b', 'c');
eq(economy.supply, start + 2 * seat, 'leaving takes nothing back');
join('b');
join('d');
eq(economy.supply, start + 2 * seat, 'leave and rejoin farm nothing');
join('e');
eq(economy.supply, start + 3 * seat, 'a fourth seat is a new one');
eq(economy.earned, 0, 'start supply is not income');
policy.waves.skip(game.now);
join('f');
eq([policy.waves.phase, economy.supply], ['assault', start + 3 * seat], 'joining after the first build phase adds nothing');
leave('b', 'd', 'e', 'f');
policy._resetInvasion();
eq([economy.supply, economy.seats], [start, 1], 'a rematch resets supply and seats');
join('b');
eq(economy.supply, start + seat, 'and pays the seats of the new match');

// --- miniboss and boss health -----------------------------------------------------------
const clear = () => { for (const u of units.list()) units.kill(u, { silent: true }); };
for (const humans of [1, 2, 4]) {
  leave('a', 'b', 'c', 'd');
  join(...['a', 'b', 'c', 'd'].slice(0, humans));
  eq(policy.humanCount(), humans, `${humans} humans`);
  for (const difficulty of ['veteran', 'nightmare']) {
    policy.setDifficulty(difficulty);
    for (const id of [R.director.miniboss, R.director.boss]) {
      for (const elite of [false, { scale: 1.3, hp: 1.8, damage: 1 }]) {
        clear();
        const def = UNIT_DEFS.find(d => d.id === id);
        const factor = INVASION_DIFFICULTIES[difficulty].hp * (elite ? elite.hp : 1) * (1 + 0.5 * (humans - 1));
        const u = units.spawn(id, 360.5, 2, 60.5, { force: true, elite });
        const what = `${id}, ${humans} humans, ${difficulty}${elite ? ', elite' : ''}`;
        eq(u.maxHp, Math.round(def.hp * factor), `${what}: max hp`);
        eq(u.hp, u.maxHp, `${what}: spawns full`);
        for (const zone of u.hpZones) {
          assert.ok(Math.abs(u.partHp[zone.id] - zone.hp * factor) < 1e-6, `${what}: ${zone.id} hp`);
          eq(Math.round(units.api.partHealth(u, zone.id) * 1e6) / 1e6, 1, `${what}: ${zone.id} starts whole`);
        }
        assert.ok(u.hpZones.length > 0, `${what}: has breakable parts`);
        eq(units.bossSnapshot().maxHp, u.maxHp, `${what}: the boss bar shows the scaled max`);
      }
    }
  }
}
policy.setDifficulty('veteran');
clear();
const acolyte = units.spawn('acolyte', 360.5, 2, 60.5, { force: true, elite: false });
eq(acolyte.maxHp, UNIT_DEFS.find(d => d.id === 'acolyte').hp, 'ordinary units do not scale with humans');
clear();
const boss = units.spawn(R.director.boss, 360.5, 2, 60.5, { force: true });
const atSpawn = boss.maxHp;
leave('b', 'c', 'd');
eq(boss.maxHp, atSpawn, 'the count is taken at spawn time');

console.log(`invasion scaling: ${checks} checks passed`);
