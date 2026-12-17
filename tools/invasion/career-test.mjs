// Career rewards of Invasion: units by size, waves, structures, the win, caps, batched saves and the
// separate Invasion record; Conquest keeps paying as before. Ends on a tick of the real engine.
//   node tools/invasion/career-test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { CareerService } from '../../server/career.js';
import { SAVE_EVERY_MS } from '../../server/career-invasion.js';
import { PostgresStore } from '../../server/persistence/postgres.js';
import { applyCareerProgress, emptyProfile, normalizeCareerProgress, validateProfile } from '../../server/persistence/career-profile.js';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { CAREER_REWARDS as R, CAREER_REWARD_RULES, careerView, invasionUnitXp } from '../../shared/career.js';
import { UNIT_DEFS, unitDef } from '../../shared/invasion/units/index.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

const directory = mkdtempSync(path.join(tmpdir(), 'vb-invasion-career-'));
const career = new CareerService({ directory });
let serial = 0;
/** One player in one room, fed hand-made authoritative ticks. */
function session() {
  const structures = [];
  const entity = { id: 'p1', input: { keys: { f: true } } };
  const engine = { entities: new Map([['p1', entity]]), mode: { policy: { structures: { list: () => structures } } } };
  const client = { id: 'p1', profileId: (++serial).toString(16).padStart(64, '0'), room: { engine } };
  let now = 0;
  const state = { wave: 0, phase: 'build', live: 'live', winner: null, invasion: true };
  const tick = (ms, events = []) => {
    now += ms;
    career.observe(client, { t: 'tick', now, events, players: [{ id: 'p1', team: 'alpha', state: 'alive' }],
      match: { mode: 'conquest', phase: state.live, winner: state.winner,
        conquest: state.invasion ? { invasion: { wave: state.wave, waves: 12, phase: state.phase } } : {} } });
  };
  // Seconds of play in ticks the service counts in full (it caps a tick at 1 s).
  const play = seconds => { for (let i = 0; i < seconds; i++) tick(1000); };
  const kills = (type, n, w = 'rifle') => Array.from({ length: n }, () => ({ kind: 'kill', killer: 'p1', victim: 'choir:1', vtype: type, w }));
  const wave = (n, seconds = 8) => {
    Object.assign(state, { wave: n, phase: 'assault' }); play(seconds);
    state.phase = 'build'; tick(1000);
  };
  const end = (winner, phase) => { Object.assign(state, { phase, live: 'post', winner }); tick(1000); };
  const profile = () => career.profile(client.profileId);
  entity.idle = () => { entity.input = { keys: {} }; };
  entity.wake = () => { entity.input = { keys: { f: true } }; };
  return { client, entity, state, structures, tick, play, kills, wave, end, profile };
}

try {
  // --- units are weighted by size, batched, and are not kills ---------------------------
  eq(['mite', 'hound', 'stilt', 'abbot', 'cathedral'].map(id => invasionUnitXp(unitDef(id))), [2, 5, 20, 60, 400], 'XP by size');
  ok(UNIT_DEFS.every(def => invasionUnitXp(def) > 0), 'every unit of the Choir pays');
  for (const id of ['invasionUnit', 'invasionWave', 'invasionStructure', 'invasionVictory']) {
    ok(CAREER_REWARD_RULES.some(rule => rule.id === id && rule.xp === R[id].xp), `${id} is in the XP guide`);
  }
  {
    const s = session();
    s.entity.idle();
    s.tick(1000);
    s.tick(1000, [...s.kills('mite', 50), ...s.kills('hound', 2, 'mgturret'), ...s.kills('mite', 1).map(e => ({ ...e, killer: 'p2' }))]);
    eq(s.profile().xp, 0, 'unit kills wait for their batch');
    s.tick(SAVE_EVERY_MS);
    const p = s.profile();
    eq(p.xp, 50 * 2 + 2 * 5, 'the batch pays by size, for the killer only');
    eq(p.invasion, { units: 52 }, 'units are counted in the Invasion record');
    eq([p.kills, p.pvpKills, p.matches, p.wins], [0, 0, 0, 0], 'units are no kills and earn no combat score');
    eq(p.mastery, { rifle: { kills: 0, headshots: 0, botKills: 40 } }, 'mastery at bot weight, capped per weapon; turrets earn none');

    s.tick(1000, s.kills('stilt', 100));
    s.tick(SAVE_EVERY_MS);
    eq(s.profile().xp, R.invasionUnit.capPerMatch, 'unit XP stops at the match cap');
    s.tick(1000, s.kills('cathedral', 1));
    s.tick(SAVE_EVERY_MS);
    eq(s.profile().xp, R.invasionUnit.capPerMatch + 400, 'the boss pays outside the cap');
    eq(s.profile().invasion.units, 153);

    s.tick(1000, s.kills('mite', 3));
    career.detachClient(s.client);
    eq(s.profile().invasion.units, 156, 'a disconnect saves what was waiting');
    s.tick(1000, s.kills('mite', 3));
    s.client.room = null;
    career.observe(s.client, { t: 'lobbyState' });
    eq(s.profile().invasion.units, 159, 'so does leaving the room');
  }

  // --- waves survived ------------------------------------------------------------------
  {
    const s = session();
    s.tick(1000);
    Object.assign(s.state, { wave: 1, phase: 'assault' });
    s.play(8);
    const before = s.profile().xp;
    s.state.phase = 'build';
    s.tick(1000);
    eq(s.profile().xp - before, R.invasionWave.xp, 'a cleared wave is paid at once');
    eq(s.profile().invasion, { waves: 1, bestWave: 1 });
    s.tick(1000);
    eq(s.profile().invasion.waves, 1, 'and only once');
    s.entity.idle();
    s.wave(2);
    eq(s.profile().invasion, { waves: 1, bestWave: 1 }, 'an idle player is not paid for the wave');
    s.entity.wake();
    s.wave(3);
    eq(s.profile().invasion, { waves: 2, bestWave: 3 }, 'best wave is the highest one survived');
    Object.assign(s.state, { wave: 4, phase: 'assault' });
    s.play(8);
    s.end('bravo', 'defeat');
    eq(s.profile().invasion, { matches: 1, waves: 2, bestWave: 3 }, 'a lost wave is not survived; the operation counts, without a win');
    eq([s.profile().matches, s.profile().wins], [0, 0], 'a defeat is no Conquest loss');
  }

  // --- the win -------------------------------------------------------------------------
  {
    const s = session();
    s.tick(1000);
    for (let n = 1; n <= 11; n++) s.wave(n, 6);
    Object.assign(s.state, { wave: 12, phase: 'assault' });
    s.play(6);
    const before = s.profile().xp, minutes = R.activeMinute.xp;
    s.end('alpha', 'victory');
    const p = s.profile(), gained = p.xp - before, win = R.invasionWave.xp + R.match.xp + R.invasionVictory.xp;
    ok(gained === win || gained === win + minutes, `wave 12, the match and the full win bonus (${gained})`);
    eq(p.invasion, { matches: 1, wins: 1, waves: 12, bestWave: 12 });
    eq([p.matches, p.wins], [0, 0], 'a victory is no win against EAST');
    s.tick(1000);
    eq(s.profile().invasion.matches, 1, 'the post phase pays once');

    // A rematch on the same engine starts fresh caps and waves; a late joiner gets a small share of the win.
    Object.assign(s.state, { wave: 0, phase: 'build', live: 'live', winner: null });
    s.tick(1000);
    Object.assign(s.state, { wave: 12, phase: 'assault' });
    s.play(12);
    const late = s.profile().xp;
    s.end('alpha', 'victory');
    const share = s.profile().xp - late - R.invasionWave.xp - R.match.xp;
    ok(share >= R.victory.xp && share <= R.invasionVictory.xp / 12 + minutes, `one wave of twelve pays the minimum win bonus (${share})`);
    eq(s.profile().invasion, { matches: 2, wins: 2, waves: 13, bestWave: 12 });
  }

  // --- structures ----------------------------------------------------------------------
  {
    const s = session();
    s.entity.idle();
    s.structures.push({ id: 's0', by: 'p1', building: null });
    s.play(R.invasionStructure.standMs / 1000 + SAVE_EVERY_MS / 1000);
    eq([s.profile().xp, s.profile().invasion], [0, undefined], 'no build XP before the first wave is cleared');
    s.structures.length = 0;
    s.wave(1);
    s.structures.push({ id: 's1', by: 'p1', building: null }, { id: 's2', by: 'p2', building: null },
      { id: 's3', by: 'p1', building: { until: 1 } }, { id: 's4', by: 'p1', building: null }, { id: 's5', by: null, building: null });
    s.tick(1000);
    s.tick(1000);
    s.structures.splice(3, 1);
    s.play(R.invasionStructure.standMs / 1000 + SAVE_EVERY_MS / 1000);
    eq([s.profile().xp, s.profile().invasion], [R.invasionStructure.xp, { structures: 1 }],
      'only the own, finished structure that kept standing pays');
    for (let i = 0; i < 40; i++) s.structures.push({ id: `b${i}`, by: 'p1', building: null });
    s.play(R.invasionStructure.standMs / 1000 + SAVE_EVERY_MS / 1000 + 3);
    eq(s.profile().invasion.structures, R.invasionStructure.capPerMatch, 'structures stop at the match cap');
    eq(s.profile().xp, R.invasionStructure.capPerMatch * R.invasionStructure.xp);
  }

  // --- ribbons and medals: Conquest only; Conquest itself is unchanged ------------------
  {
    const awards = [{ kind: 'score', id: 'p1', reason: 'ribbon' }, { kind: 'medal', id: 'p1' }];
    const s = session();
    s.entity.idle();
    s.tick(1000);
    s.tick(1000, awards);
    eq(s.profile().xp, 0, 'no ribbon or medal XP in Invasion');
    s.tick(1000, [{ kind: 'score', id: 'p1', reason: 'revive' }]);
    eq(s.profile().xp, R.conquestObjective.majorXp, 'teamwork still pays');

    const c = session();
    c.state.invasion = false;
    c.tick(1000);
    c.tick(1000, awards);
    eq(c.profile().xp, R.conquestRibbon.xp + R.conquestMedal.xp, 'Conquest ribbons and medals');
    c.play(11);
    const before = c.profile().xp;
    c.end('alpha', null);
    eq(c.profile().xp - before, R.match.xp + R.victory.xp, 'a Conquest win');
    eq([c.profile().matches, c.profile().wins, c.profile().invasion], [1, 1, undefined], 'counts as match and win, with no Invasion record');
  }

  // --- persistence ---------------------------------------------------------------------
  {
    const plain = emptyProfile();
    eq('invasion' in validateProfile(plain), false, 'careers without Invasion are stored as before');
    eq(Object.keys(normalizeCareerProgress({ xp: 5, invasion: { units: 0 } })), ['xp', 'kills', 'matches', 'pvpKills', 'wins', 'mastery'],
      'reward receipts of other modes are unchanged');
    eq(normalizeCareerProgress({ invasion: { units: 4, matches: 1 } }).invasion, { matches: 1, units: 4 }, 'canonical key order for receipt replay');
    const p = validateProfile({ ...plain, invasion: { matches: 2, bestWave: 9, units: 10 } });
    applyCareerProgress(p, normalizeCareerProgress({ invasion: { matches: 1, bestWave: 5, units: 1 } }));
    eq(p.invasion, { matches: 3, bestWave: 9, units: 11 }, 'sums, and the best wave as a maximum');
    eq(careerView(p).invasion, p.invasion, 'the armory receives the record');
    assert.throws(() => validateProfile({ ...plain, invasion: { units: -1 } }), /Invasion record/);
    const queries = [];
    await PostgresStore.prototype.writeProfile({ query: async (text, values) => { queries.push({ text, values }); } }, 'a'.repeat(64), p);
    ok(/mastery, invasion\)/.test(queries[0].text) && /\$11/.test(queries[0].text), 'PostgreSQL writes the column');
    eq(JSON.parse(queries[0].values[10]), p.invasion);
  }

  // --- the real engine: kill events, structure owners and the match state fit -----------
  {
    const SX = 420, SY = 40, SZ = 120, GROUND = 2;
    const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
    const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + i, z), yaw: 0 }));
    const line = (n, flag, x) => ({ n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 },
      buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 }, spawns: [{ side: 'center', x: x + 100, z: 52, w: 16, d: 14 }],
      deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [] });
    const mapMeta = { id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ },
      spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
      invasion: { lines: [line(1, 'E', 290)], forge: null },
      conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
        flags: [{ id: 'E', name: 'Flag E', ...spot(290, 60), radius: 12, home: 'alpha', spawns: ring(265, 60) }] } };
    const cells = new Uint8Array(SX * SY * SZ);
    const index = (x, y, z) => (y * SZ + z) * SX + x;
    for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
    const world = { dimensions: mapMeta.dimensions,
      getBlock(x, y, z) { return x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 ? 1 : y >= SY ? 0 : cells[index(x, y, z)]; },
      setBlock(x, y, z, id) { if (x < 0 || z < 0 || x >= SX || z >= SZ || y < 0 || y >= SY) return false; cells[index(x, y, z)] = id; return true; },
      findSpawns: () => [spot(20, 20)] };
    const client = { id: 'h1', profileId: 'f'.repeat(64), room: {} };
    let kill = null;
    const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world,
      broadcast: snap => { kill ??= snap.events.find(e => e.kind === 'kill' && e.vtype); career.observe(client, snap); } });
    client.room.engine = game;
    game.addClient('h1', 'h1');
    const player = game.entities.get('h1');
    Object.assign(player, { x: 40.5, y: GROUND, z: 110.5, hp: 100, state: 'alive' });
    const step = () => { for (let i = 0; i < 6; i++) game.step(TICK_MS); };
    step();
    const policy = game.mode.policy;
    const unit = policy.units.spawn('acolyte', 345.5, GROUND, 60.5, { force: true });
    game.killPlayer(unit.body, player, 'rifle', false);
    step();
    eq([kill?.killer, kill?.vtype, kill?.w], ['h1', 'acolyte', 'rifle'], 'a unit kill reaches the tick as the career reads it');
    career.detachClient(client);
    eq(career.profile(client.profileId).invasion, { units: 1 }, 'and lands in the record');
    const placed = policy.structures.place('sandbags', { x: 320, y: GROUND, z: 90 }, 0, player, { free: true, instant: true });
    ok(placed.ok, `sandbags placed (${placed.reason})`);
    eq([placed.structure.by, placed.structure.building], ['h1', null], 'a structure names its builder');
    ok(policy.structures.list().includes(placed.structure), 'and is listed while it stands');
  }

  console.log(`invasion career: ${checks} checks ok`);
} finally {
  career.dispose();
  rmSync(directory, { recursive: true, force: true });
}
