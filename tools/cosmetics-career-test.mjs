import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { CAREER_CATALOG, careerItemState, careerView, cosmeticLoadout, normalizeCosmeticLoadout,
  equipCareerItem, reconcileCareerUnlocks, defaultCosmeticLoadout, EQUIPPABLE_SLOTS, PROFILE_SLOTS, xpForLevel, MASTERY_TIERS, masteryTier,
  masteryScore, combatScore, arsenalCount } from '../shared/career.js';
import { WEAPON_IDS } from '../shared/combatmath.js';
import { emptyProfile, validateProfile, normalizeCareerProgress, applyCareerProgress, masteryView } from '../server/persistence/career-profile.js';
import { CareerService } from '../server/career.js';
import { GameEngine } from '../server/game.js';

const directory = mkdtempSync(path.join(tmpdir(), 'vb-cosmetics-career-'));
const id = () => randomBytes(32).toString('hex');
let career = new CareerService({ directory });
const legacy = { xp: 19600, credits: 87, kills: 1500, matches: 23,
  owned: ['amber', 'rookie', 'arctic'], equipped: { theme: 'arctic', title: 'rookie' } };
const oldLoadout = { optic: 'scope2', grip: 'vertical', counter: 'stattrak' };
const oldMastery = { kills: 2498, headshots: 91, botKills: 8 };
const oldSlotProfile = { ...emptyProfile(), xp: xpForLevel(20), kills: 2506, pvpKills: 2498,
  mastery: { vanguard: oldMastery }, owned: ['amber', 'rookie', 'vanguard', 'mastery-vanguard-3', 'mastery-vanguard-master'],
  equipped: { theme: 'amber', title: 'vanguard', nameplate: 'mastery-vanguard-3',
    weaponAttachments: { vanguard: oldLoadout }, weaponSkins: { vanguard: 'standard' } } };
try {
  const guest = id();
  writeFileSync(path.join(directory, `${guest}.json`), JSON.stringify(legacy));
  const migrated = career.profile(guest);
  for (const key of ['xp', 'kills', 'matches']) assert.equal(migrated[key], legacy[key]);
  assert.equal(migrated.credits, undefined, 'the dead currency never survives a read');
  assert.equal(migrated.equipped.theme, 'arctic');
  assert.deepEqual(migrated.mastery, {}, 'historical kills cannot be invented as weapon attribution');
  assert.equal(migrated.pvpKills, 0);
  assert.equal(migrated.wins, 0);
  assert.ok(migrated.owned.includes('ignition') && migrated.owned.includes('arcade'), 'old profiles receive earned level rewards');
  assert.ok(!migrated.owned.includes('rifle-overdrive'), 'legacy level alone does not grant mastery rewards');

  const veteran = id();
  const veteranFile = path.join(directory, `${veteran}.json`);
  writeFileSync(veteranFile, JSON.stringify(oldSlotProfile));
  const carried = career.profile(veteran);
  assert.deepEqual(carried.mastery, { selvedge: oldMastery });
  assert.deepEqual(carried.equipped.weaponAttachments, { quarry: oldLoadout });
  assert.deepEqual(carried.equipped.weaponSkins, { quarry: 'standard' });
  assert.equal(carried.equipped.nameplate, 'mastery-selvedge-3');
  assert.equal(carried.equipped.title, 'vanguard');
  assert.ok(carried.owned.includes('mastery-selvedge-master'));
  assert.deepEqual(validateProfile(carried), carried, 'reading a migrated profile twice never duplicates progress');
  assert.equal(validateProfile({ ...oldSlotProfile, equipped: { ...oldSlotProfile.equipped, title: 'mastery-vanguard-master' } })
    .equipped.title, 'mastery-selvedge-master');
  const later = { kills: 2, headshots: 1, botKills: 3 };
  const totals = { kills: 2500, headshots: 92, botKills: 11 };
  assert.deepEqual(normalizeCareerProgress({ mastery: { vanguard: oldMastery, selvedge: later } }).mastery, { selvedge: totals });
  assert.throws(() => validateProfile({ ...oldSlotProfile, mastery: { vanguard: oldMastery, selvedge: { kills: 0, headshots: 1 } } }), /mastery/);
  assert.throws(() => normalizeCareerProgress({ mastery: { vanguard: { kills: Number.MAX_SAFE_INTEGER, headshots: 0 }, selvedge: later } }), /mastery/);
  assert.deepEqual(masteryView(carried.mastery), {}, 'retired kills never appear on a live counter');
  for (const weapon of ['mgl', 'selvedge', 'vanguard']) {
    assert.throws(() => career.applyProgress(veteran, { xp: 20, mastery: { [weapon]: later } }), /mastery/);
    assert.equal(carried.xp, oldSlotProfile.xp, 'a retired weapon cannot earn a fresh reward');
  }
  career.applyProgress(veteran, { mastery: { quarry: later } });
  career.flush();
  assert.deepEqual(JSON.parse(readFileSync(veteranFile, 'utf8')).mastery, { selvedge: oldMastery, quarry: later });
  assert.deepEqual(masteryView(carried.mastery), { quarry: { kills: 2, headshots: 1 } }, 'QUARRY StatTrak starts fresh');

  // Both retired weapons qualified for the last two places on an arsenal
  // milestone. Neither credit can disappear or pay out again on QUARRY.
  const mixed = { ...oldSlotProfile, kills: 37500, pvpKills: 37500,
    mastery: { ...Object.fromEntries(WEAPON_IDS.slice(0, 13).map(weapon => [weapon, oldMastery])),
      vanguard: oldMastery, selvedge: later, mgl: oldMastery },
    owned: [...oldSlotProfile.owned, 'mastery-selvedge-3', 'mastery-mgl-3', 'mastery-mgl-master', 'armsmaster', 'nameplate-arsenal'],
    equipped: { ...oldSlotProfile.equipped, title: 'armsmaster', nameplate: 'nameplate-arsenal',
      weaponAttachments: { ...oldSlotProfile.equipped.weaponAttachments, selvedge: oldLoadout, mgl: { ...oldLoadout, optic: 'reflex' } } } };
  const history = validateProfile(mixed);
  assert.equal(arsenalCount(history, 'master'), 15);
  assert.equal(careerItemState(history, 'armsmaster').status, 'equipped');
  assert.equal(cosmeticLoadout(history).nameplate, 'nameplate-arsenal');
  assert.equal(history.owned.filter(item => item === 'mastery-selvedge-3').length, 1, 'aliased grants deduplicate');
  assert.ok(!history.owned.some(item => item.startsWith('mastery-quarry-')));
  assert.deepEqual(history.mastery.selvedge, totals);
  assert.deepEqual(history.mastery.mgl, oldMastery);
  assert.deepEqual(history.equipped.weaponAttachments, { quarry: mixed.equipped.weaponAttachments.mgl });
  assert.deepEqual(validateProfile(history), history);
  for (const key of ['kills', 'pvpKills', 'xp', 'matches', 'wins']) assert.equal(history[key], mixed[key]);
  for (const weapon of ['mgl', 'selvedge']) {
    equipCareerItem(history, `mastery-${weapon}-master`);
    equipCareerItem(history, `mastery-${weapon}-3`);
    assert.equal(cosmeticLoadout(history).nameplate, `mastery-${weapon}-3`, 'earned veteran cosmetics stay wearable');
    assert.equal(validateProfile(history).equipped.title, `mastery-${weapon}-master`);
    assert.equal(careerItemState(history, `mastery-${weapon}-1`).status, 'locked', 'no new grants for retired weapons');
    assert.throws(() => equipCareerItem(history, `mastery-${weapon}-1`), /not been unlocked/);
    const forgedHistory = { ...history, mastery: { ...history.mastery, [weapon]: later } };
    assert.equal(cosmeticLoadout(forgedHistory).nameplate, 'standard', 'retired grants still require the earned score');
    assert.throws(() => equipCareerItem(forgedHistory, `mastery-${weapon}-master`), /not been unlocked/);
  }
  const setup = weaponAttachments => validateProfile({ ...mixed, equipped: { ...mixed.equipped, weaponAttachments } }).equipped.weaponAttachments;
  assert.deepEqual(setup({ ...mixed.equipped.weaponAttachments, quarry: oldLoadout }), { quarry: oldLoadout });
  assert.deepEqual(setup({ selvedge: { ...oldLoadout, optic: 'scope4' } }), { quarry: { ...oldLoadout, optic: 'standard' } });
  assert.throws(() => validateProfile({ ...mixed, equipped: { ...mixed.equipped,
    weaponSkins: { quarry: 'standard', mgl: 'rifle-overdrive' } } }), /cosmetics/);

  const complete = () => {
    const profile = emptyProfile();
    profile.xp = xpForLevel(100);
    profile.pvpKills = 10000;
    profile.kills = 10000;
    profile.mastery = Object.fromEntries(WEAPON_IDS.map(weapon => [weapon, { kills: 10000, headshots: 0 }]));
    return profile;
  };
  // Every mastery tier boundary, reached by human kills alone and by bot kills at a quarter weight.
  assert.deepEqual(MASTERY_TIERS.map(tier => tier.score), [50, 250, 1000, 2500]);
  for (const item of CAREER_CATALOG.filter(item => item.masteryTier)) {
    const target = masteryTier(item.masteryTier).score;
    for (const [short, enough] of [[{ kills: target - 1, headshots: 0 }, { kills: target, headshots: 0 }],
      [{ kills: target - 50, headshots: 0, botKills: 199 }, { kills: target - 50, headshots: 0, botKills: 200 }]]) {
      const profile = complete();
      profile.mastery[item.weapon] = short;
      assert.equal(masteryScore(short), target - 1);
      reconcileCareerUnlocks(profile);
      assert.ok(!profile.owned.includes(item.id), `${item.id} needs its exact tier`);
      profile.mastery[item.weapon] = enough;
      reconcileCareerUnlocks(profile);
      assert.ok(profile.owned.includes(item.id), `${item.id} opens at ${target}`);
      assert.equal(careerItemState(profile, item).eligible, true);
      assert.equal(profile.credits, undefined, 'rewards never involve a currency');
      assert.equal(reconcileCareerUnlocks(profile).length, 0, 'grants are idempotent');
      equipCareerItem(profile, item);
      assert.equal(careerItemState(profile, item).equipped, true, `${item.id} can be equipped`);
    }
  }
  assert.equal(masteryScore({ kills: 200, headshots: 0, botKills: 199 }), 249, 'bot kills weigh a quarter, rounded down');
  assert.equal(masteryScore({ kills: 200, headshots: 0, botKills: 200 }), 250);
  // Revenant: combat score counts PvP kills plus a quarter of the rest.
  const revenant = complete();
  Object.assign(revenant, { pvpKills: 9000, kills: 9000 + 3999 });
  assert.equal(combatScore(revenant), 9999);
  reconcileCareerUnlocks(revenant);
  assert.ok(!revenant.owned.includes('revenant'), 'revenant needs 10,000 combat score');
  revenant.kills++;
  assert.equal(combatScore(revenant), 10000);
  reconcileCareerUnlocks(revenant);
  assert.ok(revenant.owned.includes('revenant'), 'revenant opens at 10,000 combat score');
  // Arsenal: five weapons at SPECIALIST.
  const arsenal = { ...emptyProfile(), mastery: Object.fromEntries(WEAPON_IDS.slice(0, 4).map(weapon => [weapon, { kills: 250, headshots: 0 }])) };
  arsenal.mastery[WEAPON_IDS[4]] = { kills: 249, headshots: 0 };
  assert.equal(arsenalCount(arsenal, 'specialist'), 4);
  reconcileCareerUnlocks(arsenal);
  assert.ok(!arsenal.owned.includes('armorer'), 'armorer needs five SPECIALIST weapons');
  assert.equal(careerItemState(arsenal, 'armorer').requirements[1].current, 4);
  arsenal.mastery[WEAPON_IDS[4]] = { kills: 249, headshots: 0, botKills: 4 };
  assert.equal(arsenalCount(arsenal, 'specialist'), 5);
  reconcileCareerUnlocks(arsenal);
  assert.ok(arsenal.owned.includes('armorer'), 'armorer opens at five SPECIALIST weapons');
  equipCareerItem(arsenal, 'armorer');
  assert.equal(careerItemState(arsenal, 'armorer').equipped, true, 'the arsenal callsign can be equipped');
  assert.equal(validateProfile(arsenal).equipped.title, 'armorer', 'an equipped mastery callsign survives validation');
  assert.ok(!arsenal.owned.includes('nameplate-arsenal') && !arsenal.owned.includes('armsmaster'));

  // botKills round-trips through validation and the shared progress merge; kills stay human-only.
  const withBots = validateProfile({ ...emptyProfile(), mastery: { rifle: { kills: 5, headshots: 2, botKills: 7 }, smg: { kills: 1, headshots: 0 } } });
  assert.deepEqual(withBots.mastery, { rifle: { kills: 5, headshots: 2, botKills: 7 }, smg: { kills: 1, headshots: 0 } });
  const granted = [];
  applyCareerProgress(withBots, normalizeCareerProgress({ xp: 10, kills: 1, mastery: { rifle: { kills: 0, headshots: 0, botKills: 1 }, smg: { kills: 1, headshots: 1 } } }), granted);
  assert.deepEqual(withBots.mastery, { rifle: { kills: 5, headshots: 2, botKills: 8 }, smg: { kills: 2, headshots: 1 } });
  assert.deepEqual(granted, [], 'a small reward grants nothing');
  applyCareerProgress(withBots, normalizeCareerProgress({ xp: 100 }), granted);
  assert.deepEqual(granted, ['optic-reflex', 'arctic', 'pathfinder'], 'newly granted ids are reported');
  assert.deepEqual(masteryView(withBots.mastery), { rifle: { kills: 5, headshots: 2 }, smg: { kills: 2, headshots: 1 } }, 'the welcome mastery stays human-only');
  assert.throws(() => normalizeCareerProgress({ mastery: { rifle: { kills: 0, headshots: 0, botKills: 1.5 } } }), /mastery/);
  assert.throws(() => applyCareerProgress(validateProfile({ ...emptyProfile(), mastery: { rifle: { kills: 0, headshots: 0, botKills: Number.MAX_SAFE_INTEGER } } }),
    normalizeCareerProgress({ mastery: { rifle: { kills: 0, headshots: 0, botKills: 1 } } })), /exceeds/);

  const rifle = CAREER_CATALOG.find(item => item.id === 'rifle-overdrive');
  assert.throws(() => career.equip(guest, rifle.id), /not been unlocked/);
  career.applyProgress(guest, { pvpKills: 249, mastery: { rifle: { kills: 249, headshots: 47 } } });
  assert.ok(!career.profile(guest).owned.includes(rifle.id));
  career.applyProgress(guest, { pvpKills: 1, mastery: { rifle: { kills: 1, headshots: 1 } } });
  assert.ok(career.profile(guest).owned.includes(rifle.id));
  const equipped = career.equip(guest, rifle.id);
  assert.equal(equipped.equipped.weaponSkins.rifle, rifle.id);
  equipped.mastery.rifle.kills = 0;
  equipped.equipped.weaponSkins.rifle = 'forged';
  assert.equal(career.profile(guest).mastery.rifle.kills, 250, 'views do not mutate authoritative mastery');
  assert.equal(career.profile(guest).equipped.weaponSkins.rifle, rifle.id);
  assert.throws(() => validateProfile({ ...careerView(career.profile(guest)), equipped: { ...career.profile(guest).equipped,
    weaponSkins: { revolver: rifle.id } } }), /cosmetics/, 'wrong weapon slots are rejected in persistence');
  const forged = { ...emptyProfile(), owned: ['amber', 'rookie', rifle.id], equipped: { ...emptyProfile().equipped, weaponSkins: { rifle: rifle.id } } };
  assert.throws(() => equipCareerItem(forged, rifle), /not been unlocked/);
  assert.deepEqual(cosmeticLoadout(forged), defaultCosmeticLoadout(), 'forged ownership cannot bypass earned gates');
  assert.deepEqual(normalizeCosmeticLoadout({ weaponSkins: { revolver: rifle.id, rifle: 'https://evil/skin' }, sound: 'ignition', signature: 'overdrive' }), defaultCosmeticLoadout());
  const beforeInvalid = careerView(career.profile(guest));
  assert.throws(() => career.applyProgress(guest, { mastery: { rifle: { kills: 0, headshots: 1 } } }), /mastery/);
  assert.throws(() => career.applyProgress(guest, { xp: Infinity }), /reward/);
  assert.deepEqual(careerView(career.profile(guest)), beforeInvalid, 'invalid rewards are atomic');

  const account = `account:${randomBytes(16).toString('hex')}`;
  const request = { headers: { cookie: `vb-career=${guest}` } };
  assert.equal(career.adoptGuest(request, { id: account.slice(8) }), true);
  assert.deepEqual(careerView(career.profile(account)), beforeInvalid, 'file guest claim preserves every cosmetic and mastery field');
  assert.equal(career.profile(guest), null);
  career.dispose();
  career = new CareerService({ directory });
  assert.deepEqual(careerView(career.profile(account)), beforeInvalid, 'new fields survive restart');
  career.equip(account, 'standard', () => true, { slot: 'weaponSkin', weapon: 'rifle' });
  assert.deepEqual(career.profile(account).equipped.weaponSkins, {});
  assert.throws(() => career.equip(account, 'standard', () => true, { slot: 'weaponSkin', weapon: '__proto__' }), /valid cosmetic/);
  // Theme and title never hold 'standard': a reset returns them to their starting root (amber, rookie).
  for (const [slot, root] of [['theme', 'amber'], ['title', 'rookie']]) {
    assert.ok(PROFILE_SLOTS.includes(slot) && !EQUIPPABLE_SLOTS.includes(slot) && !(slot in defaultCosmeticLoadout()), `${slot} has no standard default`);
    assert.equal(career.equip(account, 'standard', () => true, { slot }).equipped[slot], root, `${slot} resets to ${root}`);
  }

  const combatId = id(), client = { id: 'p1', profileId: combatId };
  let last;
  const engine = new GameEngine({ mode: 'gungame', broadcast(snapshot) { last = snapshot; career.observe(client, snapshot); } });
  client.room = { engine };
  engine.addClient('p1', 'Player');
  engine.addClient('p2', 'Human');
  const player = engine.entities.get('p1'), victim = engine.entities.get('p2');
  const acceptedWeapon = WEAPON_IDS[player.weapon];
  engine.killPlayer(victim, player, acceptedWeapon, true);
  engine.step();
  assert.notEqual(WEAPON_IDS[player.weapon], acceptedWeapon, 'Gun Game advances the selected weapon immediately');
  assert.deepEqual(career.profile(combatId).mastery[acceptedWeapon], { kills: 1, headshots: 1 }, 'mastery credits the kill weapon, not the next Gun Game stage');
  assert.equal(career.profile(combatId).pvpKills, 1);
  career.observe(client, last);
  assert.equal(career.profile(combatId).pvpKills, 1, 'duplicate frames award nothing');
  const snapshot = patch => ({ ...last, now: last.now += 1000, events: [], ...patch });
  victim.bot = true;
  career.observe(client, snapshot({ events: [{ kind: 'kill', killer: 'p1', victim: 'p2', w: acceptedWeapon, hs: true }] }));
  assert.equal(career.profile(combatId).kills, 2, 'bots retain normal lower-value career rewards');
  assert.equal(career.profile(combatId).pvpKills, 1, 'bots cannot farm PvP unlocks');
  assert.equal(career.profile(combatId).mastery[acceptedWeapon].kills, 1, 'bot kills never count as human mastery kills');
  assert.equal(career.profile(combatId).mastery[acceptedWeapon].botKills, 1, 'bot kills advance weighted mastery');
  victim.bot = false;
  victim.team = 'alpha';
  career.observe(client, snapshot({ players: [{ id: 'p1', team: 'alpha', state: 'alive' }], events: [{ kind: 'kill', killer: 'p1', victim: 'p2', w: 'rifle' }] }));
  career.observe(client, snapshot({ events: [{ kind: 'kill', killer: 'p1', victim: 'p1', w: 'rifle' }] }));
  career.observe(client, snapshot({ match: { mode: 'training', phase: 'live' }, events: [{ kind: 'kill', killer: 'p1', victim: 'p2', w: 'rifle' }] }));
  assert.equal(career.profile(combatId).pvpKills, 1, 'team kills, suicides and training award no mastery');

  const matchId = id(), matchClient = { id: 'p1', profileId: matchId, room: { engine } };
  player.input = { keys: { f: true } };
  let now = 0;
  const tick = (phase, winner = null) => career.observe(matchClient, { t: 'tick', now: now += 1000,
    players: [{ id: 'p1', team: 'alpha', state: 'alive' }], events: [], match: { mode: 'snd', phase, winner } });
  for (let i = 0; i < 8; i++) tick('live');
  tick('post'); tick('post');
  assert.equal(career.profile(matchId).wins, 0, 'S&D round wins are not match wins');
  for (let i = 0; i < 4; i++) tick('live');
  tick('post', 'alpha'); tick('post', 'alpha');
  assert.equal(career.profile(matchId).wins, 1);
  assert.equal(career.profile(matchId).matches, 1);

  career.equip(account, rifle.id);
  let owner = account;
  career.accounts = { identity: () => owner ? { id: owner.slice(8) } : null };
  const meta = { id: 'owner', admittedProfileId: account, profileId: account, authRequest: { headers: {} } };
  const clients = new Map([[meta.id, meta]]);
  const frame = () => ({ t: 'tick', players: [{ id: meta.id }], events: [{ kind: 'kill', killer: meta.id, victim: 'other' }] });
  const view = career.decorateSnapshot(frame(), clients);
  assert.deepEqual(Object.keys(view.players[0].cosmetics), Object.keys(defaultCosmeticLoadout()), 'the wire loadout shape is unchanged');
  assert.deepEqual(Object.keys(view.events[0].cosmetics), Object.keys(defaultCosmeticLoadout()));
  assert.equal(view.players[0].cosmetics.weaponSkins.rifle, rifle.id);
  assert.equal(view.events[0].cosmetics.weaponSkins.rifle, rifle.id);
  career.equip(account, 'standard', () => true, { slot: 'weaponSkin', weapon: 'rifle' });
  assert.deepEqual(career.decorateSnapshot(frame(), clients).players[0].cosmetics.weaponSkins, {}, 'equipping refreshes existing online snapshots');
  career.equip(account, rifle.id);
  const pendingKill = { kind: 'kill', killer: meta.id, victim: 'other' };
  meta.room = { engine: { tickEvents: [pendingKill] } };
  career.detachClient(meta);
  clients.delete(meta.id);
  assert.equal(career.decorateSnapshot({ t: 'tick', players: [], events: [pendingKill] }, clients).events[0].cosmetics.weaponSkins.rifle, rifle.id,
    'kill signature is carried by the event after its owner disconnects');
  clients.set(meta.id, meta);
  owner = null;
  assert.deepEqual(career.decorateSnapshot(frame(), clients).players[0].cosmetics, defaultCosmeticLoadout(), 'session revocation clears cosmetics on live sockets');
  assert.equal(meta.profileId, null);

  let reads = 0;
  const database = await CareerService.create({ directory, store: { loadClaims: async () => [], assertAvailable() {},
    readProfile: async () => { reads++; throw new Error('unavailable'); } } });
  database.cacheLoadout(account, career.profile(account));
  await assert.rejects(database.readProfile(account), /unavailable/);
  assert.equal(database.loadouts.has(account), false, 'failed profile reads invalidate cached cosmetics');
  for (let i = 0; i < 20; i++) database.decorateSnapshot(frame(), clients);
  assert.equal(reads, 1, 'snapshot decoration does not query persistence');
  console.log('Cosmetics career: migration, all unlock boundaries, forged equipment, persistence, guest claim, real Gun Game attribution, bot exclusion, match wins, online refresh and revocation passed.');

  if (process.argv.includes('--postgres')) {
    const { postgresFixture } = await import('./lib/postgres-fixture.mjs');
    const { PostgresStore } = await import('../server/persistence/postgres.js');
    const { Client } = await import('pg');
    const fixture = await postgresFixture();
    let admin, store;
    try {
      // Seed the deployed v1 schema verbatim to prove an upgrade, not only a new install.
      admin = new Client({ connectionString: fixture.connectionString });
      await admin.connect();
      const schema = readFileSync(new URL('../server/persistence/schema.sql', import.meta.url), 'utf8');
      await admin.query(schema);
      await admin.query('INSERT INTO vb_schema_migrations(version,checksum) VALUES (1,$1)', [createHash('sha256').update(schema).digest('hex')]);
      const pgGuest = id();
      await admin.query('INSERT INTO vb_careers(id,xp,credits,kills,matches,owned,equipped) VALUES($1,$2,$3,$4,$5,$6,$7)',
        [pgGuest, legacy.xp, legacy.credits, legacy.kills, legacy.matches, JSON.stringify(legacy.owned), JSON.stringify(legacy.equipped)]);
      store = await PostgresStore.open({ connectionString: fixture.connectionString });
      assert.deepEqual((await admin.query('SELECT version FROM vb_schema_migrations ORDER BY version')).rows.map(row => row.version), [1, 2, 3, 4, 5, 6]);
      const record = { board: 'killhouse', player: 'ab'.repeat(16), entry: { name: 'ANNA', best: { v: 41820, t: 0, at: 1 }, week: null } };
      await store.saveRecords([record, { ...record, board: 'yard-tower' }]);
      await store.saveRecords([{ ...record, entry: { ...record.entry, name: 'ANNE' } }, { ...record, board: 'yard-tower', entry: null }]);
      assert.deepEqual(await store.loadRecords(), [{ ...record, entry: { ...record.entry, name: 'ANNE' } }], 'the boards are kept by player and board');
      assert.deepEqual(await store.readProfile(pgGuest), validateProfile(legacy), 'PostgreSQL upgrades preserve old profiles and grant level rewards');
      // Replay an operation written by the earlier build against its original receipt.
      const pgVeteran = id(), oldReceipt = randomUUID();
      const raw = oldSlotProfile;
      await admin.query('INSERT INTO vb_careers(id,xp,kills,matches,pvp_kills,wins,owned,equipped,mastery) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [pgVeteran, raw.xp, raw.kills, raw.matches, raw.pvpKills, raw.wins, JSON.stringify(raw.owned),
          JSON.stringify(raw.equipped), JSON.stringify(raw.mastery)]);
      await admin.query('INSERT INTO vb_reward_receipts(id,profile_id,delta) VALUES($1,$2,$3)',
        [oldReceipt, pgVeteran, JSON.stringify({ mastery: { vanguard: later } })]);
      const replay = await store.applyProgress(pgVeteran, { mastery: { selvedge: later } }, { operationId: oldReceipt });
      assert.deepEqual(replay.mastery, { selvedge: oldMastery }, 'an old SQL receipt cannot pay twice under the replacement id');
      assert.deepEqual((await admin.query('SELECT mastery FROM vb_careers WHERE id=$1', [pgVeteran])).rows[0].mastery, replay.mastery);
      assert.deepEqual((await store.applyProgress(pgVeteran, { mastery: { quarry: later } })).mastery, { selvedge: oldMastery, quarry: later });
      assert.equal((await store.equip(pgVeteran, 'mastery-selvedge-master')).equipped.title, 'mastery-selvedge-master');
      const delta = { pvpKills: 250, mastery: { rifle: { kills: 250, headshots: 51 }, revolver: { kills: 5, headshots: 0, botKills: 9 } }, wins: 4 };
      const receipt = randomUUID();
      await store.applyProgress(pgGuest, delta, { operationId: receipt });
      await store.applyProgress(pgGuest, { ...delta, mastery: { revolver: delta.mastery.revolver, rifle: delta.mastery.rifle } }, { operationId: receipt });
      assert.equal((await store.readProfile(pgGuest)).mastery.rifle.kills, 250, 'SQL receipt dedupe covers mastery regardless of JSON key order');
      assert.deepEqual((await store.readProfile(pgGuest)).mastery.revolver, { kills: 5, headshots: 0, botKills: 9 }, 'botKills round-trips through jsonb');
      const pgView = await store.equip(pgGuest, rifle.id);
      assert.equal(pgView.equipped.weaponSkins.rifle, rifle.id);
      assert.equal(pgView.credits, undefined, 'the SQL view drops the dead currency');
      await assert.rejects(store.equip(pgGuest, 'revenant'), /not been unlocked/);
      const pgAccount = `account:${randomBytes(16).toString('hex')}`;
      await admin.query('INSERT INTO vb_accounts(id,username,password,recovery_hash,auth_version,created_at_ms,updated_at_ms) VALUES($1,$2,$3,$4,1,1,1)',
        [pgAccount.slice(8), 'CosmeticTester', '{}', 'a'.repeat(64)]);
      const claim = await store.claimGuest(pgGuest, pgAccount, emptyProfile());
      assert.deepEqual(careerView(claim.profile), pgView, 'SQL guest claim carries current committed mastery and equipment');
      await store.close(); store = await PostgresStore.open({ connectionString: fixture.connectionString });
      assert.deepEqual(careerView(await store.readProfile(pgAccount)), pgView, 'new SQL fields survive restart');
      assert.equal(await store.readProfile(pgGuest), null);
      const cleared = await store.equip(pgAccount, 'standard', () => true, { slot: 'weaponSkin', weapon: 'rifle' });
      assert.deepEqual(cleared.equipped.weaponSkins, {});
      console.log('Cosmetics PostgreSQL: real schema upgrades, durable automatic grants, mastery receipts, equip/reset, guest transfer and restart passed.');
    } finally {
      await store?.close();
      await admin?.end();
      await fixture.close();
    }
  }
} finally {
  career.dispose();
  rmSync(directory, { recursive: true, force: true });
}
