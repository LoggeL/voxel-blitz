// The behavior api (docs/pve-invasion-contract.md): the only way a unit
// behavior touches the world. One instance per UnitSystem. Unit agents: you do
// not need to touch shared code; everything below is ready to use.
//
// Positions in from/to are [x, y, z]; targets from findEnemy are {kind, id, x, y, z, ref}.
// update(u, api, dt) is NOT called while a scripted motion (climb, leap, hop,
// charge, crash) runs: `u.motion` is set, the engine moves the unit and sets its
// state. An optional hook whileMotion(u, api, dt) runs instead (shooting mid-hop).
//
// CLIMB over sandbags, low walls, rubble (state CLIMB). nav: 'climber' paths over walls.
//   const m = api.advance(u, dt);
//   if (m.status === 'blocked' && api.tryClimb(u, { maxHeight: 3.3, speed: 2.5 })) return;
//   // or: defaultBehavior({ climb: { maxHeight: 2.2 } })
//
// LEAP ballistically over walls up to maxHeight onto a point (state JUMP). nav: 'leaper'.
//   if (api.leap(u, [t.x, t.y, t.z], { maxHeight: 5, onLand: (u, api) => api.melee(u, t, { damage: 40 }) })) return;
//   if (m.status === 'blocked' && m.structure && api.leapOver(u, { maxHeight: 5, range: 12 })) return;
//   // or: defaultBehavior({ leap: { maxHeight: 5, cooldownMs: 3500 } })
//
// JETPACK hop: fast rise, flat top, drop behind the wall (state JUMP). nav: 'jetpack'.
//   if (m.status === 'blocked' && m.structure && !api.partLost(u, 'halo')) api.hopOver(u, { maxHeight: 9, range: 16 });
//   api.hop(u, [x, y, z], { maxHeight: 9, durationMs: 1800 });   // to a chosen point, false if impossible
//   // or: defaultBehavior({ hop: { maxHeight: 9, cooldownMs: 6000 } })
//
// FLYERS hold altitude over terrain AND walls (def.flyHeight unless `altitude` is given).
//   api.hover(u, dt, { x, z, altitude: 9 });   api.orbit(u, dt, { x: t.x, z: t.z, radius: 16, altitude: 8 });
//   const phase = api.strafe(u, dt, { x: t.x, z: t.z, run: 44, altitude: 11 }); // 'approach'|'run'|'exit'|'done'; fire during 'run'
//   if (api.dive(u, dt, { x: t.x, y: t.y + 1, z: t.z, speed: 24 })) api.explode(u.x, u.y, u.z, { owner: u });
//
// TRANSPORT: hover low, then put children on the ground under the hull.
//   const left = api.hover(u, dt, { x: d.dropX, z: d.dropZ, altitude: 7 });
//   if (left < 1.5) d.squad = api.dropUnits(u, 'acolyte', 6, { spread: 4 }); // -> spawned units (caps apply)
//   api.custom(u, 'drop');   // your model's custom() draws ropes / doors
//
// CRASH: fall, spin, explode on impact, then die (kill credit goes to the last attacker).
//   onLethal(u, hit, api) { api.crash(u, { damage: 140, radius: 7, structureDamage: 900, units: 300 }); return true; },
//   onPartDestroyed(u, id, api) { if (api.partsLost(u, ['rotorL', 'rotorR']) >= 2) api.crash(u, { damage: 120, radius: 6 }); },
//   // onLethal returning true keeps the unit at 1 hp (asked once); a crashing unit takes no damage.
//
// LARGE UNITS: footing on slopes is automatic (radius >= 1.4). Call these from update.
//   api.crush(u, dt, { structureDps: 600, reach: 1.5 });       // walls in front take damage, soft blocks break
//   api.stomp(u, { radius: 7, damage: 70, knockback: 14, structureDamage: 500 }); // AoE now, soldiers + hulls + walls
//   api.pushOut(u);                                            // soldiers inside the body are shoved out (every tick is fine)
//
// CHARGE: windup, run, hit every wall segment in `width` at once, then stunned (STAGGER).
//   if (api.charge(u, { x: s.x, z: s.z, windupMs: 1100, speed: 15, width: 9, structureDamage: 2600,
//       damage: 120, stunMs: 3500, maxDist: 45 })) return;
//   // while stunned api.staggered(u, dt) is true; a zone { states: [UNIT_STATE.STAGGER] } opens up then.
//
// CHAIN REACTIONS: `units` makes an explosion hurt other Choir units (true = same damage).
//   onDeath(u, api, hit) { api.explode(u.x, u.y + 1, u.z, { radius: 6, damage: 120, structureDamage: 1400,
//     units: 260, credit: hit?.attacker, delayMs: 180, owner: u }); },
//   // credit = body that gets the kills and supply; delayMs staggers a chain so it ripples.
//
// PARTS: zones with `hp` in the def. { id, hp, stagger: 1200, slow: 0.55 } staggers / slows on loss by itself.
//   if (api.partLost(u, 'kneeL')) ...   api.partsLost(u, ['kneeL', 'kneeR']) -> count   api.partHealth(u, 'kneeL') -> 0..1
//   onPartDestroyed(u, id, api) { api.stagger(u, 1500); api.speedMul(u, id, 0.6); },
//   update(u, api, dt) { if (api.staggered(u, dt)) return; ... }   // speedMul(u, key, 1) removes it; (.., ms) expires
//
// SHIELD ZONES eat bullets but not explosives: `bullets` is the factor for non-explosive hits.
//   { id: 'shield', min: [-0.8, 0.2, -1.0], max: [0.8, 2.1, -0.6], bullets: 0.03 }   // in front (-Z) of the body zones
//   { id: 'shield', ..., bullets: 0.03, hp: 900 }   // breakable: afterwards it is plain plating
//
// STATE-GATED WEAK ZONES: weak only in `states`, and only after all `requires` parts are destroyed.
//   { id: 'core', min, max, weak: 3, states: [UNIT_STATE.ATTACK, UNIT_STATE.STAGGER], closed: 0.2 }
//   { id: 'heart', min, max, weak: 4, requires: ['kneeL', 'kneeR'], closed: 0.1 }
//   // outside the window a zone with `closed` is plain plating (armor applies) times that factor; without
//   // `closed` its box is gone, so that it never shadows a head or a plate behind it.
//
// ZONES THAT COME AND GO (no empty air that stops bullets; shared/player-hitboxes.js, lag-compensated):
// `states` means the box only exists in those UNIT_STATEs (but see `closed` above). `dropOnBreak: true` removes the box once the `hp` part
// with its id is destroyed; without it a destroyed part stays as plain plating. Keep one ungated zone.
//   { id: 'torso',     min: [-0.4, 0.9, -0.3], max: [0.4, 1.8, 0.3], states: [UNIT_STATE.IDLE, UNIT_STATE.MOVE] },
//   { id: 'torsoLow',  min: [-0.4, 0.5, -0.5], max: [0.4, 1.2, 0.2], states: [UNIT_STATE.WINDUP] },   // kneeling
//   { id: 'bladeUp',   min: [0.3, 1.8, -0.5], max: [0.6, 2.9, 0.1], states: [UNIT_STATE.ATTACK] },    // raised only
//   { id: 'armL',      min: [-0.9, 0.8, -0.3], max: [-0.4, 1.7, 0.3], hp: 400, dropOnBreak: true },   // shot off
//
// TURNING: a def with `turnRate` (rad/s) never turns faster than that, whatever rate a behavior or the march asks
// for; on the march it also steers by the next several metres of the field and ignores a few degrees of error.
//   api.advance(u, dt, { speed: api.pace(u, dt, { speed: 2.5, near: 140, far: 185 }) });  // fast until defenders are near
//   api.hurtPart(u, 'kneeFL', 300);   // damage into a part's own health (breaks it like a hit would)
//
// VEHICLES: findEnemy returns crewed hulls (kind 'vehicle'); hitscan, melee, explode, lob, missile all damage them.
//   const tank = api.findVehicle(u, { range: 70 });
//   if (tank) api.missile(u, { target: tank, homing: 2.5, damage: 90, style: 'rocket' });
//   api.damageVehicle(u, tank, 180, { cls: 'at' });   for (const v of api.vehiclesNear(u.x, u.z, 10)) ...
//
// SMOKE: a canister that arcs to a point and blooms into a sight-blocking cloud (the shared smoke system,
// so soldiers, bots, turrets and other units are blinded by it alike). Callers keep their own budget.
//   api.smoke(u, { to: [x, y, z], flightMs: 1100, radius: 5, durationMs: 9000 });
//
// TELEGRAPHS and ordnance: rings fill up over `ms`; lobs and missiles are drawn in flight on the client.
//   api.strike(u, { x, y, z, radius: 6, ms: 2200, damage: 90, structureDamage: 900, style: 'mortar' }); // ring, then boom
//   api.lob(u, { from: api.localToWorld(u, [0, 4, 0]), to: [t.x, t.y, t.z], flightMs: 2400, radius: 5 });
//   api.telegraph(x, y, z, radius, ms, 'stomp');   // ring only, for your own windups
//
// ALSO: api.unitsNear(x, z, r), api.countOf(type), api.topY(x, z) (highest solid incl. walls),
// api.speedOf(u), api.stopMotion(u). Client side, a destroyed zone breaks off the model parts
// named in the model's `breaks: { kneeL: ['shinL'] }` (default: the part named like the zone).
//
// The functions live in api/*.js by subject; each installs its methods on the one api object and its shared
// helpers on `kit`. They call each other through `api`, so a replaced method is replaced for all of them.
import { installDamage } from './api/damage.js';
import { installFlight } from './api/flight.js';
import { installGround } from './api/ground.js';
import { installMarch } from './api/march.js';
import { installMotions } from './api/motions.js';
import { installOrdnance } from './api/ordnance.js';
import { installParts } from './api/parts.js';
import { installTargets } from './api/targets.js';

export function createApi(system) {
  const { policy } = system, { engine } = policy;
  const api = {
    policy,
    get now() { return engine.now; },
    rand: () => system.rand(),
    spawn: (type, x, y, z, opts) => system.spawn(type, x, y, z, opts),
    kill: (u, opts = {}) => system.kill(u, opts),
  };
  const kit = {
    system, policy, engine, api,
    solidAt: Object.assign((x, y, z) => engine.solidAt(x, y, z), { columns: () => engine.solidAt.columns?.() ?? null }),
    structures: () => policy.structures,
  };
  for (const install of [installGround, installTargets, installParts, installMarch, installDamage, installOrdnance, installMotions, installFlight]) install(kit);
  return api;
}
