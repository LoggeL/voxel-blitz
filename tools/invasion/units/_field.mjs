// A flat Invasion match for unit tests: three posts in a row (x 290, 180, 70; z 60) on level ground.
import { GameEngine } from '../../../server/game.js';
import { TICK_MS } from '../../../server/protocol/admission.js';

export const SX = 420, SY = 40, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));

function createWorld() {
  const cells = new Uint8Array(SX * SY * SZ), index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ },
    getBlock: (x, y, z) => (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[index(x, y, z)]),
    setBlock(x, y, z, id) {
      if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false;
      cells[index(x, y, z)] = id;
      return true;
    },
    findSpawns: () => [spot(20, 20)],
  };
}

/** `{ game, policy, units, api, world, fx, run, runUntil, soldier, clear }`; the wave director stands still. */
export function createField() {
  const row = (n, flag, x) => ({ n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
    buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 }, spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
    deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [] });
  const flag = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
  const mapMeta = {
    id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
    spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
    invasion: { lines: [row(1, 'E', 290), row(2, 'D', 180), row(3, 'C', 70)], forge: null },
    conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
      flags: [flag('C', 70), flag('D', 180), flag('E', 290)] },
  };
  const world = createWorld();
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world, broadcast: () => {} });
  const policy = game.mode.policy, units = policy.units, api = units.api, fx = [], holds = [];
  const push = api.fx;
  api.fx = (kind, ...args) => { fx.push([kind, ...args]); push(kind, ...args); };
  policy.waves.step = () => null;
  const step = () => { for (const h of holds) h(); game.step(TICK_MS); };
  const field = {
    game, policy, units, api, world, fx,
    run(ms) { for (let t = 0; t < ms - 1e-6; t += TICK_MS) step(); },
    runUntil(test, ms) { let t = 0; while (t < ms && !test()) { step(); t += TICK_MS; } return t; },
    /** A soldier who stays at (x, z), cannot die and counts what he takes. */
    soldier(id, x, z, y = GROUND) {
      if (!game.entities.get(id)) game.addClient(id, id);
      const p = game.entities.get(id);
      p.at = { x, y, z };
      p.taken = 0;
      p.takeDamage = amount => { p.taken += amount; return false; };
      const hold = () => Object.assign(p, p.at, { vx: 0, vy: 0, vz: 0, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
      if (!p.held) { p.held = true; holds.push(hold); }
      hold();
      return p;
    },
    clear() {
      for (const u of units.list()) units.kill(u, { silent: true });
      for (const s of policy.structures.list()) policy.structures.remove(s.id);
      fx.length = 0;
    },
    spawn: (type, x, z, opts = {}) => units.spawn(type, x, GROUND, z, { force: true, yaw: Math.PI / 2, ...opts }),
  };
  // The assault never ends while something is queued: nobody counts as a straggler.
  field.assault = (queued = true) => { policy.waves.phase = 'assault'; policy.waves.queue = queued ? ['mite'] : []; };
  field.run(100);
  return field;
}
