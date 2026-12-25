// The extra `encore`: doctrine vote, GO HOME or ENCORE after wave 12, the waves past it, records in the career and
// the words on the screens. Run: node tools/invasion/x-encore-test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GameEngine } from '../../server/game.js';
import { TICK_MS } from '../../server/protocol/admission.js';
import { CareerService } from '../../server/career.js';
import { applyCareerProgress, emptyProfile, normalizeCareerProgress, validateProfile } from '../../server/persistence/career-profile.js';
import { PostgresStore } from '../../server/persistence/postgres.js';
import { planWave } from '../../server/modes/conquest/invasion/director.js';
import { BUILD_CATALOG, buildPrice, isGun } from '../../shared/invasion/build.js';
import { INVASION_RULES, waveBudget } from '../../shared/invasion/rules.js';
import { TOWER_MODS } from '../../shared/invasion/tower-mods.js';
import { UNIT_DEFS } from '../../shared/invasion/units/index.js';
import { mulberry32 } from '../../shared/noise.js';
import { DOCTRINES, DOCTRINE_IDS, ENCORE, NO_DOCTRINE, RECORD_KEYS, doctrineTerms, drawDoctrines, encoreWave, recordRows } from '../../shared/invasion/extras/encore.js';
import { bannersFor, linesModel, readyModel, waveModel } from '../../public/js/invasion/hud/model.js';
import { reportModel } from '../../public/js/invasion/report/model.js';
import { recordModel, voteModel } from '../../public/js/invasion/extras/encore/model.js';
import { RadioTriggers } from '../../public/js/invasion/radio/triggers.js';
import { RadioQueue } from '../../public/js/invasion/radio/queue.js';
import * as sounds from '../../public/js/invasion/audio/extras/encore.js';

let checks = 0;
const ok = (value, message) => { assert.ok(value, message); checks++; };
const eq = (actual, expected, message) => { assert.deepEqual(actual, expected, message); checks++; };

// --- the programme ------------------------------------------------------------------------------------
{
  const types = new Set(UNIT_DEFS.map(def => def.id));
  for (let wave = 13; wave <= 44; wave++) {
    const spec = encoreWave(wave, 9);
    eq(encoreWave(wave, 9), spec, `wave ${wave} is the same for the same seed`);
    ok(spec.name !== encoreWave(wave + 1, 9).name, `wave ${wave} does not repeat at once`);
    ok(spec.pushes.length <= ENCORE.maxPushes && spec.pushes.every(p => p.sides.length && Object.keys({ ...p.mix, ...p.must }).every(id => types.has(id))), `wave ${wave} is well formed`);
    const bosses = spec.pushes.filter(p => p.must && ['abbot', 'basilica', 'cathedral'].some(id => p.must[id])).length;
    if (wave % ENCORE.bossEvery === 0) ok(bosses >= 2, `wave ${wave} is a boss wave`);
    const plan = planWave(wave, 1, mulberry32(wave), { spec }), units = plan.pushes.flatMap(push => push.units).length;
    ok(plan.name === spec.name && units > 20 && units < 420, `wave ${wave}: ${units} units`);
  }
  eq(encoreWave(20, 5).name, 'THE CATHEDRAL, AGAIN, AND HER SISTER');
  ok(waveBudget(14, 2) > waveBudget(13, 2) && waveBudget(61, 2) === waveBudget(62, 2) && waveBudget(61, 2) <= waveBudget(12, 2) * ENCORE.maxGrowth + 1, 'the points grow, up to a limit');
  for (const kind of Object.keys(TOWER_MODS)) ok(TOWER_MODS[kind][0].cost <= BUILD_CATALOG[kind].cost, `a free module makes no money out of ${kind}`);
}

// --- a flat world with three lines ----------------------------------------------------------------------
const SX = 420, SY = 48, SZ = 120, GROUND = 2;
const spot = (x, z) => ({ x: x + 0.5, y: GROUND, z: z + 0.5 });
const ring = (x, z) => Array.from({ length: 8 }, (_, i) => ({ ...spot(x + Math.round(Math.cos(i * Math.PI / 4) * 5), z + Math.round(Math.sin(i * Math.PI / 4) * 5)), yaw: 0 }));
const lineRow = (n, flag, x) => ({
  n, name: `LINE ${n}`, flag, post: { ...spot(x, 60), radius: 12 }, buildZone: { x0: x, z0: 20, x1: x + 70, z1: 100 },
  spawns: [{ side: 'north', x: x + 100, z: 24, w: 16, d: 14 }, { side: 'center', x: x + 100, z: 52, w: 16, d: 14 }, { side: 'south', x: x + 100, z: 84, w: 16, d: 14 }],
  deploy: ring(x - 25, 60), airEntry: [{ x: x + 110, y: 26, z: 60 }], vehiclePads: [],
});
const flagRow = (id, x) => ({ id, name: `Flag ${id}`, ...spot(x, 60), radius: 12, home: 'alpha', spawns: ring(x - 25, 60) });
const mapMeta = {
  id: 'longwatch', dimensions: { sx: SX, sy: SY, sz: SZ }, spawns: { conquest: { alpha: ring(30, 60), bravo: ring(400, 60) } },
  invasion: { lines: [lineRow(1, 'E', 290), lineRow(2, 'D', 180), lineRow(3, 'C', 70)], forge: null },
  conquest: { version: 2, bases: {}, combatArea: { minX: 2, maxX: SX - 2, minZ: 2, maxZ: SZ - 2 }, vehicleSpawns: [],
    flags: [flagRow('C', 70), flagRow('D', 180), flagRow('E', 290)] },
};
function makeWorld() {
  const cells = new Uint8Array(SX * SY * SZ), index = (x, y, z) => (y * SZ + z) * SX + x;
  for (let x = 0; x < SX; x++) for (let z = 0; z < SZ; z++) for (let y = 0; y < GROUND; y++) cells[index(x, y, z)] = 1;
  const inside = (x, y, z) => x >= 0 && z >= 0 && x < SX && z < SZ && y >= 0 && y < SY;
  return {
    dimensions: { sx: SX, sy: SY, sz: SZ }, findSpawns: () => [spot(20, 20)],
    getBlock: (x, y, z) => (inside(x, y, z) ? cells[index(x, y, z)] : y >= SY ? 0 : 1),
    setBlock(x, y, z, id) { if (!inside(x, y, z)) return false; cells[index(x, y, z)] = id; return true; },
  };
}
function fixture(players = ['p1'], { alive = true } = {}) {
  const events = [];
  const game = new GameEngine({ mode: 'conquest', conquestVariant: 'invasion', mapMeta, world: makeWorld(), broadcast: snap => events.push(...snap.events) });
  const policy = game.mode.policy;
  const join = (id, x = 30) => {
    game.addClient(id, id);
    const p = game.entities.get(id);
    if (alive) Object.assign(p, { x, y: GROUND, z: 30, hp: 100, state: 'alive', spawnProtected: false, spawnProtectedUntil: 0 });
    p.beforeDamage = () => 0;
    return p;
  };
  players.forEach((id, i) => join(id, 30 + i * 3));
  const run = ms => { for (let t = 0; t < ms - 1e-6; t += TICK_MS) game.step(TICK_MS); };
  const say = (id, option) => policy.invasionAction(game.entities.get(id), { type: 'x', id: 'encore', verb: 'vote', args: [option] });
  const debug = (...args) => policy.extras.debug(['encore', ...args].join('_'), game.entities.get(players[0]));
  const fx = kind => events.filter(e => e.kind === 'inv_fx').flatMap(e => e.list).filter(row => row[0] === kind);
  const place = (kind, x, z, opts) => policy.structures.place(kind, { x, y: GROUND, z }, 0, null, { instant: true, ...opts });
  const encore = policy.extras.module('encore');
  return { game, policy, waves: policy.waves, units: policy.units, encore, state: () => encore.snapshot(), join, run, say, debug, fx, place, events };
}

// --- the doctrine vote ------------------------------------------------------------------------------------
{
  const f = fixture(['p1', 'p2', 'p3']);
  f.run(200);
  const { vote } = f.state();
  eq([vote.kind, vote.options.length, vote.options.at(-1)], ['doctrine', 4, NO_DOCTRINE], 'three cards and the plain game');
  eq(vote.options.slice(0, 3), drawDoctrines(f.waves.seed), 'drawn from the seed');
  ok(vote.endsAt > f.game.now && f.fx('x_encore_vote').length === 1, 'the vote is announced');
  ok(!f.say('p1', 'glasss').ok && !f.say('p1', 'encore').ok, 'only what is on the table counts');
  ok(f.say('p1', vote.options[0]).ok && f.say('p2', vote.options[1]).ok && f.say('p1', vote.options[1]).ok, 'minds may change');
  eq(f.state().vote.votes.length, 2, 'one vote each');
  f.run(3000);
  ok(f.state().vote, 'the third is still thinking');
  f.say('p3', NO_DOCTRINE);
  f.run(ENCORE.settleMs + 200);
  eq(f.state().doctrine, vote.options[1], 'the most named card wins as soon as everybody has spoken');
  eq(f.policy.terms, doctrineTerms(vote.options[1]));
  eq(f.fx('x_encore_doctrine'), [['x_encore_doctrine', DOCTRINE_IDS.indexOf(vote.options[1]), 2, 3]]);
  f.policy.extras.call('reset');
  eq([f.state(), f.policy.terms], [{ team: 0 }, null], 'nothing outlives a reset');

  const quiet = fixture();
  quiet.run(ENCORE.doctrineMs + 1500);
  eq([quiet.state().vote, quiet.state().doctrine, quiet.policy.terms, quiet.policy.phase], [undefined, undefined, null, 'live'], 'silence keeps the game as it is');
  eq(quiet.fx('x_encore_doctrine').length, 0, 'without a word about it');
}

// --- what the doctrines do ----------------------------------------------------------------------------------
const under = id => { const f = fixture(); f.run(100); ok(f.debug('doctrine', id).ok, id); f.run(100); f.policy.economy.income(50000); return f; };
{
  const f = under('openhouse'), before = f.policy.economy.supply;
  ok(f.place('mgturret', 305, 60).ok, 'a tower in the lane');
  eq(before - f.policy.economy.supply, Math.ceil(BUILD_CATALOG.mgturret.cost / 2), 'costs half');
  const mid = f.policy.economy.supply;
  ok(f.place('mgturret', 305, 90).ok && mid - f.policy.economy.supply === BUILD_CATALOG.mgturret.cost, 'and beside the lane what it always did');
  ok(f.waves.plan.pushes.every(push => push.sides.join() === 'center'), 'every push takes the lane');
  const door = f.place('gate', 320, 60).structure;
  f.run(300);
  ok(door.data.open === true, 'the gates stand open');
}
{
  const f = under('glass'), a = f.place('mgturret', 305, 60).structure, b = f.place('mgturret', 309, 60).structure;
  const p = f.game.entities.get('p1');
  f.run(100);
  ok(a.maxHp < BUILD_CATALOG.mgturret.hp * 0.4 && a.hp === a.maxHp, 'towers of glass');
  const hurt = b.hp;
  f.policy.structures.damage(a.id, 1e6, null, { x: 0, z: 0 });
  f.run(600);
  ok(f.fx('x_encore_glass').length >= 1 && (!f.policy.structures.get(b.id) || b.hp < hurt), 'one that breaks cuts the next one');
  ok(p.hp > 0, 'far away nobody is cut');
}
{
  const f = under('laststand');
  eq(f.policy.lines.lines.map(line => line.state).at(-1), 'lost', 'the last line is struck off');
  eq(f.policy.lines.front, 1);
  const s = f.place('atturret', 305, 60).structure;
  f.run(200);
  eq(s.data.mod, 1, 'towers arrive with a module');
  eq(linesModel({ ...f.policy.snapshot?.() ?? {}, front: 1, lines: [{ n: 4, state: 'held' }, { n: 5, state: 'lost', capture: 1 }], x: { encore: { doctrine: 'laststand' } } })[1].label, 'STRUCK OFF');
}
{
  const f = under('night');
  ok(f.policy.terms.sight < 1 && f.policy.terms.unitSight < 1);
  const u = f.units.spawn('acolyte', 62.5, GROUND, 30.5, { force: true });
  Object.assign(f.game.entities.get('p1'), { x: 30, z: 30 });
  const plain = f.units.api.findEnemy(u, { range: 70, prefer: 'player' }), near = f.units.api.findEnemy(u, { range: 50, prefer: 'player' });
  ok(plain && !near, 'a machine sees half as far');
}
{
  const f = under('bricks');
  for (let i = 0; i < 6; i++) ok(f.place('mgturret', 300 + i * 6, 40).ok, `gun ${i + 1}`);
  eq(f.place('flame', 340, 60).reason, 'cap', 'the seventh gun is refused');
  ok(f.place('wall', 340, 60).ok, 'walls are not');
  eq(buildPrice('wall', f.policy.terms), Math.ceil(BUILD_CATALOG.wall.cost / 2));
}
{
  const f = under('scorched'), supply = f.policy.economy.supply;
  const tower = f.place('mgturret', 292, 66).structure;
  for (const p of f.game.entities.values()) p.state = 'dead';
  f.waves.jump(3, f.game.now);
  f.waves.holdUntil = f.waves.pushAt = Infinity;
  const u = f.units.spawn('mite', 294.5, GROUND, 60.5, { force: true });
  u.behavior = { update() {} };
  const line = f.policy.lines.get(1);
  for (let i = 0; i < 4000 && f.policy.lines.front === 1; i++) { u.hp = 1e6; line.capture = Math.max(line.capture ?? 0, 0.98); f.game.step(TICK_MS); }
  u.hp = 10; // the tower may not kill it before, the charges must
  eq(f.policy.lines.front, 2, 'the line falls');
  ok(f.fx('x_encore_scorch').length === 1 && f.policy.economy.supply > supply - BUILD_CATALOG.mgturret.cost, 'the charges are counted down and paid');
  f.run(9000);
  ok(!u.alive && !f.policy.structures.get(tower.id), 'whoever stands there goes with it');
  eq(f.policy.lines.reclaimSnapshot('build'), null, 'nobody takes it back');
}
{
  const f = under('breaks'), g = under('scrap');
  f.waves.jump(1, f.game.now); f.waves.queue = []; f.run(300);
  ok(f.waves.phase === 'build' && f.waves.phaseEndsAt - f.waves.phaseStartedAt === INVASION_RULES.buildMs * DOCTRINES.breaks.terms.breaks, 'short breaks');
  const supply = g.policy.economy.supply;
  eq(g.policy.economy.onWaveCleared(3, { scale: 1, held: true }), 0, 'scrap: a wave pays nothing');
  eq(g.policy.economy.supply, supply);
}

// --- GO HOME or ENCORE --------------------------------------------------------------------------------------
/** Wave 12 down with `players` on the field. */
function twelve(players = ['p1']) {
  const f = fixture(players);
  f.run(100);
  ok(f.waves.jump(12, f.game.now), 'to wave 12');
  f.policy.extras.module('flagship').skip(); // the battleship has a test of its own (x-flagship-test.mjs)
  f.run(100);
  f.waves.queue = [];
  f.waves.pushLeft = 0;
  for (const u of f.units.list()) f.units.kill(u, { silent: true });
  f.waves.pushIndex = (f.waves.plan?.pushes.length ?? 1) - 1;
  f.run(300);
  return f;
}
{
  const f = twelve(['p1', 'p2']), state = f.state();
  eq([f.policy.phase, f.waves.phase, f.waves.wave, state.won, state.vote?.kind], ['live', 'build', 12, true, 'encore'], 'the victory is booked and the team is asked');
  ok(state.vote.next === encoreWave(13, f.waves.seed).name, 'it hears what comes next');
  ok(!f.waves.setReady?.('p1') && f.units.aliveCount === 0, 'READY does not end the vote');
  f.say('p1', 'encore'); f.say('p2', 'home');
  f.run(ENCORE.settleMs + 300);
  eq([f.policy.phase, f.policy.matchWinner, f.waves.phase], ['post', 'alpha', 'victory'], 'a tie goes home, as winners');

  const silent = twelve();
  silent.run(ENCORE.voteMs - 2000);
  eq(silent.policy.phase, 'live', 'they have time to think');
  silent.run(2500);
  eq([silent.policy.phase, silent.policy.matchWinner], ['post', 'alpha'], 'silence goes home');
}
{
  const f = twelve();
  f.say('p1', 'encore');
  f.run(ENCORE.settleMs + 300);
  eq([f.policy.phase, f.waves.phase, f.waves.wave, f.state().on], ['live', 'build', 12, true], 'the match goes on');
  eq(f.waves.plan.wave, 13);
  eq(f.fx('x_encore_go'), [['x_encore_go', 13, 1, 1]]);
  f.run(INVASION_RULES.buildMs + 500);
  eq([f.waves.phase, f.waves.wave], ['assault', 13]);
  ok(f.waves.plan === null || f.waves.queue.length + f.units.aliveCount > 0, 'and they come');
  f.join('late', 40);
  f.run(1200);
  eq(f.state().team, 2, 'a late joiner counts for the team size');
  ok(f.debug('wave', '20').ok && f.waves.wave === 20 && f.waves.pacing.patience < 1, 'debug: wave 20, at full pace');
  f.run(3000);
  eq(f.policy.extras.lastError, null);
  const cathedral = f.units.spawn('cathedral', 350.5, GROUND, 60.5, { force: true });
  f.units.kill(cathedral);
  f.run(100);
  ok(!f.policy.finale.active, 'a CATHEDRAL of the encore ends nothing');
  for (const line of f.policy.lines.lines) line.state = 'lost';
  f.run(200);
  eq([f.policy.phase, f.policy.matchWinner, f.waves.phase, f.waves.wave], ['post', 'alpha', 'victory', 20], 'overrun in the encore is held out, not lost');
  eq(f.fx('x_encore_held'), [['x_encore_held', 20]]);
  const plain = fixture();
  plain.run(100);
  for (const line of plain.policy.lines.lines) line.state = 'lost';
  plain.run(100);
  eq([plain.policy.matchWinner, plain.waves.phase], ['bravo', 'defeat'], 'before wave 12 it is a defeat');
}

// --- the career ----------------------------------------------------------------------------------------------
{
  const directory = mkdtempSync(path.join(tmpdir(), 'vb-encore-'));
  try {
    const career = new CareerService({ directory }), entity = { id: 'p1', input: { keys: { f: true } } };
    const client = { id: 'p1', profileId: 'a'.repeat(64), room: { engine: { entities: new Map([['p1', entity]]), mode: { policy: { structures: { list: () => [] } } } } } };
    const inv = { wave: 0, waves: 12, phase: 'build', difficulty: 'veteran', x: { encore: { team: 2 } } };
    let now = 0, live = 'live', winner = null;
    const tick = (n = 1, events = []) => { while (n-- > 0) { now += 1000; career.observe(client, { t: 'tick', now, events, players: [{ id: 'p1', team: 'alpha', state: 'alive' }], match: { mode: 'conquest', phase: live, winner, conquest: { invasion: { ...inv } } } }); } };
    const wave = n => { Object.assign(inv, { wave: n, phase: 'assault' }); tick(8); inv.phase = 'build'; tick(); };
    const record = () => career.profile(client.profileId).invasion;
    tick();
    for (let n = 1; n <= 11; n++) wave(n);
    Object.assign(inv, { wave: 12, phase: 'assault' }); tick(8);
    Object.assign(inv, { phase: 'build', x: { encore: { team: 2, won: true, vote: {} } } }); tick();
    eq(record(), { matches: 1, wins: 1, waves: 12, bestWave: 12, best: { 'veteran-2': 12 } }, 'the win is booked while they still vote');
    inv.x = { encore: { team: 2, won: true, on: true } };
    wave(13); wave(14);
    Object.assign(inv, { wave: 15, phase: 'assault' }); tick(8);
    Object.assign(inv, { phase: 'victory' }); live = 'post'; winner = 'alpha'; tick(3);
    eq(record(), { matches: 1, wins: 1, waves: 14, bestWave: 14, best: { 'veteran-2': 14 } }, 'paid once; the wave they fell in was not survived');
    career.detachClient(client);
  } finally { rmSync(directory, { recursive: true, force: true }); }

  // Records keep their best, survive the store, and mean nothing to a version that does not know them.
  const profile = emptyProfile();
  applyCareerProgress(profile, normalizeCareerProgress({ xp: 0, invasion: { waves: 1, best: { 'veteran-2': 14, 'recruit-1': 7 } } }));
  applyCareerProgress(profile, normalizeCareerProgress({ xp: 0, invasion: { waves: 1, best: { 'veteran-2': 13 } } }));
  eq(profile.invasion.best, { 'veteran-2': 14, 'recruit-1': 7 });
  const back = validateProfile(JSON.parse(JSON.stringify(profile)));
  eq(back.invasion, profile.invasion, 'round trip');
  const odd = JSON.parse(JSON.stringify(profile));
  odd.invasion.best = { ...odd.invasion.best, 'mad-9': 3, 'veteran-1': 'x' };
  eq(validateProfile(odd).invasion.best, profile.invasion.best, 'unknown records are left out, the profile still loads');
  const old = JSON.parse(JSON.stringify(profile));
  delete old.invasion.best;
  eq(validateProfile(old).invasion, { waves: 2 }, 'a profile from before the records loads');
  eq(recordRows(profile.invasion.best).map(r => [r.text, r.wave]), [['VETERAN \u00b7 TWO', 14], ['RECRUIT \u00b7 SOLO', 7]]);
  eq(RECORD_KEYS.length, 15);
  // Postgres: the column takes it as it is, and a receipt read back with its keys in another order is still the same receipt.
  const queries = [];
  await PostgresStore.prototype.writeProfile({ query: async (text, values) => { queries.push(values); } }, 'a'.repeat(64), profile);
  eq(JSON.parse(queries[0][10]), profile.invasion);
  const receipt = best => JSON.stringify(normalizeCareerProgress({ xp: 1, invasion: { waves: 1, best } }));
  eq(receipt({ 'recruit-1': 7, 'veteran-2': 14 }), receipt({ 'veteran-2': 14, 'recruit-1': 7 }));
}

// --- the words -------------------------------------------------------------------------------------------------
{
  const base = { waves: 12, front: 3, lines: [], hostiles: { alive: 4, queued: 2 }, phaseEndsAt: 30000 };
  const on = { x: { encore: { won: true, on: true } } };
  eq(waveModel({ ...base, phase: 'assault', wave: 8 }, 0).wave, 'WAVE 8 / 12');
  eq(waveModel({ ...base, ...on, phase: 'assault', wave: 15 }, 0).wave, 'WAVE 15 \u00b7 ENCORE');
  eq(waveModel({ ...base, ...on, phase: 'build', wave: 14 }, 0).wave, 'WAVE 15 \u00b7 ENCORE');
  const asked = { ...base, phase: 'build', wave: 12, x: { encore: { won: true, vote: { kind: 'encore' } } } };
  eq([waveModel(asked, 0).wave, waveModel(asked, 0).extra, readyModel(asked, [], 'p1')], ['WAVE 12 / 12', 'HELD', null]);
  eq(bannersFor(['wave', 15, 'assault'], { ...base, ...on, wave: 15, waveName: 'TWO ABBOTS' })[0].title, 'WAVE 15 \u00b7 ENCORE');
  eq(reportModel({ waves: 12, survived: 14, units: {}, best: null }).wavesText, '14');
  eq(reportModel({ waves: 12, survived: 9, units: {}, best: null }).wavesText, '9 / 12');

  const players = [{ id: 'p1', name: 'Ada' }, { id: 'p2', name: 'Bo' }, { id: 'bot1', name: 'Bot', bot: true }];
  const view = (vote, over = {}) => voteModel({ ...base, phase: 'build', wave: 0, ...over, x: { encore: { vote } } }, { selfId: 'p1', players, nowMs: 10000 });
  const cards = view({ kind: 'doctrine', options: ['scrap', 'glass', 'night', 'none'], endsAt: 14200, votes: [['p2', 1]] });
  eq([cards.cards.length, cards.none.option, cards.seconds, cards.urgent, cards.of, cards.mine], [3, 'none', 5, true, 2, null], 'three cards and the plain game, bots do not vote');
  eq(cards.cards.map(card => [card.code, card.votes, card.who.join()]), [['ArrowLeft', 0, ''], ['ArrowDown', 1, 'BO'], ['ArrowRight', 0, '']]);
  const two = view({ kind: 'encore', options: ['encore', 'home'], endsAt: 30000, votes: [['p1', 0]], next: 'RUSH HOUR' }, { wave: 12 });
  eq([two.cards.map(card => card.option), two.mine.option, two.cards[1].up], [['home', 'encore'], 'encore', 'WAVE 13: RUSH HOUR']);
  const done = { difficulty: 'veteran', report: { survived: 14 }, x: { encore: { team: 2 } } };
  eq([recordModel(done, { 'veteran-2': 12 }).fresh, recordModel(done, { 'veteran-2': 14 }).fresh, recordModel(done, {}).detail], [true, false, 'VETERAN \u00b7 TWO \u00b7 WAVE 14']);

  // The radio asks, does not count the seconds of the vote as a wave, and does not mourn a finished encore.
  const said = [], queue = new RadioQueue({ rand: () => 0 }), radio = new RadioTriggers(queue), say = radio.say.bind(radio);
  radio.say = (id, options) => { said.push(id); return say(id, options); };
  const st = (over, x) => ({ ...base, lines: [{ n: 5, name: 'KEEP', state: 'held' }], ...over, x: { encore: x } });
  radio.onState(st({ phase: 'assault', wave: 12 }, {}), 0);
  radio.onFx(['x_encore_vote', 1, 20000]);
  radio.onState(st({ phase: 'build', wave: 12, phaseEndsAt: 9000 }, { won: true, vote: { kind: 'encore' } }), 1000);
  ok(said.includes('encore.ask') && !said.includes('wave.soon'), `the radio at the vote: ${said}`);
  radio.onState(st({ phase: 'assault', wave: 13 }, { won: true, on: true }), 60000);
  radio.onState(st({ phase: 'victory', wave: 13 }, { won: true, on: true }), 90000);
  ok(said.includes('encore.wave') && said.includes('encore.held') && !said.includes('victory'), `and after it: ${said}`);

  // Every recipe builds with numbers a browser accepts.
  const good = o => { for (const [key, value] of Object.entries(o)) if (typeof value === 'number') assert.ok(Number.isFinite(value) && (key === 'detune' || value >= 0), `${key} ${value}`); };
  for (const [name, recipe] of Object.entries(sounds)) {
    let voices = 0;
    const param = {}, note = o => { good(o); assert.ok(o.f > 0 && o.peak > 0); voices++; return { frequency: param, filter: { frequency: param } }; };
    const kit = { t0: 0, random: () => 0.5, rnd: (a, b) => (a + b) / 2, tone: note, noise: note, lfo: (_, o) => good(o), filter: () => ({ frequency: param }) };
    recipe(4)(kit);
    ok(name.startsWith('encore') && voices > 0 && voices < 90, `${name}: ${voices} voices`);
  }
}
console.log(`invasion x-encore: ${checks} checks passed`);
process.exit(0);
