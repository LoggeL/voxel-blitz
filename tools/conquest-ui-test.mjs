// Conquest HUD (WP7): the pure read model over the authoritative snapshot and
// events, then every fixture state rendered through the real ConquestHud,
// kill feed, scoreboard and result overlay on a fake DOM (no browser).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { installFakeDom, isShown, textsDrawn } from './lib/conquest-ui-dom.mjs';
import {
  BREAKTHROUGH_RULES, CONQUEST_RULES, SCORE_LABELS, TEAM_DISPLAY, VEHICLE_STATUS, VEHICLE_TOPOLOGY, VEHICLE_WEAPON_META,
} from '../shared/conquest-contract.js';
import { LOCK_RULES, vehicleWeapon } from '../shared/vehicle-defs.js';

const dom = installFakeDom({ width: 1440, height: 900 });
const { document } = dom;

const state = await import('../public/js/ui/conquest-hud-state.js');
const vehicleDefs = await import('../shared/vehicle-defs.js');
const { ConquestHud } = await import('../public/js/ui/conquest-hud.js');
const { cameraPose, createProjector, clampToEdge, leadPoint, ballisticPoint, ballisticImpact } = await import('../public/js/ui/conquest/projection.js');
const { supportPump, SUPPORT_INTERVAL_MS } = await import('../public/js/ui/conquest/interact.js');
const { stackTicker, TICKER_HOLD_MS } = await import('../public/js/ui/conquest/score-ticker.js');
const { scheduleBanner, tickBanners, BANNER_MS } = await import('../public/js/ui/conquest/banners.js');
const { VehiclePanel, zonePaths } = await import('../public/js/ui/conquest/vehicle-panel.js');
const { viewStripModel, VIEW_STRIP_MS } = await import('../public/js/ui/conquest/view-strip.js');
const { FlightHint, FLIGHT_HINT, flightHintItems } = await import('../public/js/ui/conquest/flight-hint.js');
const { declutter } = await import('../public/js/ui/conquest/big-map.js');
const { KILL_KEY_ICONS, ICON_PATHS } = await import('../public/js/ui/conquest/icons.js');
const { conquestHudFixtures, fixtureMapMeta, FIXTURE_NOW } = await import('../public/js/capture/conquest-hud-fixtures.js');
const { WEAPON_NAMES, VEHICLE_KILL_KEYS, DEPLOYABLE_KILL_ART, isVehicleKillKey } = await import('../public/js/ui/hud-support.js');
const { CombatHudController } = await import('../public/js/ui/combat-hud.js');
const { Scoreboard, groupBySquad, squadName } = await import('../public/js/ui/scoreboard.js');
const { MatchResultOverlay } = await import('../public/js/ui/match-result-overlay.js');
const { KEYBINDING_ACTIONS, defaultKeybindings, normalizeKeybindings, bindingLabel, setKeybinding, resetKeybindings } = await import('../public/js/keybindings.js');

const fixtures = conquestHudFixtures();
const mapMeta = fixtureMapMeta();
const byId = id => fixtures.find(f => f.id === id) ?? assert.fail(`fixture ${id}`);
const VIEW = { width: 1440, height: 900 };
const projectorFor = f => createProjector(cameraPose({ ...f.camera, aspect: VIEW.width / VIEW.height }), VIEW.width, VIEW.height);
const cqOf = f => state.readConquest(f.match, mapMeta);
let checks = 0;
const ok = () => { checks++; };

/* ------------------------------------------------------------ fixtures */

const REQUIRED = ['capturing', 'neutralizing', 'contested', 'defending', 'restoring', 'east-relative', 'out-of-bounds', 'revive', 'tank-driver',
  'tank-commander', 'tank-periscope', 'aa-driver', 'aa-overheat', 'heli-pilot', 'heli-missile', 'heli-missile-blinded', 'heli-gunner', 'transport-door', 'jet', 'jet-view', 'jet-aim',
  'jet-bomb', 'jet-stall', 'jet-edge', 'jet-oob', 'heli-aim', 'stinger-lock', 'enter-jeep', 'big-map', 'bridge-failing', 'bridge-down', 'deploy',
  'deploy-refused', 'deploy-classes', 'deploy-locked', 'deploy-down-medic', 'medic-heal', 'deploy-aa', 'recon-deploy', 'supply-deploy', 'supply-crates', 'recon-sensor', 'ribbon',
  'ribbon-banner', 'deploy-vehicles', 'weather-storm', 'weather-fog', 'scoreboard', 'result', 'result-medals', 'orders-rose', 'orders-chip',
  'orders-map', 'mortar', 'mortar-ready', 'fpv', 'bt-attack', 'bt-fallback', 'bt-overtime', 'bt-deploy', 'callin-ready', 'callin-map',
  'callin-incoming', 'radar-sweep', 'radar-swept', 'radar-map', 'radar-down', 'depot-chain', 'depot-ablaze', 'depot-service', 'sluice-washed', 'sluice-map'];
assert.deepEqual(fixtures.map(f => f.id), REQUIRED, 'every acceptance state has a fixture, in capture order'); ok();
for (const f of fixtures) {
  assert.equal(f.match.mode, 'conquest');
  assert.equal(f.match.conquest.flags.length, 5, `${f.id}: all 5 flags are on the wire`);
  assert.ok(f.players.some(p => p.id === 'me'), `${f.id}: self row present`);
}
ok();

/* ---------------------------------------------------------- tickets/top */

{
  assert.equal(state.relativeTeam('alpha', 'alpha'), 'own');
  assert.equal(state.relativeTeam('alpha', 'bravo'), 'enemy');
  assert.equal(state.relativeTeam(null, 'bravo'), 'neutral');
  assert.equal(state.teamDisplayName('alpha'), 'WEST');
  assert.equal(state.teamDisplayName('bravo'), 'EAST');
  assert.equal(state.bleedLabel(3000), '▼ 1/3s');
  assert.equal(state.bleedLabel(1500), '▼ 1/1.5s');
  assert.equal(state.bleedLabel(0), '');
  assert.equal(state.clockText(14 * 60_000 + 32_000), '14:32');

  // Bleed both ways: the enemy bleeds while we hold 3; we bleed while they hold 4.
  const enemyBleeds = state.ticketModel(cqOf(byId('capturing')), 'alpha', FIXTURE_NOW);
  assert.equal(enemyBleeds.own.name, 'WEST'); assert.equal(enemyBleeds.own.bleeding, false);
  assert.equal(enemyBleeds.enemy.name, 'EAST'); assert.equal(enemyBleeds.enemy.bleed, '▼ 1/3s');
  assert.equal(enemyBleeds.clock, '14:32');
  const ownBleeds = state.ticketModel(cqOf(byId('restoring')), 'alpha', FIXTURE_NOW);
  assert.equal(ownBleeds.own.bleed, '▼ 1/1s'); assert.equal(ownBleeds.enemy.bleeding, false);
  assert.equal(ownBleeds.own.tickets, 61); assert.equal(ownBleeds.own.low, true, '61/300 is under the 25 % ticket-low line');
  assert.ok(Math.abs(ownBleeds.own.fraction - 61 / 300) < 1e-9);

  // Team-relative: playing EAST puts EAST on the own (blue) side.
  const east = state.ticketModel(cqOf(byId('east-relative')), 'bravo', FIXTURE_NOW);
  assert.equal(east.own.team, 'bravo'); assert.equal(east.own.name, 'EAST'); assert.equal(east.own.tickets, 233);
  assert.equal(east.enemy.name, 'WEST');
  const eastChips = state.flagChipModels(cqOf(byId('east-relative')), 'bravo');
  assert.deepEqual(eastChips.map(c => c.owner), ['enemy', 'enemy', 'neutral', 'own', 'own']);
  assert.equal(eastChips[2].lean, 'own', 'negative control leans toward bravo = own for an EAST player');
  ok();

  const chips = state.flagChipModels(cqOf(byId('contested')), 'alpha');
  assert.deepEqual(chips.map(c => c.id), ['A', 'B', 'C', 'D', 'E']);
  assert.equal(chips[2].contested, true); assert.equal(chips[2].fill, 0.22);
  assert.equal(chips[1].state, 'restoring'); assert.equal(chips[1].moving, 'own');
  ok();
}

/* --------------------------------------------------------- capture ring */

{
  const ring = id => { const f = byId(id); return state.captureRingModel(cqOf(f), f.self, f.selfTeam); };
  const expect = {
    capturing: ['CAPTURING', '3 vs 1', 'own'], neutralizing: ['NEUTRALIZING', '2 vs 0', 'own'], contested: ['CONTESTED', '2 vs 2', 'contested'],
    defending: ['DEFENDING', '1 vs 0', 'own'], restoring: ['RESTORING', '1 vs 0', 'own'],
  };
  for (const [id, [label, counts, tone]] of Object.entries(expect)) {
    const model = ring(id);
    assert.equal(model?.label, label, `${id} ring label`);
    assert.equal(model.counts, counts, `${id} atk vs def`);
    assert.equal(model.tone, tone, `${id} tone`);
  }
  assert.equal(ring('capturing').flagId, 'C');
  assert.equal(ring('out-of-bounds'), null, 'no ring outside every zone');
  // Enemy majority on an own flag reads LOSING; on a neutral one OUTNUMBERED.
  const cq = cqOf(byId('defending'));
  const losing = { ...cq, flags: cq.flags.map(f => f.id === 'A' ? { ...f, state: 'neutralizing', alpha: 1, bravo: 3 } : f) };
  assert.equal(state.captureRingModel(losing, byId('defending').self, 'alpha').label, 'LOSING');
  // Dead players and players above the zone (|dy| > presenceDy) get no ring.
  assert.equal(state.captureRingModel(cqOf(byId('capturing')), { ...byId('capturing').self, hp: 0, state: 'dead' }, 'alpha'), null);
  assert.equal(state.captureRingModel(cqOf(byId('capturing')), { ...byId('capturing').self, y: 26 + CONQUEST_RULES.presenceDy + 1 }, 'alpha'), null);
  ok();
}

/* ------------------------------------------------- restricted / revive */

{
  const oob = byId('out-of-bounds');
  const model = state.restrictedModel(oob.self, cqOf(oob));
  assert.equal(model.seconds, 7); assert.equal(model.ms, 6400); assert.equal(model.title, 'OUT OF BOUNDS');
  const hq = FRONTIER_HQ_BRAVO();
  const inHq = state.restrictedModel({ ...oob.self, x: hq.x, z: hq.z }, cqOf(oob));
  assert.equal(inHq.title, 'ENEMY HQ · RESTRICTED');
  assert.equal(state.restrictedModel({ ...oob.self, cq: [0, 1, 0, 0, 0, 0, 0] }), null, 'cq[4] = 0: no countdown');
  const air = state.restrictedModel({ ...oob.self, x: hq.x, z: hq.z }, cqOf(oob), { aircraft: true });
  assert.equal(air.title, 'OUT OF BOUNDS', 'aircraft crew ignore the HQ zones');
  assert.equal(air.detail, 'TURN BACK OR LOSE THE AIRCRAFT');

  const revive = byId('revive');
  const prompt = state.interactModel({ self: revive.self, players: revive.players, vehicles: revive.vehicles });
  assert.equal(prompt.type, 'revive'); assert.equal(prompt.targetId, 'dn1'); assert.equal(prompt.progress, 0.6); assert.equal(prompt.hold, true);
  assert.equal(prompt.label, 'REVIVE MERCER');
  // Only the Medic revives: anyone else over the body is told it needs a Medic (no hold, no key);
  // an engineer near a damaged own hull gets repair.
  const engineer = { ...revive.self, cq: [1, 1, 0, 0, 0, 0, 25] };
  const needs = state.interactModel({ self: engineer, players: revive.players, vehicles: [] });
  assert.equal(needs.type, 'needs-medic'); assert.equal(needs.hold, false); assert.equal(needs.label, 'MERCER NEEDS A MEDIC');
  const assault = { ...revive.self, cq: [0, 1, 0, 0, 0, 0, 0] };
  assert.equal(state.interactModel({ self: assault, players: revive.players, vehicles: [] }).type, 'needs-medic', 'the Assault no longer revives');
  const hull = { id: 'alpha-jeep', type: 'jeep', team: 'alpha', hp: 160, x: engineer.x + 2, y: engineer.y, z: engineer.z };
  const repair = state.interactModel({ self: engineer, players: revive.players, vehicles: [hull] });
  assert.equal(repair.type, 'repair'); assert.equal(repair.targetId, 'alpha-jeep'); assert.equal(repair.label, 'REPAIR JEEP 50%');
  assert.equal(repair.progress, 0.25);
  assert.equal(state.interactModel({ self: engineer, vehicles: [{ ...hull, team: 'bravo' }] }), null, 'enemy hulls are never repaired');
  assert.equal(state.interactModel({ self: engineer, vehicles: [{ ...hull, hp: 320 }] }), null, 'a full hull needs no repair');

  // Hold pump: nothing before repairHoldStartMs, then {type, targetId} at 5 Hz, retarget immediately.
  let pump = { lastAt: -Infinity, targetId: null, active: false };
  let step = supportPump(pump, { model: prompt, heldMs: CONQUEST_RULES.repairHoldStartMs - 1, nowMs: 1000 });
  assert.equal(step.send, null);
  step = supportPump(step.state, { model: prompt, heldMs: CONQUEST_RULES.repairHoldStartMs, nowMs: 1000 });
  assert.deepEqual(step.send, { type: 'revive', targetId: 'dn1' });
  const sends = [];
  for (let t = 1000; t <= 2000; t += 16) {
    step = supportPump(step.state, { model: prompt, heldMs: 400 + t, nowMs: t });
    if (step.send) sends.push(t);
  }
  assert.ok(sends.length >= 4 && sends.length <= 5, `≈5 Hz while held (${sends.length} in 1 s)`);
  assert.ok(SUPPORT_INTERVAL_MS < CONQUEST_RULES.supportIntentStaleMs, 'resend interval beats the server staleness window');
  step = supportPump(step.state, { model: { ...prompt, targetId: 'dn2' }, heldMs: 2000, nowMs: 2001 });
  assert.deepEqual(step.send, { type: 'revive', targetId: 'dn2' });
  assert.equal(supportPump(step.state, { model: { type: 'enter', targetId: 'x' }, heldMs: 5000, nowMs: 3000 }).send, null, 'enter never pumps');
  ok();
}

function FRONTIER_HQ_BRAVO() { return mapMeta.conquest.bases.bravo; }

/* ------------------------------------------------------ vehicle panels */

const seatedOf = f => state.seatedVehicle(f.self, f.vehicles);
const panelOf = f => state.vehiclePanelModel(seatedOf(f), { selfId: 'me', players: f.players, selfTeam: f.selfTeam, yaw: seatedOf(f)?.row.yaw });
{
  const seated = seatedOf(byId('tank-driver'));
  const { speed, reverse } = vehicleDefs.vehicleDef('tank').rules;
  const panel = (data, input, yaw) => state.vehiclePanelModel({ ...seated, row: { ...seated.row, ...data } },
    { selfId: 'me', driveInput: input, hullYaw: yaw });
  const moving = panel({ speed: speed / 2, leftTrackSpeed: 3, rightTrackSpeed: 2 }, { throttle: 1 }, -Math.PI / 2);
  assert.deepEqual(moving.drive, { gear: 'D', fraction: 0.5, heading: 90, turn: 1, braking: false, throttle: 1 });
  const backing = panel({ speed: -reverse, yaw: 2 * Math.PI - 0.0001 }, { throttle: 1 });
  assert.equal(backing.drive.heading, 0, 'rounded heading wraps to north');
  assert.equal(backing.drive.gear, 'R');
  assert.equal(backing.drive.fraction, 1, 'reverse speed uses its own limit');
  assert.equal(backing.drive.braking, true, 'opposite throttle slows the vehicle first');
  assert.equal(panel({ speed: speed * 2 }).drive.fraction, 1, 'overrun stays on the meter');
  const stopped = panel({ speed: 0, yaw: NaN }, { throttle: 1 });
  assert.equal(stopped.drive.gear, 'N', 'pressing a key does not imply movement');
  assert.equal(stopped.drive.heading, null);
  const pivot = panel({ speed: 0, leftTrackSpeed: -1, rightTrackSpeed: 1 });
  assert.equal(pivot.drive.turn, -1);
  assert.equal(panelOf(byId('tank-commander')).drive, null);
  assert.equal(panelOf(byId('jet')).drive, null);

  const card = new VehiclePanel(document.body);
  const flags = document.documentElement.classList;
  try {
    card.update(moving);
    assert.ok(!card.drive.hidden && card.telemetry.hidden);
    assert.equal(card.role.textContent, 'E 090°');
    assert.equal(card.role.dataset.turn, 'right');
    assert.equal(card.speed.textContent, String(Math.round(speed / 2 * 3.6)));
    assert.equal(card.speedFill.style.width, '50%');
    assert.equal(card.drive.dataset.pedal, 'drive');
    assert.equal(card.driveHint.textContent, 'SPACE · BRAKE');
    assert.equal(setKeybinding('jump', 'ArrowUp').ok, true);
    card.update(moving);
    assert.equal(card.driveHint.textContent, '↑ · BRAKE');
    flags.add('vb-pad-active');
    card.update(moving);
    assert.equal(card.driveHint.textContent, 'A · BRAKE');
    flags.remove('vb-pad-active');
    flags.add('vb-touch-mode');
    card.update(moving);
    assert.equal(card.driveHint.textContent, '');
    card.update(panel({ speed: -2 }, { brake: 1 }));
    assert.equal(card.gear.textContent, 'R');
    assert.equal(card.drive.dataset.pedal, 'brake');
    assert.equal(card.driveHint.textContent, 'BRAKING');
    card.update(pivot);
    assert.equal(card.driveHint.textContent, 'PIVOT');
    card.update(panelOf(byId('tank-commander')));
    assert.ok(card.drive.hidden && !card.telemetry.hidden);
    assert.equal(card.role.dataset.turn, undefined);
    assert.equal(card.role.textContent, 'COMMANDER');
    card.update(pivot);
    assert.equal(card.role.dataset.turn, 'left', 'direction restored after switching seats');
  } finally {
    flags.remove('vb-pad-active', 'vb-touch-mode');
    resetKeybindings();
    card.root.remove();
  }
  ok();
}
{
  const tank = panelOf(byId('tank-driver'));
  assert.equal(tank.name, 'TANK'); assert.equal(tank.seatId, 'driver'); assert.equal(tank.drives, true);
  assert.deepEqual(tank.seats.map(s => s.text), ['F1 DRIVER (you)', 'F2 COMMANDER']);
  assert.deepEqual(tank.weapons.map(w => w.label), ['120MM AP', '120MM HE', 'COAX 7.62']);
  assert.equal(tank.weapons[0].selected, true); assert.equal(tank.weapons[0].reload, 0.4); assert.equal(tank.weapons[0].ready, false);
  assert.equal(tank.weapons[0].ammo, 4, 'ammo from mounts[i][2]');
  assert.equal(tank.weapons[2].heat, 0.22);
  assert.deepEqual(tank.badges.map(b => b.label), ['DISABLED', 'BURNING']);
  assert.equal(tank.cm.kind, 'smoke'); assert.equal(tank.cm.available, false); assert.equal(tank.cm.ready, 0.46);
  assert.equal(tank.hpText, '230 / 1000'); assert.equal(tank.lock, null);

  const commander = panelOf(byId('tank-commander'));
  assert.equal(commander.seatId, 'commander'); assert.deepEqual(commander.weapons.map(w => w.label), ['.50 HMG']);
  assert.equal(commander.weapons[0].heat, 0.81); assert.equal(commander.cm, null, 'countermeasures belong to the driving seat');
  assert.deepEqual(commander.seats.map(s => s.you), [false, true]);
  assert.equal(commander.repairing, false);
  // An Engineer in the crew mends the hull: the row's repairing bit becomes a green REPAIRING badge.
  const mending = seatedOf(byId('tank-commander'));
  const repairing = state.vehiclePanelModel({ ...mending, row: { ...mending.row, st: (mending.row.st | 0) | VEHICLE_STATUS.repairing } }, { selfId: 'me', players: byId('tank-commander').players });
  assert.equal(repairing.repairing, true);
  assert.deepEqual(repairing.badges.map(b => [b.label, b.tone]), [['REACTIVE', 'upgrade'], ['REPAIRING', 'repair']], 'the driver\'s upgrade badge leads, then REPAIRING');
  assert.equal(state.driverHudModel({ ...mending.row, st: VEHICLE_STATUS.repairing }, 'driver').badges.length, 0, 'REPAIRING is no periscope danger badge');
  // On a depot forecourt the servicing bit: a SERVICING badge with the depot glyph and the service line.
  const serviced = panelOf(byId('depot-service'));
  assert.equal(serviced.servicing, true); assert.equal(serviced.service, 'DEPOT · HULL +5 %/S');
  assert.deepEqual(serviced.badges.filter(b => b.key === 'servicing').map(b => [b.label, b.icon]), [['SERVICING', 'depot-service']]);

  const pilot = panelOf(byId('heli-pilot'));
  assert.equal(pilot.weapons[0].label, 'ROCKET POD'); assert.equal(pilot.weapons[0].ammo, 9);
  assert.equal(pilot.lock.state, 1); assert.equal(pilot.lock.label, 'LOCKING');
  assert.equal(pilot.lock.sourceId, 'en1'); assert.ok(Number.isFinite(pilot.lock.bearing), 'bearing toward the locking enemy');
  assert.equal(pilot.cm.kind, 'flares'); assert.equal(pilot.cm.available, true); assert.equal(pilot.aircraft, true);

  const gunner = panelOf(byId('heli-gunner'));
  assert.equal(gunner.seatId, 'gunner'); assert.equal(gunner.weapons[0].label, '25MM CHIN'); assert.equal(gunner.lock.label, 'LOCKED');

  const door = panelOf(byId('transport-door'));
  assert.equal(door.seatId, 'door-left'); assert.equal(door.lock.state, 3); assert.equal(door.lock.label, 'MISSILE INBOUND');
  assert.deepEqual(door.badges.map(b => b.key), ['burning']);
  assert.equal(door.seats.length, VEHICLE_TOPOLOGY.transport.length);

  const jet = panelOf(byId('jet'));
  assert.deepEqual(jet.weapons.map(w => [w.label, w.selected]), [['20MM CANNON', false], ['AA MISSILE', true], ['BOMB', false]]);
  assert.equal(jet.altitude, 140); assert.equal(jet.speedKmh, Math.round(58 * 3.6));
  // Missiles (rails) and bombs (inner pylons) each read their own mount row, in the air too.
  assert.deepEqual(jet.weapons.map(w => [w.mount, w.ammo, w.ready]), [['nose', -1, true], ['rails', 1, false], ['bombs', 2, true]]);
  assert.ok(jet.weapons.every(w => !('stowed' in w)), 'no stowed store any more');
  const strike = panelOf(byId('jet-bomb'));
  assert.deepEqual(strike.weapons.map(w => [w.label, w.selected, w.ammo, w.ready]),
    [['20MM CANNON', false, -1, true], ['AA MISSILE', false, 2, true], ['BOMB', true, 2, true]], 'bombs selected, the missiles still ready');

  // Seat strip marks bots; zone flashes map hit zones onto the silhouette.
  const botRow = { ...seatedOf(byId('tank-driver')).row };
  const strip = state.seatStrip(botRow, 'me', [{ id: 'sq2', name: 'Bot', bot: true }]);
  assert.equal(strip[1].text, 'F2 COMMANDER [bot]');
  assert.deepEqual(zonePaths('side'), ['left', 'right']); assert.deepEqual(zonePaths('rear'), ['rear']);
  assert.deepEqual(state.nextFreeSeatIndex(seatedOf(byId('transport-door')).row, 'door-left'), 2, 'seat cycle skips taken seats');
  assert.equal(state.nextFreeSeatIndex(seatedOf(byId('jet')).row, 'driver'), -1);
  ok();
}

/* ------------------------------------------------------------- reticles */

{
  const reticle = id => { const f = byId(id); return state.reticleModel(seatedOf(f), { projector: projectorFor(f), players: f.players, vehicles: f.vehicles, selfTeam: f.selfTeam }); };
  const tank = reticle('tank-driver');
  assert.equal(tank.kind, 'tank'); assert.equal(tank.ready, false); assert.equal(tank.reload, 0.4);
  assert.ok(tank.impact && Number.isFinite(tank.impact.x), 'barrel impact projected from the mount pose');
  assert.equal(reticle('tank-commander').kind, 'mg');
  // Hull indicator: hull and turret against the view (camera yaw), +left; every tank seat gets it.
  {
    const deg = Math.PI / 180;
    const withView = id => { const f = byId(id); return state.reticleModel(seatedOf(f), { projector: projectorFor(f), players: f.players,
      vehicles: f.vehicles, selfTeam: f.selfTeam, viewYaw: f.camera.yaw }); };
    // The pilot tapes stay between the thumb columns (here a 667x375 phone's MAP / SPOT and FLARES / DOWN).
    {
      const { Reticles } = await import('../public/js/ui/conquest/reticles.js');
      const phone = new Reticles(document.body);
      const buttons = [{ left: 124, right: 168, top: 124, bottom: 324 }, { left: 531, right: 579, top: 171, bottom: 279 }];
      for (const id of ['heli-pilot', 'jet']) {
        const model = withView(id);
        assert.ok(model.flight, `${id} flies with instruments`);
        const hits = () => phone.reserved.filter(r => buttons.some(b => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top));
        phone.draw(model, null, 667, 375, { touch: true });
        assert.ok(hits().length > 0, 'without the button rects the tapes sit where the columns are');
        phone.draw(model, null, 667, 375, { touch: true, keepClear: buttons });
        assert.deepEqual(hits(), [], `${id}: no tape on a touch button`);
        // Desktop 720p: the vehicle card reaches into the tape rows, so the tapes move in beside it.
        const card = { left: 850, right: 1258, top: 420, bottom: 654 };
        phone.draw(model, null, 1280, 720, { keepClear: [card] });
        assert.ok(phone.flightBoxes.altitude.right <= card.left, `${id}: altitude tape left of the vehicle card`);
        assert.equal(phone.flightBoxes.speed.left + phone.flightBoxes.altitude.right, 1280, `${id}: tapes stay symmetric`);
        // Narrow desktop windows: no room beside the card (as the HUD measures it), so the tapes stay wide and move up over it.
        const { ConquestHud } = await import('../public/js/ui/conquest-hud.js');
        for (const [width, height, left, top] of [[1024, 600, 594, 299], [1100, 720, 670, 419]]) {
          const rect = { left, top, right: left + 408, bottom: top + 235, width: 408, height: 235 };
          const measured = ConquestHud.prototype._vehicleCardRect.call({ vehiclePanel: { root: { getBoundingClientRect: () => rect } } }, width, height);
          phone.draw(model, null, width, height, { card: measured, keepClear: [{ ...measured, vehicle: true }] });
          const alt = phone.flightBoxes.altitude;
          assert.ok(alt.bottom <= top && alt.left - width / 2 > 150, `${id} ${width}x${height}: altitude tape clears the card, ${JSON.stringify(alt)}`);
        }
      }
      ok();
    }
    const driver = withView('tank-driver').hull, commander = withView('tank-commander').hull;
    assert.ok(Math.abs(driver.hull - 50 * deg) < 1e-3 && driver.offset === 50, `driver hull 50° left of the view (${driver.offset}°)`);
    assert.ok(Math.abs(driver.turret - 0.12) < 1e-3, 'the turret trails the view by its own offset');
    assert.equal(driver.travel, 1, 'positive track speed drives forward');
    assert.equal(commander.offset, -17, 'the commander looks 0.3 rad left of the hull: the hull sits 17° right');
    assert.equal(state.hullIndicatorModel({ ...seatedOf(byId('tank-driver')).row, speed: -2 }, { viewYaw: 0 }).travel, -1, 'reversing');
    // Screen up follows the view; the hull offset is hull minus view, wrapped, and follows the presented hull yaw.
    const row = { type: 'tank', yaw: 3.0, turretYaw: -3.0 };
    const wrapped = state.hullIndicatorModel(row, { viewYaw: -3.0 });
    assert.ok(Math.abs(wrapped.hull - (6.0 - 2 * Math.PI)) < 1e-9 && Math.abs(wrapped.turret) < 1e-9, 'offsets wrap across ±π');
    assert.ok(Math.abs(state.hullIndicatorModel(row, { viewYaw: -3.0, hullYaw: -2.5 }).hull - 0.5) < 1e-9, 'the presented hull yaw wins over the row');
    assert.equal(state.hullIndicatorModel(row).hull, wrapped.hull, 'without a view the turret is screen up');
    assert.equal(state.hullIndicatorModel({ type: 'tank', yaw: 0 }, { viewYaw: Math.PI / 2 }).heading, 0, 'hull heading 0 is north');
    assert.equal(state.hullIndicatorModel({ type: 'tank', yaw: -Math.PI / 2 }).heading, 90, 'yaw -π/2 heads east');
    assert.equal(state.hullIndicatorModel({ type: 'jeep', yaw: 0 }), null);
    assert.equal(withView('heli-pilot').hull, undefined, 'only tanks draw the hull indicator');
    const { Reticles } = await import('../public/js/ui/conquest/reticles.js');
    const drawn = new Reticles(document.body);
    drawn.draw(withView('tank-driver'), null, VIEW.width, VIEW.height, {});
    assert.ok(textsDrawn(drawn.context).includes('\u25C0 50\u00B0'), 'the offset readout points to the hull side');
    assert.ok(drawn.hullBox && drawn.reserved.includes(drawn.hullBox), 'flag markers keep clear of the indicator');
    drawn.draw(withView('tank-commander'), null, 390, 844, { touch: true });
    assert.ok(textsDrawn(drawn.context).some(t => t.startsWith('\u25B6 17\u00B0 \u00B7 HULL')), 'phones draw one line under the silhouette');
    const buttons = [{ left: 124, right: 168, top: 210, bottom: 312 }];
    drawn.draw(withView('tank-driver'), null, 568, 320, { touch: true, keepClear: buttons });
    assert.ok(drawn.hullBox.left > 168 && drawn.hullBox.right < 247, 'short landscape: fits between HATCH and EXIT');
    const mirror = [{ left: 400, right: 444, top: 210, bottom: 312 }];
    drawn.draw(withView('tank-driver'), null, 568, 320, { touch: true, mirrored: true, keepClear: mirror });
    assert.ok(drawn.hullBox.left > 321 && drawn.hullBox.right < 400, 'left-handed touch controls mirror the indicator');
    drawn.draw(withView('tank-driver'), null, 375, 667, { touch: true,
      keepClear: [{ left: 239, right: 287, top: 463, bottom: 511 }] });
    assert.ok(drawn.hullBox.top > 498 && drawn.hullBox.right < 239, 'short portrait: clear of EXIT and the right control');
    drawn.draw(withView('tank-driver'), null, 340, 680, { touch: true,
      keepClear: [{ left: 88, right: 144, top: 452, bottom: 508 }] });
    assert.ok(drawn.hullBox.left > 144 && drawn.hullBox.right < 220, 'large left-handed controls: clear of the stick too');
    drawn.clear();
    assert.equal(drawn.hullBox, null);
    ok();
  }
  // DRIVER periscope (tank driver, view 'driver'): the phosphor display's instruments from the row, the gun marks against the mouse aim.
  {
    const f = byId('tank-periscope'), seated = seatedOf(f), row = seated.row;
    const model = (opts = {}) => state.reticleModel(seated, { projector: projectorFor(f), players: f.players, vehicles: f.vehicles,
      selfTeam: f.selfTeam, viewYaw: f.camera.yaw, view: 'driver', driverAim: f.aim, ...opts });
    const scope = model();
    assert.equal(scope.kind, 'tank'); assert.equal(scope.periscope, true);
    assert.equal(scope.hull, undefined, 'the periscope looks along the hull: no hull indicator');
    const d = scope.driver;
    assert.equal(d.speedKmh, 23, '6.4 m/s'); assert.equal(d.gear, 'D');
    assert.equal(d.gunOffset, -30, 'gun 30° right of the hull (+left)');
    assert.equal(d.weapon.label, scope.label); assert.equal(d.weapon.ready, false); assert.ok(Math.abs(d.weapon.reload - 0.55) < 1e-9);
    assert.equal(d.hp, 640); assert.ok(d.maxHp > 640 && Math.abs(d.fraction - 640 / d.maxHp) < 1e-9);
    assert.deepEqual(d.smoke, { kind: 'smoke', ready: 1, available: true, active: false });
    assert.equal(d.heading, state.hullIndicatorModel(row).heading, 'the boxed heading is the hull heading');
    // The whole armament of the seat: AP and HE share the breech, the coax runs its own heat.
    assert.deepEqual(d.weapons.map(w => [w.key, w.label, w.short, w.selected]),
      [['1', '120MM AP', 'AP', false], ['2', '120MM HE', 'HE', true], ['3', 'COAX 7.62', 'COAX', false]]);
    assert.equal(d.gun.label, '120MM HE', 'the main gun is the selected shell'); assert.equal(d.gun.ready, false);
    assert.ok(Math.abs(d.coax.heat - 0.1) < 1e-9); assert.equal(d.coax.overheated, false);
    assert.ok(d.weapons.every(w => w.ammo === null), 'no magazine (snapshot -1): no ammo count');
    assert.deepEqual(d.crew, [{ seatId: 'commander', label: 'CMDR', name: 'Brannock' }], 'the commander from the seat occupants');
    assert.equal(d.lock, null);
    const mounts = row.mounts.map(m => [...m]); mounts[0][2] = 4; mounts[1][3] = 100;
    const loaded = state.driverHudModel({ ...row, mounts, sel: { driver: 2 }, lk: 3, seatOccupants: { driver: 'me' } });
    assert.equal(loaded.weapons[0].ammo, 4, 'a finite magazine shows its rounds');
    assert.equal(loaded.gun.label, '120MM AP', 'with the coax selected the main gun is the first shell');
    assert.equal(loaded.coax.overheated, true);
    assert.deepEqual(loaded.lock, { state: 3, label: 'MISSILE INBOUND' });
    assert.equal(loaded.crew[0].name, null, 'an empty commander seat');
    assert.ok(scope.aimMark && scope.aimMark.x > VIEW.width / 2, 'the aim mark sits right of the nose');
    assert.ok(scope.impactRaw, 'unclamped shell projection for the edge arrow');
    assert.equal(model({ view: 'chase' }).periscope, undefined, 'other views keep the hull indicator');
    assert.ok(model({ view: 'chase' }).hull);
    assert.equal(state.reticleModel(seatedOf(byId('tank-commander')), { projector: projectorFor(f), view: 'driver' }).periscope, undefined, 'only the driver seat');
    // Gear and smoke follow the row.
    assert.equal(state.driverHudModel({ ...row, speed: -1 }).gear, 'R');
    assert.equal(state.driverHudModel({ ...row, speed: 0.1 }).gear, 'N');
    assert.deepEqual(state.driverHudModel({ ...row, cmr: 40 }).smoke, { kind: 'smoke', ready: 0.4, available: false, active: false });
    assert.equal(state.driverHudModel({ type: 'jeep' }), null);
    const { Reticles } = await import('../public/js/ui/conquest/reticles.js');
    const drawn = new Reticles(document.body);
    drawn.draw(scope, null, VIEW.width, VIEW.height, {});
    const texts = textsDrawn(drawn.context);
    for (const text of ['23', 'KM/H', 'GUN \u25B6 30\u00B0', 'SPEED', 'TURRET', 'ARMAMENT', 'STATUS', '120MM AP', '120MM HE', 'COAX 7.62',
      'LOADING 45%', '45% LOADING', 'HEAT 10%', 'SWITCH', 'SMOKE READY', `640 / ${Math.ceil(d.maxHp)}`, 'CMDR BRANNOCK']) assert.ok(texts.includes(text), `desktop console draws ${text}`);
    assert.ok(drawn.driverBoxes.bar && drawn.driverBoxes.tape, 'desktop: console and heading tape');
    assert.ok(drawn.driverBoxes.bar.bottom <= VIEW.height - 18 && drawn.driverBoxes.bar.right <= VIEW.width - 18, 'the console stays inside the brackets');
    drawn.draw({ ...scope, driver: loaded }, null, VIEW.width, VIEW.height, {});
    for (const text of ['MISSILE INBOUND', 'OVERHEAT', '120MM AP \u00D74', 'CMDR \u2014']) assert.ok(textsDrawn(drawn.context).includes(text), `alerts: ${text}`);
    drawn.draw(scope, null, VIEW.width, VIEW.height, {});
    assert.ok(drawn.driverBoxes.bar.left >= 424, 'the bar keeps right of the squad list');
    assert.ok(Object.values(drawn.driverBoxes).every(b => drawn.reserved.some(r => r.left <= b.left && r.right >= b.right)), 'markers keep clear');
    assert.ok(!texts.some(t => t.includes('HULL AHEAD') || /^HULL \d{3}/.test(t)), 'no hull indicator readout');
    // A gun turned out of the window gets an edge arrow instead of the shell marks.
    const behind = model({ driverAim: { yaw: row.yaw + Math.PI, pitch: 0 } });
    drawn.draw({ ...behind, impact: null, impactRaw: { x: -400, y: VIEW.height / 2, inside: false, behind: false } }, null, VIEW.width, VIEW.height, {});
    assert.ok(textsDrawn(drawn.context).some(t => t === 'GUN' || /^GUN \d+ M$/.test(t)), 'edge arrow labelled GUN (with the range)');
    drawn.draw(scope, null, 390, 844, { touch: true });
    assert.equal(drawn.driverBoxes.tape, undefined, 'portrait: the panel header carries the heading');
    assert.ok(textsDrawn(drawn.context).includes(`HDG ${String(d.heading).padStart(3, '0')}`));
    for (const text of ['AP', 'HE', 'COAX', 'LOADING', 'SMOKE RDY', 'CMDR BRANNOCK']) assert.ok(textsDrawn(drawn.context).includes(text), `phone console draws ${text}`);
    drawn.draw(scope, null, 844, 390, { touch: true });
    assert.ok(drawn.driverBoxes.tape && drawn.driverBoxes.bar.right <= 844 - 12 + 1e-9);
    // Left-handed phones put MAP and the minimap right of the crosshair, from 120 px down at 568x320:
    // the short console ends above them and the chin gunner's gimbal box takes the other side.
    drawn.draw(scope, null, 568, 320, { touch: true });
    assert.ok(drawn.driverBoxes.bar.bottom <= 116, `short phones: compact console (${drawn.driverBoxes.bar.bottom})`);
    const g = byId('heli-gunner');
    const gimbal = state.reticleModel(seatedOf(g), { projector: projectorFor(g), players: g.players, vehicles: g.vehicles, selfTeam: g.selfTeam, viewYaw: g.camera.yaw });
    const gimbalBox = mirrored => { drawn.draw(gimbal, null, 844, 390, { touch: true, mirrored }); return drawn.reserved[0]; };
    assert.ok(gimbalBox(false).left > gimbal.center.x && gimbalBox(true).right < gimbal.center.x, 'left-handed: the gimbal box mirrors');
    drawn.clear();
    assert.equal(drawn.driverBoxes, null);
    ok();
  }
  const pods = reticle('heli-pilot');
  assert.equal(pods.kind, 'pods'); assert.equal(pods.convergence, 120); assert.ok(pods.pip, 'pod pip at convergence');
  const gimbal = reticle('heli-gunner');
  assert.equal(gimbal.kind, 'gimbal'); assert.ok(Math.abs(gimbal.yaw - -0.9) < 1e-6); assert.equal(gimbal.yawLimit, 1.9);
  const door = reticle('transport-door');
  assert.equal(door.kind, 'door'); assert.equal(door.side, 'left'); assert.equal(door.atLimit, true, '1.35 rad past the door axis is at the 1.4 rad limit');
  const jet = reticle('jet');
  assert.equal(jet.kind, 'jet'); assert.ok(jet.pipper, 'lead pipper on the enemy helicopter'); assert.ok(jet.target);
  assert.ok(jet.pipper.tof > 0, 'missile flight time from VEHICLE_WEAPON_META.speed');
  assert.equal(jet.altitude, 140);
  assert.equal(state.reticleModel(null, { projector: projectorFor(byId('jet')) }), null);

  // Bomb CCIP: a bomb released now leaves the pylon with the jet's velocity plus the 3 m/s
  // pylon kick and falls on the gravity arc to the flat valley floor of the fixture.
  {
    const f = byId('jet-bomb'), seated = seatedOf(f), row = seated.row, floorY = f.groundPlane;
    const plane = (o, d, length) => { if (!(d.y < 0)) return null; const t = (floorY - o.y) / d.y; return t >= 0 && t <= length ? { t } : null; };
    const model = state.reticleModel(seated, { projector: projectorFor(f), vehicles: f.vehicles, selfTeam: 'alpha', raycast: plane });
    assert.equal(model.kind, 'jet'); assert.equal(model.pipper, null, 'no gun pipper with bombs selected');
    const c = model.ccip;
    assert.equal(c.solution, true); assert.equal(c.inside, true, 'the 26° dive puts the impact on screen');
    assert.deepEqual([c.ammo, c.ready, c.airborne], [2, true, true]);
    const pose = vehicleDefs.mountPose(row, 'driver', 'bombs');
    const v = vehicleDefs.bombReleaseVelocity(row), g = VEHICLE_WEAPON_META.jetBomb.gravity;
    const drop = pose.origin[1] - floorY, time = (v[1] + Math.sqrt(v[1] * v[1] + 2 * g * drop)) / g;
    assert.ok(Math.abs(c.time - time) < 0.15, `fall time ${c.time} s vs ${time.toFixed(2)} s`);
    const at = projectorFor(f).project(pose.origin[0] + v[0] * time, floorY, pose.origin[2] + v[2] * time);
    assert.ok(Math.hypot(at.x - c.x, at.y - c.y) < 12, 'the pipper sits on the projected impact');
    assert.equal(vehicleDefs.VEHICLE_WEAPONS.jetBomb.eject, 3);
    const noWorld = state.reticleModel(seated, { projector: projectorFor(f), raycast: null }).ccip;
    assert.deepEqual([noWorld.solution, noWorld.airborne], [false, true], 'no world cast: no solution');
    const onRunway = state.reticleModel({ ...seated, row: { ...row, grounded: undefined } }, { projector: projectorFor(f), raycast: plane }).ccip;
    assert.deepEqual([onRunway.solution, onRunway.airborne], [false, false], 'bombs drop only from the air');
    // Level at 40 m/s and 30 m with the camera looking 26° up: the impact lies under the screen, so the cue slides to the bottom edge.
    const level = { ...row, pitch: 0, vx: -Math.sin(row.yaw) * 40, vy: 0, vz: -Math.cos(row.yaw) * 40, y: floorY + 30 };
    const lowCam = { ...f.camera, x: level.x + Math.sin(row.yaw) * 17, y: level.y + 4, z: level.z + Math.cos(row.yaw) * 17, pitch: 0.45 };
    const lowProjector = createProjector(cameraPose({ ...lowCam, aspect: VIEW.width / VIEW.height }), VIEW.width, VIEW.height);
    const low = state.reticleModel({ ...seated, row: level }, { projector: lowProjector, raycast: plane }).ccip;
    assert.equal(low.solution, true); assert.equal(low.edge, true, 'an impact under the screen edge becomes the DIVE arrow');
    assert.ok(low.y > VIEW.height / 2, 'the arrow sits on the bottom half');
  }

  // Lead pipper math: a crossing target is led by velocity × time of flight.
  const lead = leadPoint([0, 0, 0], [0, 0, -300], [20, 0, 0], VEHICLE_WEAPON_META.aaMissile.speed);
  assert.ok(lead.tof > 1.9 && lead.tof < 2.1); assert.ok(Math.abs(lead.point[0] - 20 * lead.tof) < 1e-6);
  assert.deepEqual(leadPoint([0, 0, 0], [5, 0, 0], [9, 0, 0], 0).point, [5, 0, 0], 'hitscan aims at the target');
  const drop = ballisticPoint([0, 10, 0], [0, 0, -1], 170, 6, 170);
  assert.ok(Math.abs(drop[1] - (10 - 3)) < 1e-9, 'tank shell drops g·t²/2 after 1 s');
  // Shell impact on terrain: the arc is marched against the world (flat floor at y 0 here).
  const floor = (o, d, length) => { if (d.y >= 0 || o.y + d.y * length > 0) return null; return { t: -o.y / d.y }; };
  const ap = VEHICLE_WEAPON_META.tankAP;
  const landed = ballisticImpact([0, 10, 0], [0, 0, -1], ap.speed, ap.gravity, floor);
  const fall = Math.sqrt(2 * 10 / ap.gravity);
  assert.ok(Math.abs(landed.range - ap.speed * fall) < 3 && Math.abs(landed.point[1]) < 1e-6, `level AP shot from 10 m lands at ${landed.range.toFixed(1)} m`);
  assert.equal(ballisticImpact([0, 10, 0], [0, 0.2, -1], 250, 9.8, () => null), null, 'no impact within the lifetime is null');
  const tankFix = byId('tank-driver');
  const level = state.reticleModel(seatedOf(tankFix), { projector: projectorFor(tankFix), vehicles: tankFix.vehicles, selfTeam: tankFix.selfTeam });
  const levelPose = state.mountPoseOf(seatedOf(tankFix).row, 'driver', 'main');
  const boreProjector = projectorFor(tankFix), flatDir = Math.hypot(levelPose.dir[0], levelPose.dir[2]);
  assert.ok(level.ladder.length >= 3 && level.ladder.every(tick => {
    const bore = boreProjector.project(...levelPose.origin.map((n, i) => n + levelPose.dir[i] * tick.range / flatDir));
    return tick.y > bore.y + 0.5;
  }), 'every range tick sits below the straight bore line at that range (shell drop)');
  assert.deepEqual(level.ladder.map(tick => tick.range), state.TANK_RANGE_TICKS.slice(0, level.ladder.length));
  const ground = (o, d, length) => { const y = (tankFix.vehicles.find(v => v.id === seatedOf(tankFix).row.id)?.y ?? 0) - 0.5;
    if (o.y + d.y * length > y) return null; return { t: Math.max(0, (o.y - y) / Math.max(1e-6, -d.y)) }; };
  const aimed = state.reticleModel(seatedOf(tankFix), { projector: projectorFor(tankFix), vehicles: tankFix.vehicles, selfTeam: tankFix.selfTeam, raycast: ground });
  assert.ok(Number.isFinite(aimed.range) && aimed.range > 0, `terrain impact range ${aimed.range} m`);
  assert.ok(aimed.ladder.every(tick => tick.range <= aimed.range + 1), 'ladder ticks stop at the impact');
  // Water is no target: server shells (ctx.solidAt = isSolidBlock) fly through it to the bed, so the HUD's
  // shell picker (WorldView.pickSolidRay) must too; the camera picker (pickCameraRay) stops on the surface.
  {
    const { WorldView } = await import('../public/js/engine/worldview.js');
    const { MC_WATER, STONE } = await import('../shared/world/blocks.js');
    const bedY = Math.floor(levelPose.origin[1]) - 6, surfaceY = bedY + 3;
    const store = { getBlock: (x, y, z) => (y < bedY ? STONE : y < surfaceY ? MC_WATER : 0) };
    const solid = (o, d, m) => WorldView.prototype.pickSolidRay.call({ store }, o, d, m);
    const camera = (o, d, m) => WorldView.prototype.pickCameraRay.call({ store }, o, d, m);
    const args = { projector: projectorFor(tankFix), vehicles: tankFix.vehicles, selfTeam: tankFix.selfTeam };
    const wet = state.reticleModel(seatedOf(tankFix), { ...args, raycast: camera });
    const bed = state.reticleModel(seatedOf(tankFix), { ...args, raycast: solid });
    const flat = Math.hypot(levelPose.dir[0], levelPose.dir[2]), vy = levelPose.dir[1] * ap.speed;
    const fallTo = y => (vy + Math.sqrt(vy * vy + 2 * ap.gravity * (levelPose.origin[1] - y))) / ap.gravity;
    assert.ok(Math.abs(bed.range - ap.speed * flat * fallTo(bedY)) < 4, `the impact sits on the river bed (${bed.range} m)`);
    assert.ok(Math.abs(wet.range - ap.speed * flat * fallTo(surfaceY)) < 4, `the camera picker would stop on the water (${wet.range} m)`);
    assert.ok(bed.range > wet.range + 20, '3 m of water moves a shallow shell impact well past the surface');
    assert.equal(bed.airburst, false);
  }
  // Nothing hit within the shell lifetime: the server airbursts it at explodeAt, so the marker shows that point.
  {
    const lifetime = vehicleWeapon('tankAP').lifetimeMs / 1000;
    const burst = state.reticleModel(seatedOf(tankFix), { projector: projectorFor(tankFix), vehicles: tankFix.vehicles, selfTeam: tankFix.selfTeam, raycast: () => null });
    const flat = Math.hypot(levelPose.dir[0], levelPose.dir[2]);
    assert.equal(burst.airburst, true, 'no terrain within the lifetime is an airburst');
    assert.ok(Math.abs(burst.range - ap.speed * flat * lifetime) < 1, `airburst readout at ${burst.range} m (speed × lifetime)`);
    assert.equal(level.airburst, false, 'without a world picker the marker keeps the aim-distance fallback');
    assert.equal(level.range, null);
    const { Reticles } = await import('../public/js/ui/conquest/reticles.js');
    const reticles = new Reticles(document.body);
    reticles.draw(burst, null, VIEW.width, VIEW.height, {});
    assert.ok(textsDrawn(reticles.context).includes(`AIRBURST ${burst.range} M`), 'the readout names the airburst');
  }

  const jetFix = byId('jet');
  const jetSeat = state.seatedVehicle(jetFix.self, jetFix.vehicles);
  const locker = state.lockerModel(jetFix.self, { projector: projectorFor(jetFix), vehicles: jetFix.vehicles, selfTeam: 'alpha',
    camera: jetFix.camera, seated: jetSeat });
  assert.equal(locker.label, 'LOCKING 70%'); assert.equal(locker.targetId, 'bravo-helicopter', 'inside the AA missile lock cone and range');
  const target = jetFix.vehicles.find(v => v.id === 'bravo-helicopter');
  const range = Math.hypot(target.x - jetFix.camera.x, target.y - jetFix.camera.y, target.z - jetFix.camera.z);
  const onFoot = state.lockerModel(jetFix.self, { projector: projectorFor(jetFix), vehicles: jetFix.vehicles, selfTeam: 'alpha', camera: jetFix.camera });
  assert.equal(onFoot.targetId, range > LOCK_RULES.stinger.range * 1.1 ? null : 'bravo-helicopter', `the STINGER's ${LOCK_RULES.stinger.range} m lock range decides (target at ${range.toFixed(0)} m)`);
  // On foot with the STINGER: the seeker box and ring sit on the helicopter, LOCKING 65 %, then LOCKED.
  const aaFix = byId('stinger-lock');
  const aa = state.lockerModel(aaFix.self, { projector: projectorFor(aaFix), vehicles: aaFix.vehicles, selfTeam: 'alpha', camera: aaFix.camera });
  assert.equal(aa.label, 'LOCKING 65%'); assert.equal(aa.targetId, 'bravo-helicopter', 'the STINGER seeker marks the enemy helicopter');
  assert.ok(aa.box && Math.abs(aa.box.x - VIEW.width / 2) < 40 && Math.abs(aa.box.y - VIEW.height / 2) < 40, 'the box sits on the aircraft near the crosshair');
  const locked = state.lockerModel({ ...aaFix.self, cq: aaFix.self.cq.map((v, i) => (i === 5 ? 100 : v)) }, { projector: projectorFor(aaFix),
    vehicles: aaFix.vehicles, selfTeam: 'alpha', camera: aaFix.camera });
  assert.equal(locked.label, 'LOCKED'); assert.equal(locked.locked, true);
  assert.equal(state.lockerModel(byId('capturing').self, {}), null, 'no locker box without cq[5]');
  ok();
}

/* --------------------------------------------------- markers and map */

{
  const f = byId('capturing');
  const projector = projectorFor(f);
  const flags = state.flagMarkerModels(cqOf(f), f.self, 'alpha', projector, { top: 96, bottom: 120, left: 48, right: 48 });
  assert.equal(flags.length, 5);
  for (const m of flags) {
    assert.ok(m.x >= 48 - 1e-6 && m.x <= VIEW.width - 48 + 1e-6 && m.y >= 96 - 1e-6 && m.y <= VIEW.height - 120 + 1e-6, `${m.id} clamped inside the insets`);
  }
  assert.equal(flags.find(m => m.id === 'C').inside, true, 'the flag we stand in hides its marker');
  // Declutter: only far non-objective flags step back; far idle events leave the screen edges and lose their label.
  assert.ok(flags.every(m => !m.quiet || (m.distance > state.QUIET_FLAG_M && !m.contested && !m.moving)), 'objective flags never go quiet');
  const { declutterEventMarkers } = await import('../public/js/ui/conquest/map-events.js');
  const idle = { kind: 'event', distance: 400, phase: 'active', tone: 'own', x: 100, y: 100, edge: false };
  const shown = declutterEventMarkers([{ ...idle, edge: true }, idle, { ...idle, edge: true, urgent: true }, { ...idle, edge: true, distance: 60 }], { width: 1440, height: 900 });
  assert.deepEqual(shown.map(m => [!!m.quiet, m.edge]), [[true, false], [false, true], [false, true]]);
  assert.ok(flags.some(m => m.edge), 'flags behind the camera clamp to the edge');
  assert.equal(flags.find(m => m.id === 'A').distance, Math.round(Math.hypot(232 - f.self.x, 248 - f.self.z)));
  const edge = clampToEdge({ x: 3000, y: 450, inside: false }, 1440, 900);
  assert.equal(edge.edge, true); assert.equal(edge.x, 1400); assert.ok(Math.abs(edge.angle - Math.PI / 2) < 1e-9);

  // Edge markers slide along their border: off each other, off fixed HUD panels and off on-screen markers.
  const insets = { top: 96, bottom: 120, left: 48, right: 48 };
  const stacked = [
    { id: 'A', x: 48, y: 400, edge: true, inside: false, distance: 176 },
    { id: 'D', x: 48, y: 410, edge: true, inside: false, distance: 240 },
    { id: 'C', x: 700, y: 420, edge: false, inside: false, distance: 20 },
    { id: 'E', x: 1392, y: 300, edge: true, inside: false, distance: 250 },
  ];
  const minimapBox = { left: 0, top: 560, right: 230, bottom: 820 };
  const spread = state.spreadEdgeMarkers(stacked, { width: 1440, height: 900, insets, obstacles: [minimapBox] });
  const at = id => spread.find(m => m.id === id);
  const box = state.FLAG_MARKER_BOX;
  assert.deepEqual([at('A').x, at('A').y], [48, 400], 'the nearest edge marker keeps its clamp slot');
  assert.equal(at('D').x, 48, 'a left-edge marker stays on the left edge');
  assert.ok(Math.abs(at('D').y - at('A').y) >= box.top + box.bottom, 'stacked edge markers separate by a full marker');
  assert.deepEqual([at('C').x, at('C').y, at('E').x, at('E').y], [700, 420, 1392, 300], 'on-screen and lone markers stay put');
  assert.ok(at('D').y >= insets.top && at('D').y <= 900 - insets.bottom, 'slides stay inside the insets');
  const blocked = state.spreadEdgeMarkers([{ id: 'B', x: 48, y: 700, edge: true, inside: false, distance: 90 }],
    { width: 1440, height: 900, insets, obstacles: [minimapBox] })[0];
  assert.ok(blocked.y + box.bottom <= minimapBox.top, `an edge marker leaves the minimap (y ${blocked.y})`);
  assert.equal(state.spreadEdgeMarkers(flags, { width: VIEW.width, height: VIEW.height, insets }).length, flags.length);
  // A pile on one border keeps the bearing order (B above A above D), with a clear gap between neighbours.
  const pile = state.spreadEdgeMarkers([
    { id: 'A', x: 1392, y: 400, edge: true, inside: false, distance: 100 },
    { id: 'B', x: 1392, y: 396, edge: true, inside: false, distance: 200 },
    { id: 'D', x: 1392, y: 404, edge: true, inside: false, distance: 300 },
    { id: 'E', x: 1392, y: 401, edge: true, inside: false, distance: 400 },
  ], { width: 1440, height: 900, insets });
  const py = id => pile.find(m => m.id === id).y;
  assert.equal(py('A'), 400, 'the nearest keeps its slot');
  assert.ok(py('B') < py('A') && py('D') > py('A'), `order follows the clamp order (B ${py('B')}, A 400, D ${py('D')})`);
  const ys = pile.map(m => m.y).sort((a, b) => a - b);
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] - ys[i - 1] >= box.top + box.bottom + state.EDGE_MARKER_GAP, `gap between piled markers (${ys.join(', ')})`);
  assert.ok(pile.every(m => m.x === 1392), 'a pile with room stays on its border');
  // A border too short for all of them still never stacks two markers.
  const crowded = state.spreadEdgeMarkers(['A', 'B', 'C', 'D', 'E'].map((id, i) => ({ id, x: 196, y: 180, edge: true, inside: false, distance: 100 + i })),
    { width: 844, height: 390, insets: { top: 124, bottom: 150, left: 196, right: 28 }, obstacles: [{ left: 0, top: 0, right: 844, bottom: 100 }] });
  for (let i = 0; i < crowded.length; i++) for (let j = 0; j < i; j++) {
    const a = crowded[i], b = crowded[j];
    assert.ok(Math.abs(a.x - b.x) >= box.left + box.right || Math.abs(a.y - b.y) >= box.top + box.bottom, `${a.id} and ${b.id} do not stack`);
  }

  // A flag in view behind the opaque use / exit prompt steps above it; elsewhere it stays on its point.
  const prompt = { left: 380, right: 460, top: 280, bottom: 322, solid: true };
  const lifted = state.spreadEdgeMarkers([{ id: 'C', x: 420, y: 300, edge: false, inside: false }, { id: 'A', x: 600, y: 300, edge: false, inside: false }],
    { width: 844, height: 390, obstacles: [prompt] });
  assert.deepEqual(lifted.map(m => [m.x, m.y]), [[420, prompt.top - box.bottom], [600, 300]]);

  // Spotted-vehicle tags: the nearest and close hulls are named, far ones are badges, stacked ones are
  // counted (never silently dropped), and a hull the reticle boxes keeps a badge above the box.
  const tag = (id, distance, x, y) => ({ kind: 'spotted-vehicle', id, name: 'TANK', distance, x, y });
  const tags = state.declutterVehicleMarkers([tag('near', 90, 300, 300), tag('far', 400, 1000, 300), tag('stack', 420, 1006, 302),
    tag('boxed', 80, 720, 450), { kind: 'team', id: 't', x: 5, y: 5 }], { width: 1440, height: 900, tracked: ['boxed', null] });
  const tagOf = id => tags.find(m => m.id === id);
  assert.deepEqual([tagOf('near').quiet, tagOf('far').quiet, tagOf('far').more, tagOf('stack')], [false, true, 1, undefined]);
  assert.deepEqual([tagOf('boxed').quiet, tagOf('boxed').tracked, tagOf('boxed').y < 450, tags.some(m => m.id === 't')], [true, true, true, true]);
  // A badge a name would cover is counted on it; a tag at the top or a side stays on screen.
  const edged = state.declutterVehicleMarkers([tag('named', 90, 300, 300), tag('under', 400, 330, 300), tag('high', 90, 700, 6), tag('side', 90, 3, 500)],
    { width: 1440, height: 900 });
  assert.deepEqual(edged.map(m => m.id).sort(), ['high', 'named', 'side']);
  assert.equal(edged.find(m => m.id === 'named').more, 1);
  assert.ok(edged.find(m => m.id === 'high').y >= 24 && edged.find(m => m.id === 'side').x >= 11);
  // Phone landscape: off-screen flags are small unless they are the objective, and the rails reach the screen edges.
  const { MARKER_INSETS_TOUCH_LANDSCAPE: rails, landscapeRails } = await import('../public/js/ui/conquest-hud.js');
  assert.deepEqual(landscapeRails({}), { ...rails });
  assert.deepEqual(landscapeRails({ bottom: 21, left: 47, right: 47 }), { top: 96, bottom: 55, left: 231, right: 63 }, 'a notched phone moves the rails in');
  assert.ok(rails.bottom + rails.top < 390 * 0.4, 'the side rails leave most of a 390 px screen between them');
  assert.ok(390 - rails.bottom + box.bottom <= 390, 'a full marker on the bottom rail keeps its distance on screen');
  const compact = state.flagMarkerModels(cqOf(f), f.self, 'alpha', projector, rails, { compactEdges: true });
  assert.ok(compact.some(m => m.edge && m.quiet && m.distance < state.QUIET_FLAG_M * 1.5), 'a near off-screen flag steps back too');
  assert.ok(compact.filter(m => m.edge && !m.quiet && !m.moving && !m.contested).length <= 1, 'only the next target stays full size on the rails');

  // Squad list beside the minimap.
  const squadFix = byId('capturing');
  const model = state.squadListModel({ cq: cqOf(squadFix), self: squadFix.self, players: squadFix.players, vehicles: squadFix.vehicles });
  assert.equal(model.name, 'ALPHA'); assert.equal(model.selfLeader, true, 'squad 1 is led by the local player');
  assert.deepEqual(model.rows.map(r => [r.name, r.kit, r.state, r.vehicleType]),
    [['Brannock', 'support', 'alive', null], ['Halden', 'assault', 'alive', null], ['Kestrel', 'engineer', 'alive', null]],
    'squadmates only (no self, no other squad), kits from cq[0]');
  const rv = byId('revive');
  const downRow = state.squadListModel({ cq: cqOf(rv), self: rv.self, players: rv.players }).rows.find(r => r.name === 'Mercer');
  assert.equal(downRow.state, 'down', 'a downed mate reads DOWN');
  assert.ok(!state.squadListModel({ cq: cqOf(rv), self: rv.self, players: rv.players }).rows.some(r => r.name === 'Lindqvist'), 'other squads stay out');
  // Seated mates show their hull; a dead (not downed) mate reads DEAD; the leader is flagged.
  const seatedPlayers = squadFix.players.map(p => p.id === 'sq1' ? { ...p, vehicleId: 'alpha-helicopter', vehicleSeatId: 'gunner' } : p.id === 'sq2' ? { ...p, hp: 0, state: 'dead' } : p);
  const cqCap = cqOf(squadFix);
  const led = { ...cqCap, squads: cqCap.squads.map(sq => sq.team === 'alpha' && sq.squadId === 1 ? { ...sq, leaderId: 'sq1' } : sq) };
  const seated = state.squadListModel({ cq: led, self: squadFix.self, players: seatedPlayers, vehicles: squadFix.vehicles });
  assert.deepEqual(seated.rows.map(r => [r.name, r.state, r.vehicleType, r.leader]),
    [['Kestrel', 'alive', 'helicopter', true], ['Brannock', 'dead', null, false], ['Halden', 'alive', null, false]], 'leader first, hull and death from the rows');
  assert.equal(state.squadListModel({ cq: cqCap, self: { ...squadFix.self, cq: [0, 0, 0, 0, 0, 0, 0] }, players: squadFix.players }), null, 'no squad, no list');
  const revive = byId('revive');
  const units = state.unitMarkerModels({ self: revive.self, players: revive.players, vehicles: revive.vehicles, selfTeam: 'alpha', projector: projectorFor(revive) });
  assert.deepEqual(units.filter(u => u.kind === 'down').map(u => u.id).sort(), ['dn1', 'dn2'], 'downed teammates within 40 m');
  const far = state.unitMarkerModels({ self: { ...revive.self, x: revive.self.x + 60 }, players: revive.players, selfTeam: 'alpha', projector: projectorFor(revive) });
  assert.equal(far.filter(u => u.kind === 'down').length, 0, 'none beyond 40 m');

  const items = state.mapItems({ cq: cqOf(f), self: f.self, players: f.players, vehicles: f.vehicles, selfTeam: 'alpha' });
  const kinds = id => items.filter(i => i.id === id).map(i => i.kind);
  assert.deepEqual(kinds('en1'), ['spotted'], 'cq[3] spotted enemy shows');
  assert.deepEqual(kinds('en2'), [], 'unspotted enemy stays hidden');
  assert.deepEqual(kinds('sq1'), ['squad']); assert.deepEqual(kinds('tm1'), ['team']);
  assert.equal(items.find(i => i.id === 'bravo-tank').rel, 'spotted', 'vehicles[].sp shows the enemy hull');
  assert.equal(items.filter(i => i.kind === 'flag').length, 5); assert.equal(items.filter(i => i.kind === 'hq').length, 2);
  const hidden = state.mapItems({ cq: cqOf(f), self: f.self, players: f.players, vehicles: f.vehicles.map(v => ({ ...v, sp: 0 })), selfTeam: 'alpha' });
  assert.equal(hidden.some(i => i.id === 'bravo-tank'), false);
  const placed = state.minimapPlacement({ x: 0, z: -10 }, { x: 0, z: 0 }, 0, 2);
  assert.ok(Math.abs(placed.x) < 1e-9 && placed.y === -20, 'heading-up: ahead is up');
  ok();
}

/* --------------------------------------------- events: ticker, banners */

{
  assert.deepEqual(state.scoreEntry({ kind: 'score', id: 'me', pts: 250, reason: 'capture' }, 'me').label, SCORE_LABELS.capture);
  assert.equal(state.scoreEntry({ kind: 'score', id: 'other', pts: 100, reason: 'kill' }, 'me'), null, 'only own score events');
  let lines = [];
  lines = stackTicker(lines, state.scoreEntry({ kind: 'score', id: 'me', pts: 10, reason: 'repair' }, 'me'), 0);
  lines = stackTicker(lines, state.scoreEntry({ kind: 'score', id: 'me', pts: 10, reason: 'repair' }, 'me'), 300);
  lines = stackTicker(lines, state.scoreEntry({ kind: 'score', id: 'me', pts: 100, reason: 'kill' }, 'me'), 400);
  assert.deepEqual(lines.map(l => l.text), ['+20 REPAIR ×2', '+100 KILL']);
  assert.equal(stackTicker(lines, null, 400 + TICKER_HOLD_MS).length, 0, 'lines leave after 3 s');

  const b = (ev, team = 'alpha', owner = null) => state.bannerForEvent(ev, team, { flagOwner: owner, flagName: 'Iron Bridge' });
  assert.equal(b({ kind: 'flag_captured', flag: 'C', team: 'alpha' }).title, 'OBJECTIVE C · IRON BRIDGE CAPTURED');
  assert.equal(b({ kind: 'flag_captured', flag: 'C', team: 'bravo' }).tone, 'enemy');
  assert.equal(b({ kind: 'flag_neutralized', flag: 'B', team: 'bravo', prev: 'alpha' }).title, 'OBJECTIVE B · IRON BRIDGE LOST');
  assert.equal(b({ kind: 'flag_neutralized', flag: 'D', team: 'alpha', prev: 'bravo' }).title, 'OBJECTIVE D · IRON BRIDGE NEUTRALIZED');
  assert.equal(b({ kind: 'flag_state', flag: 'B', state: 'neutralizing', team: 'bravo' }, 'alpha', 'alpha').title, 'OBJECTIVE B · IRON BRIDGE UNDER ATTACK');
  assert.equal(b({ kind: 'flag_state', flag: 'D', state: 'neutralizing', team: 'alpha' }, 'alpha', 'bravo'), null, 'no banner for our own attack');
  assert.equal(b({ kind: 'flag_state', flag: 'B', state: 'restoring', team: 'alpha' }, 'alpha', 'alpha'), null);
  assert.equal(b({ kind: 'ticket_low', team: 'alpha', tickets: 75 }).title, 'REINFORCEMENTS LOW');
  assert.equal(b({ kind: 'ticket_low', team: 'bravo', tickets: 30 }).title, 'ENEMY REINFORCEMENTS LOW');
  assert.deepEqual(state.matchEndBanner({ mode: 'conquest', phase: 'post', winner: 'bravo' }, 'bravo').title, 'VICTORY');
  assert.deepEqual(state.matchEndBanner({ mode: 'conquest', phase: 'post', winner: 'alpha' }, 'bravo').title, 'DEFEAT');
  assert.deepEqual(state.matchEndBanner({ mode: 'conquest', phase: 'post', winner: null }, 'bravo').outcome, 'draw');
  assert.equal(state.matchEndBanner({ mode: 'conquest', phase: 'live' }, 'alpha'), null);

  // Scheduling: higher priority replaces, a repeated key within 6 s is dropped, expiry pops the queue.
  let sched = { current: null, queue: [], seen: new Map() };
  sched = scheduleBanner(sched, { key: 'atk:B', priority: 1, title: 'a' }, 0);
  sched = scheduleBanner(sched, { key: 'neu:B', priority: 4, title: 'b' }, 100);
  assert.equal(sched.current.key, 'neu:B'); assert.equal(sched.queue[0].key, 'atk:B');
  sched = scheduleBanner(sched, { key: 'neu:B', priority: 4, title: 'b' }, 200);
  assert.equal(sched.queue.length, 1, 'oscillating events never spam');
  sched = tickBanners(sched, 100 + BANNER_MS);
  assert.equal(sched.current.key, 'atk:B');

  assert.equal(state.vehicleHitMark({ kind: 'vehicle_hit', attacker: 'me', eff: 1 }, 'me'), 'armor');
  assert.equal(state.vehicleHitMark({ kind: 'vehicle_hit', attacker: 'me', eff: 0 }, 'me'), 'spark');
  assert.equal(state.vehicleHitMark({ kind: 'vehicle_hit', attacker: 'x', eff: 1 }, 'me'), null);
  assert.deepEqual(state.hullZoneFlash({ kind: 'vehicle_hit', vehicleId: 't', zone: 'rear', eff: 1 }, { id: 't' }), { zone: 'rear', effective: true });

  const card = state.killerCard({ kind: 'kill', killer: 'en1', victim: 'me', w: 'tankAP', hs: false }, 'me', byId('capturing').players);
  assert.equal(card.name, 'Rourke'); assert.equal(card.weaponName, '120MM AP'); assert.ok(card.distance > 0);
  const restricted = state.killerCard({ kind: 'kill', killer: 'me', victim: 'me', w: 'restricted' }, 'me', []);
  assert.equal(restricted.self, true); assert.equal(restricted.name, 'RESTRICTED AREA');
  assert.equal(state.killerCard({ kind: 'kill', killer: 'me', victim: 'en1', w: 'rifle' }, 'me', []), null);
  ok();
}

/** A combat HUD whose row and hitmarker timers never outlive the test. */
function quietCombat(domParts) {
  const combat = new CombatHudController({ dom: domParts, matchDom: {}, state: {}, isBuilt: () => true, getHudRoot: () => document.body });
  combat._setTimer = () => 0;
  combat._clearTimer = () => {};
  return combat;
}

/* ------------------------------------------- kill feed: every vehicle key */

{
  for (const key of [...Object.keys(VEHICLE_WEAPON_META), 'vehicle', 'restricted']) {
    assert.ok(WEAPON_NAMES[key], `${key} has a kill-feed name`);
    assert.ok(isVehicleKillKey(key) && VEHICLE_KILL_KEYS.includes(key));
    assert.ok(ICON_PATHS[KILL_KEY_ICONS[key]], `${key} has a vector icon`);
  }
  assert.equal(WEAPON_NAMES.vehicle, 'ROADKILL');
  const kf = document.createElement('div');
  const combat = quietCombat({ kf });
  combat.setNames([{ id: 'me', name: 'You' }, { id: 'en1', name: 'Rourke' }]);
  for (const key of [...VEHICLE_KILL_KEYS, 'rocket']) {
    combat.killfeed({ killer: 'en1', victim: 'me', w: key });
    const row = kf.firstChild;
    assert.ok(!row.textContent.includes('ENVIRONMENT'), `${key}: no ENVIRONMENT kill-feed row`);
    assert.ok(row.textContent.includes(WEAPON_NAMES[key]), `${key}: row names ${WEAPON_NAMES[key]}`);
    // The drone's charge and the mortar shell show the deployables' slot art instead.
    if (DEPLOYABLE_KILL_ART[key]) assert.equal(row.querySelector('.kf-weapon-icon')?.src, DEPLOYABLE_KILL_ART[key], `${key}: slot art`);
    else if (key !== 'rocket') assert.equal(row.querySelectorAll('.kf-vehicle-icon').length, 1, `${key}: vector icon`);
  }
  combat.vehicleDestroyed({ kind: 'vehicle_destroyed', vehicleId: 'bravo-tank', type: 'tank', attacker: 'me', assists: [], crewKilled: 2 });
  const destroyed = kf.querySelectorAll('.kf-vehicle-destroyed').at(-1);
  assert.equal(destroyed.textContent, 'YouDESTROYEDTANK+2 CREW');
  assert.equal(destroyed.querySelector('.kf-marker').getAttribute('data-compact'), '+2'); // phone rows print only the count
  combat.dispose?.();
  ok();
}

/* --------------------------------------------- scoreboard and results */

{
  const f = byId('scoreboard');
  const rows = f.players.map(state.scoreboardRow);
  assert.deepEqual(rows.find(r => r.squad === 1 && r.objective === 350), { score: 860, kills: 4, deaths: 2, objective: 350, vehicles: 1, revives: 0, captures: 1, squad: 1, kit: 'engineer' });
  assert.equal(squadName(1), 'ALPHA'); assert.equal(squadName(2), 'BRAVO');
  const grouped = groupBySquad(f.players.filter(p => p.team === 'alpha'));
  assert.deepEqual(grouped.map(p => p.id), ['me', 'sq1', 'sq2', 'tm1', 'tm2'], 'squad 1 (2340 pts) before squad 2 (1420 pts)');

  const parent = document.createElement('div');
  const board = new Scoreboard();
  board.build(parent);
  board.update(f.players, f.match, 'me');
  const heads = board.root.querySelectorAll('th').map(th => th.textContent);
  assert.deepEqual(heads.slice(0, 8), ['SQ', 'PLAYER', 'SCORE', 'K', 'D', 'OBJ', 'VEH', 'REV']);
  const squads = board.root.querySelectorAll('.vb-sb-squad-row').map(r => r.textContent);
  assert.deepEqual(squads, ['SQUAD ALPHA', 'SQUAD BRAVO', 'SQUAD ALPHA', 'SQUAD BRAVO']);
  assert.ok(board.root.textContent.includes(`${TEAM_DISPLAY.alpha} 214`) && board.root.textContent.includes(`${TEAM_DISPLAY.bravo} 187`), 'WEST/EAST ticket headings');
  const sections = board.root.querySelectorAll('.vb-scoreboard-team');
  assert.deepEqual(sections.map(s => s.dataset.rel), ['own', 'enemy']);

  const graph = state.ticketGraphModel(byId('result').match.conquest.ticketGraph, { width: 480, height: 110 });
  assert.equal(graph.durationMs, 600_000); assert.equal(graph.alpha.split(' ').length, 61);
  assert.equal(state.ticketGraphModel([[0, 300, 300]]), null, 'one sample is no graph');
  const mvps = state.conquestMvps(byId('result').match.results);
  assert.deepEqual(mvps.map(m => [m.title, m.name]), /* objective tie 400 = 400 goes to the higher score */ [['MVP', 'Rourke'], ['TOP GUN', 'Rourke'], ['OBJECTIVE', 'Rourke'], ['TANK BUSTER', 'Ibarra'], ['MEDIC', 'Okafor']]);

  const overlay = new MatchResultOverlay();
  const hud = document.createElement('div');
  overlay.build(hud);
  const result = byId('result');
  overlay.update(result.match, result.self, result.players, FIXTURE_NOW);
  assert.equal(overlay.dom.conquest.hidden, false);
  assert.equal(overlay.dom.graph.querySelectorAll('polyline').length, 2);
  assert.deepEqual(overlay.dom.graph.querySelectorAll('polyline').map(l => l.getAttribute('class')), ['vb-result-graph-line is-own', 'vb-result-graph-line is-enemy']);
  assert.equal(overlay.dom.mvps.children.length, 5);
  assert.ok(overlay.dom.detail.textContent.includes('WEST HOLDS THE FRONTIER'));
  overlay.update({ ...result.match, map: 'redrock' }, result.self, result.players, FIXTURE_NOW);
  assert.ok(overlay.dom.detail.textContent.includes('WEST HOLDS THE CANYON'), 'the Redrock result names the canyon');
  overlay.update(result.match, result.self, result.players, FIXTURE_NOW);
  assert.equal(overlay.dom.score.textContent, `${result.match.conquest.tickets.alpha}:${result.match.conquest.tickets.bravo}`);
  // Breakthrough results read in sectors: broken through, or held with the sectors lost so far.
  const bt = structuredClone(result.match);
  delete bt.conquest.bleed;
  bt.conquest.bt = ['alpha', 3, 'AB.C.DE', 0, 0];
  overlay.update(bt, result.self, result.players, FIXTURE_NOW);
  assert.equal(overlay.dom.detail.textContent, 'WEST BROKE THROUGH · 3 OF 3 SECTORS'); assert.equal(overlay.dom.score.textContent, '3 / 3');
  bt.conquest.bt = ['alpha', 1, 'AB.C.DE', 0, 0]; bt.winner = 'bravo';
  overlay.update(bt, result.self, result.players, FIXTURE_NOW);
  assert.equal(overlay.dom.detail.textContent, 'EAST HELD THE LINE · 1 OF 3 SECTORS LOST'); assert.equal(overlay.dom.score.textContent, '1 / 3');
  assert.equal(overlay.dom.title.textContent, 'DEFEAT');
  ok();
}

/* ------------------------------------------------------------ keybinds */

{
  const actions = Object.fromEntries(KEYBINDING_ACTIONS.map(a => [a.id, a]));
  const defaults = defaultKeybindings();
  assert.deepEqual(defaults.spot, ['KeyY']); assert.deepEqual(defaults.bigMap, ['KeyM']);
  for (const [id, code] of [['vehicleCountermeasure', 'KeyX'], ['vehicleCamera', 'KeyC'], ['vehicleWeaponNext', 'KeyQ'], ['vehicleView', 'KeyV']]) {
    assert.deepEqual(defaults[id], [code]); assert.equal(actions[id].context, 'vehicle', `${id} lives in the vehicle context`);
  }
  // Same-context defaults never collide; vehicle keys may share prone/crouch/lean.
  const seen = new Map();
  for (const action of KEYBINDING_ACTIONS) for (const code of defaults[action.id]) {
    const key = `${action.context}:${code}`;
    assert.ok(!seen.has(key), `${code} bound twice in ${action.context}: ${seen.get(key)} and ${action.id}`);
    seen.set(key, action.id);
  }
  const normalized = normalizeKeybindings({});
  assert.deepEqual(normalized.prone, ['KeyX']); assert.deepEqual(normalized.vehicleCountermeasure, ['KeyX']);
  assert.equal(bindingLabel('spot', normalized), 'Y'); assert.equal(bindingLabel('bigMap', normalized), 'M');
  ok();
}

/* -------------------------------------------- render every fixture (DOM) */

function renderFixture(f, { onDeploy = () => {}, onSupport = () => {}, onSpot = () => {} } = {}) {
  const kf = document.createElement('div');
  const combat = quietCombat({ kf, hitmarker: document.createElement('div') });
  combat.setNames(f.players);
  const hud = new ConquestHud(document.body, { combatHud: combat, onDeploy, onSupport, onSpot, eventTarget: dom.window });
  if (f.selection) hud.deploy.selection = { ...hud.deploy.selection, ...f.selection };
  const args = { match: f.match, mapMeta, self: f.self, players: f.players, vehicles: f.vehicles, nowMs: FIXTURE_NOW,
    camera: cameraPose({ ...f.camera, aspect: VIEW.width / VIEW.height }), nearbyVehicle: f.nearbyVehicle, interactHeld: f.interactHeld, viewport: VIEW };
  hud.update(args);
  if (f.dead) hud.setDead(true, f.killer);
  if (f.bigMap) hud.toggleBigMap(true);
  for (const ev of f.events) if (ev.kind === 'kill') combat.killfeed(ev); else hud.handleEvent(ev, 'me');
  hud.update(args);
  return { hud, combat, kf, args };
}

const renderArgs = f => ({ match: f.match, mapMeta, self: f.self, players: f.players, vehicles: f.vehicles, nowMs: FIXTURE_NOW,
  camera: cameraPose({ ...f.camera, aspect: VIEW.width / VIEW.height }), viewport: VIEW });
const shownText = node => (isShown(node) ? node.textContent : '');
const rendered = new Map();
for (const f of fixtures) {
  const r = renderFixture(f);
  rendered.set(f.id, r);
  const { hud } = r;
  assert.equal(hud.root.hidden, false, `${f.id}: HUD visible in Conquest`);
  assert.equal(hud.topBar.chipNodes.size, 5, `${f.id}: five chips`);
  // Breakthrough names the sides by their job (only the attackers count tickets).
  const bt = f.match.conquest.bt;
  const ownName = bt ? (bt[0] === (f.selfTeam === 'bravo' ? 'bravo' : 'alpha') ? 'ATTACKERS' : 'DEFENDERS') : f.selfTeam === 'bravo' ? 'EAST' : 'WEST';
  assert.equal(hud.topBar.own.name.textContent, ownName, `${f.id}: own team left`);
  assert.equal(hud.topBar.clock.textContent, bt ? '24:18' : '14:32');
  // The mortar's key hints fade MORTAR_HINT_MS after the tube is manned (tools/conquest-mortar-test.mjs).
  if (f.id !== 'mortar') assert.ok(!/MOUSE AIM|CLICK FIRE|T EXIT|COLLECTIVE/.test(hud.root.textContent), `${f.id}: no permanent keybind help line`);
}
ok();

/* ---------------------------------------------------------- breakthrough */

{
  // Attacker: the sector track groups the chips (S1 captured, S2 active, S3 locked), the side shows 22 tickets.
  const attack = rendered.get('bt-attack').hud;
  const top = attack.topBar;
  assert.equal(top.root.dataset.variant, 'breakthrough'); assert.equal(top.root.dataset.side, 'attack');
  const boxes = top.sectorNodes.filter(n => n.classList.contains('cq-sector'));
  assert.deepEqual(boxes.map(b => b.dataset.role), ['captured', 'active', 'locked']);
  assert.deepEqual(boxes.map(b => b.label.textContent), ['S1', 'S2', 'S3']);
  assert.deepEqual(boxes.map(b => b.flags.children.filter(c => c.classList.contains('cq-chip')).map(c => c.letter.textContent).join('')), ['AB', 'C', 'DE'], 'chips live in their sector box');
  assert.equal(top.own.tickets.textContent, '22'); assert.equal(top.enemy.tickets.textContent, '', 'defenders count no tickets');
  assert.equal(top.own.bleed.textContent, 'REINFORCEMENTS'); assert.equal(top.enemy.bleed.textContent, 'HOLD THE LINE');
  assert.equal(top.own.fill.style.width, `${(22 / BREAKTHROUGH_RULES.tickets * 100).toFixed(1)}%`, '22 of the pool');
  assert.equal(top.chipNodes.get('D').dataset.role, 'locked'); assert.equal(top.chipNodes.get('A').dataset.role, 'captured');
  assert.equal(attack.markers.flags.get('E').dataset.role, 'locked', 'locked flag markers dim with a padlock');
  assert.ok(attack.markers.flags.get('E').querySelector('.cq-flag-marker-lock'), 'padlock glyph on the marker');
  assert.equal(shownText(attack.banners.title), 'SECTOR 1 CAPTURED'); assert.equal(attack.banners.detail.textContent, `+${BREAKTHROUGH_RULES.refillPerSector} TICKETS · PUSH TO SECTOR 2`);
  assert.equal(top.tag.hidden, true, 'no grace tag without a grace');
  const model = state.breakthroughModel(cqOf(byId('bt-attack')), 'alpha', FIXTURE_NOW);
  assert.equal(model.headline, 'ATTACK SECTOR 2 OF 3');
  assert.ok(Math.abs(model.sectors[1].progress - 0) < 1e-9, 'C still leans to the defenders: no attacker progress');
  // The maps draw the attackers' own bound (lead, red) and the line behind the active sector.
  const fronts = state.mapItems({ cq: cqOf(byId('bt-attack')), self: byId('bt-attack').self, selfTeam: 'alpha' }).filter(i => i.kind === 'front');
  assert.deepEqual(fronts.map(i => `${i.edge}:${i.tone}`), ['rear:border', 'lead:danger']);
  assert.equal(Math.round(fronts[1].x), 72 + 408, 'lead line 40 m past the C|D line (Frontier line 368 + 40)');
  // Plain Conquest has none of it.
  assert.equal(state.breakthroughModel(cqOf(byId('capturing')), 'alpha', FIXTURE_NOW), null);
  assert.equal(state.mapItems({ cq: cqOf(byId('capturing')), self: byId('capturing').self, selfTeam: 'alpha' }).some(i => i.kind === 'front'), false);
  assert.equal(rendered.get('capturing').hud.topBar.root.dataset.variant, '');
}
{
  // Defender behind the lost line inside the grace: the fall-back card and the tag count the grace down.
  const fall = rendered.get('bt-fallback').hud;
  assert.equal(fall.topBar.root.dataset.side, 'defend');
  assert.equal(fall.topBar.own.name.textContent, 'DEFENDERS'); assert.equal(fall.topBar.enemy.tickets.textContent, '26');
  assert.equal(fall.topBar.tag.hidden, false); assert.equal(fall.topBar.tag.textContent, 'FALL BACK 13');
  assert.equal(fall.restricted.root.hidden, false); assert.equal(fall.restricted.root.dataset.kind, 'grace');
  assert.equal(fall.restricted.title.textContent, 'SECTOR LOST · FALL BACK'); assert.equal(fall.restricted.seconds.textContent, '13');
  assert.equal(shownText(fall.banners.title), 'SECTOR 1 LOST'); assert.equal(fall.banners.detail.textContent, 'FALL BACK TO SECTOR 2');
  const boxes = fall.topBar.sectorNodes.filter(n => n.classList.contains('cq-sector'));
  assert.deepEqual(boxes.map(b => b.flags.children.filter(c => c.classList.contains('cq-chip')).map(c => c.letter.textContent).join('')), ['ED', 'C', 'BA'], 'sector order from the attackers\' side');
  // Once the grace ran out the server's timer (cq[4]) takes over with the front wording.
  const self = { ...byId('bt-fallback').self, cq: [...byId('bt-fallback').self.cq] };
  self.cq[4] = 64;
  const late = state.restrictedModel(self, cqOf(byId('bt-fallback')), { nowMs: FIXTURE_NOW + 20_000 });
  assert.equal(late.kind, 'front'); assert.equal(late.title, 'SECTOR LOST · OUT OF BOUNDS'); assert.equal(late.detail, 'RETREAT TO SECTOR 2');
  // Standing on the right side of the line: nothing.
  const safe = { ...self, x: 300, cq: [...byId('bt-fallback').self.cq] };
  assert.equal(state.restrictedModel(safe, cqOf(byId('bt-fallback')), { nowMs: FIXTURE_NOW }), null);
}
{
  const ot = rendered.get('bt-overtime').hud;
  assert.equal(ot.topBar.tag.textContent, 'OVERTIME'); assert.equal(ot.topBar.tag.dataset.kind, 'overtime');
  assert.equal(ot.topBar.own.tickets.textContent, '0'); assert.equal(ot.topBar.own.bleed.textContent, 'OVERTIME'); assert.equal(ot.topBar.own.box.dataset.low, 'true');
  assert.equal(shownText(ot.banners.title), 'OVERTIME');
  assert.deepEqual(ot.topBar.sectorNodes.filter(n => n.classList.contains('cq-sector')).map(b => b.dataset.role), ['captured', 'captured', 'active']);
  // Banners from both sides of each Breakthrough event.
  const cap = { kind: 'sector_captured', sector: 1, next: 2, team: 'alpha', flags: ['C'], refill: 30, tickets: 50 };
  assert.equal(state.bannerForEvent(cap, 'alpha').title, 'SECTOR 2 CAPTURED'); assert.equal(state.bannerForEvent(cap, 'bravo').title, 'SECTOR 2 LOST');
  const last = { ...cap, sector: 2, next: -1, refill: 0 };
  assert.equal(state.bannerForEvent(last, 'alpha').title, 'BROKEN THROUGH'); assert.equal(state.bannerForEvent(last, 'bravo').title, 'LINE BROKEN');
  assert.equal(state.bannerForEvent({ kind: 'sector_overtime', team: 'alpha' }, 'bravo').title, 'ATTACKERS OUT OF TICKETS');
  // Match end names how the round was decided.
  const end = (winner, bt) => state.matchEndBanner({ mode: 'conquest', phase: 'post', winner, conquest: { v: 2, flags: [], bt } }, 'alpha');
  assert.equal(end('alpha', ['alpha', 3, 'AB.C.DE', 0, 0]).detail, 'ATTACKERS BROKE THROUGH');
  assert.equal(end('bravo', ['alpha', 1, 'AB.C.DE', 0, 0]).detail, 'DEFENDERS HELD THE LINE');
  assert.equal(end('bravo', undefined).detail, 'EAST WINS');
}
{
  // Deploy: the HQ entry is the forward HQ on the taken sector, A and B are forward flags; no tickets refuses everything.
  const f = byId('bt-deploy');
  const model = state.deployModel({ cq: cqOf(f), self: f.self, players: f.players, vehicles: f.vehicles, nowMs: FIXTURE_NOW, selection: f.selection });
  const hq = model.options.find(o => o.kind === 'hq');
  assert.equal(hq.label, 'FORWARD HQ'); assert.equal(hq.detail, 'FLAGS A B'); assert.equal(hq.forward, true);
  assert.ok(Math.abs(hq.x - (232 + 272) / 2) < 1e-6, 'forward HQ centred between A and B');
  assert.deepEqual(model.options.filter(o => o.kind === 'flag').map(o => `${o.id}:${o.detail.endsWith('FORWARD')}`), ['A:true', 'B:true']);
  const broke = cqOf(f); broke.tickets = { alpha: 0, bravo: 0 };
  const refused = state.deployModel({ cq: broke, self: f.self, players: f.players, vehicles: f.vehicles, nowMs: FIXTURE_NOW, selection: f.selection });
  assert.ok(refused.options.every(o => !o.ok && o.reason === 'tickets')); assert.equal(refused.reasonText, 'NO REINFORCEMENTS LEFT');
  assert.equal(state.deployRefusedText('tickets'), 'NO REINFORCEMENTS LEFT');
}
ok();

{
  const cap = rendered.get('capturing').hud;
  assert.equal(shownText(cap.ring.label), 'CAPTURING'); assert.equal(cap.ring.ownCount.textContent, '3'); assert.equal(cap.ring.enemyCount.textContent, '1');
  assert.equal(cap.ring.root.dataset.tone, 'own');
  assert.equal(cap.topBar.enemy.bleed.textContent, '▼ 1/3s'); assert.equal(cap.topBar.own.bleed.textContent, '');
  assert.deepEqual(cap.ticker.list.children.map(n => n.textContent), ['+100KILL', '+50ATTACKER KILL', '+25HEADSHOT']);
  assert.equal(cap.ticker.total.textContent, '+175');
  const chipC = cap.topBar.chipNodes.get('C');
  assert.equal(chipC.dataset.owner, 'neutral'); assert.equal(chipC.dataset.lean, 'own'); assert.equal(chipC.style.getPropertyValue('--fill'), '0.380');
  assert.equal(cap.markers.flags.get('C').hidden, true);
  assert.ok(textsDrawn(cap.minimap.context).includes('C'), 'minimap paints flag letters');
  assert.equal(cap.minimap.root.hidden, false);

  assert.equal(shownText(rendered.get('neutralizing').hud.ring.label), 'NEUTRALIZING');
  const contested = rendered.get('contested').hud;
  assert.equal(contested.ring.root.dataset.tone, 'contested'); assert.equal(contested.topBar.chipNodes.get('C').dataset.contested, 'true');
  assert.equal(contested.markers.flags.get('C').dataset.contested, 'true');
  const defending = rendered.get('defending').hud;
  assert.equal(shownText(defending.ring.label), 'DEFENDING');
  assert.equal(shownText(defending.banners.title), 'OBJECTIVE B · ST. ALDRIC UNDER ATTACK');
  const restoring = rendered.get('restoring').hud;
  assert.equal(shownText(restoring.ring.label), 'RESTORING'); assert.equal(restoring.topBar.own.bleed.textContent, '▼ 1/1s');
  assert.equal(shownText(restoring.banners.title), 'REINFORCEMENTS LOW');
  assert.equal(restoring.topBar.own.box.dataset.low, 'true');

  const east = rendered.get('east-relative').hud;
  assert.ok(east.topBar.own.box.classList.contains('cq-team-own'), 'EAST rides in the blue own slot');
  assert.equal(east.topBar.own.tickets.textContent, '233');
  assert.equal(east.topBar.chipNodes.get('D').dataset.owner, 'own');
  assert.equal(shownText(east.banners.title), 'OBJECTIVE C · IRON BRIDGE NEUTRALIZED');

  // Iron Bridge collapse: held countdown banner and chip badge from match.conquest.br; the destroyed banner and map note.
  const failingBridge = rendered.get('bridge-failing').hud;
  assert.equal(shownText(failingBridge.banners.title), 'IRON BRIDGE COLLAPSING');
  assert.equal(failingBridge.banners.root.dataset.tone, 'hazard');
  assert.equal(failingBridge.banners.detail.textContent, 'GET OFF THE SPAN · 3 S', 'the countdown reads the fall time');
  assert.equal(failingBridge.banners.bar.hidden, false);
  assert.equal(failingBridge.topBar.chipNodes.get('C').dataset.bridge, 'hazard');
  assert.equal(failingBridge.topBar.chipNodes.get('C').badge.hidden, false);
  assert.equal(failingBridge.topBar.chipNodes.get('B').badge.hidden, true, 'only the bridge flag gets the badge');
  // A player who joins during the groan never saw the `failing` event: the snapshot's stage raises the banner, once.
  {
    const groan = byId('bridge-failing');
    const { hud: joiner } = renderFixture({ ...groan, events: [] });
    assert.equal(shownText(joiner.banners.title), 'IRON BRIDGE COLLAPSING', 'a joiner gets the collapsing banner from match.conquest.br');
    assert.equal(joiner.banners.detail.textContent, 'GET OFF THE SPAN · 3 S', 'with the countdown to the fall');
    const pushes = [];
    const push = joiner.banners.push.bind(joiner.banners);
    joiner.banners.push = (...a) => { pushes.push(a[0]?.key); return push(...a); };
    joiner.update(renderArgs(groan)); joiner.update(renderArgs(groan));
    joiner.handleEvent(groan.events[0], 'me');
    joiner.update(renderArgs(groan));
    assert.deepEqual(pushes, ['bridge:failing'], 'the late event pushes the same banner (dropped as a repeat), the snapshot never again');
    joiner.dispose();
    const { hud: witness } = renderFixture(groan);
    const seen = [];
    const wpush = witness.banners.push.bind(witness.banners);
    witness.banners.push = (...a) => { seen.push(a[0]?.key); return wpush(...a); };
    witness.update(renderArgs(groan));
    assert.deepEqual(seen, [], 'a player who saw the event gets no second banner from the snapshot');
    witness.dispose();
  }
  const downBridge = rendered.get('bridge-down').hud;
  assert.equal(shownText(downBridge.banners.title), 'IRON BRIDGE DESTROYED');
  assert.equal(downBridge.banners.bar.hidden, true);
  assert.equal(downBridge.topBar.chipNodes.get('C').dataset.bridge, 'down');
  assert.equal(cap.topBar.chipNodes.get('C').badge.hidden, true, 'an intact bridge shows no badge');

  const oob = rendered.get('out-of-bounds').hud;
  assert.equal(oob.restricted.root.hidden, false); assert.equal(oob.restricted.seconds.textContent, '7');
  assert.equal(oob.restricted.title.textContent, 'OUT OF BOUNDS');

  const revive = rendered.get('revive').hud;
  assert.equal(revive.interact.root.hidden, false); assert.equal(revive.interact.label.textContent, 'HOLD REVIVE MERCER');
  assert.equal(revive.interact.arc.getAttribute('stroke-dashoffset'), (2 * Math.PI * 17 * 0.4).toFixed(2), 'hold ring from cq[6] = 60 %');
  assert.equal(revive.markers.units.filter(n => !n.hidden && n.dataset.kind === 'down').length, 2);
  ok();
}

{
  const css = readFileSync(new URL('../public/styles/conquest.css', import.meta.url), 'utf8');
  assert.match(css, /--cq-own:\s*var\(--side-own\)/); assert.match(css, /--cq-enemy:\s*var\(--side-enemy\)/); assert.match(css, /--cq-neutral:\s*#d8d8d8/);
  for (const sheet of ['../public/style.css', '../public/styles/menu-base.css']) {
    const root = readFileSync(new URL(sheet, import.meta.url), 'utf8');
    assert.match(root, /--side-own:\s*#4cc3ff/); assert.match(root, /--side-enemy:\s*#ff8a3d/);
  }
  assert.match(css, /\.cq-team-own \.cq-tickets \{ color: var\(--cq-own\)/, 'own tickets are blue whatever the team');
  ok();
}

{
  const tank = rendered.get('tank-driver');
  const panel = tank.hud.vehiclePanel;
  assert.equal(panel.root.hidden, false); assert.equal(panel.name.textContent, 'TANK'); assert.equal(panel.root.dataset.hp, 'critical');
  assert.deepEqual(panel.badges.children.map(n => n.textContent), ['DISABLED', 'BURNING']);
  assert.deepEqual(panel.weapons.children.map(n => n.querySelector('.cq-weapon-name').textContent), ['120MM AP', '120MM HE', 'COAX 7.62']);
  assert.equal(panel.weapons.children[0].dataset.state, 'reloading');
  assert.equal(panel.cmLabel.textContent, 'SMOKE 46%');
  assert.equal(panel._zones.rear.classList.contains('is-hit'), true, 'rear AT hit flashes the rear zone');
  assert.ok(tank.kf.textContent.includes('DESTROYED') && tank.kf.textContent.includes('JEEP'), 'X DESTROYED JEEP row from vehicle_destroyed');
  assert.ok(!tank.kf.textContent.includes('ENVIRONMENT'));
  assert.ok(tank.combat.dom.hitmarker.classList.contains('vb-armor-hit'), 'effective own hull hit: yellow armour marker');
  assert.ok(tank.hud.reticles.context.calls.length > 0, 'tank reticle painted');
  {
    const row = tank.hud.seated.row;
    const vehicleController = { renderRow: { ...row, yaw: Math.PI / 2 }, driveInput: { brake: 1 } };
    tank.hud.update({ ...tank.args, vehicleController });
    assert.equal(panel.role.textContent, 'W 270°', 'the heading follows the presented hull');
    assert.equal(panel.driveHint.textContent, 'BRAKING');
    vehicleController.renderRow.id = 'previous-hull';
    vehicleController.driveInput.brake = 0;
    tank.hud.update({ ...tank.args, vehicleController });
    assert.equal(panel.role.textContent, 'NE 024°', 'a previous vehicle cannot supply the heading');
    assert.equal(panel.driveHint.textContent, 'SPACE · BRAKE');
  }
  {
    // The impact marker casts with the HUD's solid-block shell picker, never the controller's camera picker.
    const casts = { shell: 0, camera: 0 };
    const shellHud = new ConquestHud(document.body, { eventTarget: dom.window, shellRaycast: () => { casts.shell++; return null; } });
    shellHud.update({ ...tank.args, vehicleController: { raycast: () => { casts.camera++; return null; } } });
    assert.ok(casts.shell > 0 && casts.camera === 0, `shell picker used (${casts.shell} casts, ${casts.camera} camera casts)`);
    shellHud.dispose();
  }
  tank.hud.update(tank.args);
  assert.equal(document.body.dataset.vehicleSeated, 'true', 'seated flag hides the infantry ammo card');

  for (const [id, label] of [['heli-pilot', 'LOCKING'], ['heli-gunner', 'LOCKED'], ['transport-door', 'MISSILE INBOUND']]) {
    const hud = rendered.get(id).hud;
    assert.equal(hud.lock.root.hidden, false); assert.equal(hud.lock.root.dataset.state, String({ LOCKING: 1, LOCKED: 2, 'MISSILE INBOUND': 3 }[label]));
    assert.ok(hud.lock.label.textContent.startsWith(label), `${id} lock banner`);
  }
  const jet = rendered.get('jet').hud;
  const jetText = textsDrawn(jet.reticles.context);
  // No ground cast in this fixture: the altitude tape falls back to the absolute height.
  assert.ok(jetText.includes('KM/H') && jetText.includes('ALT M') && jetText.includes('LOCKING 70%'), 'speed/alt tapes and locker label');
  assert.equal(rendered.get('tank-commander').hud.vehiclePanel.cm.hidden, true);

  // Chin gunner through the gimbal sensor (docs/design/conquest/gunner-sensor/): the HUD
  // grades the world (body[data-vehicle-sight]), shows the sensor dressing and draws the
  // rangefinder, heading and zoom from the camera and the authoritative mount row.
  {
    const f = byId('heli-gunner');
    const hud = new ConquestHud(document.body, { eventTarget: dom.window, shellRaycast: () => ({ t: 412.4 }) });
    hud.update({ ...renderArgs(f), vehicleController: { sightActive: true, view: { zoom: 4 }, viewState: () => null } });
    const text = textsDrawn(hud.reticles.context);
    assert.ok(text.includes('RNG 0412 M'), `rangefinder from the sight line (${text.join('|')})`);
    assert.ok(text.includes('SENSOR \u00B7 BW \u00B7 NFOV 4.0x'), 'sensor mode and the optic zoom');
    assert.ok(text.some(t => /^HDG \d{3} \u00B7 EL [-+]?\d+$/.test(t)), 'heading and elevation');
    assert.ok(text.includes('TURRET ENVELOPE'), 'the turret envelope box under the frame');
    assert.equal(document.body.dataset.vehicleSight, 'sensor'); assert.equal(hud.sensor.hidden, false);
    hud.update({ ...renderArgs(f), vehicleController: { sightActive: false, viewState: () => null } });
    assert.equal(document.body.dataset.vehicleSight, '', 'first person without the sight: no grade');
    assert.equal(hud.sensor.hidden, true);
    assert.ok(textsDrawn(hud.reticles.context).includes('25MM CHIN \u00B7 GIMBAL'), 'the plain gimbal box');
    hud.dispose();
    // The tank driver's DRIVER periscope: the phosphor dressing and its light grade, gone in any other view.
    const scopeFixture = byId('tank-periscope');
    const driverHud = new ConquestHud(document.body, { eventTarget: dom.window });
    const driverView = view => ({ ...renderArgs(scopeFixture), vehicleController: { yaw: scopeFixture.aim.yaw, pitch: scopeFixture.aim.pitch, viewState: () => ({ view }) } });
    driverHud.update(driverView('driver'));
    assert.equal(document.body.dataset.vehicleSight, 'periscope'); assert.equal(driverHud.scope.hidden, false); assert.equal(driverHud.sensor.hidden, true);
    assert.equal(driverHud.root.dataset.vehicleView, 'driver');
    driverHud.update(driverView('chase'));
    assert.equal(document.body.dataset.vehicleSight, '', 'chase view: no grade'); assert.equal(driverHud.scope.hidden, true);
    driverHud.update(driverView('driver'));
    driverHud.dispose();
    assert.equal(document.body.dataset.vehicleSight, '', 'dispose clears the grade');
    const readout = state.sensorReadout({ x: 0, y: 50, z: 0, yaw: -Math.PI / 2, pitch: -0.3, zoom: 4 }, { raycast: () => ({ t: 412.4 }) });
    assert.deepEqual([readout.range, readout.heading, readout.elevation, readout.zoom], [412, 90, -17, 4], 'east is 090');
    assert.equal(state.sensorReadout({ yaw: 0, pitch: 0 }, {}).range, null, 'no return without a raycast');
    const gimbal = state.reticleModel(seatedOf(f), { projector: projectorFor(f), sight: { ...f.camera, zoom: 1 } });
    assert.ok(gimbal.sensor?.pip, 'the barrel pip projects from the mount row');
    assert.equal(gimbal.sensor.slewing, false, 'the fixture camera looks along the chin gun');
    ok();
  }
  // Mouse-aim pilots: the aim circle at the centre and the nose marker apart from
  // it, speed / AGL tapes with the climb rate, the jet's throttle bar and stall
  // warning, and the first-entry control hint (docs/design/conquest/flight).
  const flightRender = id => {
    const f = byId(id);
    globalThis.localStorage?.removeItem?.(FLIGHT_HINT.prefKey);
    const hud = new ConquestHud(document.body, { eventTarget: dom.window,
      shellRaycast: (origin, dir) => (dir?.y < -0.9 ? { t: f.flight.agl + 0.5 } : null) });
    const args = { ...renderArgs(f), vehicleController: { aimFlight: true, flight: { mode: 'aim' }, viewState: () => null } };
    hud.update(args);
    const reticle = state.reticleModel(state.seatedVehicle(f.self, f.vehicles), { projector: projectorFor(f),
      raycast: (origin, dir) => (dir?.y < -0.9 ? { t: f.flight.agl + 0.5 } : null), flightAim: true });
    return { hud, reticle, text: textsDrawn(hud.reticles.context) };
  };
  {
    const { hud, reticle, text } = flightRender('jet-aim');
    assert.equal(reticle.aim, true); assert.equal(reticle.flight.agl, 94); assert.equal(reticle.flight.throttle, 0.85);
    assert.ok(Math.hypot(reticle.boresight.x - reticle.center.x, reticle.boresight.y - reticle.center.y) > 30, 'the nose marker sits apart from the aim circle');
    assert.ok(text.includes('AGL M') && text.includes('THR 85%') && text.includes('94') && !text.some(t => t.startsWith('STALL')), `jet aim instruments (${text.join('|')})`);
    assert.equal(hud.vehiclePanel.telemetry.textContent, '230 KM/H · AGL 94 M · THR 85%');
    assert.equal(isShown(hud.flightHint.root), true, 'a first pilot-seat entry shows the control hint');
    assert.ok(/MOUSE AIM/.test(hud.flightHint.root.textContent) && /THROTTLE/.test(hud.flightHint.root.textContent) && /AIRBRAKE/.test(hud.flightHint.root.textContent));
    hud.dispose();
    const stall = flightRender('jet-stall');
    assert.ok(stall.text.includes('STALL \u00B7 NOSE DOWN'), 'the stall warning');
    assert.equal(stall.hud.vehiclePanel.telemetry.dataset.stall, 'true');
    stall.hud.dispose();
    assert.ok(!stall.text.some(t => t.startsWith('MAP EDGE')), 'no edge chip away from the edge');
    const edge = flightRender('jet-edge');
    assert.ok(edge.text.includes('MAP EDGE \u00B7 AUTOPILOT'), `the map-edge safety pilot is shown (${edge.text.join('|')})`);
    edge.hud.dispose();
    const oob = flightRender('jet-oob');
    assert.equal(oob.hud.restricted.root.hidden, false, 'the aircraft out-of-bounds countdown is shown');
    assert.equal(oob.hud.restricted.title.textContent, 'OUT OF BOUNDS');
    assert.equal(oob.hud.restricted.detail.textContent, 'TURN BACK OR LOSE THE AIRCRAFT \u00B7 7 S');
    oob.hud.dispose();
    const heli = flightRender('heli-aim');
    assert.equal(heli.reticle.kind, 'pods'); assert.equal(heli.reticle.aim, true); assert.equal(heli.reticle.flight.throttle, null);
    assert.ok(heli.text.includes('\u25B2 2.6 M/S') && heli.text.includes('AGL M') && !heli.text.some(t => t.startsWith('THR')), `heli climb readout (${heli.text.join('|')})`);
    const hint = heli.hud.flightHint.root.textContent;
    assert.ok(/MOUSE AIM/.test(hint) && /SPACE/.test(hint) && /SHIFT/.test(hint) && /RELEASE = HOVER/.test(hint), `heli hint (${hint})`);
    heli.hud.dispose();
  }
  {
    // The hint is for the first few pilot-seat entries per aircraft and mode, then stays away.
    const store = new Map(), storage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };
    const hint = new FlightHint(document.body, { storage, times: 2, showMs: 1000 });
    const pilot = (vehicleId, mode = 'aim') => ({ type: 'plane', vehicleId, mode });
    hint.update(pilot('a'), 0); assert.equal(hint.root.hidden, false);
    hint.update(pilot('a'), 1200); assert.equal(hint.root.hidden, true, 'it fades after showMs');
    hint.update(null, 1300); hint.update(pilot('b'), 1400); assert.equal(hint.root.hidden, false, 'second entry');
    hint.update(null, 1500); hint.update(pilot('c'), 1600); assert.equal(hint.root.hidden, true, 'not after the first entries');
    hint.update(null, 1700); hint.update(pilot('d', 'keyboard'), 1800); assert.equal(hint.root.hidden, false, 'a new flight mode gets its own hint');
    assert.deepEqual(flightHintItems('plane', 'aim', defaultKeybindings()).map(i => [...(i.keys ?? []), i.text].join(' ')),
      ['MOUSE AIM', 'W S SHIFT THROTTLE / AB', 'A D ROLL', 'CTRL AIRBRAKE']);
    assert.deepEqual(flightHintItems('plane', 'mouse', defaultKeybindings()).map(i => [...(i.keys ?? []), i.text].join(' ')),
      ['MOUSE STICK', 'W S SHIFT THROTTLE / AB', 'Q E RUDDER', 'CTRL AIRBRAKE']);
    assert.deepEqual(flightHintItems('plane', 'keyboard', defaultKeybindings()).map(i => [...(i.keys ?? []), i.text].join(' ')),
      ['W S SHIFT THROTTLE / AB', 'A D ROLL', 'SPACE PULL UP', 'CTRL AIRBRAKE']);
    assert.deepEqual(flightHintItems('helicopter', 'aim', defaultKeybindings()).map(i => [...(i.keys ?? []), i.text].join(' ')),
      ['MOUSE AIM', 'SPACE SHIFT UP / DOWN', 'W A S D MOVE', 'RELEASE = HOVER']);
  }
  {
    // Jet handling telemetry: 60 fps presented pose, FPM velocity vector, real 3D pitch ladder,
    // 1P flightAim projection + freelook suppression, mouse-stick virtual ring, AB/BRK/G/pre-stall/GPWS.
    const f = byId('jet-aim'), seated = seatedOf(f), row = seated.row;
    const proj = projectorFor(f);
    const { Reticles } = await import('../public/js/ui/conquest/reticles.js');
    const canvas = new Reticles(document.body);
    const baseModel = state.reticleModel(seated, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      flightAim: true, cameraEye: f.camera, viewYaw: f.camera.yaw });
    assert.ok(baseModel.fpm && Number.isFinite(baseModel.fpm.x), 'airborne jet exposes FPM velocity vector');
    assert.ok(Array.isArray(baseModel.ladder) && baseModel.ladder.some(r => r.deg === 0), '3D pitch ladder includes true horizon');
    const shifted = state.reticleModel(seated, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      presented: { ...row, yaw: row.yaw + 0.12, pitch: row.pitch + 0.08 }, cameraEye: f.camera, viewYaw: f.camera.yaw });
    assert.ok(Math.hypot(shifted.boresight.x - baseModel.boresight.x, shifted.boresight.y - baseModel.boresight.y) > 20,
      '60 fps presented pose moves boresight smoothly ahead of raw snapshot');
    const offAim = state.reticleModel(seated, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      flightAim: true, flightAimDir: { yaw: f.camera.yaw + 0.35, pitch: f.camera.pitch + 0.2 }, cameraEye: f.camera });
    assert.ok(Math.hypot(offAim.aimPoint.x - offAim.center.x, offAim.aimPoint.y - offAim.center.y) > 40,
      '1P flightAimDir projects off-center aim accurately');
    const freelook = state.reticleModel(seated, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      flightAim: true, flightAimDir: { yaw: f.camera.yaw, pitch: f.camera.pitch }, freeLook: true });
    assert.equal(freelook.aim, false, 'freelook suppresses mouse-aim steering circle');
    const stickModel = state.reticleModel(seated, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      flightMode: 'mouse', flightStick: { x: 0.65, y: -0.4 }, cameraEye: f.camera, viewYaw: f.camera.yaw });
    assert.deepEqual(stickModel.stick, { x: 0.65, y: -0.4 });
    canvas.draw(stickModel, null, 1280, 720);
    // AB, G-load, GPWS, airbrake & pre-stall HUD readouts + panel tags.
    const hotRow = { ...row, ab: 1, gLoad: 4.6, gpws: 0.8, airbrake: 0, throttle: 1, enginePower: 1 };
    const hotModel = state.reticleModel({ ...seated, row: hotRow }, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      flightAim: true, rollOverride: 1, cameraEye: f.camera, viewYaw: f.camera.yaw });
    assert.equal(hotModel.flight.afterburner, 1);
    assert.equal(hotModel.flight.gLoad, 4.6);
    assert.equal(hotModel.flight.gpws, 0.8);
    assert.ok(hotModel.flight.cornerMinKmh > hotModel.flight.stallKmh && hotModel.flight.cornerMaxKmh > hotModel.flight.cornerMinKmh);
    canvas.draw(hotModel, null, 1280, 720);
    const hotText = textsDrawn(canvas.context);
    assert.ok(hotText.includes('AB') && hotText.includes('4.6 G') && hotText.includes('\u25B2 PULL UP \u25B2'), `AB/G/GPWS HUD (${hotText.join('|')})`);
    // G-load sits on its own row strictly below THR % so the two readouts never overlap horizontally.
    const gCall = canvas.context.calls.find(c => c[0] === 'fillText' && c[1] === '4.6 G');
    const thrCall = canvas.context.calls.find(c => c[0] === 'fillText' && String(c[1]).startsWith('THR '));
    assert.ok(gCall && thrCall && gCall[3] >= thrCall[3] + 10, `G readout clears THR vertically (${gCall?.[3]} vs ${thrCall?.[3]})`);
    assert.ok(canvas.flightBoxes.speed.bottom > canvas.flightBoxes.throttle.bottom + 20, 'speed box covers G-load row');
    const hotPanel = new VehiclePanel(document.body);
    hotPanel.update(state.vehiclePanelModel({ ...seated, row: hotRow }, { selfId: f.self.id, players: f.players, selfTeam: f.selfTeam,
      raycast: (_o, d) => (d?.y < -0.9 ? { t: 94.5 } : null) }), 0);
    assert.ok(hotPanel.telemetry.textContent.endsWith(' · AB') && hotPanel.telemetry.dataset.ab === 'true');
    const brkRow = { ...row, ab: 0, airbrake: 1, aoa: 0.25, stalled: false, gLoad: 1.0 };
    const brkModel = state.reticleModel({ ...seated, row: brkRow }, { projector: proj, vehicles: f.vehicles, selfTeam: f.selfTeam,
      cameraEye: f.camera, viewYaw: f.camera.yaw });
    assert.equal(brkModel.flight.preStall, true); assert.equal(brkModel.flight.preStallReason, 'aoa');
    canvas.draw(brkModel, null, 1280, 720);
    const brkText = textsDrawn(canvas.context);
    assert.ok(brkText.includes('BRK') && brkText.includes('HIGH AOA'), `BRK/pre-stall HUD (${brkText.join('|')})`);
    hotPanel.update(state.vehiclePanelModel({ ...seated, row: brkRow }, { selfId: f.self.id, players: f.players, selfTeam: f.selfTeam }), 0);
    assert.ok(hotPanel.telemetry.textContent.endsWith(' · BRK') && hotPanel.telemetry.dataset.airbrake === 'true');
    hotPanel.root.remove(); canvas.canvas.remove();
  }

  const enter = rendered.get('enter-jeep').hud;
  assert.equal(enter.interact.label.textContent, 'ENTER JEEP · F2 GUNNER'); assert.equal(enter.interact.ringBox.hidden, true);
  assert.equal(enter.vehiclePanel.root.hidden, true);

  const big = rendered.get('big-map').hud;
  assert.equal(big.bigMap.open, true); assert.equal(big.bigMap.root.hidden, false);
  const bigText = textsDrawn(big.bigMap.map.context);
  for (const name of ['KESTREL FARM', 'IRON BRIDGE', 'KESSLER WORKS']) assert.ok(bigText.includes(name), `big map labels ${name}`);
  const squadHud = rendered.get('capturing').hud;
  assert.equal(squadHud.squadList.root.hidden, false);
  assert.equal(squadHud.squadList.head.textContent, 'ALPHA SQUAD');
  assert.deepEqual(squadHud.squadList.rows.filter(n => !n.hidden).map(n => n.label.textContent), ['Brannock', 'Halden', 'Kestrel']);
  assert.equal(rendered.get('deploy').hud.squadList.root.hidden, true, 'no squad list while dead (deploy screen)');
  const rev = rendered.get('revive').hud.squadList.rows.find(n => n.label.textContent === 'Mercer');
  assert.equal(rev.dataset.state, 'down'); assert.equal(rev.state.textContent, 'DOWN');
  // Map layering: flag names paint after every hull and spawn badge, so no badge covers a name.
  for (const [id, map] of [['deploy', rendered.get('deploy').hud.deploy.map], ['big-map', big.bigMap.map]]) {
    const all = map.context.calls;
    const calls = all.slice(all.findLastIndex(c => c[0] === 'clearRect'));
    const lastBadge = calls.findLastIndex(c => c[0] === 'arc' || c[0] === 'fill');
    const firstName = calls.findIndex(c => c[0] === 'fillText' && c[1] === 'IRON BRIDGE');
    assert.ok(firstName > lastBadge, `${id}: IRON BRIDGE is drawn above the badges (${firstName} > ${lastBadge})`);
  }
  // Badges on a flag step aside, at most maxShift from their true spot, and off each other.
  const badges = [{ x: 100, y: 100, ox: 100, oy: 100, r: 10 }, { x: 101, y: 100, ox: 101, oy: 100, r: 10 }];
  declutter(badges, [{ x: 100, y: 100, r: 15 }], { px: 400, maxShift: 40 });
  for (const b of badges) {
    assert.ok(Math.hypot(b.x - 100, b.y - 100) >= 25 - 0.5, `badge clears the flag (${b.x.toFixed(1)}, ${b.y.toFixed(1)})`);
    assert.ok(Math.hypot(b.x - b.ox, b.y - b.oy) <= 40 + 1e-6, 'badge stays near its true spot');
  }
  assert.ok(Math.hypot(badges[0].x - badges[1].x, badges[0].y - badges[1].y) >= 20 - 0.5, 'badges clear each other');
  ok();
}

/* ---------------------------------------------- interactions (callbacks) */

{
  const f = byId('revive');
  const supports = [];
  const { hud, args } = renderFixture(f, { onSupport: intent => supports.push(intent) });
  assert.deepEqual(supports, [{ type: 'revive', targetId: 'dn1' }], 'held ≥ 300 ms near a downed mate sends support');
  hud.update({ ...args, nowMs: FIXTURE_NOW + 100 });
  hud.update({ ...args, nowMs: FIXTURE_NOW + 250 });
  assert.equal(supports.length >= 1, true);
  hud.update({ ...args, interactHeld: 0 });
  const before = supports.length;
  hud.update({ ...args, interactHeld: 0 });
  assert.equal(supports.length, before, 'releasing Interact stops the pump');

  const spots = [];
  const spotter = renderFixture(byId('capturing'), { onSpot: () => spots.push(1) }).hud;
  dom.window.dispatchEvent({ type: 'keydown', code: 'KeyY', key: 'y', repeat: false, target: document.body });
  assert.equal(spots.length, 1, 'Y spots');
  dom.window.dispatchEvent({ type: 'vb-conquest-action', detail: { action: 'spot' } });
  assert.equal(spots.length, 2, 'touch SPOT (vb-conquest-action) routes through the HUD');
  spotter.handleEvent({ kind: 'spot', by: 'me', ids: ['en1', 'en2'] }, 'me');
  assert.equal(spotter.spotFlash.textContent, '2 ENEMIES SPOTTED');
  dom.window.dispatchEvent({ type: 'keydown', code: 'KeyM', key: 'm', repeat: false, target: document.body });
  assert.equal(spotter.bigMap.open, true, 'M opens the full map');
  spotter.dispose();
  assert.equal(document.body.dataset.vehicleSeated, undefined);

  // Merged Interact state (keyboard / pad / touch USE) is timed by the HUD itself.
  const timed = [];
  const reviveHud = new ConquestHud(document.body, { onSupport: i => timed.push(i), eventTarget: dom.window });
  const reviveArgs = { ...renderArgs(f), interactHeld: undefined };
  reviveHud.update({ ...reviveArgs, interactDown: true });
  assert.equal(timed.length, 0, 'a fresh press is not a hold yet');
  reviveHud._downSince -= CONQUEST_RULES.repairHoldStartMs + 10;
  reviveHud.refresh({ interactDown: true });
  assert.deepEqual(timed, [{ type: 'revive', targetId: 'dn1' }], 'interactDown held past repairHoldStartMs pumps support');
  reviveHud.refresh({ interactDown: false });
  assert.equal(reviveHud._downSince, null);
  // Pressing and holding the prompt itself (touch) also counts; a tap on a revive prompt never enters a hull.
  const interacts = [];
  reviveHud.interact.root.dispatchEvent({ type: 'pointerdown', pointerId: 3 });
  reviveHud.interact.pressedAt -= 400;
  reviveHud.refresh({ nowMs: FIXTURE_NOW + 1000 });
  assert.equal(timed.length, 2, 'holding the prompt sends support');
  reviveHud.interact.root.dispatchEvent({ type: 'pointerup', pointerId: 3 });
  assert.equal(reviveHud.interact.pressedMs(0), 0);
  reviveHud.dispose();
  const enterHud = new ConquestHud(document.body, { onInteract: () => interacts.push('enter'), eventTarget: dom.window });
  enterHud.update({ ...renderArgs(byId('enter-jeep')), nearbyVehicle: byId('enter-jeep').nearbyVehicle });
  enterHud.interact.root.click();
  assert.deepEqual(interacts, ['enter'], 'tapping ENTER enters');
  enterHud.update(renderArgs(f));
  enterHud.interact.root.click();
  assert.deepEqual(interacts, ['enter'], 'tapping a revive prompt does not');
  enterHud.dispose();

  // Menus (gameplay input closed): Y and M do nothing.
  const gated = [];
  const menuHud = new ConquestHud(document.body, { onSpot: () => gated.push(1), eventTarget: dom.window, inputEnabled: () => false });
  menuHud.update(renderArgs(byId('capturing')));
  dom.window.dispatchEvent({ type: 'keydown', code: 'KeyY', key: 'y', repeat: false, target: document.body });
  dom.window.dispatchEvent({ type: 'keydown', code: 'KeyM', key: 'm', repeat: false, target: document.body });
  assert.equal(gated.length, 0); assert.equal(menuHud.bigMap.open, false);
  const interactCode = defaultKeybindings().interact[0];
  dom.window.dispatchEvent({ type: 'keydown', code: interactCode, key: interactCode.slice(-1).toLowerCase(), repeat: false, target: document.body });
  assert.equal(menuHud._interactDownAt, null, 'Interact behind a menu never starts a revive / repair hold');
  menuHud.dispose();

  // The vehicle controller prevents the T release it turns into an enter/exit tap.
  // The HUD's hold still ends there, or a stale start would pump support later.
  const staleHud = new ConquestHud(document.body, { eventTarget: dom.window });
  staleHud.update(renderArgs(byId('enter-jeep')));
  dom.window.dispatchEvent({ type: 'keydown', code: interactCode, key: 't', repeat: false, target: document.body });
  assert.notEqual(staleHud._interactDownAt, null, 'T starts the HUD hold while no hull is in range');
  dom.window.dispatchEvent({ type: 'keyup', code: interactCode, key: 't', repeat: false, target: document.body, defaultPrevented: true });
  assert.equal(staleHud._interactDownAt, null, 'a consumed (prevented) T release still ends the hold');
  staleHud.dispose();

  // Gamepad: D-pad right spots, R3 toggles the full map unless scoped; seated,
  // D-pad up takes the next free seat, LB pops countermeasures and Y cycles weapons.
  const padSpots = [], padCalls = [];
  const padHud = new ConquestHud(document.body, { onSpot: () => padSpots.push(1), eventTarget: dom.window });
  padHud.update(renderArgs(byId('capturing')));
  assert.equal(padHud.padInput({ pressed: null }), false, 'no pad frame does nothing');
  padHud.padInput({ pressed: { buy: true } });
  assert.equal(padSpots.length, 1, 'D-pad right spots');
  padHud.padInput({ pressed: { zoom: true }, scoped: true });
  assert.equal(padHud.bigMap.open, false, 'R3 while scoped stays a zoom step');
  padHud.padInput({ pressed: { zoom: true } });
  assert.equal(padHud.bigMap.open, true, 'R3 opens the full map');
  padHud.padInput({ pressed: { zoom: true } });
  assert.equal(padHud.bigMap.open, false, 'R3 closes it again');
  padHud.padInput({ pressed: { buy: true }, blocked: true });
  assert.equal(padSpots.length, 1, 'nothing acts behind the settings menu');
  const tankFixture = byId('tank-driver');
  // Free the commander seat so D-pad up has a seat to move to.
  const driver = { ...tankFixture, vehicles: tankFixture.vehicles.map(row => (row.seatOccupants?.driver === 'me'
    ? { ...row, seatOccupants: { driver: 'me' } } : row)) };
  const fakeController = { requestSeat: i => padCalls.push(['seat', i]), queueCountermeasure: () => padCalls.push(['cm']),
    queueWeaponNext: () => padCalls.push(['weapon']), cycleView: () => padCalls.push(['view']) };
  padHud.update({ ...renderArgs(driver), vehicleController: fakeController });
  padHud.padInput({ pressed: { slotUp: true, lastWeapon: true, weapon: true } });
  assert.deepEqual(padCalls, [['seat', 1], ['cm'], ['weapon']], 'D-pad up asks for the free commander seat (F2)');
  padHud.padInput({ pressed: { grenadePouch: true } });
  assert.deepEqual(padCalls.at(-1), ['view'], 'seated, D-pad down cycles the camera view');
  // The view strip: shown for VIEW_STRIP_MS after V with the seat's views, the active one marked.
  const viewState = { type: 'tank', seatId: 'driver', view: 'cockpit', changedAt: performance.now(),
    views: [{ id: 'chase', label: 'CHASE' }, { id: 'action', label: 'ACTION' }, { id: 'cockpit', label: 'HATCH' }] };
  padHud.update({ ...renderArgs(driver), vehicleController: { ...fakeController, viewState: () => viewState } });
  const strip = padHud.root.querySelector('.cq-view');
  assert.equal(strip.hidden, false, 'the strip shows right after a view change');
  assert.deepEqual([...strip.querySelectorAll('.cq-view-item')].map(item => item.textContent), ['CHASE', 'ACTION', 'HATCH']);
  assert.equal(strip.querySelector('[data-active="true"]').dataset.view, 'cockpit');
  assert.equal(strip.querySelector('.cq-view-key').textContent, 'V');
  viewState.changedAt = performance.now() - VIEW_STRIP_MS - 1;
  padHud.update({ ...renderArgs(driver), vehicleController: { ...fakeController, viewState: () => viewState } });
  assert.equal(strip.hidden, true, 'and leaves after VIEW_STRIP_MS');
  assert.equal(viewStripModel({ ...viewState, changedAt: 0, views: viewState.views.slice(0, 1) }, 10), null, 'single-view seats show no strip');
  padHud.dispose();
  const gatedPad = new ConquestHud(document.body, { onSpot: () => padSpots.push(1), eventTarget: dom.window, inputEnabled: () => false });
  gatedPad.update(renderArgs(byId('capturing')));
  gatedPad.padInput({ pressed: { buy: true, zoom: true } });
  assert.equal(padSpots.length, 1); assert.equal(gatedPad.bigMap.open, false, 'pad Conquest actions wait for gameplay input');
  gatedPad.dispose();
  ok();
}

/* ------------------------------------ frame pacing, hint, deploy, reticles */

{
  document.documentElement.classList.remove('vb-touch-mode');
  const { MAP_HINT_MS } = await import('../public/js/ui/conquest-hud.js');
  const { DeployScreen } = await import('../public/js/ui/conquest/deploy-screen.js');
  const f = byId('capturing');
  const hud = new ConquestHud(document.body, { eventTarget: dom.window });
  const args = renderArgs(f);
  hud.update(args);
  assert.equal(shownText(hud.ring.label), 'CAPTURING', 'a snapshot draws immediately before refresh() drives frames');
  let renders = 0;
  const draw = hud._render.bind(hud);
  hud._render = () => { renders++; draw(); };
  hud.refresh({ nowMs: FIXTURE_NOW + 8 });
  assert.equal(renders, 1);
  hud.update({ ...args, nowMs: FIXTURE_NOW + 16 });
  assert.equal(renders, 1, 'frame-driven: a snapshot only ingests, the next frame draws (no double render)');
  assert.equal(hud.self, args.self, 'the ingested state is current for events');
  hud.refresh({ nowMs: FIXTURE_NOW + 20 });
  assert.equal(renders, 2);
  hud._refreshAt -= 1000;
  hud.update({ ...args, nowMs: FIXTURE_NOW + 40 });
  assert.equal(renders, 3, 'once refresh() stops, snapshots draw again');
  // The M / Y hint is onboarding, not a permanent keybind line.
  assert.equal(isShown(hud.bigMapHint), true); assert.equal(hud.bigMapHint.textContent, 'M MAP · Y SPOT');
  hud._shownAt -= MAP_HINT_MS + 1;
  hud._refreshAt = null;
  hud.update(args);
  assert.equal(isShown(hud.bigMapHint), false, 'the hint goes away after MAP_HINT_MS');
  const used = new ConquestHud(document.body, { eventTarget: dom.window });
  used.update(args);
  used.spot();
  used.update(args);
  assert.equal(isShown(used.bigMapHint), false, 'or once the player has spotted or opened the map');
  used.dispose(); hud.dispose();

  // Airborne crew never count toward a capture: no ring while flying over a zone, the ring again once landed.
  {
    const air = new ConquestHud(document.body, { eventTarget: dom.window });
    const heli = { id: 'my-heli', type: 'helicopter', team: 'alpha', x: f.self.x, y: f.self.y, z: f.self.z, yaw: 0, hp: 650,
      seatOccupants: { driver: 'me' }, occupantId: 'me', mounts: [[0, 0, 14, 0, 0], [0, 0, -1, 0, 0]] };
    air.update({ ...args, vehicles: [{ ...heli, grounded: false }] });
    assert.equal(air.seated?.row.id, 'my-heli'); assert.equal(air.ring.root.hidden, true, 'flying: no capture ring');
    air.update({ ...args, vehicles: [heli] });
    assert.equal(air.ring.root.hidden, false, 'landed in the zone: the ring is back');
    air.dispose();
  }

  // A readied spawn that leaves the option list (flag lost) asks again instead of a stale "deploying".
  const deploy = byId('deploy');
  const sent = [];
  const screen = new DeployScreen(document.body, { onDeploy: c => sent.push(c) });
  screen.setOpen(true);
  screen.selection = { spawn: 'flag:A', kit: 'engineer', variant: 1 };
  const cqA = cqOf(deploy);
  screen.update({ cq: cqA, self: deploy.self, players: deploy.players, vehicles: deploy.vehicles, nowMs: FIXTURE_NOW });
  assert.equal(screen.deploy(), true); assert.equal(screen.readied, true);
  assert.deepEqual(sent, [{ spawn: 'flag:A', kit: 'engineer', variant: 1, gadget: 0, upgrades: {} }]);
  const lostA = { ...deploy.match, conquest: { ...deploy.match.conquest,
    flags: deploy.match.conquest.flags.map(t => (t[0] === 'A' ? ['A', -100, 'bravo', 'idle', 0, 0] : t)) } };
  screen.update({ cq: state.readConquest(lostA, mapMeta), self: deploy.self, players: deploy.players, vehicles: deploy.vehicles, nowMs: FIXTURE_NOW });
  assert.equal(screen.selection.spawn, 'hq'); assert.equal(screen.readied, false);
  assert.equal(sent.length, 1, 'nothing is sent behind the player\'s back');
  assert.ok(screen.button.textContent.startsWith('DEPLOY ·'), screen.button.textContent);
  screen.root.remove();

  // Gamepad on the deploy screen: D-pad steps deployable spawns, LB/RB the kit, A deploys.
  const padSent = [];
  const padDeploy = new ConquestHud(document.body, { onDeploy: c => padSent.push(c), eventTarget: dom.window, inputEnabled: () => false });
  padDeploy.update(renderArgs(deploy));
  padDeploy.setDead(true);
  padDeploy.update(renderArgs(deploy));
  const spawns = padDeploy.deploy.model.options.filter(o => o.ok).map(o => o.spawn);
  assert.ok(spawns.length >= 2, 'the deploy fixture offers several spawns');
  const firstSpawn = padDeploy.deploy.model.selectedKey;
  padDeploy.padInput({ pressed: { grenadePouch: true } });
  assert.equal(padDeploy.deploy.model.selectedKey, spawns[(spawns.indexOf(firstSpawn) + 1) % spawns.length], 'D-pad down picks the next spawn');
  padDeploy.padInput({ pressed: { slotUp: true } });
  assert.equal(padDeploy.deploy.model.selectedKey, firstSpawn, 'D-pad up steps back');
  const kits = padDeploy.deploy.model.kits.map(card => card.id);
  const firstKit = padDeploy.deploy.selection.kit;
  padDeploy.padInput({ pressed: { grenade: true } });
  assert.equal(padDeploy.deploy.selection.kit, kits[(kits.indexOf(firstKit) + 1) % kits.length], 'RB picks the next kit');
  padDeploy.padInput({ pressed: { lastWeapon: true } });
  assert.equal(padDeploy.deploy.selection.kit, firstKit, 'LB steps back');
  padDeploy.padInput({ pressed: { jump: true } });
  assert.deepEqual(padSent.map(c => [c.spawn, c.kit]), [[firstSpawn, firstKit]], 'A deploys the shown choice while gameplay input is closed');
  padDeploy.dispose();

  // Gimbal and door arcs read the shared mount limits; gimbal pitch is relative to the hull.
  const gunner = byId('heli-gunner');
  const seated = state.seatedVehicle(gunner.self, gunner.vehicles);
  const pitched = { ...seated, row: { ...seated.row, pitch: 0.2,
    mounts: seated.row.mounts.map((m, i) => (i === state.mountState(seated.row, 'gunner', 'chin').index ? [m[0], 0.1, ...m.slice(2)] : m)) } };
  const gimbal = state.reticleModel(pitched, { projector: projectorFor(gunner), vehicles: gunner.vehicles, selfTeam: 'alpha' });
  assert.ok(Math.abs(gimbal.pitch - -0.1) < 1e-9, 'world pitch 0.1 on a hull pitched 0.2 is 0.1 below the gimbal axis');
  assert.deepEqual([gimbal.pitchMin, gimbal.pitchMax, gimbal.yawLimit], [-1.05, 0.17, 1.9]);
  const doorFix = byId('transport-door');
  const door = state.reticleModel(state.seatedVehicle(doorFix.self, doorFix.vehicles), { projector: projectorFor(doorFix), vehicles: doorFix.vehicles });
  assert.equal(door.arc, 1.4);

  // Killer card prefers the server's lethal shot length; marker glyphs follow the hull type.
  const card = state.killerCard({ kind: 'kill', killer: 'en1', victim: 'me', w: 'sniper', dist: 212.4 }, 'me', f.players);
  assert.equal(card.distance, 212.4);
  const markers = new (await import('../public/js/ui/conquest/markers.js')).WorldMarkers(document.body);
  const unit = (vehicleType) => ({ kind: 'spotted-vehicle', id: 'v', vehicleType, name: '', distance: 50, x: 10, y: 10 });
  markers.update([], [unit('tank')]);
  const node = markers.units[0], tankGlyph = node.glyph.children[0];
  markers.update([], [unit('plane')]);
  assert.notEqual(node.glyph.children[0], tankGlyph, 'a reused marker node redraws its hull glyph');
  markers.root.remove();
  ok();
}

/* ------------------------- battlefield overview image (Redrock Canyon) */

{
  // The minimap, big map and deploy map load the overview when ConquestHud is
  // built: a Redrock match must never fetch Frontier's 1.6 MB overview first.
  const { setOverviewMap, OVERVIEW_URLS } = await import('../public/js/ui/conquest/map-painter.js');
  const savedImage = globalThis.Image, fetched = [];
  globalThis.Image = class { constructor() { this.dataset = {}; } set src(url) { fetched.push(url); this._src = url; } get src() { return this._src; } };
  try {
    setOverviewMap('frontier');
    const hud = new ConquestHud(document.body, { eventTarget: dom.window, mapId: 'redrock' });
    assert.ok(fetched.length > 0 && fetched.every(url => url === OVERVIEW_URLS.redrock), `only Redrock's overview loads (${fetched.join(', ')})`);
    hud.dispose();
    fetched.length = 0;
    const frontierHud = new ConquestHud(document.body, { eventTarget: dom.window, mapId: 'frontier' });
    assert.ok(fetched.length > 0 && fetched.every(url => url === OVERVIEW_URLS.frontier), 'the next Frontier match loads Frontier\'s overview');
    frontierHud.dispose();
  } finally {
    if (savedImage === undefined) delete globalThis.Image; else globalThis.Image = savedImage;
    setOverviewMap('frontier');
  }
  ok();
}

/* ------------------------------------------ capture tool overlap rule */

{
  const { overlaps } = await import('./conquest-hud-capture.mjs');
  const box = (left, top, w, h) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h });
  assert.deepEqual(overlaps({ minimap: box(10, 120, 104, 104), vehicle: box(200, 600, 150, 120), ring: box(160, 450, 70, 70),
    buttons: [{ action: 'fire', box: box(300, 700, 70, 70) }, { action: 'jump', box: box(320, 690, 60, 60) }] }),
  ['vehicle × touch:fire', 'vehicle × touch:jump'], 'HUD boxes against touch buttons; buttons among themselves are touch-controls\' own contract');
  assert.deepEqual(overlaps({ minimap: box(0, 0, 10, 10), ring: box(10, 0, 10, 10), buttons: [] }), [], 'touching edges do not overlap');
  ok();
}

for (const { hud } of rendered.values()) hud.dispose();
dom.restore();
console.log(`Conquest UI: ${checks} groups passed (read model, ${fixtures.length} fixture states rendered, kill feed, scoreboard, results, keybinds)`);
