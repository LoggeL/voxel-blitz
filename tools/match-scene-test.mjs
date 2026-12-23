// The scene of the match (shared/match-scene.js): what is picked, that the recording stays bounded,
// the clip on the wire and back in the killcam's frames, who may see it when, and skipping it.
//   node tools/match-scene-test.mjs          the test
//   node tools/match-scene-test.mjs --cost   CPU time per tick and clip size, 32 players on a Conquest map
import assert from 'node:assert/strict';
import { GameEngine } from '../server/game.js';
import { MatchSceneRecorder } from '../server/sim/match-scene.js';
import { TICK_MS } from '../server/protocol/admission.js';
import { MatchScene, sceneClip, standingView } from '../public/js/player/match-scene.js';
import { KillcamTerrain } from '../public/js/player/killcam-terrain.js';
import { sampleKillcam } from '../public/js/player/killcam-history.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { PLANK, STONE } from '../shared/world/blocks.js';
import {
  SCENE, SCENE_SCORES, decodeCells, decodeSeries, defuseScore, encodeCells, encodeSeries, longScore, sceneDeed,
} from '../shared/match-scene.js';

// The same spawns and bot dice in every run.
let seed = 7;
Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

if (process.argv.includes('--cost')) { await cost(); process.exit(0); }

// --- numbers, scores and the line -------------------------------------------
{
  const values = [0, 0, 0, 0, 5, -3, 100000, 100000, 100000, 100000, 99984, -47_000_000, -47_000_000];
  assert.deepEqual(decodeSeries(encodeSeries(values)), values);
  assert.deepEqual(decodeSeries(encodeSeries([])), []);
  assert.ok(encodeSeries(new Array(500).fill(7)).length < 6, 'a body standing still costs a few characters');
  assert.throws(() => decodeSeries('!//A', 1000), RangeError, 'a damaged clip cannot ask for endless frames');
  const cells = [{ i: 5, v: 3 }, { i: 47_000_000, v: 0 }, { i: 12, v: 9, s: 'abc' }, { i: 13, v: 9, s: 'abc' }];
  assert.deepEqual(decodeCells(encodeCells(cells)), cells);
  assert.equal(sceneDeed('multi', 3), 'TRIPLE KILL');
  assert.equal(sceneDeed('multi', 9), '9 KILLS');
  assert.equal(sceneDeed('long', 247.6), '248 M');
  assert.equal(sceneDeed('defuse', 0.4), 'DEFUSED WITH 0.4 S LEFT');
  assert.equal(sceneDeed('hull', 'tank'), 'TANK DESTROYED');
  assert.equal(longScore(99), 0);
  assert.ok(longScore(248) > longScore(120) && longScore(9999) === SCENE_SCORES.long.max);
  assert.ok(defuseScore(0.4) > defuseScore(2.5) && defuseScore(30) === 0);
}

/** A TDM room of clients nobody steers; `sent` collects what the room receives. */
function room({ mode = 'tdm', bots = [] } = {}) {
  const sent = [], engine = new GameEngine({ mode, broadcast: message => sent.push(message) });
  const add = (id, team) => {
    if (bots.includes(id)) engine.addBot(id, id); else engine.addClient(id, id.toUpperCase());
    engine.mode.policy.setLobbyTeam?.(engine.entities.get(id), team);
    return engine.entities.get(id);
  };
  const alpha = ['ace', 'pal'].map(id => add(id, 'alpha')), bravo = ['b1', 'b2', 'b3', 'b4'].map(id => add(id, 'bravo'));
  const run = (ms) => { for (let t = 0; t < ms; t += TICK_MS) engine.step(TICK_MS); };
  const kill = (victim, killer, dist = 10) => engine.killPlayer(victim, killer, 'rifle', false, { dist });
  const finish = () => { engine.mode.policy._finishMatch('alpha'); };
  return { engine, sent, alpha, bravo, run, kill, finish,
    scenes: () => sent.filter(message => message.t === 'scene'), last: () => sent.findLast(message => message.t !== 'scene') };
}
const facing = (from, to) => { from.yaw = Math.atan2(from.x - to.x, from.z - to.z); };

// --- a triple kill is picked, cut, kept on its own terrain and sent once, after the end ---
{
  const game = room();
  const { engine, sent, alpha: [ace, pal], bravo: [b1, b2, b3, b4] } = game;
  game.run(9000);
  const { sx, sz } = engine.world.dimensions;
  // A cell on the ground beside the first victim (what hangs in the air comes down).
  const at = { x: Math.floor(b1.x) + 1, y: Math.floor(b1.y), z: Math.floor(b1.z) }, index = (at.y * sz + at.z) * sx + at.x;
  engine.world.setBlock(at.x, at.y, at.z, PLANK); engine.recordBlockChange(at.x, at.y, at.z, PLANK);
  game.run(6000);
  facing(ace, b1);
  game.kill(b1, ace); game.run(800);
  facing(ace, b2); game.kill(b2, ace); game.run(800);
  const poses = new Map(sent.filter(m => m.t !== 'scene').map(m => [m.now, m.players]));
  // Broken inside the scene, then replaced again long after it.
  assert.equal(engine.world.getBlock(at.x, at.y, at.z), PLANK);
  engine.world.setBlock(at.x, at.y, at.z, 0); engine.recordBlockChange(at.x, at.y, at.z, 0);
  facing(ace, b3); game.kill(b3, ace); game.run(1500);
  assert.equal(engine.scene.best?.kind, 'multi');
  for (let k = 0; k < 40; k++) {
    engine.world.setBlock(at.x, at.y + (k % 3), at.z, STONE); engine.recordBlockChange(at.x, at.y + (k % 3), at.z, STONE);
    game.run(300);
  }
  game.kill(b4, pal); game.run(2000);
  assert.equal(engine.scene.best.value, 3, 'a single kill does not replace the triple');
  assert.ok(engine.scene.journal.length < 4 * 5000 && engine.scene.frames.length * TICK_MS * SCENE.everyTicks < SCENE.ringMs + 50, 'bounded recording');
  assert.equal(engine.scene.poses.byteLength, engine.scene.frames.length * 64 * 17 * 4);
  assert.equal(game.scenes().length, 0, 'nothing leaves the room during the match');
  assert.ok(sent.every(m => m.match?.scene === undefined));

  game.finish(); game.run(TICK_MS);
  const plan = game.last().match.scene;
  assert.equal(game.last().match.phase, 'post');
  assert.ok(plan && game.scenes().length === 0, 'the first tick of the result already names the scene');
  game.run(4000);
  assert.equal(game.scenes().length, 1, 'sent once');
  const order = sent.indexOf(game.scenes()[0]);
  assert.ok(sent[order - 1].match.phase === 'post' && sent[order - 1].now >= plan.from);
  assert.ok(game.last().match.scene.until - plan.from >= 5000 && game.last().match.scene.until - plan.from <= 9000, 'five to eight seconds');
  assert.ok(!engine.scene.best && engine.scene.journal.length === 0, 'nothing is kept after it is sent');

  // Over the wire and into the killcam's frames.
  const text = JSON.stringify(game.scenes()[0]);
  assert.ok(text.length < SCENE.maxBytes);
  const base = new KillcamTerrain(engine.world.serializeWorld());
  assert.equal(base.getBlock(at.x, at.y, at.z), STONE);
  const clip = sceneClip(JSON.parse(text), { base });
  assert.deepEqual([clip.scene.name, clip.scene.deed, clip.scene.still, clip.killer], ['ACE', 'TRIPLE KILL', false, 'ace']);
  assert.ok(clip.end - clip.start >= 4500 && clip.end - clip.start <= 8000);
  assert.equal(clip.terrain.getBlock(at.x, at.y, at.z), PLANK, 'the terrain of the scene, not of today');
  const broken = clip.frames.findIndex(frame => frame.terrain.some(change => change.i === index));
  assert.ok(broken > 0 && clip.frames[broken].terrain[0].before === PLANK && clip.frames[broken].terrain[0].v === 0);
  let compared = 0;
  for (const frame of clip.frames) for (const row of poses.get(frame.time) ?? []) {
    const played = frame.players.find(p => p.id === row.id);
    // Those far from the scene are left out, never the ones it is about.
    if (!played && ['pal', 'b4'].includes(row.id)) continue;
    assert.ok(played, `${row.id} is in the clip`);
    assert.ok(Math.abs(played.x - row.x) <= 0.0051 && Math.abs(played.yaw - row.yaw) <= 0.00051);
    assert.deepEqual([played.state, played.weapon, played.hp, played.team], [row.state, row.weapon, row.hp, row.team]);
    compared++;
  }
  assert.ok(compared > 100);
  assert.deepEqual(clip.frames.flatMap(frame => frame.events).filter(e => e.kind === 'kill').map(e => e.victim), ['b1', 'b2', 'b3']);
  assert.ok(sampleKillcam(clip, clip.start + 1000, clip.start).players.has('ace'));

  // The next match starts clean.
  engine.mode.policy.reset(); game.run(200);
  assert.equal(game.last().match.scene, undefined);
  assert.equal(engine.scene.done, false);
}

// --- a dull match, a mode without scenes, humans before bots, too much changed ground ---
{
  const dull = room();
  dull.run(1000); dull.kill(dull.bravo[0], dull.alpha[0]); dull.run(6000); dull.finish(); dull.run(3000);
  assert.equal(dull.scenes().length, 0);
  assert.equal(dull.last().match.scene, undefined, 'no moment, no wait: the result shows at once');

  assert.equal(room({ mode: 'duel' }).engine.scene, null);

  const close = room({ bots: ['pal'] });
  const { engine, alpha: [ace, pal], bravo } = close;
  close.run(3000);
  for (const p of [ace, pal, ...bravo]) p.spawnProtectedUntil = 0;
  close.kill(bravo[0], pal, 200); close.run(2500);
  assert.equal(engine.scene.best.name, 'pal');
  close.kill(bravo[1], ace, 180); close.run(2500);
  assert.equal(engine.scene.best.name, 'ACE', 'a player is preferred over a bot when it is close');
  const [point] = engine.scene.best.points, { sx, sz } = engine.world.dimensions;
  const inside = (at, size) => Math.max(15, Math.min(size - 16, Math.floor(at)));
  for (let k = 0; k <= SCENE.maxChangedCells && engine.scene.best; k++) {
    engine.scene.cellChanging((((k / 900) | 0) * sz + inside(point.z, sz) + ((k / 30 | 0) % 30) - 15) * sx + inside(point.x, sx) + (k % 30) - 15, STONE, null);
  }
  assert.ok(!engine.scene.best, 'a scene whose ground is gone is given up');
}

// --- the last kill, a defuse at the last second, a hull taken on foot, a collapse ---
{
  const last = room();
  last.engine.mode.policy.rules = { ...last.engine.mode.policy.rules, scoreLimit: 1 };
  last.run(5000); last.kill(last.bravo[0], last.alpha[0]); last.run(4000);
  assert.equal(last.scenes()[0]?.kind, 'final');

  const { engine, alpha: [ace], bravo } = last;
  const probe = Object.create(MatchSceneRecorder.prototype);
  const got = [];
  Object.assign(probe, { engine, chains: new Map(), pending: null, best: null });
  probe.consider = moment => got.push(moment.merits.filter(m => m[2] > 0));
  probe.judge({ now: 1000, events: [{ kind: 'vehicle_destroyed', vehicleId: 'v1', vehicleType: 'tank', team: 'bravo', pos: [1, 1, 1], attacker: 'ace', crewKilled: 2 }] });
  probe.judge({ now: 2000, events: bravo.slice(0, 3).map(b => ({ kind: 'kill', killer: '', victim: b.id, w: 'collapse' })) });
  assert.deepEqual(got[0], [['hull', 'tank', 80]]);
  assert.deepEqual(got.at(-1), [['collapse', 3, 85]]);
  ace.vehicleId = 'x'; got.length = 0;
  probe.judge({ now: 3000, events: [{ kind: 'vehicle_destroyed', vehicleId: 'v1', vehicleType: 'tank', team: 'bravo', pos: [1, 1, 1], attacker: 'ace', crewKilled: 1 }] });
  assert.equal(got.length, 0, 'only a hull destroyed on foot counts');
}

// --- S&D's own defuse, in the round that ends the match -----------------------
{
  const { engine, alpha: [ace], bravo, run, scenes } = room({ mode: 'snd' }), { policy } = engine.mode;
  for (let i = 0; i < 80 && policy.phase !== 'live'; i++) run(500);
  assert.equal(policy.phase, 'live');
  const site = policy.mapMeta.sites[0], planter = policy.attackers === 'bravo' ? bravo[0] : ace;
  const defuser = planter === ace ? bravo[0] : ace, team = policy.teamFor(defuser);
  policy.scores[team] = policy.rules.roundWins - 1;
  policy._objective.plantBomb(planter, site.id);
  run(3000);
  policy.bomb.explodeAt = engine.now + 400;
  policy._objective.updateInteractions = () => defuser.id;
  run(3000);
  const [scene] = scenes();
  assert.deepEqual([scene.kind, scene.actor, scene.view], ['defuse', defuser.id, 'still']);
  assert.ok(scene.value > 0.3 && scene.value <= 0.4);
}

// --- on the client: the result waits for the scene, skipping or a vote ends it for this player only ---
{
  const game = room();
  game.run(5000); facing(game.alpha[0], game.bravo[0]);
  for (const b of game.bravo.slice(0, 3)) game.kill(b, game.alpha[0]);
  game.run(1500); game.finish(); game.run(1500);
  const [message] = game.scenes(), match = game.last().match, { from, until } = match.scene;
  const client = (options = {}) => {
    const killcam = { history: { terrain: null }, clip: null, play(clip) { this.clip = clip; return true; }, stop() { this.clip = null; },
      plays(clip) { return !!clip && this.clip === clip; } };
    return { killcam, scene: new MatchScene({ killcam, ...options }) };
  };
  const { killcam, scene } = client();
  assert.equal(scene.receive(message), false, 'no scene without a finished match');
  assert.equal(scene.holds(match, from - 500), true);
  assert.equal(scene.receive(message), true);
  assert.equal(scene.holds(match, from + 1000), true);
  killcam.stop();
  assert.equal(scene.holds(match, from + 1200), false, 'skipped: straight to the result');
  assert.equal(scene.receive(message), false);
  const voted = client();
  voted.scene.holds(match, from); voted.scene.receive(message);
  assert.equal(voted.scene.holds({ ...match, phaseEndsAt: from + 1000 + SCENE.resultMs + 100 }, from + 1000), true);
  assert.equal(voted.scene.holds({ ...match, phaseEndsAt: from + 1000 + SCENE.resultMs - 100 }, from + 1000), false, 'the result comes before the next match');
  const ballot = client();
  ballot.scene.holds(match, from); ballot.scene.receive(message);
  assert.equal(ballot.scene.holds({ ...match, continuation: { maps: ['foundry'] }, phaseEndsAt: from + 1000 + SCENE.voteMs - 100 }, from + 1000), false, 'and leaves time to vote for its map');
  assert.equal(voted.killcam.clip, null);
  const late = client();
  assert.equal(late.scene.holds(match, from + 200), true);
  assert.equal(late.scene.holds(match, from + 1600), false, 'a clip that never came is not waited for');
  assert.equal(client().scene.holds(match, until + 1), false);
  assert.equal(client().scene.holds({ phase: 'post' }, 5), false, 'a server without scenes');
  const calm = client({ reducedMotion: () => true });
  calm.scene.holds(match, from); calm.scene.receive(message);
  assert.ok(calm.killcam.clip.scene.still && calm.killcam.clip.killer === null, 'reduced motion: a still camera');
  calm.scene.receive({ t: 'scene', v: 1, time: '?' });
  const wall = standingView([0, 5, 0, 4], { raycast: (o, d) => (d.x > 0 ? { t: 0.5 } : null), from: { x: 8, z: 0 } });
  assert.ok(wall.x < 0.5, 'the still camera stands where the view is free');
  const look = { x: -Math.sin(wall.yaw) * Math.cos(wall.pitch), y: Math.sin(wall.pitch), z: -Math.cos(wall.yaw) * Math.cos(wall.pitch) };
  const far = Math.hypot(wall.x, 5 - wall.y, wall.z);
  assert.ok((look.x * -wall.x + look.y * (5 - wall.y) + look.z * -wall.z) / far > 0.999, 'and looks at it');
}
console.log('Match scene: picking, terrain, size, wire, timing and skipping hold.');

/** CPU time (not wall clock: the machine may be busy) of the recorder inside a full Conquest room of bots. */
async function cost() {
  const { attachBots } = await import('../server/bots.js');
  const { createMapState, getMapMeta } = await import('../shared/worlddata.js');
  const engine = new GameEngine({ mode: 'conquest', world: createMapState('frontier'), mapMeta: getMapMeta('frontier') });
  attachBots(engine, 32);
  const { scene } = engine, record = scene.record.bind(scene), turn = () => new Promise(resolve => setImmediate(resolve));
  const cpu = (work) => { const from = process.threadCpuUsage(); work(); const { user, system } = process.threadCpuUsage(from); return (user + system) / 1000; };
  let own = 0, most = 0, room = 0, edits = 0;
  scene.record = (snapshot) => {
    let result; const ms = cpu(() => { result = record(snapshot); });
    own += ms; most = Math.max(most, ms); edits += snapshot.blocks.length;
    return result;
  };
  for (let i = 0; i < 600; i++) { engine.step(TICK_MS); if (i % 20 === 0) await turn(); }
  own = most = edits = 0;
  const ticks = 900;
  for (let i = 0; i < ticks; i++) { room += cpu(() => engine.step(TICK_MS)); if (i % 20 === 0) await turn(); }
  let idle = 0;
  for (let i = 0; i < ticks; i++) idle += cpu(() => {});
  const perTick = (own - idle) / ticks;
  console.log(`32 players, ${engine.vehicles.snapshot().length} hulls, ${edits} voxel edits in ${ticks} ticks:`
    + ` ${perTick.toFixed(4)} ms per tick (most ${most.toFixed(2)} ms) of ${(room / ticks).toFixed(2)} ms`);
  console.log(`ring ${((scene.poses.byteLength) / 1e6).toFixed(2)} MB of poses, ${(scene.journal.length / 4)} edits remembered`);

  // The largest clip: three kills in the thickest crowd.
  const alive = [...engine.entities.values()].filter(e => e.state === 'alive');
  const near = e => alive.filter(o => Math.hypot(o.x - e.x, o.z - e.z) < SCENE.bodyRadius).length;
  const actor = alive.filter(e => e.vehicleId == null).sort((a, b) => near(b) - near(a))[0];
  const foes = alive.filter(e => engine.mode.isEnemy(actor, e) && e.vehicleId == null)
    .sort((a, b) => Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(b.x - actor.x, b.z - actor.z)).slice(0, 5);
  scene.best = scene.pending = null;
  for (const foe of foes) { engine.killPlayer(foe, actor, 'rifle', false, { dist: 20 }); for (let i = 0; i < 40; i++) engine.step(TICK_MS); }
  for (let i = 0; i < 80; i++) engine.step(TICK_MS);
  assert.ok(scene.best, 'the forced moment was cut');
  const crowd = near(actor);
  let message;
  const steps = [], parts = scene.parts(scene.best);
  for (let done = false; !done;) steps.push(cpu(() => { ({ done } = parts.next()); }));
  steps.push(cpu(() => { message = scene.message(scene.best); }));
  const { gzipSync } = await import('node:zlib');
  console.log(`clip with ${message.bodies.length} bodies, ${message.hulls.length} hulls, ${message.events.length} events (${crowd} players near):`
    + ` ${(scene.bytes / 1000).toFixed(1)} KB, ${(gzipSync(JSON.stringify(message)).length / 1000).toFixed(1)} KB compressed, written over ${steps.length} ticks, ${steps.reduce((a, b) => a + b).toFixed(1)} ms, at most ${Math.max(...steps).toFixed(1)} ms in one`);
  assert.ok(perTick <= 0.05, 'at most 0.05 ms per tick');
  assert.ok(scene.bytes <= SCENE.maxBytes);
}
