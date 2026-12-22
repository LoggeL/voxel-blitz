// One flight of the EVENSONG: the course, the engines, the gas and what a hit does to them. Searchlights, bells,
// singers and the crash are modules of their own; all of them work on the `ship` made here.
import { AIRSHIP, CELLS, CELL_EDGES, PARTS, PHASE, cellAt } from '../../../../../../shared/invasion/extras/airship.js';
import { CHOIR_TEAM } from '../../../../../../shared/invasion/rules.js';
import { UNIT_STATE } from '../../../../../../shared/invasion/wire.js';
import { createBells } from './bells.js';
import { createCrash } from './crash.js';
import { createLamps } from './lamps.js';
import { createSingers } from './singers.js';

const A = AIRSHIP, C = A.course, G = A.gas;
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const round2 = n => Math.round(n * 100) / 100;
export const yaw256 = yaw => Math.round(yaw / (Math.PI * 2) * 256) & 255;
const CELL_ID = i => `cell${i + 1}`;
/** The gas cell next to each thing that can blow up. */
const BESIDE = new Map([...PARTS.engines.map(e => [e.id, cellAt(e.z)]), ['rack', cellAt(PARTS.rack.z)]]);

/** The way over the front: in from the Forge, along the trench, home. `side` -1 starts at the north end. */
export function route(post, side, size) {
  const z = v => clamp(v, 34, size.sz - 34), x = v => Math.min(v, size.sx - 12);
  return [
    { x: post.x + 82, z: z(post.z + side * 104) },
    { x: post.x + C.ahead, z: z(post.z + side * C.half), run: 'begin' },
    { x: post.x + C.ahead, z: z(post.z - side * C.half), run: 'end' },
    { x: x(post.x + 230), z: z(post.z - side * 118), home: true },
  ];
}

export function createShip(policy, { side, rand }) {
  const { units, engine } = policy, api = units.api, post = { ...policy.lines.objective() };
  const size = engine.dimensions ?? engine.world.dimensions, legs = route(post, side, size);
  const start = { x: Math.min(post.x + 188, size.sx - 14), z: clamp(post.z + side * 96, 34, size.sz - 34) };
  const level = post.y + C.height, team = 1 + A.hpPerHuman * Math.max(0, (policy.humanCount?.() ?? 1) - 1);

  const u = units.spawn(A.unit, start.x, level + C.clouds, start.z, { force: true, elite: false, yaw: Math.atan2(start.x - legs[0].x, start.z - legs[0].z) });
  if (!u) return null;
  u.hpScale *= team;
  u.maxHp = u.hp = Math.round(u.maxHp * team);
  for (const zone of u.hpZones) u.partHp[zone.id] = zone.hp * u.hpScale;

  const ship = {
    policy, engine, units, api, u, post, side, rand, level,
    phase: PHASE.APPROACH, speed: C.speed, turn: 0, leg: 0, bornAt: engine.now, since: engine.now, emp: 0,
    cells: Array.from({ length: CELLS }, () => ({ heat: 0, leak: false, litAt: 0, spread: false, gone: false })),
    /** The cell that burned first: the end of the ship that goes down first. */
    first: -1,
    credit: null,
    get now() { return engine.now; },
    alive(id) { return !api.partLost(u, id); },
    fx(kind, ...args) { policy.fx.push([`x_airship_${kind}`, ...args.map(v => (typeof v === 'number' ? round2(v) : v))]); },
    at: point => api.localToWorld(u, point),
    /** The soldier the kill belongs to. */
    get by() { return ship.credit?.attacker ?? u.data._credit?.attacker ?? null; },
    get flying() { return u.alive && ship.phase !== PHASE.SINK; },
    /** How much of the run lies behind it, 0..1. */
    get along() {
      const a = legs[1], b = legs[2];
      return clamp((u.z - a.z) / (b.z - a.z || 1), 0, 1);
    },
  };
  u.data.ship = ship;
  const lamps = createLamps(ship), bells = createBells(ship), singers = createSingers(ship), crash = createCrash(ship);
  Object.assign(ship, { lamps, bells, singers, crash });

  // --- the course ---------------------------------------------------------------------------------------

  const running = ids => ids.reduce((n, id) => n + (ship.alive(id) ? 1 : 0), 0);
  function engines() {
    const port = running(['enginePF', 'enginePA']), starboard = running(['engineSF', 'engineSA']);
    return ship.now < ship.emp ? { port: 0, starboard: 0, all: 0 } : { port, starboard, all: port + starboard };
  }

  function nextLeg() {
    const leg = legs[ship.leg];
    if (leg.run === 'begin') { ship.phase = PHASE.RUN; ship.since = ship.now; }
    if (leg.run === 'end') leave();
    if (ship.leg < legs.length - 1) ship.leg++;
  }

  /** It is done, or the field is: home, with a verse to go. */
  function leave() {
    if (ship.phase === PHASE.LEAVE || ship.phase === PHASE.SINK) return;
    ship.phase = PHASE.LEAVE;
    ship.since = ship.now;
    ship.leg = legs.length - 1;
    ship.fx('out');
  }

  function steer(dt) {
    const e = engines(), leg = legs[ship.leg];
    const dx = leg.x - u.x, dz = leg.z - u.z, d = Math.hypot(dx, dz);
    const fx = -Math.sin(u.yaw), fz = -Math.cos(u.yaw);
    // Port engines push the bow to starboard: with one side silent it can only go round in circles.
    const circling = e.all > 0 && !(e.port && e.starboard);
    if (d < 14 || (!circling && d < 42 && dx * fx + dz * fz < 0)) nextLeg();
    const rudder = ship.alive('gondola') ? C.rudder : C.jammed;
    let turn = clamp(wrap(Math.atan2(-dx, -dz) - u.yaw) * 0.7, -rudder, rudder) * Math.min(1, ship.speed / 2.4);
    if (circling) turn = e.port ? -C.circle : C.circle;
    else turn += (e.starboard - e.port) * C.pull;
    ship.turn += (turn - ship.turn) * Math.min(1, dt * 0.7);
    const cruise = (ship.phase === PHASE.RUN ? C.runSpeed : C.speed) * C.thrust[e.all];
    ship.speed += (cruise - ship.speed) * Math.min(1, dt * 0.35);
    u.yaw = wrap(u.yaw + ship.turn * dt);
    u.vx = -Math.sin(u.yaw) * ship.speed;
    u.vz = -Math.cos(u.yaw) * ship.speed;
  }

  function fly(dt) {
    steer(dt);
    const age = (ship.now - ship.bornAt) / 1000, k = clamp(age / C.descendS, 0, 1), ease = k * k * (3 - 2 * k);
    let y = level + C.clouds * (1 - ease) + Math.sin(age * 0.37) * 0.7;
    if (ship.phase === PHASE.LEAVE) {
      // Whoever cannot steer home lets go of the ballast and leaves upward.
      const t = (ship.now - ship.since) / 1000, stuck = engines().all < 2;
      y = Math.max(u.y, level) + (stuck || t > 14 ? C.climb : 0.5) * dt;
    }
    u.vy = (y - u.y) / dt;
    u.x += u.vx * dt; u.z += u.vz * dt; u.y = y;
    if (ship.phase !== PHASE.LEAVE && ship.now - ship.bornAt > C.stayMs) leave();
    if (ship.phase === PHASE.LEAVE && (u.y > level + C.clouds + 16 || ship.now - ship.since > C.leaveMs
      || (u.x > size.sx - 20 && u.y > level + 24))) units.kill(u, { silent: true });
  }

  /** Runs in the unit's own step, so that hits are rewound against where it really was. */
  const motion = { kind: 'airship', invulnerable: false, step(unit, dt) {
    if (ship.phase === PHASE.SINK) crash.fall(dt); else fly(dt);
    return false;
  } };
  u.motion = motion;
  ship.motion = motion;
  api.setState(u, UNIT_STATE.MOVE);

  // --- the gas ------------------------------------------------------------------------------------------

  const health = i => u.partHp[CELL_ID(i)] / (1000 * u.hpScale);

  function checkLeak(i) {
    const cell = ship.cells[i];
    if (cell.leak || cell.gone || health(i) > G.leak) return;
    cell.leak = true;
    ship.fx('leak', i);
  }

  function ignite(i) {
    const cell = ship.cells[i];
    if (!cell || cell.litAt || cell.gone || !ship.flying) return false;
    if (ship.first < 0) ship.first = i;
    cell.litAt = ship.now;
    ship.credit = u.data._credit ?? ship.credit;
    ship.fx('fire', i);
    return true;
  }

  function heat(i, amount) {
    const cell = ship.cells[i];
    if (!cell || cell.gone) return;
    cell.heat += amount;
    if (cell.heat >= (cell.leak ? G.igniteLeak : G.ignite) * u.hpScale) ignite(i);
  }

  /** One cell burns out, and lights the ones next to it that leak. */
  function burn() {
    for (let i = 0; i < CELLS; i++) {
      const cell = ship.cells[i];
      if (!cell.litAt || cell.gone) continue;
      const age = ship.now - cell.litAt;
      if (!cell.spread && age >= G.spreadMs) {
        cell.spread = true;
        for (const j of [i - 1, i + 1]) if (ship.cells[j]?.leak) ignite(j);
      }
      if (age < G.burnMs) continue;
      cell.gone = true;
      ship.fx('gone', i);
      api.hurtPart(u, CELL_ID(i), Infinity);
      drain(G.share);
      if (ship.cells.filter(c => c.gone).length >= G.fatal) bringDown();
      if (!ship.flying) return;
    }
  }

  /** A share of the full health goes with a lost module. */
  function drain(share) {
    u.hp -= share * u.maxHp;
    if (u.hp < 1) { u.hp = 1; bringDown(); }
  }

  // --- hits ---------------------------------------------------------------------------------------------

  function onDamage(info) {
    if (!ship.flying) return 0;
    const m = /^cell(\d)$/.exec(info.zone ?? ''), hot = info.explosive || info.cls === 'fire';
    let i = m ? m[1] - 1 : -1;
    if (i < 0) {
      // The beam from orbit and a bomb that bursts on the hull name no zone: they hit what is under them.
      if (info.weapon === 'lance' || (info.zone === 'hull' && hot && info.point)) i = pierced(info);
      // What a module cannot take does not go on into the hull.
      if (i < 0) return Math.min(info.amount, ship.alive(info.zone) && u.partHp[info.zone] > 0 ? u.partHp[info.zone] : Infinity);
      if (info.weapon === 'lance') { ship.cells[i].leak = true; ignite(i); return info.amount * 0.4; }
    }
    if (ship.cells[i].gone) return info.amount * 0.25;
    const id = CELL_ID(i), left = u.partHp[id];
    let value = hot ? info.amount : info.amount * G.bullets;
    // Holes let gas out. What brings a cell down is fire.
    value = Math.min(value, Math.max(0, left - (hot ? 1 : G.floor * 1000 * u.hpScale)));
    if (info.attacker && !info.attacker.unitBody) u.data._credit = { attacker: info.attacker, weapon: info.weapon };
    if (hot) heat(i, info.amount);
    else if (info.cls === 'autocannon' || info.cls === 'aa') heat(i, info.amount * 0.4);
    ship.checkSoon = true;
    return value;
  }

  /** The cell over the last lance beam, or next to the point of a hit. */
  function pierced(info) {
    let p = info.point;
    if (!p) { const row = policy.fx.findLast?.(r => r[0] === 'sup_beam'); if (row) p = { x: row[2], z: row[4] }; }
    if (!p) return 2;
    const dx = p.x - u.x, dz = p.z - u.z, z = dx * Math.sin(u.yaw) + dz * Math.cos(u.yaw);
    return cellAt(clamp(z, CELL_EDGES[0], CELL_EDGES[CELLS]));
  }

  function onPartDestroyed(id) {
    if (!ship.flying) return;
    ship.credit = u.data._credit ?? ship.credit;
    const cell = BESIDE.get(id);
    if (PARTS.engines.some(e => e.id === id)) {
      drain(A.engine.share);
      const at = ship.at([PARTS.engines.find(e => e.id === id).x, 9.2, PARTS.engines.find(e => e.id === id).z]);
      api.fx('boom', ...at.map(round2), 4.5, 'airship_engine');
      // A burning engine next to a leak is a match.
      if (ship.cells[cell].leak) ignite(cell);
    }
    if (id === 'rack') { bells.cookOff(); drain(A.rack.share); if (ship.flying) { ship.cells[cell].leak = true; ignite(cell); } }
    if (id === 'gondola') singers.snap();
  }

  /** True: the ship stages its own end. */
  function bringDown(by = null) {
    if (!ship.flying) return true;
    if (by) ship.credit = by;
    ship.credit ??= u.data._credit ?? null;
    if (ship.first < 0) ship.first = 2;
    lamps.stop();
    bells.stop();
    singers.snap();
    ship.phase = PHASE.SINK;
    ship.since = ship.now;
    motion.invulnerable = true;
    u.hp = Math.max(1, u.hp);
    crash.begin(engines());
    const id = ship.by?.id;
    if (id !== undefined && ship.by.team !== CHOIR_TEAM) policy.extras.get('overkill')?.trick?.(String(id), 'icarus');
    return true;
  }

  Object.assign(ship, {
    onDamage, onPartDestroyed, bringDown, leave, ignite, legs, engines,
    /** Straight to the start of its run (debug). */
    skip() {
      u.x = legs[1].x; u.z = legs[1].z; u.yaw = side < 0 ? Math.PI : 0;
      ship.bornAt = ship.now - C.descendS * 1000; ship.leg = 1; ship.speed = C.runSpeed;
    },
    onEmp() {
      if (!ship.flying) return true;
      ship.emp = ship.now + A.emp.ms;
      bells.spill();
      return true;
    },
    /** A falling bomb at (x, z) bursts on the hull if the hull is over it: the unit's own zones take the blast. */
    over(x, z, margin = 0) {
      if (!ship.flying) return false;
      const dx = x - u.x, dz = z - u.z, c = Math.cos(u.yaw), s = Math.sin(u.yaw);
      const across = dx * c - dz * s, along = dx * s + dz * c;
      return Math.abs(across) < 6 + margin && along > CELL_EDGES[0] - margin && along < CELL_EDGES[CELLS] + margin ? { across, along, cell: cellAt(along) } : false;
    },
    /** What the boss bar says it is doing. */
    barPhase() {
      if (ship.phase === PHASE.SINK) return { id: 'falling', ms: Math.max(0, A.crash.ms - (ship.now - ship.since)), of: A.crash.ms };
      if (bells.open) return { id: 'bells', ms: bells.left, of: bells.of };
      return null;
    },
    /** After the units have moved. */
    tick(seconds) {
      if (!u.alive) return;
      if (ship.phase === PHASE.SINK) return;
      // Something else took the motion away (a stagger, a freeze): the ship flies on.
      if (u.motion !== motion) u.motion = motion;
      if (ship.checkSoon) { ship.checkSoon = false; for (let i = 0; i < CELLS; i++) checkLeak(i); }
      burn();
      if (!ship.flying) return;
      const dark = ship.now < ship.emp;
      lamps.tick(seconds, dark);
      bells.tick();
      singers.tick();
    },
    snapshot() {
      const bits = test => ship.cells.reduce((mask, cell, i) => mask | (test(cell) ? 1 << i : 0), 0);
      const f = bits(c => c.litAt && !c.gone), k = bits(c => c.leak && !c.gone), out = { n: u.n, p: ship.phase, b: bells.count };
      const l = lamps.snapshot();
      if (l) out.l = l;
      if (f) out.f = f;
      if (k) out.k = k;
      if (ship.phase === PHASE.SINK) out.j = crash.joint;
      return out;
    },
  });
  ship.fx('come', side);
  return ship;
}
