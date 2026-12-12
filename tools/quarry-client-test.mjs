import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WEAPONS, WEAPON_IDS } from '../shared/combatmath.js';
import { decodeConquestPlayer } from '../shared/conquest-contract.js';
import { QUARRY_RULES } from '../shared/quarry-rules.js';
import { BRICK, GLASS, METAL, BEDROCK } from '../shared/world/blocks.js';
import { WeaponState } from '../public/js/guns/weapon-state.js';
import { Input } from '../public/js/engine/input.js';
import { NetClient } from '../public/js/engine/netclient.js';
import { CombatFeedback } from '../public/js/combat/feedback.js';
import { LocalPlayer } from '../public/js/player/local-player.js';
import { VehicleController } from '../public/js/session/vehicle-controller.js';
import { WeaponWheelController } from '../public/js/session/weapon-wheel-controller.js';

const slot = WEAPON_IDS.indexOf('quarry');
const def = WEAPONS.quarry;
const { chargeMs, holdMaxMs } = QUARRY_RULES;

function fixture(player = null) {
  let now = 10000, timer, pack;
  const shots = [], reports = [], charges = [], impacts = [], kicks = [];
  const state = new WeaponState({
    rig: {
      setWeapon() {}, ads() {}, reload() {}, pumpAnim() {}, boltAnim() {}, quickMelee: () => true,
      setQuarry: read => { pack = read; },
      fire() { impacts.push(pack.block); return true; },
    },
    audio: { draw() {}, reloadClick() {}, fire: (...args) => reports.push(args), weaponCharge: (...args) => charges.push(args) },
    effects: { shoot: event => shots.push(event) },
    network: { isCurrentGeneration: () => true, isRunning: () => true },
    feedback: { addExhaustion() {}, addRecoil(...args) { kicks.push(args[0]); player?.addRecoil(...args); } },
    now: () => now,
    random: () => 0.5, setTimer: callback => (timer = callback), clearTimer: () => { timer = null; },
  });
  state.resetToLoadout();
  assert.ok(state.forceWeapon(slot, { now: 0 }));
  state.syncRigAds();
  const frame = (ms, held, input = {}, context = {}) => {
    now += ms;
    const frame = { alive: true, allowFire: true, cameraX: 4, cameraY: 7, cameraZ: 20, ...context };
    state.applyIntents({ fireHeld: held, ...input }, now, frame);
    state.tickReload(now);
    const fired = state.tryFire(now, frame);
    state.syncRigAds();
    return fired;
  };
  const sync = (quarryBlock, left, overrides = {}) => {
    const mag = WEAPON_IDS.map(id => state.ammoOf(id).mag);
    const reserve = WEAPON_IDS.map(id => state.ammoOf(id).reserve);
    mag[slot] = left;
    state.reconcileServer({ mag, reserve, quarryBlock, weapon: slot, alive: true, reloading: false, ...overrides }, now);
  };
  const hold = (block, left = 5) => {
    frame(0, true, { fireTap: true });
    frame(chargeMs, true);
    sync(block, left);
    frame(10, true);
  };
  return { state, shots, reports, charges, impacts, kicks, frame, sync, hold, advance: ms => now += ms,
    get pack() { return pack; }, get timer() { return timer; } };
}

{
  const f = fixture();
  assert.equal(f.frame(0, false, { fireTap: true }), true, 'a tap inside one frame fires at once');
  assert.equal(f.shots[0].block, 0);
  assert.deepEqual(f.shots[0].o, [4, 7, 20]);
  assert.equal(f.pack.mag, def.magSize - 1);
  assert.equal(f.frame(1, false), false, 'no second pulse next frame');
  assert.equal(f.shots.length, 1);
  f.state.dispose();
}

{
  const f = fixture();
  assert.equal(f.frame(0, true), false);
  f.frame(chargeMs * 0.5, true);
  assert.equal(f.pack.charge, 0.5);
  f.frame(chargeMs * 0.5, true);
  assert.equal(f.state.readModel().charge01, 1);
  assert.equal(f.state.readModel().quarryHold01, chargeMs / holdMaxMs);
  assert.equal(f.state.readModel().quarryRange, QUARRY_RULES.range);
  assert.equal(f.pack.block, 0, 'full charge alone never fabricates a voxel');
  for (const invalid of [BEDROCK, -1, 0.5, 'glass', Infinity]) {
    f.sync(invalid, def.magSize);
    assert.equal(f.state.readModel().quarryBlock, 0);
  }
  assert.equal(f.frame(1200, false), true, 'a long hold in empty space still throws a pressure ring');
  assert.equal(f.shots[0].block, 0);
  assert.equal(f.pack.mag, def.magSize - 1);
  f.state.dispose();
}

// A 60 Hz simulation can complete its capture just before the render clock
// reaches 400 ms. A zero-cell snapshot must retain the already-paid core.
for (const earlyMs of [0.25, 5, 1000 / 60, 33, 75]) {
  const f = fixture();
  f.sync(0, 1);
  f.frame(0, true, { fireTap: true }, { nextInputSeq: 60 });
  f.frame(chargeMs - earlyMs, true, {}, { nextInputSeq: 82 });
  assert.ok(f.pack.charge < 1);
  f.sync(METAL, 0, { quarryInputSeq: 81 });
  assert.equal(f.pack.block, METAL);
  assert.equal(f.pack.mag, 0);
  assert.equal(f.pack.charge, 1, 'accepted material confirms full charge');
  f.frame(0.1, true);
  assert.ok(f.state.isCharging && !f.timer, 'the next empty-pack frame cannot drop the core');
  assert.equal(f.frame(50, false), true);
  assert.deepEqual(f.impacts, [METAL]);
  assert.equal(f.shots[0].block, METAL);
  assert.equal(f.pack.mag, 0);
  assert.ok(f.timer);
  f.state.dispose();
}

for (const left of [0, 3]) {
  const f = fixture();
  f.sync(0, left + 1);
  f.hold(METAL, left);
  assert.equal(f.state.readModel().quarryBlock, METAL);
  assert.equal(f.pack.block, METAL);
  assert.equal(f.pack.mag, left);
  assert.deepEqual(f.charges.at(-1), [1, true, 'quarry', METAL]);
  assert.ok(!f.timer && !f.state.reloadIntent, 'held core waits in empty jaws');
  assert.equal(f.frame(800, false, {}, { yaw: Math.PI / 2 }), true);
  assert.deepEqual(f.impacts, [METAL], 'rig applies loaded recoil before dropping the core');
  assert.equal(f.shots[0].block, METAL);
  assert.equal(f.shots[0].d[0], -1, 'release follows the new aim direction');
  assert.deepEqual(f.reports, [['quarry', { charge: 1, block: METAL }]]);
  assert.equal(f.pack.block, 0);
  assert.equal(f.pack.mag, left, 'release never spends a second cell');
  f.sync(METAL, left);
  assert.equal(f.state.readModel().quarryBlock, 0, 'late held snapshot cannot recreate a released core');
  assert.equal(!!f.timer, left === 0);
  if (!left) {
    f.timer();
    assert.equal(f.state.isReloading, true, 'automatic reload after the last launch');
    f.frame(def.reloadTime * 1000 + 1, false);
    assert.equal(f.pack.mag, def.magSize);
  }
  f.state.dispose();
}

{
  const kick = block => {
    const f = fixture();
    if (block === null) f.frame(0, false, { fireTap: true });
    else {
      f.hold(block, block ? 5 : 6);
      f.frame(50, false);
    }
    f.state.dispose();
    return f.kicks[0];
  };
  assert.equal(kick(0), kick(null), 'pressure kick does not grow while seeking cover');
  const recoil = [0, GLASS, BRICK, METAL].map(kick);
  assert.ok(recoil.every((p, i) => i === 0 || p > recoil[i - 1]), 'heavier cores produce more recoil');
}

{
  const f = fixture();
  f.frame(0, true);
  f.frame(chargeMs, true);
  f.sync(BRICK, 5, { mode: 'chaos', chaosUpgrades: { quarry: 3 } });
  assert.equal(f.state.readModel().quarryLevel, 3);
  assert.equal(f.state.readModel().quarryRange, QUARRY_RULES.maxRange);
  assert.equal(f.frame(holdMaxMs - chargeMs, true), true, 'vent launches the core even while held');
  assert.equal(f.shots[0].chaosLevel, 3);
  assert.equal(f.frame(holdMaxMs, true), false, 'vent requires a fresh press');
  assert.equal(f.shots.length, 1);
  f.state.dispose();
}

{
  const f = fixture();
  f.hold(GLASS);
  f.frame(15, false, {}, { allowFire: false });
  f.frame(15, true, {}, { nextInputSeq: 42 });
  assert.ok(f.state.isCharging, 'held input can restart after the wheel closes');
  f.sync(GLASS, 5, { quarryInputSeq: 41 });
  assert.equal(f.pack.block, 0, 'old grab rows cannot reload a fresh pull');
  f.frame(chargeMs, true, {}, { nextInputSeq: 66 });
  f.sync(GLASS, 5, { quarryInputSeq: 41 });
  assert.equal(f.pack.block, 0, 'a stale row is still stale at full local charge');
  f.sync(undefined, 5);
  assert.ok(f.state.isCharging, 'the previous cancel ack does not cancel the fresh pull');
  f.sync(BRICK, 4, { quarryInputSeq: 42 });
  assert.equal(f.pack.block, BRICK);
  assert.equal(f.frame(50, false), true);
  assert.deepEqual(f.impacts, [BRICK]);
  f.state.dispose();
}

for (const block of [0, METAL]) {
  const f = fixture();
  f.sync(0, 1);
  f.hold(block, block ? 0 : 1);
  f.advance(holdMaxMs - chargeMs - 20);
  const quarryShot = { kind: 'shoot', w: 'quarry', charge: 1, block };
  f.sync(undefined, 0, { quarryShot });
  f.sync(undefined, 0, { quarryShot });
  assert.equal(f.frame(50, true), false, 'a server vent before this frame suppresses local prediction');
  assert.equal(f.shots.length, 0, 'only the authoritative projectile should fly');
  assert.deepEqual(f.reports, [['quarry', { charge: 1, block }]]);
  assert.deepEqual(f.impacts, [block]);
  assert.equal(f.kicks.length, 1);
  assert.equal(f.pack.mag, 0, 'the last cell was already debited');
  assert.ok(f.timer);
  f.state.dispose();
}

for (const reason of ['swap', 'reload', 'death', 'medkit', 'grenade', 'melee', 'blocked', 'authority', 'menu', 'dispose']) {
  const f = fixture();
  f.hold(GLASS);
  if (reason === 'swap') f.state.forceWeapon(0);
  if (reason === 'reload') assert.ok(f.state.startReload());
  if (reason === 'death') f.state.deathReset();
  if (reason === 'medkit') f.frame(10, false, { medkitActive: true });
  if (reason === 'grenade') f.frame(10, false, { grenadeHandling: true });
  if (reason === 'melee') f.frame(10, false, { quickMelee: true });
  if (reason === 'blocked') f.frame(10, false, {}, { allowFire: false });
  if (reason === 'authority') f.sync(undefined, 5);
  if (reason === 'menu') f.state.menuReset();
  if (reason === 'dispose') f.state.dispose();
  assert.equal(f.pack.block, 0, reason);
  assert.equal(f.state.isCharging, false, reason);
  assert.equal(f.shots.length, 0, reason);
  assert.deepEqual(f.charges.at(-1), [0, false], reason);
  f.state.dispose();
}

function networkFixture(input) {
  const client = new NetClient(), wire = [];
  client.ws = { readyState: 1, send: data => wire.push(JSON.parse(data)) };
  const player = new LocalPlayer({ input, sendHz: 60, physics: {
    pos: { x: 4, y: 1, z: 4 }, vel: { x: 0, y: 0, z: 0 }, grounded: true,
    step: () => false, eyeY: () => 2.62, setMapMeta() {},
  } });
  player.setGameplayInputEnabled(true);
  const f = fixture(player), weapon = f.state;
  return { client, wire, player, f, weapon };
}

// Exercise the real frame order, trigger latches and socket encoding. The
// server distinguishes releasing a charge from losing the input device.
{
  const controls = { held: false, tap: false };
  const input = new Proxy({
    consumeDelta: () => ({ dx: 0, dy: 0 }), consumeWeaponSlot: () => null,
    consumeFireTap: () => controls.tap, get wantFireHeld() { return controls.held; },
    wantAdsHeld: false, getKeys: () => ({}), setGameplayEnabled() {},
  }, { get: (target, key) => target[key] ?? (() => false) });
  const { client, wire, player, f, weapon } = networkFixture(input);
  const step = (held, tap = false, fireAllowed = true, dt = 1 / 60) => {
    Object.assign(controls, { held, tap });
    const now = f.advance(dt * 1000), context = { allowFire: fireAllowed, alive: true };
    player.update(dt, now, { weapon, fireAllowed, movementAllowed: true,
      onWeaponIntents: edges => weapon.applyIntents(edges, now, context),
      beforeSend: () => weapon.tryFire(now, { ...context, yaw: player.shotYaw, pitch: player.shotPitch }),
      sendInput: payload => client.sendInput(payload),
    });
    return wire.at(-1);
  };
  const press = step(false, true);
  assert.equal(press.wantFire, true);
  const release = step(false);
  assert.equal(release.wantFire, false);
  assert.equal(release.cancelCharge, undefined);
  assert.equal(release.pitch, press.pitch, 'a one-frame click retains its pre-kick aim through wire release');
  assert.equal(release.yaw, press.yaw);
  assert.equal(f.shots.length, 1);
  f.advance(500);
  assert.ok(step(true, true).wantFire);
  f.advance(chargeMs);
  f.sync(METAL, 4);
  assert.equal(step(true).cancelCharge, undefined);
  const count = wire.length;
  step(false, false, false, 1 / 240);
  assert.equal(f.pack.block, 0);
  assert.equal(wire.length, count, 'wheel opens between network frames');
  client.ws.readyState = 0;
  step(false);
  assert.equal(wire.length, count);
  client.ws.readyState = 1;
  assert.equal(step(false).cancelCharge, true, 'cancel survives a failed send even after closing the wheel');
  assert.equal(step(false).cancelCharge, undefined);
  assert.equal(f.shots.length, 1, 'wheel cancel does not throw');
  step(true, true);
  player.setGameplayInputEnabled(false);
  player.setGameplayInputEnabled(true);
  weapon.clearIntents();
  assert.equal(step(false).cancelCharge, true, 'pointer-lock loss survives an immediate resume');
  step(true, true);
  f.advance(chargeMs);
  f.sync(BRICK, 3);
  const thrown = step(false);
  assert.equal(thrown.wantFire, false);
  assert.equal(thrown.cancelCharge, undefined);
  assert.equal(f.shots.at(-1).block, BRICK);
  weapon.forceWeapon(0);
  assert.equal(step(false, false, false).cancelCharge, undefined);
  player.dispose();
  weapon.dispose();
}

// Exercise Game.loop itself. A wheel tap may begin and end in a single sync(),
// before either the local prediction or a slower passenger packet runs.
{
  const input = new Input({});
  input.fallback = true;
  const { client, wire, player, f, weapon } = networkFixture(input);
  const source = readFileSync(new URL('../public/js/main.js', import.meta.url), 'utf8');
  const body = source.slice(source.indexOf('class Game {'), source.indexOf('\nconst debugParams ='));
  const Game = new Function('WEAPON_IDS', 'decodeConquestPlayer', 'bastionRepairAvailable', 'nowMs',
    'requestAnimationFrame', 'document', `return (${body});`)(
    WEAPON_IDS, decodeConquestPlayer, () => false, () => f.advance(0), () => 0, { body: { dataset: {} } });
  const self = { id: 'me', state: 'alive', team: 'alpha', owned: ['quarry', 'revolver', 'knife'] };
  const match = { mode: 'conquest', phase: 'live' };
  const hud = { weaponWheelRadius: () => 100, weaponWheelHighlight: () => -1,
    setWeaponWheelState() {}, isBuyMenuOpen: () => false, setScoreboard() {} };
  const game = Object.create(Game.prototype);
  const vehicleController = new VehicleController({ inputBlocked: () => input.wheelActive });
  const weaponWheel = new WeaponWheelController({ input, hud, getContext: () =>
    ({ enabled: true, alive: true, self, match, weapon, personalWeapons: vehicleController.seat?.personalWeapons }) });
  Object.assign(game, { input, hud, weapon, weaponWheel, player, vehicleController, selfRow: self, matchState: match,
    camera: { position: player.pos }, _touchContext: {}, _inputVehicleSeatKey: '',
    session: { net: client, gameplayInputEnabled: true, syncGameplayInput() {}, canOpenBuyMenu: () => false },
    grenadePouch: { open: false, sync() {} }, running: true, _loopGeneration: 1,
    frameRate: { begin() {} }, clock: { getDelta: () => 0.02 } });
  const done = new Error('stop before rendering');
  weapon.settleFrame = () => { throw done; };
  const frame = (steps = 1) => {
    for (let i = 0; i < steps; i++) {
      const now = f.advance(20);
      assert.throws(() => game.loop(1, now), error => error === done);
    }
    return wire.at(-1);
  };
  const tapWheel = () => {
    const key = { code: 'KeyK', preventDefault() {} };
    input._onKeyDown(key);
    input._onKeyUp(key);
    assert.equal(input.wheelActive, true);
    frame();
    assert.equal(weaponWheel.open, false);
  };
  input._onMouseDown({ button: 0 });
  assert.equal(frame().wantFire, true);
  f.advance(chargeMs);
  f.sync(METAL, 4);
  assert.equal(frame().wantFire, true);
  assert.equal(f.pack.block, METAL);
  tapWheel();
  assert.equal(f.shots.length, 0, 'centred wheel tap drops the held block without a local launch');
  assert.equal(f.pack.block, 0);
  assert.equal(wire.at(-1).weapon, slot);
  assert.equal(wire.at(-1).cancelCharge, true);
  assert.equal(wire.at(-1).wantFire, false);
  assert.equal(frame().cancelCharge, undefined);
  assert.equal(f.shots.length, 0);

  const sit = seat => {
    self.vehicleId = 'jeep1';
    vehicleController.sync({ self, enabled: true, vehicles: [{ id: self.vehicleId, type: 'jeep',
      ...player.pos, yaw: 0, pitch: 0, hp: 100, seatOccupants: { [seat]: self.id } }] });
    game.syncTouchContext();
  };
  sit('front-passenger');
  input._onMouseDown({ button: 0 });
  assert.equal(frame().wantFire, true);
  const count = wire.length;
  tapWheel();
  frame();
  assert.equal(wire.length, count, 'passenger wheel closes between 20 Hz packets');
  client.ws.readyState = 0;
  frame();
  assert.equal(wire.length, count);
  client.ws.readyState = 1;
  input._onMouseDown({ button: 0 });
  assert.equal(frame(3).cancelCharge, true, 'passenger cancellation survives a failed send and re-press');
  assert.equal(wire.at(-1).wantFire, false);
  assert.equal(frame(3).cancelCharge, undefined);
  assert.equal(wire.at(-1).wantFire, true, 'fresh input resumes after the cancellation');
  tapWheel();
  sit('rear-left');
  assert.equal(frame().vehicleControlSeatId, 'rear-left');
  assert.equal(wire.at(-1).cancelCharge, undefined, 'an unsent cancellation belongs to its original seat');
  vehicleController.dispose();
  player.dispose();
  weapon.dispose();
  input.dispose();
}

// Authority sends the block on the held row. The launch, retrieval and strike
// are transient. Consume the owner's copies without waiting for interpolation.
{
  const client = new NetClient();
  const me = client.id = 'owner';
  const grab = { kind: 'quarryGrab', block: BRICK, id: me, o: [4.5, 6.5, 9.5] };
  const fire = { kind: 'shoot', id: me, w: 'quarry', block: BRICK, o: [4, 6, 20], charge: 1 };
  const launch = { kind: 'projectileLaunch', id: me, pid: 'q1', type: 'quarry', block: BRICK, o: [4, 6, 20] };
  const strike = { kind: 'projectileExplode', id: me, pid: 'q1', type: 'quarry', block: BRICK, x: 4, y: 6, z: 5 };
  const other = { ...grab, id: 'other' };
  const remote = { id: 'other', weapon: slot, state: 'alive', x: 1, y: 2, z: 3, yaw: 0, pitch: 0 };
  client._onTick({ now: 100, events: [other, grab, fire, launch, strike], players: [{ ...remote, quarryBlock: BRICK }] });
  const now = client.latestSnapshots[0].now;
  assert.deepEqual(client.interpolate(now, 300).events, [grab, fire, launch, strike]);
  const later = client.interpolate(now, 0);
  assert.deepEqual(later.events, [other]);
  assert.equal(later.players.get('other').quarryBlock, BRICK);
  client._onTick({ now: 117, events: [], players: [remote] });
  assert.equal(client.interpolate(client.latestSnapshots.at(-1).now, 0).players.get('other').quarryBlock, undefined);

  const sounds = [], visuals = [];
  let seat = null;
  const feedback = new CombatFeedback({
    effects: {
      quarryGrab: (...args) => visuals.push(args),
      projectileExplode: (...args) => visuals.push(args),
      shoot: ev => visuals.push(ev),
    },
    sfx: { quarryGrab: (...args) => sounds.push(args), quarryImpact: (...args) => sounds.push(args),
      fire: (...args) => sounds.push(args) },
    isRunning: () => true, getMyId: () => me, getSelfRow: () => ({ vehicleId: seat }),
  });
  feedback.handleEvent({ kind: 'block', x: 4, y: 6, z: 9, from: BRICK, v: 0, quarry: true });
  feedback.handleEvent(grab);
  feedback.handleEvent(strike);
  feedback.handleEvent({ ...strike, expired: true });
  const shot = { ...fire, id: 'other', o: [2, 6, 4] };
  feedback.handleEvent(shot);
  feedback.handleEvent(fire);
  assert.deepEqual(visuals[0], [grab, { fromSelf: true }]);
  assert.deepEqual(visuals[1], [strike, { fromSelf: true }]);
  assert.equal(visuals.length, 4);
  assert.deepEqual(sounds, [[BRICK, grab.o], [BRICK, [4, 6, 5]], ['quarry', { pos: shot.o, charge: 1, block: BRICK }]]);
  seat = 'jeep1';
  feedback.handleEvent(fire);
  assert.deepEqual(sounds[3], ['quarry', { pos: fire.o, charge: 1, block: BRICK }], 'passenger weapons have no foot prediction');
}

console.log('QUARRY client: taps, confirmed grabs, vent, last-cell launch, cancellation, snapshots and effects passed.');
