/**
 * Invasion build mode and support calls, player side: the hotbar, the placement ghost, look-at
 * repair and sell, and ground targeting for the support calls. Everything that changes the match goes
 * out as an `inv:*` action; supply, structures and cooldowns are read from the server's state.
 *
 *   B / N        build mode on or off          1..9, 0   structure (wheel cycles)
 *   (B is the `buy` binding, which Invasion takes over; a pad uses D-pad up, then LB / Y for the
 *   structure and D-pad down for the support calls)
 *   LMB          place (hold and look along    R         rotate
 *                the row to extend it)
 *   Q / E        segments per click            T         repair the structure in view
 *   PgUp / PgDn  set the pieces higher or      F         level the ground in view: fill the crater, clear the
 *                lower                                   wreckage (hold and look around for more)
 *   hold X       sell the structure in view    RMB       leave
 *   G / H        fit field module 1 / 2 on the gun in view
 *   V            repair and rebuild the whole line (between waves)
 *   Pad: RT place, LT level the ground, X rotate, D-pad left repair, D-pad right next field module, hold R3 sell, RB rebuild the line.
 *   5..8         support call of the loadout: aim, LMB to call it in (airstrike, napalm and freight take a second
 *                click for their heading; pad: D-pad down, then Y / LB for the next and the one before)
 *
 * Keys follow the player's bindings (slot1..slot10, reload, leanLeft / leanRight, interact, prone,
 * ads, buildUp / buildDown, buy, build). Slots 5..10 are unused on foot in Conquest; while the mode is open this module takes
 * its keys in the capture phase, so weapons, lean and prone do not see them.
 */
import { BUILD_CATALOG, BUILD_KINDS, buildFootprint, buildPrice, isGun } from '../../../../shared/invasion/build.js';
import { doctrineTerms, encoreOf } from '../../../../shared/invasion/extras/encore.js';
import { SUPPORT_CALLS } from '../../../../shared/invasion/rules.js';
import { LINE_CALLS as STRIP_CALLS } from '../../../../shared/invasion/extras/calls.js';
import { DEFAULT_CALLS, unpackCalls } from '../../../../shared/invasion/loadout.js';
import { TOWER_MODS } from '../../../../shared/invasion/tower-mods.js';
import { formatInvasionAction } from '../../../../shared/invasion/actions.js';
import { isSolidBlock } from '../../../../shared/world/blocks.js';
import { bindingLabel, isTypingTarget, keyCodeLabel, matchesBinding, readKeybindings, subscribeKeybindings } from '../../keybindings.js';
import { fwdFromAngles } from '../../util/look.js';
import {
  BUILD_REACH, HEIGHT, MAX_ROW, MEND_REACH, WORK_REACH, anchorFromAim, buttressAt, cellKey, cellMap, dependentMountsOf,
  extendDrag, facingFromYaw, planDrag, planRow, reasonText, modulesOf, refundOf, repairCostOf, snapAnchor, solidForKind,
  startDrag, structureAlong, wallSupportAt, yaw256,
} from './placement.js';
import { createGhost } from './ghost.js';
import { createUi } from './ui.js';
import { loadPref, savePref } from '../../ui/hud-support.js';
import { byLoad } from '../../engine/load-level.js';

const CALL_SLOTS = ['slot5', 'slot6', 'slot7', 'slot8'];
const AIM_REACH = 30, CALL_REACH = 160, LOOK_REACH = 26;
const SELL_HOLD_MS = 650;
/** Hold LMB: the row grows toward the view, at most this often. */
const PAINT_MS = 240;
/** Cells of a sent placement count as taken until the server's rows arrive (or it refuses). */
const PENDING_MS = 1500;
/** The server takes orders to level the ground no faster (EARTHWORKS.gapMs). */
const DIG_MS = 340;
/** The hint on a bare gun goes once this player has fitted so many modules. */
const FITS_KNOWN = 3, FITS_PREF = 'vb-invasion-fits';
const WIRE_REFUSALS = new Set(['build', 'level', 'repair', 'sell', 'mod', 'call', 'rebuild']);

export function create(ctx) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return {};
  const input = ctx.input;
  if (!input || !ctx.THREE || !ctx.root) return {};

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = '/styles/invasion-build.css';
  document.head.appendChild(link);

  const touch = !!input.usesTouchControls?.();
  const ghost = createGhost(ctx.THREE, ctx.root, ctx.groundAt);
  const solid = (x, y, z) => isSolidBlock(ctx.getBlock(x, y, z));
  let bindings = readKeybindings();
  const unsubscribe = subscribeKeybindings(next => { bindings = next; });

  let mode = 'idle';                 // idle | build | target
  let kind = 'wall', rotation = 0, manualRotate = false, row = 1;
  let height = null;                 // the level set by hand; null: on the ground, level with the neighbour across a crater
  let dugAt = -Infinity, digging = false;
  let target = null;                 // { id, center: {x, y, z} | null, turn }
  let drawnAt = 0, drawnLook = '';
  let plan = null, aim = null;
  let rows = [], rowsSource = null, cells = cellMap([]);
  const pending = new Map();         // cell key -> expiry
  let focus = null;                  // snapshot row under the crosshair
  let sellHold = null;               // { id, since }
  let rebuildPlan = null;            // { cost, patches, rows } of the server
  let drag = null;                   // the row being laid while LMB is held (placement.js startDrag)
  let padHeld = false, padSell = false;
  let lmbHeld = false, placedAt = -Infinity, wheelAt = -Infinity;
  let serverNow = 0, serverAt = 0;
  let usable = false;
  let lastPhase = null;
  let fits = Number(loadPref(FITS_PREF, '0')) || 0, view = null;

  const send = action => ctx.act(formatInvasionAction(action));
  const supply = () => ctx.state?.supply ?? 0;
  const now = () => performance.now();
  /** What the team's doctrine does to prices and limits (extras/encore), or null. */
  const terms = () => doctrineTerms(encoreOf(ctx.state)?.doctrine);
  const laneOf = n => ctx.mapMeta?.invasion?.lines?.find(l => l.n === n)?.post?.z ?? null;
  const priceOf = (id, z = null) => buildPrice(id, terms(), z, laneOf(ctx.state?.front));
  /** Share of the catalog's price that went into a standing structure. */
  const rateOf = r => (r[14] ? 1 : buildPrice(r[1], terms(), r[5], laneOf(r[2])) / (BUILD_CATALOG[r[1]]?.cost || 1));
  const callRow = id => {
    const wire = ctx.state?.calls?.[id], rule = SUPPORT_CALLS[id], cooldownMs = rule.cooldownMs * (terms()?.callPace ?? 1);
    const clock = serverNow ? serverNow + (now() - serverAt) : 0;
    const readyAt = wire?.readyAt ?? 0;
    return { cost: wire?.cost ?? rule.cost, cooldownMs,
      waitMs: clock && readyAt > clock ? Math.min(cooldownMs, readyAt - clock) : 0 };
  };
  const frontZone = () => {
    const state = ctx.state, line = ctx.mapMeta?.invasion?.lines?.find(l => l.n === state?.front);
    return line?.buildZone ?? null;
  };

  const frontEntries = () => ctx.mapMeta?.invasion?.lines?.find(l => l.n === ctx.state?.front)?.spawns ?? [];

  function canUse() {
    const state = ctx.state, app = ctx.app;
    if (!state || state.phase === 'victory' || state.phase === 'defeat' || ctx.match?.phase === 'post') return false;
    if (ctx.self?.state !== 'alive' || !ctx.player?.alive) return false;
    // An extra looks through another eye (ctx.cameraOverride): the keys are its own.
    if (ctx.cameraOverride || app.vehicleController?.active || app.killcam?.active || app.conquestHud?.bigMap?.open) return false;
    return app.session?.gameplayInputEnabled !== false;
  }

  function setMode(next, call = null) {
    if (next === mode && (next !== 'target' || target?.id === call)) return;
    mode = next;
    target = next === 'target' ? { id: call, center: null, turn: 0 } : null;
    plan = null;
    aim = null;
    focus = null;
    sellHold = null;
    lmbHeld = false;
    drag = null;
    height = null;
    digging = false;
    manualRotate = false;
    ghost.hide();
    // Input routes LMB / RT / touch FIRE to a place request and holds fire and grenades while this is on.
    input.setBuildMode(next !== 'idle');
    // RT stays held in build mode: without the block, the pull that confirmed a call fires the weapon.
    if (next === 'idle' && input._padFire) { input._padFireBlocked = true; input._padFire = false; }
  }

  function startCall(id) {
    if (!usable) return;
    if (mode === 'target' && target.id === id) { setMode('idle'); return; }
    const call = callRow(id);
    if (call.waitMs > 0) { ui.toast(`${SUPPORT_CALLS[id].name} READY IN ${Math.ceil(call.waitMs / 1000)} S`, now()); return; }
    if (supply() < call.cost) { ui.toast(reasonText('supply'), now()); return; }
    setMode('target', id);
  }

  const callReady = id => { const call = callRow(id); return call.waitMs <= 0 && supply() >= call.cost; };

  /** The calls this soldier carries (the server's word; the default ones until it said something). */
  const belt = () => unpackCalls(ctx.state?.belts?.[ctx.selfId]) ?? DEFAULT_CALLS;

  /** Pad, while aiming one: on to the next call that can be made, in that direction. */
  function stepCall(step) {
    const ids = belt(), at = ids.indexOf(target.id);
    for (let i = 1; i < ids.length; i++) {
      const id = ids[(at + step * i + ids.length * i) % ids.length];
      if (callReady(id)) { startCall(id); return; }
    }
  }

  function toggleBuild() {
    if (mode === 'build') setMode('idle');
    else if (usable) setMode('build');
  }

  function selectKind(id) {
    if (!BUILD_CATALOG[id]) return;
    kind = id;
    drag = null;
    manualRotate = false;
    if (mode !== 'build' && usable) setMode('build');
  }

  function rotate() {
    if (mode === 'build') { rotation = (rotation + 1) % 4; manualRotate = true; drag = null; }
    else if (mode === 'target') { target.turn += Math.PI / 12; }
  }

  function changeRow(step) {
    row = Math.max(1, Math.min(MAX_ROW, row + step));
  }

  /** The piece under the crosshair: what the height is measured on. */
  const middle = () => plan?.segs[Math.floor((plan.segs.length - 1) / 2)] ?? null;

  /** One block up or down from where the ghost stands now; the pieces that follow keep that level. */
  function changeHeight(step) {
    const seg = middle();
    if (mode !== 'build' || drag || !seg) return;
    const next = Math.max(seg.ground + HEIGHT.low, Math.min(seg.ground + HEIGHT.high, seg.cell.y + step));
    height = next === plan.anchor.y ? null : next;
  }

  /** Fill the crater under the crosshair and clear the wreckage off it. */
  function level() {
    const t = now(), spot = drag ? null : plan?.anchor;
    if (mode !== 'build' || !spot || t - dugAt < DIG_MS) return;
    const me = ctx.player.pos, zone = frontZone();
    dugAt = t;
    if (Math.hypot(me.x - spot.x, me.z - spot.z) > BUILD_REACH) { ui.toast(reasonText('reach'), t); return; }
    if (!zone || spot.x < zone.x0 || spot.x > zone.x1 || spot.z < zone.z0 || spot.z > zone.z1) { ui.toast(reasonText('zone'), t); return; }
    send({ type: 'level', x: spot.x, y: spot.y, z: spot.z });
  }

  function repair() {
    if (!focus || mode !== 'build') return;
    if (focus[10] > 0) { ui.toast(reasonText('building'), now()); return; }
    if (focus[12] > 0) return;
    if (repairCostOf(focus, rateOf(focus)) <= 0) { ui.toast(reasonText('full'), now()); return; }
    send({ type: 'repair', id: focus[0] });
  }

  function sell(down) {
    if (!down) { sellHold = null; return; }
    if (!focus || mode !== 'build' || sellHold) return;
    sellHold = { id: focus[0], since: now() };
  }

  /** Fit field module `slot` on the gun in view. */
  function fit(slot) {
    if (!focus || mode !== 'build') return;
    const mod = modulesOf(focus, supply(), workReach(focus))?.[slot - 1];
    if (!mod || mod.state === 'fitted') return;
    if (mod.state === 'ready') {
      if (send({ type: 'mod', id: focus[0], slot }) && fits < FITS_KNOWN) savePref(FITS_PREF, String(++fits));
    } else ui.toast(reasonText(mod.state === 'poor' ? 'supply' : focus[10] > 0 ? 'building' : 'reach'), now());
  }

  /** What one order would mend and put back, or null when there is nothing to do or the wave is on. */
  const rebuildable = () => (ctx.state?.phase === 'build' && rebuildPlan && (rebuildPlan.patches > 0 || rebuildPlan.rows.length) ? rebuildPlan : null);

  function rebuild() {
    if (rebuildable()) send({ type: 'rebuild' });
  }

  const ui = createUi({
    rebuild, kind: selectKind, call: startCall, toggle: toggleBuild, rotate, row: changeRow, height: changeHeight, level, repair, sell, fit,
    close: () => setMode('idle'),
  }, touch);

  // --- devices ------------------------------------------------------------

  const readable = () => (typeof input._canReadGameplay === 'function' ? input._canReadGameplay() : true);
  const take = event => { event.preventDefault(); event.stopImmediatePropagation(); };
  const is = (event, action) => matchesBinding(event, action, bindings);

  function onKeyDown(event) {
    if (!usable || event.defaultPrevented || isTypingTarget(event.target) || event.metaKey || !readable()) return;
    if (input.wheelActive || input.uiCaptured || input.isGrenadePouchOpen?.()) return;
    if (is(event, 'buy') || is(event, 'build')) {
      take(event);
      if (!event.repeat) toggleBuild();
      return;
    }
    if (event.code === 'Escape' && mode !== 'idle') {
      take(event);
      setMode('idle');
      return;
    }
    if (mode === 'build') {
      for (let i = 0; i < 10 && i < BUILD_KINDS.length; i++) {
        if (!is(event, `slot${i + 1}`)) continue;
        take(event);
        // Kinds past the tenth sit on Shift + slot.
        selectKind((event.shiftKey && BUILD_KINDS[i + 10]) || BUILD_KINDS[i]);
        return;
      }
      if (is(event, 'leanLeft') || is(event, 'leanRight')) {
        take(event);
        if (!event.repeat) changeRow(is(event, 'leanRight') ? 1 : -1);
      } else if (is(event, 'buildUp') || is(event, 'buildDown')) {
        take(event);
        changeHeight(is(event, 'buildUp') ? 1 : -1);
      } else if (is(event, 'ads')) {
        take(event);
        digging = true;
      } else if (is(event, 'reload')) {
        take(event);
        if (!event.repeat) rotate();
      } else if (is(event, 'interact') && focus) {
        // Without a structure in view the key keeps its usual job (vehicles, pickups).
        take(event);
        if (!event.repeat) repair();
      } else if (is(event, 'prone')) {
        take(event);
        if (!event.repeat) sell(true);
      } else if ((is(event, 'grenade') || is(event, 'grenadeType')) && focus && TOWER_MODS[focus[1]]) {
        take(event);
        if (!event.repeat) fit(is(event, 'grenade') ? 1 : 2);
      } else if (is(event, 'quickMelee') && rebuildable()) {
        take(event);
        if (!event.repeat) rebuild();
      }
      return;
    }
    const slot = CALL_SLOTS.findIndex(action => is(event, action));
    if (slot >= 0) {
      const id = belt()[slot];
      if (!id) return;
      take(event);
      if (!event.repeat) startCall(id);
      return;
    }
    if (mode === 'target' && is(event, 'reload')) {
      take(event);
      if (!event.repeat) rotate();
    }
  }

  function onKeyUp(event) {
    if (is(event, 'prone')) sell(false);
    if (is(event, 'ads')) digging = false;
  }

  const onCanvas = event => event.target === input.canvas || event.target === document || event.target === document.body;

  function onMouseDown(event) {
    if (mode === 'idle' || !onCanvas(event) || !readable()) return;
    if (event.button === 0) lmbHeld = true;
    else if (event.button === 2) {
      take(event);
      if (mode === 'target' && target.center) target.center = null;
      else setMode('idle');
    }
  }

  function onMouseUp(event) {
    if (event.button === 0) { lmbHeld = false; drag = null; }
  }

  function onWheel(event) {
    if (mode === 'idle' || !event.deltaY || !readable() || input.wheelActive) return;
    if (mode === 'target' && !STRIP_CALLS.has(target.id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const t = now();
    if (t - wheelAt < 90) return;
    wheelAt = t;
    const step = event.deltaY > 0 ? 1 : -1;
    if (mode === 'target') { target.turn += step * Math.PI / 12; return; }
    const index = BUILD_KINDS.indexOf(kind);
    kind = BUILD_KINDS[(index + step + BUILD_KINDS.length) % BUILD_KINDS.length];
    drag = null;
    manualRotate = false;
  }

  function onBlur() {
    lmbHeld = digging = false;
    drag = null;
    sellHold = null;
  }

  function padMode() {
    const pad = input.padButtons?.pressed, held = input.padButtons?.held;
    padHeld = mode === 'build' && !!held?.fire;
    if (mode === 'build' && held?.ads) level();
    if (padSell && !held?.zoom) { padSell = false; sell(false); }
    if (!pad || mode === 'idle') return;
    if (mode === 'build') {
      if (pad.interact && focus) repair();
      if (pad.buy && focus) fit(focus[13] === 1 ? 2 : 1);
      if (pad.zoom) { padSell = true; sell(true); }
      if (pad.grenade) rebuild();
    }
    if (mode === 'build' && (pad.weapon || pad.lastWeapon)) {
      const index = BUILD_KINDS.indexOf(kind);
      kind = BUILD_KINDS[(index + (pad.weapon ? 1 : -1) + BUILD_KINDS.length) % BUILD_KINDS.length];
      drag = null;
      manualRotate = false;
    }
    if (mode === 'target' && (pad.weapon || pad.lastWeapon)) { stepCall(pad.weapon ? 1 : -1); return; }
    if (!pad.grenadePouch) return;
    // D-pad down walks the calls that can be made now, then returns to building.
    const ids = belt();
    for (let i = mode === 'target' ? ids.indexOf(target.id) + 1 : 0; i < ids.length; i++) {
      if (callReady(ids[i])) { startCall(ids[i]); return; }
    }
    if (mode === 'target') setMode('build');
    else ui.toast('NO SUPPORT CALL READY', now());
  }

  // With a structure in view in build mode the interact key repairs, even next to a parked vehicle.
  let claimedVehicles = null, priorClaim = null;
  const claimInteract = event => (usable && mode === 'build' && !!focus) || priorClaim?.(event) === true;
  function claimVehicles() {
    const controller = ctx.app?.vehicleController;
    if (!controller || controller === claimedVehicles) return;
    claimedVehicles = controller;
    priorClaim = controller.interactClaim ?? null;
    controller.interactClaim = claimInteract;
  }

  // Invasion has no buy menu: the buy action opens build mode. Keyboard B is taken in onKeyDown; a pad
  // toggles with D-pad up through this claim, because D-pad right is SPOT.
  const padClaim = () => usable;
  input.padBuildClaim = padClaim;
  const buyRequest = input.consumeBuyMenuRequest;
  const ownBuyRequest = Object.prototype.hasOwnProperty.call(input, 'consumeBuyMenuRequest');
  if (buyRequest) input.consumeBuyMenuRequest = function () {
    const queued = buyRequest.call(this);
    if (!queued || !usable) return queued;
    if (readable()) toggleBuild();
    return false;
  };

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('mousedown', onMouseDown, true);
  window.addEventListener('mouseup', onMouseUp, true);
  window.addEventListener('wheel', onWheel, { capture: true, passive: false });
  window.addEventListener('blur', onBlur);

  // --- per frame ----------------------------------------------------------

  function bodies() {
    const out = [];
    const selfId = String(ctx.selfId);
    for (const p of ctx.players ?? []) {
      if (p && String(p.id) !== selfId && (p.state ?? 'alive') === 'alive' && Number.isFinite(p.x)) out.push(p);
    }
    const me = ctx.player?.pos;
    if (me) out.push({ x: me.x, y: me.y, z: me.z });
    for (const u of ctx.units?.units?.values?.() ?? []) if (u.def.nav !== 'air' && u.present !== false) out.push(u);
    return out;
  }

  const deployPoints = () => (ctx.mapMeta?.invasion?.lines ?? []).flatMap(line => line.deploy ?? []);
  // Structures of `kind` on the front line, from the server's rows.
  const countOf = kind => rows.reduce((n, r) => n + (r[1] === kind && r[2] === ctx.state?.front && r[9] < 3 && !r[14] ? 1 : 0), 0);

  const occupied = (x, y, z) => {
    const key = cellKey(x, y, z);
    return cells.owned.has(key) || pending.has(key);
  };

  function updatePlan(origin, dir) {
    const hit = ctx.worldview?.pickSolidRay?.(origin, dir, AIM_REACH) ?? null;
    let anchor = anchorFromAim(hit, origin, dir, solidForKind(kind, cells, solid), { kind, cells, rows });
    const zone = frontZone();
    const env = {
      block: ctx.getBlock, solid, zones: zone ? [zone] : [], occupied,
      wallSupport: wallSupportAt(cells, solid), buttress: buttressAt(cells),
      bodies: bodies(), reserved: deployPoints(), entries: frontEntries(), count: countOf,
    };
    if (terms()) {
      env.price = priceOf;
      if (terms().towers) env.towers = { left: terms().towers - rows.reduce((n, r) => n + (r[2] === ctx.state?.front && r[9] < 3 && !r[14] && isGun(r[1]) ? 1 : 0), 0) };
    }
    if (drag) {
      plan = planDrag(drag, anchor, { supply: supply(), env, player: ctx.player.pos, height, allowCorner: true });
      return;
    }
    let facing = (facingFromYaw(ctx.player.shotYaw) + rotation) % 4;
    if (row === 1) {
      anchor = snapAnchor(kind, anchor, facing, rows, env, { lockFacing: manualRotate });
      if (anchor?.facing !== undefined) facing = anchor.facing;
    }
    plan = planRow({ kind, anchor, facing, count: row, supply: supply(), player: ctx.player.pos, env, height });
    plan.anchor = anchor;
  }

  function place(t) {
    if (!plan) return false;
    if (!plan.ok) { ui.toast(reasonText(plan.reason), t); return false; }
    for (const seg of plan.segs) {
      if (!seg.ok) continue;
      if (!send({ type: 'build', kind: plan.kind, ...seg.cell, facing: seg.facing ?? plan.facing })) break;
      for (const [x, y, z] of seg.cells) pending.set(cellKey(x, y, z), t + PENDING_MS);
    }
    placedAt = t;
    manualRotate = false;
    if (drag) extendDrag(drag, plan);
    else if (lmbHeld || padHeld) drag = startDrag(plan, plan.anchor);
    return true;
  }

  function updateTarget(origin, dir) {
    const hit = ctx.worldview?.pickSolidRay?.(origin, dir, CALL_REACH) ?? null;
    const point = hit ? { x: origin.x + dir.x * hit.t, z: origin.z + dir.z * hit.t } : null;
    const flat = Math.hypot(dir.x, dir.z) || 1;
    let dx = dir.x / flat, dz = dir.z / flat;
    let center = target.center;
    if (center && point && Math.hypot(point.x - center.x, point.z - center.z) > 2.5) {
      const len = Math.hypot(point.x - center.x, point.z - center.z);
      dx = (point.x - center.x) / len; dz = (point.z - center.z) / len;
    }
    if (target.turn) {
      const c = Math.cos(target.turn), s = Math.sin(target.turn);
      [dx, dz] = [dx * c - dz * s, dx * s + dz * c];
    }
    if (!center && point) center = { x: point.x, y: ctx.groundAt(point.x, origin.y + dir.y * hit.t + 1, point.z), z: point.z };
    aim = center ? { id: target.id, ...center, dx, dz, locked: !!target.center } : null;
    if (aim) {
      const call = callRow(target.id);
      aim.ok = call.waitMs <= 0 && supply() >= call.cost && aim.x >= 0 && aim.z >= 0;
    }
  }

  function confirmTarget(t) {
    if (!aim) { ui.toast(reasonText('aim'), t); return; }
    const call = callRow(target.id);
    if (call.waitMs > 0) { ui.toast(reasonText('cooldown'), t); return; }
    if (supply() < call.cost) { ui.toast(reasonText('supply'), t); return; }
    if (STRIP_CALLS.has(target.id) && !target.center) {
      target.center = { x: aim.x, y: aim.y, z: aim.z };
      target.turn = 0;
      return;
    }
    if (send({ type: 'call', id: target.id, x: Math.max(0, aim.x), y: Math.max(0, aim.y), z: Math.max(0, aim.z), yaw: yaw256(aim.dx, aim.dz) })) setMode('idle');
  }

  function workReach(rowData) {
    const me = ctx.player.pos, fp = buildFootprint(rowData[1], { x: rowData[3], y: rowData[4], z: rowData[5] }, rowData[6]);
    let best = Infinity;
    for (const [x, , z] of fp) best = Math.min(best, Math.hypot(Math.max(x - me.x, 0, me.x - x - 1), Math.max(z - me.z, 0, me.z - z - 1)));
    return best <= (ctx.state?.phase === 'assault' ? MEND_REACH : WORK_REACH);
  }

  /** Between waves, out of build mode: the finished gun in view that takes a module this team can pay, or null. */
  function offered() {
    if (fits >= FITS_KNOWN || mode !== 'idle' || ctx.state?.phase !== 'build' || !view) return null;
    const found = structureAlong(view, fwdFromAngles(ctx.player.shotYaw, ctx.player.shotPitch), LOOK_REACH, cells.hit, solid);
    if (!found || found[13] || !modulesOf(found, supply(), workReach(found))?.some(m => m.state === 'ready')) return null;
    return { name: BUILD_CATALOG[found[1]].name, key: touch ? '' : bindingLabel('buy', bindings) };
  }

  /** The two height keys in short: the first binding of each. */
  const heightKeys = () => ['buildUp', 'buildDown'].map(id => (bindings[id]?.[0] ? keyCodeLabel(bindings[id][0]).replace('PAGE UP', 'PG↑').replace('PAGE DOWN', 'PG↓') : '–')).join(' ');

  function viewModel() {
    const keys = {
      build: touch ? '' : bindingLabel('buy', bindings),
      slots: BUILD_KINDS.map((_, i) => (i < 10 ? bindingLabel(`slot${i + 1}`, bindings) : `⇧${bindingLabel(`slot${i - 9}`, bindings)}`)),
      calls: CALL_SLOTS.map(action => bindingLabel(action, bindings)),
      repair: touch ? '' : bindingLabel('interact', bindings),
      sell: touch ? '' : `HOLD ${bindingLabel('prone', bindings)}`,
      mods: ['grenade', 'grenadeType'].map(action => (touch ? '' : bindingLabel(action, bindings))),
    };
    const calls = {};
    const carried = belt();
    for (const id of carried) calls[id] = callRow(id);
    const caps = {};
    for (const id of BUILD_KINDS) if (BUILD_CATALOG[id].cap) caps[id] = countOf(id);
    // The bar quotes the price of the spot in view: the lane of OPEN HOUSE is cheaper than the rest.
    const costs = terms() ? Object.fromEntries(BUILD_KINDS.map(id => [id, priceOf(id, plan?.segs[0]?.cell.z ?? null)])) : null;
    const whole = rebuildable();
    const order = whole ? { cost: whole.cost, count: whole.patches + whole.rows.length, key: touch ? '' : mode === 'build' ? bindingLabel('quickMelee', bindings) : keys.build } : null;
    let verdict = null, card = null, hints = null;
    if (mode === 'build') {
      if (focus) {
        const reach = workReach(focus);
        const deps = dependentMountsOf(focus, rows, solid);
        const baseName = BUILD_CATALOG[focus[1]]?.name ?? String(focus[1]).toUpperCase();
        const name = deps.length ? `${baseName} + ${deps.length} TURRET${deps.length > 1 ? 'S' : ''}` : baseName;
        const totalRefund = refundOf(focus, rateOf(focus)) + deps.reduce((sum, dep) => sum + refundOf(dep, rateOf(dep)), 0);
        card = { mods: modulesOf(focus, supply(), reach), standard: !!focus[14] && !deps.length, name, stage: focus[9], hp: focus[7], maxHp: focus[8],
          building: focus[10] > 0, mending: focus[12] || 0, slow: ctx.state?.phase === 'assault',
          cost: repairCostOf(focus, rateOf(focus)), refund: totalRefund, reach,
          sell: sellHold ? Math.min(1, (now() - sellHold.since) / SELL_HOLD_MS) : 0 };
      }
      if (plan) {
        const name = BUILD_CATALOG[plan.kind].name, count = plan.segs.length;
        if (drag && !count) verdict = { ok: true, text: `${name}   LOOK ALONG THE ROW TO EXTEND IT` };
        else if (!plan.ok && !focus) verdict = { ok: false, text: `${reasonText(plan.reason)}${!touch && (plan.reason === 'support' || plan.reason === 'blocked') ? `   ${bindingLabel('ads', bindings)} LEVELS THE GROUND` : ''}` };
        else if (plan.ok) {
          const partial = plan.ok < count ? `  ${plan.ok} OF ${count}` : count > 1 ? `  ×${count}` : '';
          const tag = plan.segs[0]?.wallMount ? ' · ON WALL' : (plan.corner || plan.anchor?.snapped === 'corner') ? ' · CORNER' : plan.anchor?.snapped === 'tee' ? ' · JUNCTION' : '';
          verdict = { ok: true, text: `${name}${tag}${partial}   −${plan.cost}` };
        }
      }
      const seg = middle(), rise = seg ? seg.cell.y - seg.ground : 0;
      hints = [['LMB', 'PLACE'], [bindingLabel('reload', bindings), 'ROTATE'],
        [`${bindingLabel('leanLeft', bindings)} ${bindingLabel('leanRight', bindings)}`, `ROW ×${row}`],
        [heightKeys(), rise ? `HEIGHT ${rise > 0 ? '+' : '−'}${Math.abs(rise)}` : 'HEIGHT'], [bindingLabel('ads', bindings), 'LEVEL'],
        ...(focus?.[10] > 0 ? [] : [[keys.repair, 'REPAIR']]), [keys.sell, 'SELL'], [keys.build, 'CLOSE']];
    } else if (mode === 'target') {
      const name = SUPPORT_CALLS[target.id].name;
      if (!aim) verdict = { ok: false, text: `${name} · ${reasonText('aim')}` };
      else if (STRIP_CALLS.has(target.id)) verdict = { ok: aim.ok, text: target.center ? `${name} · AIM THE RUN, ${touch ? 'FIRE' : 'CLICK'} TO CONFIRM` : `${name} · ${touch ? 'FIRE' : 'CLICK'} TO SET THE TARGET` };
      else verdict = { ok: aim.ok, text: `${name} · ${touch ? 'FIRE' : 'CLICK'} TO CALL IT IN` };
      hints = STRIP_CALLS.has(target.id)
        ? [['LMB', target.center ? 'CONFIRM' : 'SET TARGET'], [`${bindingLabel('reload', bindings)} / WHEEL`, 'TURN'], ['RMB', target.center ? 'BACK' : 'CANCEL']]
        : [['LMB', 'CALL IN'], ['RMB', 'CANCEL']];
    }
    return { mode, supply: supply(), kind, row, belt: carried, calls, caps, costs, target: target?.id ?? null, keys, verdict, card, hints, order, offer: offered() };
  }

  return {
    update(dt, frame) {
      usable = canUse();
      view = frame.camera?.position ?? null;
      claimVehicles();
      // The assault takes LMB back for the weapon, once: build mode can be reopened during the wave.
      const phase = ctx.state?.phase;
      if (phase === 'assault' && lastPhase === 'build' && mode === 'build') setMode('idle');
      if (phase) lastPhase = phase;
      const t = frame.now;
      if (!usable) {
        if (mode !== 'idle') setMode('idle');
        ui.hide();
        ghost.showPlans(null);
        return;
      }
      if (drag && !lmbHeld && !padHeld) drag = null;
      if (mode !== 'idle' && !input.isBuildMode?.()) input.setBuildMode(true);
      const toggle = input.consumeBuildToggle?.();
      if (toggle === 'exit' && mode !== 'idle') setMode('idle');
      else if (toggle === 'next') toggleBuild();
      else padMode();
      if (pending.size) for (const [key, until] of pending) if (t >= until || cells.owned.has(key)) pending.delete(key);

      if (mode !== 'idle' && frame.camera) {
        const request = input.consumePlaceRequest();
        if (input.consumeBuildRotate()) rotate();
        const origin = frame.camera.position, dir = fwdFromAngles(ctx.player.shotYaw, ctx.player.shotPitch);
        if (mode === 'build') {
          const found = structureAlong(origin, dir, LOOK_REACH, cells.hit, solid);
          focus = found;
          if (sellHold) {
            if (!focus || focus[0] !== sellHold.id || !workReach(focus)) sellHold = null;
            else if (t - sellHold.since >= SELL_HOLD_MS) {
              send({ type: 'sell', id: sellHold.id });
              sellHold = null;
              focus = null;
            }
          }
          updatePlan(origin, dir);
          if (digging) level();
          ghost.showEarth(t - dugAt < 450 ? plan?.anchor ?? null : null);
          if (request && !drag) place(t);
          else if (drag && plan.ok && t - placedAt >= PAINT_MS) place(t);
          // While a structure is in view and the ghost has no valid spot, the outline says more than a red box.
          ghost.showPlan(focus && !plan.ok ? null : plan);
          ghost.showFocus(focus ? buildFootprint(focus[1], { x: focus[3], y: focus[4], z: focus[5] }, focus[6]) : null, !!sellHold);
          ghost.showZone(frontZone(), Math.floor(ctx.player.pos.y));
          ghost.showCall(null, t);
        } else {
          updateTarget(origin, dir);
          if (request) confirmTarget(t);
          if (mode === 'target') ghost.showCall(aim, t);
        }
      }
      ghost.showPlans(rebuildable()?.rows ?? null, mode === 'build');
      // While nobody builds the bar only counts supply and cooldowns.
      if (mode !== drawnLook || ui.root.hidden || t < drawnAt || t - drawnAt >= (mode === 'idle' ? byLoad(100, 150, 200, 250) : byLoad(0, 0, 30, 45))) {
        drawnLook = mode; drawnAt = t;
        ui.render(viewModel(), t);
      }
    },
    onEvent(entry) {
      if (entry[0] !== 'refused' || String(entry[1]) !== String(ctx.selfId) || !WIRE_REFUSALS.has(entry[2])) return;
      if (entry[2] === 'build') pending.clear();
      // For repair, sell and modules, `structure` means the id no longer exists.
      const gone = entry[3] === 'structure' && (entry[2] === 'repair' || entry[2] === 'sell' || entry[2] === 'mod');
      ui.toast(reasonText(gone ? 'gone' : entry[3]), now());
    },
    onState(state) {
      const stamp = Number(ctx.snapshot?.serverNow);
      if (Number.isFinite(stamp) && stamp !== serverNow) { serverNow = stamp; serverAt = now(); }
      // Structure rows and the rebuild plan ride only some snapshots; the last ones stand.
      if (state?.rebuild) rebuildPlan = state.rebuild;
      if (state?.structures && state.structures !== rowsSource) {
        rowsSource = rows = state.structures;
        cells = cellMap(rows);
      }
    },
    dispose() {
      if (mode !== 'idle') input.setBuildMode(false);
      if (input.padBuildClaim === padClaim) delete input.padBuildClaim;
      if (claimedVehicles?.interactClaim === claimInteract) claimedVehicles.interactClaim = priorClaim;
      if (buyRequest) {
        if (ownBuyRequest) input.consumeBuyMenuRequest = buyRequest;
        else delete input.consumeBuyMenuRequest;
      }
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('mouseup', onMouseUp, true);
      window.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('blur', onBlur);
      unsubscribe();
      ui.dispose();
      ghost.dispose();
      link.remove();
    },
  };
}
