// Conquest touch controls (WP7): per-seat button sets (drive, fly, fire, seat
// cycle, camera view, countermeasure, map, spot), Conquest button routing through the HUD
// to the vehicle controller, the seat-change release and the seated HUD flag; the
// Support's MORTAR button on foot (shown with the M-81, routed to the mortar intent).
import assert from 'node:assert/strict';
import { installFakeDom } from './lib/conquest-ui-dom.mjs';
import { COUNTERMEASURES, VEHICLE_TOPOLOGY, seatWeaponList } from '../shared/conquest-contract.js';

const dom = installFakeDom({ width: 844, height: 390 });
const { document } = dom;
const { TouchControls, visibleTouchActions, TOUCH_ACTIONS, CONQUEST_TOUCH_ACTIONS, CONQUEST_TOUCH_EVENT } = await import('../public/js/engine/touch-controls.js');
const { ConquestHud } = await import('../public/js/ui/conquest-hud.js');
const state = await import('../public/js/ui/conquest-hud-state.js');
const { cameraPose } = await import('../public/js/ui/conquest/projection.js');
const { conquestHudFixtures, fixtureMapMeta, FIXTURE_NOW } = await import('../public/js/capture/conquest-hud-fixtures.js');

const fixtures = conquestHudFixtures();
const mapMeta = fixtureMapMeta();
const fixture = id => fixtures.find(f => f.id === id);
const infantry = { alive: true, canFire: true, canReload: true, canBuy: false, canMedkit: true, canBuild: false, canThrow: true, grenadeTotal: 3, weaponCount: 3 };

/** The touch context the integrator builds for a seat, plus the HUD's Conquest fields. */
function seatContext(type, seatId, { cmr = 100 } = {}) {
  const seat = VEHICLE_TOPOLOGY[type].find(s => s.id === seatId);
  const row = { id: `alpha-${type}`, type, team: 'alpha', hp: 100, cmr, seatOccupants: { [seatId]: 'me' } };
  return {
    ...infantry, vehicleSeated: true, vehicleType: type, vehicleId: row.id, vehicleSeatId: seatId, vehicleRole: seat.role,
    vehicleCanDrive: seat.drives, vehicleCanFire: seatWeaponList(type, seatId).length > 0,
    ...state.conquestTouchFields({ active: true, seated: { row, seat } }),
  };
}
const actions = ctx => [...visibleTouchActions(ctx)].sort();

/* ------------------------------------------------------- per-seat sets */

{
  assert.equal(new Set(TOUCH_ACTIONS).size, TOUCH_ACTIONS.length);
  assert.ok(TOUCH_ACTIONS.filter(a => a !== 'crouch' && a !== 'melee').length <= 31, 'visibility mask fits a 32-bit int');
  for (const action of CONQUEST_TOUCH_ACTIONS) assert.ok(TOUCH_ACTIONS.includes(action));

  const expected = {
    'tank:driver': ['bigMap', 'comms', 'countermeasure', 'fire', 'jump', 'spot', 'vehicleSeat', 'vehicleView'],
    'tank:commander': ['bigMap', 'comms', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'helicopter:driver': ['bigMap', 'comms', 'countermeasure', 'fire', 'flightBrake', 'flightDown', 'flightUp', 'spot', 'vehicleSeat', 'vehicleView'],
    'helicopter:gunner': ['bigMap', 'comms', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'transport:driver': ['bigMap', 'comms', 'countermeasure', 'flightBrake', 'flightDown', 'flightUp', 'spot', 'vehicleSeat', 'vehicleView'],
    'transport:door-left': ['bigMap', 'comms', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'transport:rear-right': ['bigMap', 'comms', 'spot', 'vehicleSeat', 'vehicleView'],
    'plane:driver': ['bigMap', 'comms', 'countermeasure', 'fire', 'flightBrake', 'flightDown', 'flightUp', 'spot', 'vehicleView'],
    'jeep:driver': ['bigMap', 'comms', 'jump', 'spot', 'vehicleSeat', 'vehicleView'],
    'jeep:gunner': ['bigMap', 'comms', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'artillery:driver': ['bigMap', 'comms', 'jump', 'spot', 'vehicleSeat', 'vehicleView'],
    'artillery:launcher': ['bigMap', 'comms', 'countermeasure', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'artillery:top-gunner': ['bigMap', 'comms', 'fire', 'spot', 'vehicleSeat', 'vehicleView'],
    'mortar:operator': ['bigMap', 'comms', 'fire', 'spot'],
  };
  for (const [key, list] of Object.entries(expected)) {
    const [type, seatId] = key.split(':');
    assert.deepEqual(actions(seatContext(type, seatId)), list, key);
  }
  // Countermeasures belong to types that carry one (COUNTERMEASURES) and to the driving seat.
  // (Deployables such as the mortar have no driving seat and no countermeasure.)
  for (const [type, cm] of Object.entries(COUNTERMEASURES).filter(([type]) => VEHICLE_TOPOLOGY[type].some(s => s.id === 'driver'))) {
    assert.equal(seatContext(type, 'driver').vehicleCountermeasure, cm, `${type} countermeasure kind`);
  }
  assert.equal(seatContext('tank', 'driver', { cmr: 40 }).vehicleCountermeasureReady, false);
  // VIEW cycles the seat's camera views (V). The tank driver's include the DRIVER periscope.
  assert.equal(seatContext('tank', 'driver').vehicleViewCount, 4);
  assert.equal(seatContext('tank', 'commander').vehicleViewCount, 2);
  assert.equal(visibleTouchActions({ ...seatContext('jeep', 'gunner'), vehicleViewCount: 1 }).has('vehicleView'), false, 'a single view needs no VIEW');
  assert.equal(visibleTouchActions({ ...infantry, conquest: true, vehicleViewCount: 4 }).has('vehicleView'), false, 'on foot: no VIEW');
  // On foot in Conquest: infantry set plus MAP, COMMS and SPOT; elsewhere no Conquest buttons.
  assert.deepEqual(actions({ ...infantry, conquest: true }).filter(a => CONQUEST_TOUCH_ACTIONS.includes(a)), ['bigMap', 'comms', 'spot']);
  assert.deepEqual(actions(infantry).filter(a => CONQUEST_TOUCH_ACTIONS.includes(a)), []);
  assert.equal(visibleTouchActions({ ...seatContext('tank', 'driver'), alive: false }).size, 0, 'dead: nothing but pause');
  assert.deepEqual(actions({ alive: false, deployOpen: true }), ['deploy']);
}

/* --------------------------------------------- DOM: labels and release */

{
  const moves = [], holds = [];
  const touch = new TouchControls({ documentRef: document, onMove: v => moves.push(v), onHold: (a, h) => holds.push([a, h]) });
  touch.mount(document.body);
  touch.setEnabled(true);
  touch.setContext(seatContext('tank', 'driver', { cmr: 40 }));
  assert.equal(touch.dom.jump.textContent, 'BRAKE'); assert.equal(touch.dom.jump.getAttribute('aria-label'), 'Brake vehicle');
  assert.equal(touch.dom.countermeasure.textContent, 'SMOKE'); assert.equal(touch.dom.countermeasure.dataset.ready, 'false');
  assert.equal(touch.root.dataset.vehicleType, 'tank');
  for (const action of ['vehicleSeat', 'countermeasure', 'bigMap', 'spot']) assert.equal(touch.dom[action].classList.contains('is-hidden'), false, `${action} shown`);
  assert.equal(touch.dom.deploy.classList.contains('is-hidden'), true);
  // Gunners cannot drive: the stick hides and releases.
  touch.setContext(seatContext('tank', 'commander'));
  assert.equal(touch.dom.move.hidden, true);
  assert.deepEqual(moves.at(-1), { x: 0, y: 0, magnitude: 0 }, 'changing seat recentres the stick');
  touch.setContext(seatContext('helicopter', 'driver'));
  assert.equal(touch.dom.countermeasure.textContent, 'FLARES'); assert.equal(touch.root.classList.contains('is-aircraft'), true);
  assert.equal(touch.dom.flightUp.getAttribute('aria-label'), 'Climb helicopter');
  touch.setContext(seatContext('plane', 'driver'));
  assert.equal(touch.dom.flightUp.getAttribute('aria-label'), 'Pitch aircraft up');
  touch.setContext({ ...infantry, conquest: true });
  assert.equal(touch.dom.jump.textContent, 'JUMP'); assert.equal(touch.dom.move.hidden, false);
  assert.equal(touch.root.classList.contains('is-aircraft'), false);
  touch.dispose();
}

/* ---------------------- Launcher reuses two slots without stale presses */

{
  const actions = [];
  const record = event => actions.push(event.detail.action);
  dom.window.addEventListener(CONQUEST_TOUCH_EVENT, record);
  const touch = new TouchControls({ documentRef: document });
  touch.mount(document.body); touch.setEnabled(true);
  const { vehicleView: mode, countermeasure: snap } = touch.dom;
  const launcher = seatContext('artillery', 'launcher');
  const press = (button, type, pointerId) => button.dispatchEvent({ type, pointerId });
  const tap = button => { press(button, 'pointerdown', 1); press(button, 'pointerup', 1); };
  touch.setContext({ ...seatContext('tank', 'driver'), vehicleViewLabel: 'CHASE' });
  touch.setContext(launcher);
  assert.ok(touch.root.classList.contains('is-launcher'));
  assert.equal(mode.textContent, 'MODE');
  assert.equal(mode.dataset.view, '', 'the camera icon is cleared');
  assert.match(mode.getAttribute('aria-label'), /HE.*cluster/);
  assert.equal(snap.textContent, 'SNAP');
  assert.match(snap.getAttribute('aria-label'), /Snap launcher/);
  assert.equal(snap.dataset.ready, undefined, 'the countermeasure timer is cleared');
  tap(mode); tap(snap); tap(touch.dom.vehicleSeat);
  assert.deepEqual(actions, ['launcherMode', 'launcherSnap', 'vehicleSeat']);
  actions.length = 0;
  press(mode, 'pointerdown', 2); press(mode, 'pointercancel', 2); press(mode, 'pointerup', 2);
  press(snap, 'pointerdown', 3);
  touch.setContext({ ...launcher, scoreboardOpen: true });
  touch.setContext(launcher);
  press(snap, 'pointerup', 3);
  press(mode, 'pointerdown', 4); press(snap, 'pointerdown', 5);
  touch.setContext({ ...seatContext('tank', 'driver'), vehicleViewLabel: 'CHASE' });
  press(mode, 'pointerup', 4); press(snap, 'pointerup', 5);
  assert.deepEqual(actions, [], 'cancellation, overlays and swapping seats all discard pending taps');
  assert.ok(!touch.root.classList.contains('is-launcher'));
  assert.equal(mode.textContent, 'CHASE'); assert.equal(snap.textContent, 'SMOKE');
  tap(mode); tap(snap);
  assert.deepEqual(actions, ['vehicleView', 'countermeasure']);
  touch.dispose();
  dom.window.removeEventListener(CONQUEST_TOUCH_EVENT, record);
}

/* ------------------------ Conquest buttons -> HUD -> vehicle controller */

{
  const calls = [];
  const controller = {
    requestSeat: index => { calls.push(['seat', index]); return true; },
    queueCountermeasure: () => { calls.push(['cm']); return true; },
    interactHeldMs: () => 0,
    cycleView: () => { calls.push(['view']); return 'chase'; },
  };
  const spots = [];
  const hud = new ConquestHud(document.body, { onSpot: () => spots.push(1), eventTarget: dom.window });
  const f = fixture('transport-door');
  const args = { match: f.match, mapMeta, self: f.self, players: f.players, vehicles: f.vehicles, nowMs: FIXTURE_NOW,
    camera: cameraPose({ ...f.camera, aspect: 844 / 390 }), viewport: { width: 844, height: 390 }, vehicleController: controller };
  hud.update(args);
  assert.equal(document.body.dataset.vehicleSeated, 'true');
  const fields = hud.touchContextFields();
  assert.deepEqual(fields, { ...state.CONQUEST_TOUCH_DEFAULTS, conquest: true, deployOpen: false, vehicleSeatCount: 5, vehicleCountermeasure: null, vehicleCountermeasureReady: false, vehicleViewCount: 2 });
  assert.deepEqual(state.conquestTouchFields({ active: false }), state.CONQUEST_TOUCH_DEFAULTS, 'outside Conquest every key resets');

  const touch = new TouchControls({ documentRef: document });
  touch.mount(document.body); touch.setEnabled(true);
  touch.setContext({ ...infantry, vehicleSeated: true, vehicleType: 'transport', vehicleSeatId: 'door-left', vehicleRole: 'gunner', vehicleCanDrive: false, vehicleCanFire: true, ...fields });
  const press = (action, id) => {
    touch.dom[action].dispatchEvent({ type: 'pointerdown', pointerId: id });
    touch.dom[action].dispatchEvent({ type: 'pointerup', pointerId: id });
  };
  press('vehicleSeat', 1);
  assert.deepEqual(calls, [['seat', 2]], 'SEAT asks for the next free seat (door-right, F3)');
  press('spot', 2);
  assert.equal(spots.length, 1);
  press('bigMap', 3);
  assert.equal(hud.bigMap.open, true, 'MAP opens the full map');
  press('bigMap', 4);
  assert.equal(hud.bigMap.open, false);
  // VIEW cycles the seat's camera through the vehicle controller (V).
  press('vehicleView', 8);
  assert.deepEqual(calls, [['seat', 2], ['view']], 'VIEW cycles the camera view');
  calls.pop();
  // Hidden buttons never fire (countermeasure belongs to the pilot).
  press('countermeasure', 5);
  assert.deepEqual(calls, [['seat', 2]]);

  // As pilot of the attack helicopter the countermeasure reaches the controller.
  const pilot = fixture('heli-pilot');
  hud.update({ ...args, match: pilot.match, self: pilot.self, players: pilot.players, vehicles: pilot.vehicles });
  const pilotFields = hud.touchContextFields();
  assert.equal(pilotFields.vehicleCountermeasure, 'flares'); assert.equal(pilotFields.vehicleCountermeasureReady, true);
  touch.setContext({ ...infantry, vehicleSeated: true, vehicleType: 'helicopter', vehicleSeatId: 'driver', vehicleRole: 'pilot', vehicleCanDrive: true, vehicleCanFire: true, ...pilotFields });
  press('countermeasure', 6);
  assert.deepEqual(calls.at(-1), ['cm']);
  const sent = calls.length;
  press('vehicleSeat', 7);
  assert.equal(calls.length, sent, 'the gunner seat is taken: no seat request');
  assert.equal(state.nextFreeSeatIndex({ type: 'helicopter', seatOccupants: { driver: 'me', gunner: null } }, 'driver'), 1);

  hud.dispose();
  assert.equal(document.body.dataset.vehicleSeated, undefined, 'dispose clears the seated flag');
  assert.equal(dom.window.listenerCount(CONQUEST_TOUCH_EVENT), 0);
  touch.dispose();
}

/* ------------------------------- MORTAR: the Support's mortar on touch */

{
  // The button follows the HUD's canMortar: on foot with the M-81 picked, never seated, dead or outside Conquest.
  assert.equal(state.conquestTouchFields({ active: true, deployable: 'mortar' }).canMortar, true);
  assert.equal(state.conquestTouchFields({ active: true, deployable: null }).canMortar, false, 'no mortar gadget: no button');
  assert.equal(state.conquestTouchFields({ active: true, dead: true, deployable: 'mortar' }).canMortar, false, 'dead: no button');
  const row = { id: 'alpha-tank', type: 'tank', team: 'alpha', hp: 100, seatOccupants: { driver: 'me' } };
  assert.equal(state.conquestTouchFields({ active: true, deployable: 'mortar', seated: { row, seat: VEHICLE_TOPOLOGY.tank[0] } }).canMortar, false, 'seated: no button');
  assert.equal(state.conquestTouchFields({ active: false, deployable: 'mortar' }).canMortar, false, 'outside Conquest: no button');
  assert.ok(actions({ ...infantry, conquest: true, canMortar: true }).includes('mortar'), 'on foot with the mortar: MORTAR shown');
  assert.ok(!actions({ ...infantry, conquest: true }).includes('mortar'));
  assert.ok(!actions({ ...infantry, canMortar: true }).includes('mortar'), 'outside Conquest: never');
  assert.ok(!actions({ ...seatContext('tank', 'driver'), canMortar: true }).includes('mortar'), 'seated: never');

  const mortars = [];
  const hud = new ConquestHud(document.body, { onMortar: () => { mortars.push(1); return true; }, eventTarget: dom.window });
  const f = fixture('capturing');
  const support = { ...f.self, cq: [2, ...f.self.cq.slice(1)] };
  const args = { match: f.match, mapMeta, self: support, players: f.players.map(p => (p.id === f.self.id ? support : p)), vehicles: f.vehicles,
    nowMs: FIXTURE_NOW, camera: cameraPose({ ...f.camera, aspect: 844 / 390 }), viewport: { width: 844, height: 390 } };
  hud.deploy.selection = { ...hud.deploy.selection, kit: 'support', gadget: 0 };
  hud.update(args);
  // Gadget 0 is the AMMO CRATE (contract v8): the same button places it.
  assert.deepEqual([hud.touchContextFields().canMortar, hud.touchContextFields().mortarLabel], [true, 'AMMO'], 'a Support with the ammo crate: AMMO');
  hud.deploy.selection = { ...hud.deploy.selection, gadget: 1 };
  hud.update(args);
  const fields = hud.touchContextFields();
  assert.equal(fields.canMortar, true, 'a Support with the M-81 on foot: MORTAR');
  const touch = new TouchControls({ documentRef: document });
  touch.mount(document.body); touch.setEnabled(true);
  touch.setContext({ ...infantry, ...fields });
  assert.equal(touch.dom.mortar.textContent, 'MORTAR');
  assert.equal(touch.dom.mortar.classList.contains('is-hidden'), false);
  touch.dom.mortar.dispatchEvent({ type: 'pointerdown', pointerId: 11 });
  touch.dom.mortar.dispatchEvent({ type: 'pointerup', pointerId: 11 });
  assert.equal(mortars.length, 1, 'MORTAR sends the mortar intent through the HUD');
  touch.setContext({ ...infantry, ...fields, canMortar: false });
  assert.equal(touch.dom.mortar.classList.contains('is-hidden'), true);
  // The HUD refuses on its own while the kit carries no deployable (a stale button press).
  const assault = { ...f.self, cq: [0, ...f.self.cq.slice(1)] };
  hud.update({ ...args, self: assault, players: f.players.map(p => (p.id === f.self.id ? assault : p)) });
  assert.equal(hud.conquestAction('mortar'), false);
  assert.equal(mortars.length, 1);
  hud.dispose();
  touch.dispose();
}

{
  // The seated EXIT reminder leaves on desktop after a few seconds; on touch it is the exit button and stays.
  const { InteractPrompt, EXIT_PROMPT_MS } = await import('../public/js/ui/conquest/interact.js');
  const prompt = new InteractPrompt(document.body);
  const exit = { type: 'exit', label: 'EXIT JET' };
  const hiddenAt = (nowMs, touch = false, model = exit) => { prompt.update(model, { nowMs, touch }); return prompt.root.hidden; };
  assert.equal(hiddenAt(0), false);
  assert.equal(hiddenAt(EXIT_PROMPT_MS), true, 'the desktop reminder times out');
  assert.equal(hiddenAt(EXIT_PROMPT_MS + 1, true), false, 'touch keeps the exit button');
  assert.equal(hiddenAt(EXIT_PROMPT_MS + 2, false, null), true);
  assert.equal(hiddenAt(EXIT_PROMPT_MS + 3), false, 'a new seat shows it again');
}

/* ------------------- touch scoreboard: look-zone taps, masked controls */

{
  const taps = [], looks = [];
  const touch = new TouchControls({ documentRef: document, onTap: (x, y) => taps.push([x, y]), onLook: (dx, dy) => looks.push([dx, dy]) });
  touch.mount(document.body); touch.setEnabled(true);
  const swipe = (from, to) => {
    for (const [type, [x, y]] of [['pointerdown', from], ['pointermove', to], ['pointerup', to]]) {
      touch.dom.look.dispatchEvent({ type, pointerId: 21, clientX: x, clientY: y, preventDefault() {} });
    }
  };
  touch.setContext({ ...infantry, conquest: true });
  swipe([420, 30], [422, 31]);
  assert.deepEqual(taps, [[420, 30]], 'a still tap on the look zone reaches the HUD (match header)');
  swipe([100, 100], [170, 100]);
  assert.equal(taps.length, 1, 'a look drag is not a tap');
  assert.ok(looks.length >= 2);
  const board = { ...infantry, conquest: true, scoreboardOpen: true };
  assert.equal(visibleTouchActions(board).size, 0, 'the open scoreboard hides every thumb button');
  touch.setContext(board);
  const turned = looks.length;
  swipe([100, 100], [170, 100]);
  assert.equal(looks.length, turned, 'dragging over the board never turns the camera');
  swipe([40, 300], [40, 300]);
  assert.equal(taps.length, 2, 'a tap beside the board still reaches the HUD to close it');
  touch.dispose();
}

/* ------------- on foot: crouch, quick melee and the ammo card's three gestures */

{
  const pulses = [], holds = [];
  const touch = new TouchControls({ documentRef: document, onPulse: a => pulses.push(a), onHold: (a, down) => holds.push([a, down]) });
  touch.mount(document.body); touch.setEnabled(true);
  assert.deepEqual(actions(infantry).filter(a => a === 'crouch' || a === 'melee'), ['crouch', 'melee']);
  assert.deepEqual(actions({ ...infantry, canFire: false }).filter(a => a === 'crouch' || a === 'melee'), ['crouch']);
  assert.equal(visibleTouchActions(seatContext('jeep', 'driver')).has('crouch'), false, 'no crouch while seated');
  touch.setContext(infantry);
  const send = (button, type, y = 80) => button.dispatchEvent({ type, pointerId: 31, clientX: 800, clientY: y, preventDefault() {}, stopPropagation() {} });
  const card = touch.dom.weapon;
  send(card, 'pointerdown'); send(card, 'pointerup');
  send(card, 'pointerdown'); send(card, 'pointermove', 130);
  assert.ok(card.classList.contains('is-swipe'), 'the card shows the armed drag before the lift');
  send(card, 'pointerup', 130);
  assert.ok(!card.classList.contains('is-swipe'));
  send(card, 'pointerdown'); await new Promise(resolve => setTimeout(resolve, 380)); send(card, 'pointerup');
  assert.deepEqual(pulses, ['weapon', 'lastWeapon', 'weaponWheel'], 'tap swaps, drag down is last weapon, hold opens the wheel only');
  send(touch.dom.crouch, 'pointerdown'); send(touch.dom.crouch, 'pointerup');
  touch.setContext({ ...infantry, wheelOpen: true });
  assert.deepEqual(holds, [['crouch', true]], 'a latched crouch survives the wheel');
  touch.setContext({ ...infantry, wheelOpen: true, alive: false });
  assert.deepEqual(holds.at(-1), ['crouch', false], 'and is released on death');
  touch.dispose();
}

dom.restore();
console.log('Conquest vehicle touch: per-seat buttons, launcher mode and snap, seat cycle, view cycle, countermeasure, map and spot routing, seat-change release, MORTAR passed');
