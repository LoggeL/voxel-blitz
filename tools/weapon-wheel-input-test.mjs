// Exercise real input, session validation and radial selection together. The
// HUD below only supplies fixed geometry and records the states sent to it.
import assert from 'node:assert/strict';
import { Input, PAD_WHEEL_HOLD_MS } from '../public/js/engine/input.js';
import { PAD_BUTTONS, PAD_DEADZONE, stickCurve } from '../public/js/engine/gamepad.js';
import { visibleTouchActions } from '../public/js/engine/touch-controls.js';
import { Session } from '../public/js/session/session.js';
import { VehicleController } from '../public/js/session/vehicle-controller.js';
import { WeaponWheelController } from '../public/js/session/weapon-wheel-controller.js';
import { WheelSelection } from '../public/js/ui/weapon-wheel/selection.js';
import { TttControls } from '../public/js/ui/ttt-controls.js';
import { installFakeDom } from './lib/fake-dom.mjs';
import { WEAPON_IDS } from '../shared/combatmath.js';

const key = (code, repeat = false) => ({ code, repeat, preventDefault() { this.defaultPrevented = true; } });
const frame = { cx: 300, cy: 300, radius: 150 };
let count = 0;
function check(name, run) {
  const input = new Input({});
  input.fallback = input._locked = true;
  const pad = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [] };
  input._pad.navigator = { getGamepads: () => [pad] };
  const button = (action, down) => { pad.buttons[PAD_BUTTONS[action]] = down ? 1 : 0; };
  const updates = [], picks = [], model = new WheelSelection();
  const context = {
    enabled: true, alive: true, self: { id: 'alice', state: 'alive', owned: ['rifle', 'smg', 'shotgun', 'sniper'] },
    match: { mode: 'snd' },
    weapon: { slot: 0, ammoOf: () => ({ mag: 4, reserve: 11 }), forceWeapon(slot) {
      picks.push(WEAPON_IDS[slot]);
      this.slot = slot;
      return true;
    } },
  };
  const hud = {
    weaponWheelRadius: () => frame.radius,
    weaponWheelHighlight: () => model.selected,
    isBuyMenuOpen: () => false,
    setWeaponWheelState(state) {
      updates.push(state);
      if (state.open === false) {
        if (state.committed != null) model.remember(state.committed);
        model.reset();
        return;
      }
      if (state.entries) model.update(state.entries);
      if (state.step) model.select(model.step(state.step));
      const { source, dx, dy } = state;
      let aim;
      if (source === 'locked-mouse') aim = model.aim(model.x + dx, model.y + dy, {}, frame);
      if (source === 'gamepad' && dx != null) aim = model.aim(dx, dy, { commitOutward: false }, frame);
      if (source === 'mouse') aim = model.aim((state.clientX - frame.cx) / frame.radius,
        (state.clientY - frame.cy) / frame.radius, { absolute: true }, frame);
      if (aim) model.select(aim.index);
      if (aim?.flick) wheel.commit(aim.index);
    },
  };
  const wheel = new WeaponWheelController({ input, hud, getContext: () => context });
  const press = (code = 'KeyK') => input._onKeyDown(key(code));
  const release = (code = 'KeyK') => input._onKeyUp(key(code));
  const mouse = button => input._onMouseDown({ button, preventDefault() {} });
  const move = (movementX, movementY = 0) => input._onMouseMove({ movementX, movementY });
  const scroll = (deltaY = 100, timeStamp = 1000) => input._onWheel({ deltaY, timeStamp, preventDefault() {} });
  const tick = now => { input.poll(now); wheel.sync(); };
  const openPad = () => { button('weapon', true); tick(0); tick(PAD_WHEEL_HOLD_MS); };
  try {
    run({ input, context, hud, wheel, picks, updates, model, press, release, mouse, move, scroll, tick, pad, button, openPad });
    count++;
  } catch (error) {
    error.message = name + ': ' + error.message;
    throw error;
  } finally { input.dispose(); }
}

check('first digit ends a queued gesture and suppresses later actions', ({ input, wheel, press, release, scroll, mouse, picks, updates }) => {
  press(); press('Digit3'); press('Digit2'); press('KeyR'); mouse(0); scroll(); release();
  assert.ok(input.wheelActive && input.isWeaponWheelPending() && input.isWeaponWheelClosing());
  wheel.sync(); wheel.sync();
  assert.deepEqual(picks, ['shotgun']);
  assert.deepEqual(updates.at(-1), { open: false, committed: 2 });
  assert.equal(input.consumeWeaponSlot(), null);
  assert.equal(input.consumeWeaponSwitch(), 0);
  assert.equal(input.wheelActive, false);
  assert.ok(!input.consumeFireTap() && !input.wantFireHeld && !input.getKeys().reload);
});

check('motion and scroll share the first frame in arrival order', ({ wheel, context, picks, move, press, release, scroll, updates }) => {
  context.match.mode = 'fun';
  press(); move(75); move(75); scroll(); release();
  wheel.sync();
  assert.deepEqual(updates.slice(1, 3), [{ source: 'locked-mouse', dx: 1, dy: 0 }, { step: 1 }]);
  assert.deepEqual(picks, ['lance']);
});

check('wheel scroll momentum cannot undo the pick on the next frame', ({ input, wheel, picks, press, release, scroll }) => {
  press(); scroll(100, 1000); release(); wheel.sync();
  assert.deepEqual(picks, ['smg']);
  scroll(100, 1016); assert.equal(input.consumeWeaponSwitch(), 0);
  scroll(100, 1200); assert.equal(input.consumeWeaponSwitch(), 1);
});

check('release freezes hover, later digits, mouse, steps and clicks', ({ wheel, input, picks, press, release, move, scroll, mouse, updates }) => {
  press(); wheel.sync(); move(150); release();
  assert.ok(input.wheelActive && !updates[0].canMovePointer());
  move(-450); scroll(); press('Digit4'); mouse(0);
  wheel.sync();
  assert.deepEqual(picks, ['smg']);
  assert.equal(input.consumeWeaponSlot(), null);
  assert.equal(input.consumeWeaponSwitch(), 0);
  assert.equal(input.consumeDelta().dx, 0);
});

check('an unlocked position before the first frame is never relative', ({ input, wheel, picks, press, release }) => {
  input._locked = false;
  press();
  input._onMouseMove({ clientX: 450, clientY: 300, movementX: -450 });
  release();
  input._onMouseMove({ clientX: 150, clientY: 300 });
  wheel.sync();
  assert.deepEqual(picks, ['smg']);
});

check('a cancelled held key cannot accept a newer middle click gesture', ({ input, wheel, picks, press, release, move, mouse, updates }) => {
  press(); move(300); mouse(2); wheel.sync();
  mouse(1); wheel.sync();
  assert.equal(updates.at(-1).source, 'toggle');
  input._onKeyDown(key('KeyK', true));
  move(150); release(); wheel.sync();
  assert.ok(wheel.open && !picks.length);
  mouse(1); wheel.sync();
  assert.ok(!wheel.open && !picks.length && !input.wantAdsHeld);
});

check('denied gestures cannot donate a vector or close to a later opening', ({ input, context, wheel, picks, press, release, move }) => {
  for (const owned of [[], ['missing']]) {
    context.self.owned = owned;
    press(); move(450); release(); wheel.sync();
    assert.ok(!input.isWeaponWheelPending() && !input.isWeaponWheelClosing());
  }
  context.self.owned = ['rifle', 'smg', 'shotgun', 'sniper'];
  context.self.vehicleId = 'tank';
  press(); move(450); release(); wheel.sync();
  assert.ok(!input.isWeaponWheelPending());
  context.personalWeapons = true;
  press(); wheel.sync(); assert.ok(wheel.open);
  release(); wheel.sync();
  assert.deepEqual(picks, []);
  context.match.mode = 'titanfall';
  assert.equal(wheel.openWheel(), false);
});

check('a removed selection never equips its replacement', ({ input, context, wheel, picks, press, release, move, updates }) => {
  press(); wheel.sync(); move(150); release();
  context.self.owned = ['rifle', 'shotgun', 'sniper'];
  wheel.sync();
  assert.deepEqual(updates.at(-1), { open: false });
  assert.deepEqual(picks, []);
  press(); wheel.sync();
  context.self.owned = []; wheel.sync();
  assert.ok(!wheel.open && !input.isWeaponWheelOpen());
});

check('a fresh press can follow blur before any frame is drawn', ({ input, wheel, picks, press, release, move, updates }) => {
  press(); wheel.sync(); move(300);
  input._hBlur(); input._hFocus();
  press(); press('Digit4'); release();
  assert.equal(updates[0].canMovePointer(), false);
  wheel.sync();
  assert.deepEqual(picks, ['sniper']);
  assert.ok(!wheel.open && !input.wheelActive);
});

check('an equip rejection never updates wheel preference', ({ context, wheel, model, updates }) => {
  context.weapon.forceWeapon = () => false;
  wheel.openWheel();
  assert.equal(wheel.commit(1), false);
  assert.deepEqual(updates.at(-1), { open: false });
  assert.equal(model.memory.size, 0);
});

check('Conquest deployable must still occupy the confirmed kit slot', ({ context, wheel, press, release, picks, updates }) => {
  const placed = [];
  context.match.mode = 'conquest';
  context.self.owned = ['rifle', 'revolver', 'knife'];
  context.deployable = 'mortar';
  wheel.onDeployable = id => placed.push(id);
  press(); press('Digit3'); release(); wheel.sync();
  assert.deepEqual(updates.at(-1), { open: false, committed: 1 });
  press(); wheel.sync();
  context.deployable = 'ammocrate';
  wheel.commit(1);
  assert.deepEqual(placed, ['mortar']);
  assert.deepEqual(picks, []);
  assert.deepEqual(updates.at(-1), { open: false });
});

check('first issued loadout cannot inherit the provisional selection', ({ context, wheel, picks }) => {
  context.match.mode = 'conquest';
  context.self.owned = undefined;
  assert.ok(wheel.openWheel());
  context.self.owned = ['smg', 'revolver', 'knife'];
  assert.equal(wheel.commit(1), false);
  assert.deepEqual(picks, []);
});

for (const [name, change] of Object.entries({
  death: ({ context }) => context.self.state = 'dead',
  spectating: ({ context }) => context.spectating = true,
  disabled: ({ context }) => context.enabled = false,
  settings: ({ hud }) => hud.settingsOpen = true,
  scoreboard: ({ hud }) => hud.touchScoreboardOpen = true,
  armory: ({ hud }) => hud.isBuyMenuOpen = () => true,
  building: ({ input }) => input.setBuildMode(true),
  drone: ({ context }) => context.piloting = true,
  vehicle: ({ context }) => context.vehicleSeated = true,
  overlay: ({ input }) => input.setUiCapture({}),
  blur: ({ input }) => input._hBlur(),
  player: ({ context }) => context.self.id = 'bob',
  mode: ({ context }) => context.match.mode = 'fun',
  results: ({ context }) => context.match.phase = 'post',
  inventory: ({ context }) => context.self.owned = undefined,
})) {
  check('touch pick after ' + name, fixture => {
    const { wheel, input, picks, updates } = fixture;
    input._onTouchPulse('weaponWheel');
    wheel.sync();
    assert.equal(updates[0].source, 'touch');
    change(fixture);
    wheel.commit(1);
    assert.deepEqual(picks, []);
    assert.deepEqual(updates.at(-1), { open: false });
  });
}

check('a held stick is absolute and RT does not become fire', ({ input, model, updates, pad, button, tick, openPad, picks, wheel }) => {
  openPad(); assert.equal(updates[0].source, 'gamepad');
  button('weapon', false);
  pad.axes[2] = 1;
  for (let i = 0; i < 80; i++) tick(300 + i * 10);
  assert.ok(wheel.open && model.selected === 1);
  assert.equal(updates.filter(update => update.dx != null).length, 1);
  button('grenadePouch', true); tick(1200);
  button('grenadePouch', false); tick(1250);
  assert.equal(model.selected, 2);
  pad.axes[2] = -1; tick(1300);
  assert.equal(model.selected, 3);
  pad.axes[2] = 0; tick(1350);
  assert.equal(model.selected, 3);
  pad.axes[2] = 1;
  for (const action of ['fire', 'ads', 'reload', 'lastWeapon', 'interact']) button(action, true);
  tick(1400); tick(1450);
  assert.deepEqual(picks, ['smg']);
  assert.ok(!input.wantFireHeld && !input.wantAdsHeld && !input.consumeFireTap());
  assert.ok(!input.padButtons.held.fire && !input.padButtons.held.ads && !input.padButtons.held.interact);
  assert.ok(!input.consumeLastWeaponRequest() && !input.getKeys().interact && !input.getKeys().reload);
  assert.equal(input.consumeDelta().dx, 0);
  pad.axes[2] = 0; button('fire', false); tick(1500);
  pad.axes[2] = 1; button('fire', true); tick(1550);
  assert.ok(input.wantFireHeld && input.consumeFireTap() && input.consumeDelta().dx > 0);
  assert.ok(input.padButtons.held.fire && input.padButtons.pressed.fire);
  input._hBlur(); assert.equal(input.padButtons, null);
});

check('B consumes the hold and disconnect after Y release cancels', ({ input, wheel, picks, pad, button, tick, openPad }) => {
  openPad();
  button('crouch', true); tick(300); tick(350);
  assert.ok(!wheel.open && !input.getKeys().crouch);
  button('crouch', false); button('weapon', false); tick(400);
  assert.ok(!input.getKeys().crouch);
  button('weapon', true); tick(500); tick(800);
  button('weapon', false); pad.axes[2] = 1; tick(850);
  assert.ok(wheel.open);
  pad.connected = false; tick(900);
  assert.ok(!wheel.open && !picks.length);
});

check('opening frame accepts pad direction plus trigger exactly once', ({ input, pad, tick, button, picks }) => {
  button('weapon', true); tick(0);
  pad.axes[2] = 1; button('fire', true); tick(PAD_WHEEL_HOLD_MS); tick(300);
  assert.deepEqual(picks, ['smg']);
  assert.ok(!input.wantFireHeld && !input.consumeFireTap());
});

check('pad confirmation can close the comm rose synchronously without firing', ({ input, button }) => {
  const presses = [];
  input.setUiCapture({ press(...args) {
    presses.push(args);
    input.setUiCapture(null);
  } });
  button('fire', true); input.poll(10);
  assert.equal(input.uiCaptured, false);
  assert.deepEqual(presses, [[0, 'pad']]);
  assert.ok(!input.wantFireHeld && !input.consumeFireTap());
  assert.ok(!input.padButtons.held.fire && !input.padButtons.pressed.fire);
  input.poll(20);
  assert.ok(!input.wantFireHeld && !input.consumeFireTap());
  button('fire', false); input.poll(30);
  button('fire', true); input.poll(40);
  assert.ok(input.wantFireHeld && input.consumeFireTap());
  input.setUiCapture({});
  input.setUiCapture(null); // Capture may also begin and end between polls.
  assert.equal(input.wantFireHeld, false);
  input.poll(50); assert.equal(input.wantFireHeld, false);
});

for (const transition of ['menu', 'background', 'cached']) {
  check('pad actions require new presses after ' + transition, ({ input, button }) => {
    const actions = ['fire', 'ads', 'interact'];
    const hold = down => actions.forEach(action => button(action, down));
    const held = () => [input.wantFireHeld, input.wantAdsHeld, input.getKeys().interact];
    if (transition === 'menu') input.setGameplayEnabled(false);
    if (transition === 'background') input._hBlur();
    hold(true); input.poll(10);
    if (transition === 'menu') {
      assert.ok(actions.every(action => input.padButtons.pressed[action]), 'deploy sees button edges');
      input.poll(20);
      assert.ok(actions.every(action => input.padButtons.held[action]), 'deploy keeps held levels');
      input.setGameplayEnabled(true);
    } else if (transition === 'background') {
      assert.equal(input.padButtons, null);
      input._hFocus();
    } else {
      assert.deepEqual(held(), [true, true, true]);
      input.setGameplayEnabled(false);
      input.setGameplayEnabled(true); // No poll in between to learn which buttons were held.
    }
    input.poll(30);
    assert.deepEqual(held(), [false, false, false]);
    assert.ok(!input.consumeFireTap() && actions.every(action => !input.padButtons.held[action]));
    button('ads', false); input.poll(40);
    button('ads', true); input.poll(50);
    assert.deepEqual(held(), [false, true, false], 'each button rearms independently');
    hold(false); input.poll(60);
    hold(true); input.poll(70);
    assert.deepEqual(held(), [true, true, true]);
    assert.ok(input.consumeFireTap() && !input.consumeFireTap());
  });
}

check('Escape consumes a pending request before the pause handler sees it', ({ input, wheel, hud, press, release, move, picks }) => {
  const handlers = {};
  Object.assign(hud, {
    isWeaponWheelOpen: () => wheel.open, requestWheelCancel: () => wheel.close(),
    closeBuyMenu() {}, closeSettings() {}, setPainImpulse() {}, setDeathBrutality() {},
  });
  const session = new Session({
    input, hud, audio: {}, gameplay: { running: true, alive: true },
    platform: { window: { addEventListener(type, handler) { handlers[type] = handler; } } },
  });
  let pauses = 0;
  session._phase = 'live';
  session._gameplayUi.pauseFromKeyboard = () => { pauses++; };
  input.setGameplayEnabled(true);
  try {
    for (const visible of [false, true]) {
      press();
      if (visible) wheel.sync();
      move(450);
      const event = key('Escape');
      handlers.keydown(event);
      input._onKeyDown(event); release(); wheel.sync();
      assert.ok(event.defaultPrevented && !wheel.open && !picks.length && !pauses);
    }
    press(); wheel.sync(); move(150); release();
    handlers.keydown(key('Escape')); wheel.sync();
    assert.deepEqual(picks, ['smg'], 'Escape after release cannot overwrite a frozen gesture');
    hud.settingsOpen = true; handlers.keydown(key('Escape')); assert.equal(pauses, 0);
    hud.settingsOpen = false; handlers.keydown(key('Escape')); assert.equal(pauses, 1);
  } finally { session.teardown(); }
});

check('TTT prompts yield their key and touch actions until the wheel closes', ({ input, wheel, press, release, context, hud }) => {
  const dom = installFakeDom(), messages = [];
  context.match.mode = 'ttt';
  const controls = new TttControls({
    input, hud, running: true, session: { gameplayInputEnabled: true },
    selfRow: context.self, matchState: { ...context.match, phase: 'live' },
    net: { buyWeapon: request => messages.push(request) },
  });
  try {
    controls.nearest = { id: 'item' };
    controls.pickup.disabled = false;
    press();
    controls.key(key('KeyL')); controls.key(key('KeyT'));
    wheel.sync();
    controls.key(key('KeyL')); controls.pickup.onclick();
    assert.deepEqual(messages, []);
    release(); wheel.sync();
    controls.key(key('KeyL')); controls.key(key('KeyT'));
    assert.deepEqual(messages, ['ttt:drop', 'ttt:pickup:item']);
  } finally { controls.dispose(); dom.restore(); }
});

check('passenger controls follow the seat assigned by the snapshot', ({ input, context, wheel, button, mouse }) => {
  const controller = new VehicleController({ eventTarget: null });
  context.match.mode = 'conquest';
  const occupy = (type, seatId) => {
    const id = 'vehicle-' + type;
    context.self.vehicleId = id;
    controller.sync({ enabled: true, self: context.self,
      vehicles: [{ id, type, hp: 100, x: 4, y: 1, z: 2, yaw: 0, seatOccupants: { [seatId]: context.self.id } }] });
    assert.equal(controller.seatId, seatId);
    context.vehicleSeated = controller.active;
    context.personalWeapons = controller.seat.personalWeapons === true;
    const seat = {
      alive: true, vehicleSeated: controller.active, vehicleType: type, vehicleId: id,
      vehicleSeatId: seatId, vehicleRole: controller.role, vehicleCanDrive: controller.isDriver,
      vehicleCanFire: controller.canFire, vehiclePersonalWeapons: context.personalWeapons,
    };
    input.setTouchContext(seat);
    return seat;
  };
  try {
    const jeep = occupy('jeep', 'front-passenger');
    assert.ok(jeep.vehicleCanFire && jeep.vehiclePersonalWeapons);
    button('fire', true); input.poll(10);
    assert.ok(input.wantFireHeld && input.consumeFireTap());
    button('fire', false); input.poll(20);
    assert.ok(visibleTouchActions(jeep).has('fire'));
    input._onTouchLook(44, 0); assert.ok(input.consumeDelta().dx > 0);
    input._onTouchHold('fire', true); assert.ok(input.wantFireHeld);
    input._onTouchHold('fire', false);
    assert.ok(wheel.openWheel()); wheel.close();
    mouse(0); assert.ok(input.wantFireHeld);

    const transport = occupy('transport', 'rear-left');
    assert.ok(!transport.vehicleCanFire && !transport.vehiclePersonalWeapons);
    assert.ok(!input.wantFireHeld && !input.consumeFireTap());
    assert.equal(wheel.openWheel(), false);
    for (const seat of [transport, { ...transport, vehicleCanFire: true, vehiclePersonalWeapons: undefined },
      { ...transport, vehicleCanFire: false, vehiclePersonalWeapons: true }]) {
      input.setTouchContext(seat);
      assert.equal(visibleTouchActions(seat).has('fire'), false);
      input._onTouchLook(44, 0); assert.equal(input.consumeDelta().dx, 0);
      input._onTouchHold('fire', true); mouse(0);
      button('fire', true); input.poll(30);
      assert.ok(!input.wantFireHeld && !input.consumeFireTap());
      button('fire', false); input.poll(40);
    }
    const gunner = occupy('transport', 'door-left');
    assert.ok(gunner.vehicleCanFire && !gunner.vehiclePersonalWeapons && visibleTouchActions(gunner).has('fire'));
    button('fire', true); input.poll(50); assert.ok(input.wantFireHeld);
    assert.equal(wheel.openWheel(), false);
  } finally { controller.dispose(); }
});

check('seat axes preserve analog travel and reset with the input context', ({ input, pad, press, release }) => {
  const seat = { vehicleSeated: true, vehicleCanDrive: true, vehicleSeatId: 'driver' };
  const axes = () => { const k = input.getKeys(); return [k.vehicleSteer, k.vehicleThrottle]; };
  assert.deepEqual(axes(), [undefined, undefined]);
  input.setTouchContext(seat);
  pad.axes = [.54, -.37, 0, 0];
  input.poll(10);
  const move = stickCurve(.54, -.37, PAD_DEADZONE.move);
  assert.deepEqual(axes(), [move.x, -move.y]);
  press('KeyW'); assert.deepEqual(axes(), [move.x, 1]); release('KeyW');
  pad.connected = false; input.poll(50); assert.deepEqual(axes(), [0, 0]);
  input._onTouchMove({ x: -.65, y: .25 }); assert.deepEqual(axes(), [-.65, -.25]);
  input._hBlur(); assert.deepEqual(axes(), [0, 0]);
  input._hFocus();
  input._onTouchMove({ x: .6 });
  input.setGameplayEnabled(false); assert.deepEqual(axes(), [0, 0]);
  input.setGameplayEnabled(true);
  input._onTouchMove({ y: -.6 });
  input.setTouchContext({ ...seat, vehicleSeatId: 'other' }); assert.deepEqual(axes(), [0, 0]);
  input.setTouchContext({ ...seat, vehicleCanDrive: false }); assert.deepEqual(axes(), [undefined, undefined]);
});

console.log('Wheel input and session: ' + count + ' checks passed.');
