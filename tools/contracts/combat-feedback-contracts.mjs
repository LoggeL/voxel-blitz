import { aimAssistStrength } from '../../public/js/player/aim-assist.js';
import * as THREE from '../../public/js/vendor/three.module.js';
import { GoreFX } from '../../public/js/weapons/gore.js';
import {
  CombatFeedback,
  bearingDeg,
  deathRecapText,
  isWorldPointVisible,
} from '../../public/js/combat/feedback.js';
import { DamageDirectionIndicator, MAX_DAMAGE_SOURCES } from '../../public/js/ui/damage-direction.js';
import { stampHitSources } from '../../server/protocol/events.js';
import { FakeDocument } from '../lib/fake-dom.mjs';

export function runCombatFeedbackContracts(ok) {
  const goreScene = new THREE.Scene();
  const gore = new GoreFX(goreScene, null, (x, y) => y < 0 || x === 2 ? 1 : 0);
  gore.gore({ vx: 0.5, vy: 1.5, vz: 0.5, hs: true }, { lethal: true });
  ok(gore.goreChunks.some((p) => p.active), 'lethal hits emit physical gore fragments');
  // Cross an entire wall voxel in one frame: the swept ray must still stain its entry face.
  for (const p of gore.goreDroplets) p.active = false;
  Object.assign(gore.goreDroplets[0], { active: true, t: 0, life: 2,
    x: 0.5, y: 1.5, z: 0.5, vx: 100, vy: 0, vz: 0, size: 0.04 });
  gore.update(0.05);
  ok(gore.goreStains.some((p) => p.active && p.x > 1.9 && p.x < 2),
    'fast blood droplets hit the wall entry face without tunneling');
  for (let i = 0; i < 40; i++) gore.gore({ vx: 0.5, vy: 2, vz: 0.5 }, { lethal: true });
  for (let i = 0; i < 240; i++) gore.update(0.1);
  ok([gore.goreChunks, gore.goreStains, gore.goreMist, gore.goreDroplets]
    .every((pool) => pool.every((p) => !p.active)),
  'sustained gore stays bounded and every fragment and stain expires');
  gore.dispose();
  gore.dispose();
  ok(goreScene.children.length === 0, 'gore teardown releases every instanced mesh');

  const assistContext = {
    players: [
      { id: 'covered', x: 0, y: -1.1, z: -10, state: 'alive' },
      { id: 'visible', x: 0.3, y: -1.1, z: -10, state: 'alive' },
    ],
    self: { id: 'self' }, mode: 'fun',
    eye: { x: 0, y: 0, z: 0 }, forward: { x: 0, y: 0, z: -1 },
    isVisible: (_point, row) => row.id === 'visible',
  };
  ok(aimAssistStrength(assistContext) > 0,
    'a covered target nearer the crosshair cannot suppress aim assist for a visible enemy');
  ok(aimAssistStrength({ ...assistContext, mode: 'training' }) === 0,
    'training aim assist ignores other human players');

  const solids = new Set();
  const world = {
    getBlock(x, y, z) {
      return solids.has(`${x},${y},${z}`) ? 1 : 0;
    },
  };
  const camera = { position: { x: 0.5, y: 1.5, z: 0.5 } };
  const target = [5.5, 1.5, 0.5];

  ok(isWorldPointVisible(world, camera, target),
    'world-anchored damage feedback remains visible on a clear camera ray');

  solids.add('3,1,0');
  ok(!isWorldPointVisible(world, camera, target),
    'world-anchored damage feedback is suppressed by intervening voxel cover');

  solids.clear();
  solids.add('6,1,0');
  ok(isWorldPointVisible(world, camera, target),
    'voxel cover beyond the impact point does not suppress damage feedback');

  ok(!isWorldPointVisible(null, camera, target)
    && !isWorldPointVisible(world, null, target)
    && !isWorldPointVisible(world, camera, [NaN, 1, 1]),
  'combat-feedback visibility fails closed for incomplete or nonfinite inputs');

  let hitmarks = 0;
  let hitSounds = 0;
  const damageVisibility = [];
  const feedbackCamera = new THREE.PerspectiveCamera(75, 16 / 9, 0.01, 100);
  feedbackCamera.position.set(0.5, 1.5, 0.5);
  feedbackCamera.lookAt(target[0], target[1], target[2]);
  feedbackCamera.updateMatrixWorld(true);
  feedbackCamera.updateProjectionMatrix();
  const feedback = new CombatFeedback({
    effects: { impact() {}, gore() {} },
    sfx: { hitmark() { hitSounds++; }, pain() {} },
    hud: {
      hitmark() { hitmarks++; },
      spawnDamage(_damage, _x, _y, visible) { damageVisibility.push(visible); },
    },
    roster: { hit() {} },
    player: { alive: true },
    getMyId: () => 'self',
    getPlayersCache: () => [{ id: 'target', state: 'alive', hp: 50 }],
    getSelfRow: () => null,
    isRunning: () => true,
    camera: feedbackCamera,
    world,
    viewport: { innerWidth: 1280, innerHeight: 720 },
    respawnLocal() {},
    onLocalDeath() {},
  });
  const event = {
    kind: 'hit', attacker: 'self', victim: 'target', dmg: 25, hs: false,
    vx: target[0], vy: target[1], vz: target[2],
  };
  feedback.handleEvent(event);
  solids.add('3,1,0');
  feedback.handleEvent(event);
  ok(hitmarks === 1 && hitSounds === 1
      && damageVisibility.length === 2
      && damageVisibility[0] === true
      && damageVisibility[1] === false,
  'voxel cover suppresses the complete remote hit confirmation, not only its damage number');

  ok(Math.abs(bearingDeg({ x: 0, z: 0 }, 0, { x: 0, z: -5 })) < 1e-9
      && Math.abs(bearingDeg({ x: 0, z: 0 }, 0, { x: 5, z: 0 }) - 90) < 1e-9
      && Math.abs(Math.abs(bearingDeg({ x: 0, z: 0 }, 0, { x: 0, z: 5 })) - 180) < 1e-9
      && Math.abs(bearingDeg({ x: 0, z: 0 }, Math.PI / 2, { x: -5, z: 0 })) < 1e-9
      && bearingDeg(null, 0, { x: 1, z: 1 }) === null,
  'damage bearing reads ahead/right/behind relative to the current yaw');
  ok(deathRecapText({ weapon: 'sniper', headshot: true, longRange: true, distance: 41.4, killerHp: 33.4 })
      === 'LONGSHOT MK-II · HEADSHOT · LONG RANGE · 41 M · KILLER AT 33 HP'
      && deathRecapText({ weapon: 'grenade' }) === 'GRENADE'
      && deathRecapText({ weapon: 'limpet' }) === 'CLAYMORE'
      && deathRecapText({ weapon: 'rocket' }) === 'RX-8 HAVOC'
      && deathRecapText({}) === '',
  'death recap lists weapon, markers, range, and the killer\'s remaining health');

  const marks = [];
  const sounds = [];
  const pains = [];
  const deaths = [];
  const killFeedback = new CombatFeedback({
    effects: { impact() {}, gore() {} },
    sfx: {
      hitmark(hs) { sounds.push(`hit:${hs}`); },
      killConfirm(hs) { sounds.push(`kill:${hs}`); },
      pain() {}, impact() {}, deathSelf() {},
    },
    hud: {
      hitmark(kind) { marks.push(kind); },
      spawnDamage(_damage, _x, _y, _visible, _hs, key) { marks.push(`dmg:${key}`); },
      killfeed() {},
      setPainImpulse(value) { pains.push(value); },
      setDeathBrutality() {},
      setDead(dead, name, recap) { deaths.push([dead, name, recap]); },
    },
    roster: { hit() {}, death() {} },
    player: {
      alive: true,
      pos: { x: 0, y: 0, z: 0 },
      view: { yaw: 0 },
      applyHit: () => ({ painImpulse: 0.6, damage: 20 }),
      die: () => ({ kind: 'death', headshot: false, goreImpact: null }),
    },
    getMyId: () => 'self',
    getPlayersCache: () => [
      { id: 'target', state: 'alive', hp: 50, name: 'TARGET', x: 6, y: 0, z: 0 },
      { id: 'rival', state: 'alive', hp: 41, name: 'RIVAL', x: 0, y: 0, z: 8 },
    ],
    getSelfRow: () => null,
    isRunning: () => true,
    camera: feedbackCamera,
    world,
    viewport: { innerWidth: 1280, innerHeight: 720 },
    respawnLocal() {},
    onLocalDeath() {},
  });
  solids.clear();
  killFeedback.handleEvent({ kind: 'hit', attacker: 'self', victim: 'target', dmg: 25, hs: true,
    vx: target[0], vy: target[1], vz: target[2] });
  killFeedback.handleEvent({ kind: 'kill', killer: 'self', victim: 'target', w: 'rifle', hs: true });
  ok(marks.join(',') === 'head,dmg:target,killHead' && sounds.join(',') === 'hit:true,kill:true',
    'a kill by the local player promotes the hitmark to a kill mark and plays the confirmation');
  killFeedback.handleEvent({ kind: 'hit', attacker: 'target', victim: 'self', dmg: 20, hs: false,
    vx: 0, vy: 1, vz: 0 });
  const pain = pains.at(-1);
  ok(pain && typeof pain === 'object' && pain.intensity === 0.6 && Math.abs(pain.angleDeg - 90) < 1e-9,
    'local damage carries the attacker bearing so the pain vignette points at the shooter');
  // The server's `from` outranks the shooter's row (blasts); null means no direction.
  const blast = killFeedback.damageSource({ attacker: 'target', victim: 'self', from: [-3, 2] });
  ok(blast?.x === -3 && blast.z === 2
      && killFeedback.damageSource({ attacker: 'target', victim: 'self', from: null }) === null
      && killFeedback.damageSource({ attacker: '', victim: 'self' }) === null
      && killFeedback.damageSource({ attacker: 'self', victim: 'self' }) === null,
  'a hit points at its authoritative origin; fire, falls and own damage point nowhere');
  const sourced = [{ kind: 'hit', attacker: 'rival', victim: 'self' }, { kind: 'hit', attacker: 'rival', victim: 'self', from: null }];
  stampHitSources(sourced, new Map([['rival', { x: 1.234, z: 8 }]]));
  ok(sourced[0].from[0] === 1.23 && sourced[0].from[1] === 8 && sourced[1].from === null,
    'the server stamps the attacker position on hits that name no origin of their own');

  // One blade per source; the view turns it.
  const layer = new FakeDocument().createElement('div');
  let now = 1000;
  let frame = null;
  const pose = { x: 0, z: 0, yaw: 0 };
  const getPose = () => pose;
  const arcs = new DamageDirectionIndicator({ getLayer: () => layer, now: () => now,
    requestFrame: (callback) => { frame = callback; return 1; }, cancelFrame() { frame = null; } });
  arcs.add({ x: 10, z: 0, key: 'a', damage: 14 }, getPose);
  arcs.add({ x: 0, z: 10, key: 'b', damage: 52 }, getPose);
  arcs.add({ x: 10, z: 1, key: 'a', damage: 14 }, getPose);
  arcs.add({ x: -10, z: 0, key: 'c', damage: 20, armor: true }, getPose);
  const blades = () => layer.children.filter((node) => !node.hidden);
  ok(blades().map((node) => `${node.dataset.kind}${node.dataset.weight}`).join() === 'wound1,wound3,armor2'
      && Math.round(arcs.sources[0].angle) === 96 && Math.abs(Math.round(arcs.sources[1].angle)) === 180,
  'simultaneous sources keep their own blade, weight and armour tint; one shooter refreshes his');
  pose.yaw = -Math.PI / 2;
  now += 100;
  frame();
  ok(Math.round(arcs.sources[0].angle) === 6, 'turning toward a source swings its blade to the front');
  for (let i = 0; i < MAX_DAMAGE_SOURCES + 3; i++) arcs.add({ x: 40 + i * 20, z: 30, key: `n${i}`, damage: 9 }, getPose);
  ok(blades().length === MAX_DAMAGE_SOURCES && layer.children.length === MAX_DAMAGE_SOURCES,
    'blades are pooled and capped');
  now += 4000;
  frame();
  ok(blades().length === 0 && arcs.sources.length === 0, 'blades fade out on their own');

  killFeedback.handleEvent({ kind: 'kill', killer: 'rival', victim: 'self', w: 'smg', hs: false, lr: false });
  ok(deaths.at(-1)?.[0] === true && deaths.at(-1)[1] === 'RIVAL'
      && deaths.at(-1)[2] === 'HORNET SMG · 8 M · KILLER AT 41 HP',
  'local death shows who, with what, from how far, and how much health the killer had left');
  killFeedback.handleEvent({ kind: 'kill', killer: 'rival', victim: 'self', w: 'sniper', hs: false, lr: true, dist: 43.2 });
  ok(deaths.at(-1)?.[2] === 'LONGSHOT MK-II · LONG RANGE · 43 M · KILLER AT 41 HP',
    'the death recap shows the authoritative shot length that decided LONG RANGE, not the row distance');

  const vehicleCues = [];
  const vehicleFeedback = new CombatFeedback({
    effects: { impact() {}, gore() { vehicleCues.push('gore'); } },
    sfx: {
      pain() { vehicleCues.push('pain'); },
      impact(kind, volume, { pos, armor }) {
        vehicleCues.push(`impact:${kind}:${pos?.join(',')}:${armor ? 'armor' : 'debris'}`);
      },
    },
    hud: {},
    roster: { hit() {} },
    player: { alive: true },
    getMyId: () => 'self',
    getPlayersCache: () => [{ id: 'apc', state: 'alive', hp: 900, npcVehicle: true, npcRole: 'apc' }],
    getSelfRow: () => null,
    isRunning: () => true,
    camera: feedbackCamera,
    world,
  });
  vehicleFeedback.handleEvent({ kind: 'hit', attacker: 'rival', victim: 'apc', dmg: 30, hs: false, vx: 1, vy: 2, vz: 3 });
  ok(vehicleCues.join('|') === 'impact:metal:1,2,3:armor',
    'a hit on a Bastion vehicle rings metal at the impact instead of spraying blood and pain vocals');
  vehicleFeedback.dispose();
  let lateRespawnError = null;
  try { vehicleFeedback.presentLocalRespawn(); } catch (error) { lateRespawnError = error; }
  ok(lateRespawnError === null, 'a disposed feedback ignores a late local respawn instead of touching released audio');
}
