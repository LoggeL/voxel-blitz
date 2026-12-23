// The vote for the next map, the move on the same sockets, and Quick Play per mode.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { LobbyManager } from '../server/lobby.js';
import { RoundContinuation } from '../server/modes/round-continuation.js';
import { parseAdmissionFrame } from '../server/protocol/admission.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { MAP_VOTE, SAME_MAP, eligibleMaps, leadingMap, mapBallot } from '../shared/map-vote.js';
import { MODE_IDS, isModeMapCompatible } from '../shared/modes.js';
import { lobbyCapacity } from '../shared/lobby-limits.js';
import { QUICK_PLAY, QUICK_PLAY_IDS } from '../shared/quick-play.js';

// Rules: only maps the mode and the players fit on, never the current one, the played ones last.
for (const mode of MODE_IDS) for (const id of eligibleMaps({ gameMode: mode, map: 'foundry', humans: 9 })) {
  assert.ok(id !== 'foundry' && id !== 'longwatch' && isModeMapCompatible(mode, id) && lobbyCapacity(mode, id) >= 9, `${mode} on ${id}`);
}
assert.deepEqual(eligibleMaps({ gameMode: 'conquest', map: 'longwatch', humans: 1 }), [], 'Invasion has one map');
const random = () => 0;
assert.deepEqual(mapBallot({ gameMode: 'conquest', map: 'fjord', humans: 2, random }).sort(), ['frontier', 'redrock']);
const recent = ['depot', 'harbor', 'canyon'];
const ballot = mapBallot({ gameMode: 'tdm', map: 'foundry', humans: 2, recent, random });
assert.equal(ballot.length, MAP_VOTE.choices);
assert.ok(!ballot.some(id => recent.includes(id)), 'maps just played wait their turn');
assert.equal(leadingMap(['depot', 'harbor'], []), SAME_MAP);
assert.equal(leadingMap(['depot', 'harbor'], ['harbor', 'same', 'depot', 'harbor']), 'harbor');
assert.equal(leadingMap(['depot', 'harbor'], ['harbor', 'depot', 'same']), 'depot', 'a tie goes to the entry further left');

// The ballot: a vote approves, can change, and leaves with its player.
{
  let now = 0;
  const people = new Map(['a', 'b', 'c', 'd', 'e'].map(id => [id, { id }]));
  const vote = new RoundContinuation(people, () => now, () => null, () => ['depot', 'harbor']);
  vote.begin(); vote.sync();
  assert.equal(vote.approve('a', vote.id, 'nuketown'), false, 'only maps on offer');
  assert.equal(vote.approve('a', vote.id, 'depot'), true);
  assert.equal(vote.endsAt, null);
  vote.approve('b', vote.id, 'harbor');
  assert.equal(vote.endsAt, MAP_VOTE.countdownMs);
  assert.equal(vote.nextMap, 'depot');
  vote.approve('a', vote.id, 'harbor');
  assert.equal(vote.nextMap, 'harbor', 'a vote can change until the end');
  assert.deepEqual(vote.snapshot().mapVotes, { a: 'harbor', b: 'harbor' });
  people.delete('a'); vote.sync();
  assert.deepEqual(vote.snapshot().mapVotes, { b: 'harbor' });
  now = 1000;
  for (const id of ['c', 'd', 'e']) vote.approve(id, vote.id, SAME_MAP);
  assert.equal(vote.nextMap, null);
  assert.equal(vote.endsAt, now + MAP_VOTE.allVotedMs, 'everybody voted: no point in waiting');
}

// Admission: strict, optional fields.
assert.equal(parseAdmissionFrame({ t: 'join', name: 'A', bots: 0 }).quick, 'fun');
assert.equal(parseAdmissionFrame({ t: 'join', name: 'A', bots: 0, quick: 'conquest', mapVote: true }).quick, 'conquest');
assert.equal(parseAdmissionFrame({ t: 'join', name: 'A', bots: 0, quick: 'snd' }), null);
assert.equal(parseAdmissionFrame({ t: 'join', name: 'A', lobby: 'ABCDE', quick: 'fun' }), null);
assert.equal(parseAdmissionFrame({ t: 'join', name: 'A', bots: 0, mapVote: 1 }), null);

const closed = [];
const manager = new LobbyManager({
  sendJson(meta, msg) { meta.net?._onText(JSON.stringify(msg)); return true; },
  sendFrame(meta, bytes) { meta.net?._onTickData(bytes); return true; },
  closeClient(meta, code) { closed.push([meta.id, code]); },
});
const person = (id, mapVote = true) => {
  const net = new NetClient(), meta = { id, mapVote, net, maps: 0, lobbies: [] };
  net._sendJson = () => true;
  net._startPing = () => {};
  net.onMap = () => { meta.maps++; };
  net.on('lobby', state => meta.lobbies.push(state.phase));
  return meta;
};
const finish = room => { room.engine.mode.policy._finishMatch('alpha'); return room.engine.mode.matchSnapshot().continuation; };
const pass = async room => { room.engine.now = room.engine.mode.phaseEndsAt; room.engine.mode.tick(); await delay(0); await delay(0); };

try {
  const host = person('host'), guest = person('guest');
  assert.equal(await manager.create(host, 'Host', 4, 'tdm', 'foundry'), true);
  const { room } = host, { code } = room;
  assert.equal(await manager.join(guest, 'Guest', code), true);
  manager.setTeam(host, 'guest', 'alpha');
  manager._startRoom(room); manager._broadcastLobbyState(room);
  const teams = [host, guest].map(meta => room.engine.mode.teamFor(meta.id));

  // Same map: the engine stays.
  let engine = room.engine, vote = finish(room);
  assert.equal(vote.maps.length, MAP_VOTE.choices);
  manager.approveContinuation(host, vote.id, SAME_MAP);
  await pass(room);
  assert.equal(room.engine, engine);
  assert.equal(room.engine.mode.phase, 'live');

  // Another map: new arena, same room, sockets, teams and host; the client forgets the old arena only.
  vote = finish(room);
  host.net.latestSnapshots.push({}); Object.assign(host.net._first, { read: 7, base: {} });
  const second = host.net._second = { closed: false, close() { this.closed = true; } }; host.net._tickNumber = 900;
  const mapsBefore = host.maps;
  manager.approveContinuation(host, vote.id, vote.maps[1]);
  manager.approveContinuation(guest, vote.id, vote.maps[1]);
  await pass(room);
  assert.notEqual(room.engine, engine);
  assert.deepEqual([room.map, room.phase, room.code, room.host], [vote.maps[1], 'live', code, 'host']);
  assert.deepEqual([host, guest].map(meta => room.engine.mode.teamFor(meta.id)), teams);
  assert.equal([...room.engine.entities.values()].filter(entity => entity.bot).length, 4);
  assert.deepEqual(host.lobbies.slice(-2), ['waiting', 'live']);
  assert.equal(host.maps, mapsBefore + 1);
  assert.deepEqual([host.net.id, host.net.welcome.map], ['host', vote.maps[1]]);
  assert.ok(host.net._first.read >= 7, 'the socket keeps its counters');
  assert.ok(second.closed && host.net._second !== second && host.net._tickNumber !== 900, 'the second line opens anew with the new map');
  assert.ok(host.net.latestSnapshots.every(snapshot => snapshot.match), 'nothing of the old arena is left');
  assert.deepEqual(room.recentMaps, ['foundry']);

  // A page without the feature in the room: the plain approval as before.
  const old = person('old', false);
  assert.equal(await manager.join(old, 'Old', code), true);
  vote = finish(room);
  assert.equal(vote.maps, undefined);
  assert.equal(vote.countdownMs, 5000);
  manager.leave(old);

  // A map that cannot be built keeps the match on the old one.
  engine = room.engine;
  const { error } = console; console.error = () => {};
  manager.prepareMap = () => { throw new Error('test'); };
  room.moving = true; await manager._nextArena(room, 'depot');
  console.error = error;
  manager.prepareMap = () => null;
  assert.deepEqual([room.engine, room.phase, room.moving], [engine, 'live', false]);

  // Quick Play: one room per mode, the fuller one first, as many bots as the mode asks for.
  for (const id of QUICK_PLAY_IDS) {
    const { gameMode, population, maps } = QUICK_PLAY[id];
    for (const map of maps) assert.ok(isModeMapCompatible(gameMode, map), `${id} on ${map}`);
    if (id === 'conquest' || id === 'invasion') continue; // battlefields: covered by their own lobby tests
    const first = person(`${id}-1`), second = person(`${id}-2`);
    assert.equal(manager.quickPlay(first, 'First', 0, id), true);
    assert.equal(manager.quickPlay(second, 'Second', 0, id), true);
    assert.equal(first.room, second.room, `${id} players meet`);
    assert.deepEqual([first.room.quick, first.room.gameMode, first.room.members.size + first.room.bots], [id, gameMode, population]);
  }
  assert.deepEqual(manager.quickPlayers(), { fun: 2, tdm: 2 });
  const rooms = manager.rooms.size;
  assert.equal(manager.quickPlay({ ...person('stale'), clientContract: 1 }, 'Stale', 0, 'conquest'), false);
  assert.equal(manager.rooms.size, rooms, 'a refused player leaves no empty room behind');
} finally { manager.stop(); }
console.log('Map vote: ballot rules, approval by vote, same-socket arena change, old pages, Quick Play per mode passed.');
