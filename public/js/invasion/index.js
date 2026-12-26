/**
 * Invasion client entry. main.js imports this file lazily the first time a snapshot carries
 * `match.conquest.invasion` and drives it with four calls:
 *
 *   client = createInvasionClient(app)    app is the Game instance of main.js
 *   client.ingest(snapshot)               every consumed snapshot (units + match state)
 *   client.handleEvent(event)             every gameplay event, including the batched inv_fx
 *   client.update(frameDt)                every rendered frame
 *   client.dispose()                      leaving the match
 *
 * MODULES
 * Each system lives in its own file and exports `create(ctx)`, which returns an object with any of
 *   update(dt, frame)        per rendered frame, after the units were posed
 *   avatars(dt)              per rendered frame, after the roster posed the soldiers
 *   onEvent(entry)           one inv_fx entry: [kind, ...args] (kinds: see docs/pve-invasion-contract.md)
 *   onGameEvent(event)       every other gameplay event (hit, kill, die, ...), as main.js receives it
 *   onState(state, match)    after every snapshot; state = match.conquest.invasion, or null
 *   warm(group)              once, in the loading screen: build what is otherwise built on first use, and add one object
 *                            per material that is not in the scene yet to `group`, so that its shader is linked. Keep one
 *                            material of each kind until dispose: with its last material a program goes
 *   dispose()                remove listeners, DOM, meshes
 * A hook that throws is logged once and the other modules keep running. The files are already wired
 * into MODULES below: fill them in without touching this file.
 *
 *   fx/router.js       core inv_fx kinds, unit deaths, custom unit events; owns ctx.fx
 *   fx/structures.js   walls, turrets, mines: meshes, damage stages, `wall` / `breach` fx
 *   fx/defences.js     turrets, mines, ammo crates
 *   fx/incoming.js     stray rounds, flak over the trench, howitzer shells
 *   fx/destruction.js  large-scale destruction presentation
 *   build/index.js     build mode: ghost, placement, repair, sell
 *   support/index.js   support calls: targeting and `call` fx
 *   hud/index.js       the strip (lines, wave, hostiles), boss line, READY and the pointer
 *   voice.js, radio/   the one line of text: callouts and radio take turns in it
 *   audio.js           Invasion sound
 *   extras/<id>/       self-contained pieces of content, state in ctx.state.x.<id>
 *
 * CTX (one object per match, shared by all modules; getters read the live game)
 *   ctx.app            the Game instance (escape hatch; prefer the fields below)
 *   ctx.THREE          the vendored three.js module
 *   ctx.root           THREE.Group for this mode's world-space objects (hidden during the killcam,
 *                      removed on dispose)
 *   ctx.scene ctx.camera ctx.renderer ctx.worldview
 *   ctx.net            NetClient
 *   ctx.act(action)    send one 'inv:...' action string over the buy frame (shared/invasion/actions.js);
 *                      false if it was not sent
 *   ctx.match          latest match snapshot; ctx.state = ctx.match.conquest.invasion (or null)
 *   ctx.snapshot       latest consumed snapshot (units, players, serverNow, ...)
 *   ctx.self ctx.selfId ctx.players   own authoritative row, own id, presented player rows
 *   ctx.mapMeta        meta of the loaded map
 *   ctx.serverTime()   presented server time in ms (what units are drawn at), or null
 *   ctx.getBlock(x, y, z)   client voxel store
 *   ctx.groundAt(x, y, z)   top of the first block at or below y + 1 in that column (y if none)
 *   ctx.veil           what an extra lays over sky, light and wetness (fx/sky.js; null without a weather view)
 *   ctx.units          UnitView: get(n|id), partPoint(n, part, local), aimTargets(), stats
 *   ctx.fx             tracer / explosion / sparks / shards / emit / telegraph / shake (see fx/router.js)
 *   ctx.effects        weapons Effects (tracers, impacts, projectiles.explosions)
 *   ctx.particles      ParticleField, may be null
 *   ctx.cameraShake    CameraShake, may be null
 *   ctx.sfx            the shared audio engine (public/js/audio/sfx.js)
 *   ctx.far            burst / tracer pools of fx/ambience.js on its own `clock` (kinds FLAK FLASH KILL PUFF, CHOIR SHELL)
 *   ctx.sound(name, pos, options)   one recipe of audio/synth.js or audio/extras/ at a point (pos null: in the head) (audio.js; null without audio)
 *   ctx.hud            the game HUD (app.hud)
 *   ctx.announce(item) a callout on the one line of text: { key, title, detail, tone, ms, priority, target } (voice.js).
 *                      Only for what the radio does not say already; from hud/index.js on
 *   ctx.player         LocalPlayer (physics, view, shotYaw / shotPitch, alive)
 *   ctx.input          Input: setBuildMode / consumePlaceRequest / consumeBuildRotate /
 *                      consumeBuildToggle / setUiCapture / getKeys / uiCaptured
 *   ctx.cameraOverride (camera, dt) => true while a module holds the view (set it, and null again; see overrideCamera)
 *   ctx.onKey(fn)      window keydown listener that is removed on dispose; returns an unsubscribe
 *
 * FRAME (reused object passed to update)
 *   { dt, now (performance.now), serverTime (ms or null), camera, state, match, self }
 */
import * as THREE from '../vendor/three.module.js';
import { getBlock } from '../../../shared/world/client-state.js';
import { isUnitId } from '../../../shared/invasion/wire.js';
import { UNIT_DEFS } from '../../../shared/invasion/units/index.js';
import { sfx } from '../audio/sfx.js';
import { UnitView } from './units/view.js';
import { clearUnitNames } from './unit-names.js';
import * as router from './fx/router.js';
import * as finale from './fx/finale.js';
import * as structures from './fx/structures.js';
import * as destruction from './fx/destruction.js';
import * as defences from './fx/defences.js';
import * as build from './build/index.js';
import * as support from './support/index.js';
import * as hud from './hud/index.js';
import { radarContacts } from './hud/radar.js';
import * as audio from './audio.js';
import * as sky from './fx/sky.js';
import * as bossIntro from './fx/boss-intro.js';
import * as ambience from './fx/ambience.js';
import * as incoming from './fx/incoming.js';
import * as pickups from './fx/pickups.js';
import * as titanWeight from './fx/titan-weight.js';
import * as wardamage from './fx/wardamage.js';
import * as outposts from './fx/outposts.js';
import * as droppods from './fx/droppods.js';
import * as battlefires from './fx/battlefires.js';
import * as radio from './radio/index.js';
import * as tutorial from './tutorial/index.js';
import * as report from './report/index.js';
import * as unitDamage from './fx/unit-damage.js';
import * as weakpoints from './fx/weakpoints.js';
import * as forcefield from './fx/forcefield.js';
import * as leaders from './fx/leaders.js';
import { EXTRA_MODULES } from './extras/index.js';

// The router is first: it installs ctx.fx for the others.
const MODULES = [
  ['router', router], ['finale', finale], ['weakpoints', weakpoints], ['unit-damage', unitDamage], ['forcefield', forcefield], ['leaders', leaders], ['structures', structures], ['defences', defences], ['destruction', destruction],
  ['build', build], ['support', support], ['hud', hud], ['audio', audio],
  ['wardamage', wardamage], ['outposts', outposts], ['droppods', droppods], ['battlefires', battlefires], ['sky', sky], ['boss-intro', bossIntro], ['ambience', ambience], ['incoming', incoming], ['pickups', pickups], ['titan-weight', titanWeight], ...EXTRA_MODULES, ['radio', radio], ['tutorial', tutorial], ['report', report],
];

function groundAt(x, y, z) {
  const bx = Math.floor(x), bz = Math.floor(z);
  for (let by = Math.floor(y + 1), i = 0; i < 96 && by >= 0; i++, by--) if (getBlock(bx, by, bz)) return by + 1;
  return y;
}

const _normal = { x: 0, y: 1, z: 0 };
/** groundAt as a plane on the drawn surface (smooth ground lies on a slope over the block tops): { y, sx, sz }. */
function surfaceAt(x, y, z, out) {
  out.y = groundAt(x, y, z);
  out.sx = out.sz = 0;
  const field = getBlock.groundField?.() ?? null;
  if (!field || field.topY(Math.floor(x), Math.floor(z)) + 1 !== out.y) return out;
  field.normalAt(x, z, _normal);
  out.y = field.surfaceY(x, z);
  out.sx = -_normal.x / _normal.y;
  out.sz = -_normal.z / _normal.y;
  return out;
}

function createContext(app, root, units, listeners) {
  return {
    app, THREE, root, units, fx: null, veil: null, getBlock, groundAt, sfx,
    get scene() { return app.worldview?.scene ?? null; },
    get camera() { return app.camera; },
    get renderer() { return app.renderer; },
    get worldview() { return app.worldview; },
    get net() { return app.net ?? null; },
    get match() { return app.matchState; },
    get state() { return app.matchState?.conquest?.invasion ?? null; },
    snapshot: null, cameraOverride: null,
    get self() { return app.selfRow; },
    get selfId() { return app.myId; },
    get players() { return app.playersCache; },
    get mapMeta() { return app.mapMeta; },
    get effects() { return app.effects; },
    get particles() { return app.particleField ?? null; },
    get cameraShake() { return app.cameraShake; },
    get hud() { return app.hud; },
    get player() { return app.player; },
    get input() { return app.input; },
    serverTime() { return app.net?.presentedServerTime?.(performance.now()) ?? null; },
    /**
     * Links the programs of everything under `object`, hidden or not, so that its first use does not compile in the
     * middle of a fight. The target the scene is drawn into is part of a program's key, and so is the far fog the
     * world binds to what is in the scene. False while nothing renders yet.
     */
    warm(object) {
      const { renderer, camera, post } = app, scene = this.scene;
      if (!renderer?.compileAsync || !camera || !scene) return false;
      app.worldview.syncFarFog?.();
      const bound = renderer.getRenderTarget?.() ?? null;
      renderer.setRenderTarget?.(post && !post.failed ? post.target ?? null : null);
      try { void renderer.compileAsync(object, camera, scene).catch(() => {}); }
      finally { renderer.setRenderTarget?.(bound); }
      return true;
    },
    act(action) {
      if (typeof action !== 'string' || !action.startsWith('inv:')) return false;
      return !!app.net?.buyWeapon?.(action);
    },
    onKey(fn) {
      if (typeof window === 'undefined') return () => {};
      window.addEventListener('keydown', fn);
      const off = () => { window.removeEventListener('keydown', fn); listeners.delete(off); };
      listeners.add(off);
      return off;
    },
  };
}

export function createInvasionClient(app) {
  clearUnitNames();
  const root = new THREE.Group();
  root.name = 'invasion';
  (app.liveEffectsGroup ?? app.worldview?.scene)?.add(root);
  const units = new UnitView({ parent: root, groundAt, surfaceAt });
  units.field.shadows = app.worldview?.dynamicShadows ?? null;
  units.field.shadows?.addCasterRoot(units.group);
  const listeners = new Set();
  const ctx = createContext(app, root, units, listeners);
  const modules = [];
  const guard = (entry, hook, a, b) => {
    const fn = entry.instance[hook];
    if (!fn) return;
    try {
      fn.call(entry.instance, a, b);
    } catch (error) {
      if (!entry.failed.has(hook)) {
        entry.failed.add(hook);
        console.error(`[invasion] ${entry.name}.${hook} failed`, error);
      }
    }
  };
  for (const [name, module] of MODULES) {
    try {
      modules.push({ name, instance: module.create(ctx) || {}, failed: new Set() });
    } catch (error) {
      console.error(`[invasion] ${name}.create failed`, error);
    }
  }

  // Models are built before a wave needs them: by prepare() in the loading screen, else one per frame after the start.
  const prebuild = Object.values(UNIT_DEFS);
  let warmed = false, samples = null;
  const frame = { dt: 0, now: 0, serverTime: null, camera: null, state: null, match: null, self: null };
  const viewFrame = { serverTime: null, camera: null };
  let disposed = false;
  // Structure rows ride only some snapshots; diagnostics keep the latest.
  let structureRows = [];
  const contacts = [];

  /** One hidden object per material that a module only creates when it needs it (hook `warm(group)`). */
  function addSamples() {
    samples = new THREE.Group();
    samples.visible = false;
    for (const entry of modules) guard(entry, 'warm', samples);
    root.add(samples);
  }

  return {
    ctx,
    /** Builds in the loading screen what a match may bring on; the shader warm-up after it finds all of it in the scene. */
    async prepare(pause, isActive = () => true) {
      addSamples();
      warmed = true;
      let since = performance.now();
      while (prebuild.length && isActive() && !disposed) {
        units.typeFor(prebuild.shift());
        if (performance.now() - since < 12) continue;
        await pause?.();
        since = performance.now();
      }
      if (!disposed) units.field.warm(app.renderer);   // the depth program of the field, which the shadow warm-up does not know
    },
    ingest(snapshot) {
      if (disposed || !snapshot) return;
      ctx.snapshot = snapshot;
      if (snapshot.units) units.ingest(snapshot.units);
      const state = ctx.state, match = ctx.match;
      if (state?.structures) structureRows = state.structures;
      for (const entry of modules) guard(entry, 'onState', state, match);
    },
    handleEvent(event) {
      if (disposed || !event) return;
      if ((event.kind ?? event.e) === 'inv_fx') {
        if (!Array.isArray(event.list)) return;
        for (const item of event.list) {
          if (!Array.isArray(item)) continue;
          for (const entry of modules) guard(entry, 'onEvent', item);
        }
        return;
      }
      if (event.kind === 'hit' && isUnitId(event.victim)) units.hit(event.victim, event);
      for (const entry of modules) guard(entry, 'onGameEvent', event);
    },
    update(dt) {
      if (disposed) return;
      if (samples && warmed) { root.remove(samples); samples = null; }
      if (prebuild.length) {
        // All types share one material: with the first of them the whole root covers every program of the mode.
        if (units.typeFor(prebuild.shift()) && !warmed && app.renderer?.compileAsync) {
          if (!samples) addSamples();
          warmed = ctx.warm(root);
          if (warmed) units.field.warm(app.renderer);
        }
      }
      frame.dt = dt;
      frame.now = performance.now();
      frame.serverTime = viewFrame.serverTime = ctx.serverTime();
      frame.camera = viewFrame.camera = app.camera;
      frame.state = ctx.state;
      frame.match = ctx.match;
      frame.self = app.selfRow;
      units.update(dt, viewFrame);
      for (const entry of modules) guard(entry, 'update', dt, frame);
    },
    /** After the infantry camera was posed: a module that set `ctx.cameraOverride(camera, dt)` may move it; true if it did. */
    overrideCamera(camera, dt) {
      return !disposed && ctx.cameraOverride?.(camera, dt) === true;
    },
    /** The roster has posed every soldier for this frame: whoever holds something else takes it up now (hook `avatars`). */
    afterAvatars(dt) {
      if (!disposed) for (const entry of modules) guard(entry, 'avatars', dt);
    },
    aimTargets() {
      return disposed ? null : units.aimTargets();
    },
    /** The Choir on the minimap and the maps (hud/radar.js). The array is reused. */
    contacts() {
      return disposed ? null : radarContacts(units.units.values(), contacts, modules.find(m => m.name === 'outposts')?.instance.sites?.());
    },
    /** A module holds something in the player's hands (`handsFull` of its instance): the gun is away. */
    get handsFull() { return !disposed && modules.some(entry => entry.instance.handsFull === true); },
    /** What it holds takes AIM as one blow per press (`aimTaps` of the instance). */
    get aimTaps() { return !disposed && modules.some(entry => entry.instance.aimTaps === true); },
    /** Diagnostics: `window.__vb.stats.invasion` (tools/invasion/capture-game.mjs). */
    debugState() {
      if (disposed) return null;
      const list = [];
      for (const u of units.units.values()) {
        list.push({ id: u.id, type: u.def.id, x: u.x, y: u.y, z: u.z, height: u.def.height,
          hp: u.hp, state: u.state, speed: u.speed, visible: u.visible, present: u.present });
      }
      const buildState = modules.find(m => m.name === 'build')?.instance.debugState?.() ?? null;
      return { state: ctx.state, units: list, view: { ...units.stats }, structures: structureRows, build: buildState };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (let i = modules.length - 1; i >= 0; i--) guard(modules[i], 'dispose');
      for (const off of [...listeners]) off();
      app.worldview?.dynamicShadows?.removeCasterRoot(units.group);
      units.dispose();
      root.parent?.remove(root);
    },
  };
}
