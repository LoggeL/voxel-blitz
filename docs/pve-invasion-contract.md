# Invasion: engineering contract

This file is the contract between the agents building the Invasion mode in
parallel. Game design lives in [pve-invasion.md](pve-invasion.md). Visual
references: [faction sheet](design/invasion/faction-reference.png),
[HUD reference (layout A)](design/invasion/hud-a-reference.png),
[boss bar reference (layout C)](design/invasion/hud-c-reference.png).

## Ground rules for every agent

- Work only in `/Users/logge/Documents/Projects/voxel-blitz-pve` (branch
  `feature/pve-overhaul`). Never read from or write to the sibling checkout
  `voxel-blitz`; it holds the owner's uncommitted work.
- No git commands that change anything: no add, commit, stash, checkout,
  restore, reset, clean. Read-only git is fine.
- Other agents edit this same worktree at the same time. Edit only the files
  your task owns. If an import fails inside a file you do not own, someone is
  probably mid-edit: wait a minute and retry, do not "fix" it. If you need a
  change in a file you do not own, make it only if it is a tiny additive seam
  and list it in your final report; otherwise describe it in the report.
- Never play audio. Never open a browser except through
  `tools/invasion/capture-*.mjs` (headless, muted, serialized by a machine-wide
  lock: the Mac has crashed from parallel WebGL before). Kill every process you
  start. Servers you start for tests use a random free port.
- Tests are lean: one compact Node test per feature that runs in seconds. No
  soaks, no full `npm test`. The owner playtests.
- Match the surrounding code style (ES modules, no TypeScript, short factual
  comments). UI strings are English. No new npm dependencies.
- Gameplay values shown in UI come from authoritative server state.

## Shape of the mode

- Invasion is a third **Conquest variant**: mode id stays `conquest`,
  `conquestVariant: 'invasion'`, map `longwatch` (a battlefield-class map).
  Template for a variant: `server/modes/conquest/breakthrough.js`.
- Humans and allied soldier bots are team `alpha`. Iron Choir units are team
  `bravo` and are **not** player entities.
- `+X` is east (enemy side), `-X` is west (home). Yaw convention everywhere:
  forward = `(-sin yaw, 0, -cos yaw)`; model local space has forward `-Z`.

## File layout and owners

| Path | Contents |
| --- | --- |
| `shared/invasion/units/<id>.js` | Stats + hit zones of one unit (owned by that unit's agent) |
| `shared/invasion/units/index.js` | Registry; array index = wire type code. Already written. |
| `shared/invasion/wire.js` | Unit rows, states, armor factors, id helpers. Already written. |
| `shared/invasion/rules.js` | Match constants (waves, timings, caps, supply) |
| `shared/invasion/build.js` | Build catalog + placement predicate (server and client) |
| `shared/world/longwatch/**` | Map plan, terrain, one file per sector |
| `server/modes/conquest/invasion/**` | Policy, unit system, nav, director, structures, support, allies |
| `server/modes/conquest/invasion/units/behaviors/<id>.js` | Server behavior of one unit |
| `public/js/invasion/**` | Client: unit view, models, FX, HUD, build mode, audio |
| `public/js/invasion/units/models/<id>.js` | Procedural model + animation of one unit |
| `tools/invasion/**` | Tests and capture tools |

## Map contract (`longwatch`)

Dimensions 1024 x 96 x 320 (x, y, z). Registered as a battlefield
(`isBattlefieldMap`) so it gets far terrain, chunk streaming and surface nav.

`mapMeta.invasion`:

```js
{
  lines: [ // index 0 = line 1 (front-most, east) ... index 4 = line 5 (home, west)
    {
      n: 1, name: 'DORNFELD', flag: 'E',
      post: { x, y, z, radius: 12 },
      buildZone: { x0, z0, x1, z1 },          // inclusive cell bounds
      spawns: [ { side: 'north', x, z, w, d } ], // enemy entry rectangles; north/center/south
      deploy: [ { x, y, z, yaw } ],            // defender respawn points, west of the post
      airEntry: [ { x, y, z } ],               // where flyers appear
      vehiclePads: [ { id, type, x, y, z, yaw } ],
    },
  ],
  forge: { x0, z0, x1, z1 },
}
```

Approximate x of the command posts: line 1 = 800, line 2 = 645, line 3 = 480,
line 4 = 310, line 5 = 135. The Forge occupies x 890..1010. `mapMeta.conquest`
is filled too (flags `A`..`E`, where `E` = line 1 and `A` = line 5, bases,
combat area, vehicle spawns), because kits, deploy screen, markers and minimap
read it.

Terrain is built from a heightfield owned by `shared/world/longwatch/terrain.js`
plus one painter per sector in `shared/world/longwatch/sectors/<sector>.js`
(`dornfeld`, `kalkbruch`, `brueckenau`, `staustufe`, `keep`, `forge`). A sector
painter exports `{ id, bounds: {x0,x1}, height(x, z, base), paint(api) }`; the
map core defines `api` and documents it at the top of
`shared/world/longwatch/paint.js`. Ground units up to radius 6 must be able to
walk from every spawn rectangle to the matching post; keep at least three
ground lanes of 12 m width open in every sector and never raise the ground by
more than 1 block per cell along them.

## Server: unit system

`UnitSystem` owns its own `Map` of units and is ticked from the engine step
(next to vehicles). A unit object:

```js
{ id: 'choir:12', code, type: 'stilt', def, team: 'bravo',
  x, y, z, vx, vy, vz, yaw, aimYaw, aimPitch,
  hp, maxHp, partHp: {}, parts: 0,   // bit i = i-th zone with `hp` is destroyed
  state, stateSince, stateUntil, alive, target: null, data: {} } // data is free for the behavior
```

Damage: units are yielded into `ctx.targets` as duck-typed bodies, hit volumes
come from `def.zones` (rotated by yaw) through `shared/player-hitboxes.js`.
Damage pipeline in one place: zone multiplier (`weak`, or `bullets` for shields)
and, unless the source is explosive / anti-armor or the zone is weak,
`ARMOR_FACTOR[def.armor]`; then `behavior.onDamage`. Zones with `hp` track part
health and set their bit in `parts` when destroyed. The `hit` event carries the
post-armor damage and, on a unit victim, `uf` (`shared/invasion/hit-fx.js`, the
hitmarker and number tone): `weak` an open weak point took it, `part` a part
with hp took damage, `armor` plating ate most of the shot, `block` a closed weak
point or shield made it do next to nothing. No `uf` is an ordinary hit. Hits by
defences (turrets, mines, ...) carry no hitmarker on the client
(`isDefenceWeapon`); their kills still reach the killfeed and the score.

### Behavior interface

`server/modes/conquest/invasion/units/behaviors/<id>.js`:

```js
export default {
  spawn(u, api) {},
  update(u, api, dt) {},                // dt in seconds; may be called at reduced rate
  onDamage(u, hit, api) { return hit.amount; },
  // hit: { amount, zone, weapon, explosive, attacker, point: {x,y,z}|null }
  onPartDestroyed(u, zoneId, api) {},
  onDeath(u, api, hit) {},
};
```

`api` (implemented in `server/modes/conquest/invasion/units/api.js`, the only
way a behavior touches the world):

```js
api.now                                   // server ms
api.rand()                                // seeded 0..1
api.objective()                           // { x, y, z, radius, line } of the front command post
api.findEnemy(u, { range, los, prefer })  // -> { kind:'soldier'|'vehicle'|'structure', id, x, y, z, ref } | null
api.enemiesNear(x, y, z, r)
api.canSee(u, x, y, z)
api.advance(u, dt, { speed, stopRange })  // flow-field move -> { status:'moving'|'blocked'|'arrived', structure }
api.moveToward(u, dt, x, z, { speed })    // direct steering with step-up and separation
api.fly(u, dt, { x, y, z, speed })
api.face(u, x, z, turnRate, dt)
api.aim(u, x, y, z)                       // sets aimYaw / aimPitch (relative to world)
api.localToWorld(u, [x, y, z])
api.hitscan(u, { from, to, damage, spread, style })
api.lob(u, { from, to, flightMs, damage, radius, structureDamage, style, telegraph })
api.missile(u, { from, target, speed, damage, radius, structureDamage, homing, style })
api.explode(x, y, z, { radius, damage, structureDamage, terrain, style, owner: u })
api.melee(u, target, { damage, range, knockback })
api.structureAhead(u, range)              // -> structure | null
api.structuresNear(x, z, r)
api.damageStructure(structure, amount, u)
api.spawn(type, x, y, z, opts)            // -> unit or null if the cap is reached
api.kill(u, { silent })
api.setState(u, UNIT_STATE.X, ms)
api.fx(kind, ...args)                     // queue one inv_fx entry
api.custom(u, name, ...args)              // unit-specific client FX, routed to the unit's model
api.groundY(x, z)
api.solid(x, y, z)
api.breakTerrain(x, y, z, radius)         // giants crushing blocks
```

Positions in `from`/`to` are `[x, y, z]` world coordinates. `style` is a short
string the client FX router maps to colors and sounds (`bolt`, `shell`,
`rocket`, `arc`, `flame`, `mortar`, `beam`, ...).

### Structures (walls, turrets, mines)

`server/modes/conquest/invasion/structures/index.js` exports `StructureSystem`:

```js
list()                      // live structures
get(id)
near(x, z, r)
atCell(x, y, z)             // structure owning this voxel, or null
blockingAt(x, z)            // structure that blocks ground movement in this column, or null
place(kind, cell, facing, by)  // -> { ok, reason, structure }
damage(id, amount, source)  // source: unit, player or null
repair(id, amount, by)
remove(id)
tick(dt)
snapshot()                  // compact rows for match.conquest.invasion.structures
version                     // increments whenever blocking changes (nav listens)
```

A structure: `{ id, kind, line, x, y, z, facing, hp, maxHp, stage, cells }`,
`stage` 0 intact, 1 cracked, 2 ruined, 3 collapsed. Flow fields treat a
blocking structure as passable at a cost proportional to `hp / def.wallDps`.

## Match state and actions

`match.conquest.invasion` in the snapshot:

```js
{ wave, waves: 12, phase: 'build'|'assault'|'victory'|'defeat', phaseEndsAt,
  front,                                   // line number 1..5 currently defended
  lines: [{ n, name, flag, state: 'held'|'contested'|'lost', capture }], // capture 0..1
  hostiles: { alive, queued }, threat,     // threat 1..6
  push: { n, of, sides, at } | null,       // assault: the running push; sides are 'north' | 'center' | 'south'
  next: { wave, name, character, pushes, sides, fresh, boss } | null, // build phase: forecast, sides of the first push
  closed: [{ side, through }],             // entries of the front line a destroyed fabricator keeps shut, through = last wave
  supply, ready: [playerId], readyNeeded,
  boss: null | { name, hp, maxHp,
                 parts: [{ id, alive, hp }],                  // hp: part health 0..1
                 cores?: [{ id, status, left }] },            // status 'armored' (left = parts still on) | 'closed' | 'exposed'
                 phase?: { id, ms, of, share? },              // what it does on a clock: ms left of ms, share of the window's damage left
  structures: [...], calls: { [id]: { cost, readyAt } },
  belts: { [playerId]: [index in SUPPORT_CALLS, ...] } }   // the four calls of every human (shared/invasion/loadout.js)
```

Client actions travel on the existing buy frame (`{ t: 'buy', weapon }`,
allowlists in `server/protocol/admission.js` and `public/js/engine/netclient.js`)
as strings, parsed once in `shared/invasion/actions.js`:

```
inv:ready
inv:build:<kind>:<x>:<y>:<z>:<facing>
inv:repair:<structureId>
inv:sell:<structureId>
inv:mod:<structureId>:<1|2>          // field module of a gun tower (shared/invasion/tower-mods.js)
inv:rebuild                       // everything that fell on the held lines, as far as the supply goes
inv:call:<callId>:<x>:<y>:<z>:<yaw256>
inv:debug:<command>[:<arg>]      // only with env INVASION_DEBUG=1
```

Debug commands: `wave:<n>` jump to wave n, `skip` end the current phase,
`spawn:<type>` spawn one unit at the front, `supply:<n>`, `line:<n>` move the
front, `killall`, `stray[:snap|burst|rake|flak]`, `barrage[:creep|hunt|guns|box]`.

## Events

One batched event kind for effects: `{ e: 'inv_fx', list: [[kind, ...args], ...] }`
(follow the existing event envelope; whitelist it in `public/js/session/session.js`).
Core kinds:

```
['shot',  unitNumber, fx, fy, fz, tx, ty, tz, style]
['boom',  x, y, z, radius, style]
['telegraph', x, y, z, radius, ms, style]
['death', unitNumber, code, x, y, z, yaw256, dir256, cause, over, zone]   // the hit that did it; see units/impact.js
['custom', unitNumber, code, name, ...args]
['wall',  structureId, stage, x, y, z]
['breach', line, side, x, y, z]
['push',  index, of, sides, msUntil]         // push `index` (1-based) of the wave is called; msUntil = its first group
['closure', line, side, waves, through]      // a fabricator fell: `side` is shut for `waves` more waves (0: last entry, stays open)
['call',  callId, x, y, z, yaw256, ms]
['wave',  n, phase]
['line',  n, state]
['reserves', units]                          // the director adds to the next push of a team that holds too easily
['outpost', id, line, side, hp01, x, y, z]   // and outpost_down, outpost_wreck, op_shield, op_dome, op_pd: outposts.js, fabricator/
['pod_shell', id, x, y, z, yaw256]           // and pod_gone: droppods.js; the fall is a telegraph of style 'pod'
['ally', botId, line, listenerId | '', ...args]   // a radio line of an allied soldier: allies/voice.js
['weld', x, y, z, botId]
['tower_mod', structureId, slot]             // a field module went on
['stray', ox, oy, oz, ex, ey, ez, hit]       // one stray round, 300 m/s; hit 1: it struck something at e (strayfire.js)
['flak', x, y, z]                            // one burst over the trench; no damage
['barrage', pattern, side, x, z, shells]     // a battery fires; its rings and blasts are telegraph / boom of style 'howitzer'
```

## Client: unit models

`public/js/invasion/units/models/<id>.js`:

```js
export default {
  id: 'stilt',
  build(kit) {
    // kit.THREE, kit.geo helpers, kit.merge([...]) bakes material ids into vertex colors
    return { parts: [ { name: 'hull', parent: -1, pivot: [0, 4.6, 0], geometry } ] };
  },
  pose(p, u, t) {
    // u: { state, stateTime, speed, aimYaw (relative to yaw), aimPitch, hp, parts, seed, yaw }
    // p.rot(i, rx, ry, rz)  p.move(i, dx, dy, dz)  p.scale(i, s)  p.hide(i)
  },
  custom(name, args, ctx) {},   // optional: FX for api.custom events
};
```

`pivot` is in model space at rest; a part's geometry is authored in model space
and rotates around its pivot; `parent` is an earlier part index or -1. The view
draws all parts of a type in one call (`units/field.js`), but every part is a
matrix worked out and sent per unit and frame: keep a model at 16 parts or fewer
(cathedral: 40; 64 is the limit) and merge everything that moves together. The exact
`kit` API is documented at the top of `public/js/invasion/units/kit.js`.

Look: bone-white ceramic plates over dark gunmetal, burnt brass joints, amber
emissive sensor slits, bright orange emissive weak points that sit inside the
zones marked `weak` in the unit's def. Soft bevels and curved parts; the owner
wants the game to look less blocky. Visible silhouette and hit zones must
agree: what you see is what you can hit.

## Client: integration points

- `public/js/invasion/index.js` is the client entry. It activates when
  `match.conquest` carries `invasion` state and owns UnitView, FX router,
  build mode, support calls, HUD layer and audio, each as a module with
  `{ create(ctx), update(dt, frame), onEvent(entry), dispose() }`.
- Units render at the presented server time (interpolated), like
  `public/js/titanfall/npc-view.js`.
- Hits on units spark like metal. No blood, no pain sounds.

## Engine notes (from recon, line numbers as of 01d14841)

- `ctx.targets` = combatants + objectives: `server/sim/context.js:14`. Most
  weapons enumerate it. Paths that do NOT and need a patch for units: afterburn
  `server/sim/fire.js:102`, molotov cleanup `molotov-fire.js:213`, claymore
  trigger `projectiles.js:419`, roadkill `server/sim/vehicles.js:1137`, wreck
  blast `vehicle-destruction.js:39`, falling structures `structure.js:1344`,
  FPV contact `fpv-drones.js:289`.
- Hitscan `server/sim/combat.js:465/778`, mounted guns `:970`, ballistic `:879`,
  splash `server/sim/projectiles.js:1752`, melee `combat.js:318` (centre distance,
  needs surface distance for big units), hitboxes `shared/player-hitboxes.js:242,256`,
  broadphase bounds `combat.js:455`, `projectile-contact.js:17,42`, `fire.js:44`.
- `killPlayer` at `server/game.js:877` needs a unit branch. Do not flag units as
  `objective` (that path returns early without a kill event).
- Damage to soldiers: `player.takeDamage(dmg, hs, attacker, weapon)` then
  `evHit` (`server/protocol/events.js:44`, set `from`) then `engine.killPlayer`.
  Non-player hitscan precedent: `server/modes/bastion/structures.js:151`.
- Unit ordnance: `projectiles.launchVehicleProjectile` `:1219` (global cap 192 at
  `:82`) or synthetic shell + `explode()` as in `server/modes/bastion.js:185`.
- Kill feed, death card and killer card print raw ids for unknown names:
  `public/js/ui/combat-hud.js:137`, `public/js/combat/feedback.js:586`,
  `public/js/ui/conquest-hud-state.js:1716`. Unknown victims get gore:
  `feedback.js:247-272`.
- Snapshot: `server/protocol/snapshot.js:318`; backlog coalescing
  `server/protocol/tick-backlog.js`: a client may skip ticks at any time. Blocks,
  blockDamage and events are carried over; state that rides only some ticks must be
  listed in `SPARSE_FIELDS` (`shared/networking.js`), or a skipped tick loses it.
- Conquest variant registration: `shared/conquest-contract.js:45` (+ bump
  `CONQUEST_CONTRACT_VERSION`), `server/modes.js:187`, lobby settings
  `public/js/ui/lobby-settings.js`.
- Conquest systems assume two symmetric teams: tickets, out-of-bounds, map
  events, weather and the bot commander must be disabled or re-ruled for
  `invasion`. Bot target pools: `server/bot-vehicle-combat.js:264`,
  `server/bots.js:925,1007,1141`. Commander director hook: `setBotDirector`.
- Capture presence in Conquest counts `entities` only, so unit presence on a
  command post is Invasion's own logic.
- Voxel edits on the server replicate only with `engine.pushBlockDelta`
  (`server/game.js:820`). Staged edits: `server/modes/conquest/map-events/staged-edits.js`.
  Collapse with chunks and rubble: `structure.bringDown()` `server/sim/structure.js:1044`.
  Explosions destroy a block only if power beats its resistance
  (`projectiles.js:1856`). Block ids 117..255 are free (`shared/world/blocks.js`);
  a new id needs rows in every table there plus an atlas tile.
- Client rigid-fragment debris and structure toppling are gated to Conquest
  (`public/js/main.js:854`, `server/sim/structure-tip.js:24`), which Invasion is.
- New client modules in the static import graph need `npm run preload:build`;
  new CSS goes into `public/styles/css-bundles.json`.
- A new map must be added to the pinned lists in `tools/atlastest.mjs`,
  `tools/map-capacity-test.mjs`, `tools/powerup-test.mjs`, `tools/chaos-test.mjs`
  and friends, and to `MAP_IDS` / `MAP_MODE_COMPATIBILITY` in `shared/modes.js`.

## Performance budget

120 units alive, 8 humans, 8 allied bots: server step under 6 ms p95 on an M-series
Mac, unit snapshot traffic under 80 KB/s per client uncompressed, client adds at
most 120 draw calls and under 3 ms CPU per frame for units. Stagger think and
line-of-sight work across ticks; use a spatial grid for unit queries.

## As built (sorties, contract 20)

Unit indices 35 through 40 append `vesper`, `matins`, `pallbearer`, `gargoyle`, `aerodrome` and `clapper`. Do not reorder them.
The last two represent the static Forge station and a live bell. A station may be present while the mobile enemy count is zero.
`invasion.x.sortie` contains the optional field, gear, loot, story and air snapshots. Clients send `inv:x:sortie:<verb>` without coordinates.
The normal vehicle protocol carries both FALKE fighters, the combat engineers and the railgun jeep. No extra seat or flight messages are required.
See [sorties](invasion-extras/sortie.md) for the action list, launch controls and checks. Deploy client and server together.

## As built (carnival, 22 Dec 2026)

Conquest contract 17. Everything on the wire is additive. How to write another extra: [invasion-extras/README.md](invasion-extras/README.md).

- An extra is one module per side: `server/modes/conquest/invasion/extras/<id>/` and `public/js/invasion/extras/<id>/`. Its state is
  `invasion.x.<id>`, its actions are `inv:x:<id>:<verb>[:<arg>...]`, its effects `x_<id>_<what>`, its debug commands `inv:debug:x:<id>_<arg>`.
- `policy.extras.get('<id>')` is what an extra offers the others: `litany` `{ current, next, list, force, draw }`, `strider`
  `{ deck, covers, holds, unit, waveOf }`. Tests that count a wave call `policy.extras.get('litany').force(null)` first.
- Unit types 27 TITHE, 28 ROSARY, 29 MIMIC, 30 REFECTORY, 31 EVENSONG.
- `UNIT_FLAG` (`shared/invasion/wire.js`) names every bit of a unit row's state: 1 leader, 2 disorder, 4 retreat, 8 sized, 16 act,
  32 and 64 `markA` and `markB`, which mean something else for each type. Take the next free bit there, never in an extra.
- A def with `lean` sends 7 more values (exact pose, pitch, roll): its roof is a deck soldiers stand on. `shared/moving-deck.js` holds the
  geometry, `server/sim/deck-ride.js` carries the soldier, `row.ride` tells the owner's prediction and exists only on a deck.
- A litany never resizes ROSARY and MIMIC, and those two and TITHE stay out of the procession.
- Audio: recorded groups in `public/assets/audio/invasion`, a synthesised recipe of the same name while the bank loads or a file is missing.
- Phones: `public/styles/invasion-phone.css` gives every panel one place. A new panel gets its place there.
- `public/js/engine/network-timing.js`: the page clock follows a room whose server runs slow. It used to close 2 ms per packet and drift ahead
  by seconds; after 12 packets over 90 ms late it follows at once.

## As built (siege, 22 Dec 2026)

Conquest contract 16. Everything on the wire is additive.

- Structure rows are `[id, kind, line, x, y, z, facing, hp, maxHp, stage, buildUntil, open, mend, mod, standard]`:
  `mod` 0 bare, 1 or 2 the field module; `standard` 1 for the belt the engineers lay.
- `shared/invasion/tower-mods.js` holds the modules. A tower kind reads its numbers through `towerSpecs(kind, base)[mod]`.
- `fieldworks.js` lays the belt, puts it back at the start of a build phase and sends the wrecking parties:
  `u.data.wreck = { id, until }`. `api.advance` walks a wrecker to the piece and reports it as `blocked`, so a behavior
  that breaks walls needs nothing else. Types: `wreckers.js`.
- `strayfire.js` and `barrage.js` own their clocks and random numbers; both are silent in the finale. Tests that count
  voxels or damage switch them off (`policy.barrage.tick = () => {}`).
- Client: `fx/assembly.js` (how a tower is put together), `fx/defence-kit.js`, `fx/defence-mods.js`, `fx/incoming.js`.
  `ctx.sound` plays one recipe of `audio/synth.js`, `ctx.far` is the shared pool of far tracers and bursts.

## As built (overhaul, 21 Dec 2026)

Conquest contract 15. Everything on the wire is additive.

- Unit types 23 TEMPLAR, 24 AEGIS (shield pylon), 25 BULWARK (point defence), 26 POD (drop pod in flight). The last three
  are `static`: they do not count toward a wave.
- A hit on any box of a part goes to that part's health, whatever the pose: `units/system.js` looks it up by zone id.
- `units/api.js` is split by subject into `units/api/*.js`; `allies.js` into `allies/*.js`.
- `invasion.orders = [[playerId, 'hold'|'all'|'follow', x, y, z, bots]]` and `invasion.marks = [[unit, playerId]]`.
- Client: `fx/leaders.js` (halo over a band's leader), `hud/model.js` words for `boss.phase`, `hud/radar.js` (units,
  fabricators and wrecks on the minimap and the maps), `units/motion.js` (secondary motion), `units/deaths.js` + `rigid.js`.
- `node tools/invasion/balance-sim.mjs` runs waves with bot stand-ins and compares; its numbers are relative.

## As built (modular wave, 17 Dec 2026)

Conquest contract 14. On top of the feedback wave:

- Unit types 21 CANDLE (suicide drone) and 22 ZEALOT (spray infantry), appended to the registry.
- Parts: more zones carry `hp` (PLOWSHARE tracks/blade/eye, STILT gun, CENSER legs, ABBOT sponsons,
  ORGANIST cheek cannons, HOUND legs `legsF`/`legsR`, MASON arm, VIGIL head), so the snapshot `parts`
  mask has more bits for those types. Zone ids are in the defs; the client reads them from there.
- Hit events: `uf` also knows `'part'` and `'block'`; `sf: 1` marks damage done by a defence structure
  (hit, kill, die). The client shows no confirmation for it.
- `match.conquest.invasion.boss.parts[].hp` (0..1) and `boss.cores?: [{ id, status, left }]`
  (`armored|closed|exposed`), only present with closed weak zones.
- `match.conquest.invasion.closed = [{ side, through }]` and the fx row `['closure', line, side, waves, through]`
  for entries a destroyed fabricator keeps shut.
- Warbands (`units/squads/`): a unit row has a 13th value `flags` only while it is set (1 leads a band, 2 its band has
  lost its leader and has no orders, 4 breaking off); the 12th is then 100 on a unit that is not ascended. Fx row
  `['band', event, leader, x, y, z, units]` with `lead|flank|assault|breach|hunt|retreat|regroup|disorder`.
- `boss.phase.id`: ABBOT `aim|backblast|vent`, CATHEDRAL `kneel|heart|slam|march` (`march` counts down to the next
  kneel), BASILICA `gate|furnace`. ABBOT custom events `vent warnMs ms`, `backblast x y z`, `shut`.
- Enemy smoke: `lob` fx with style `smoke`; the cloud is the existing smoke field.

## As built (feedback wave, 17 Dec 2026)

Conquest contract 13. Additions on top of the foundation below:

- `def.static`: an emplacement (VIGIL). It does not count towards a wave
  (`units.mobileCount`), does not march, and gates and razor wire ignore it.
- `def.noElite`: the type never ascends.
- `def.turnRate` caps how fast a unit turns (rad/s).
- Line state `reclaim` carries `assault`, `blocked` and `lockedUntil` for the
  mid-wave retake.
- Behaviors get `api.masonry` (bridge repair, lane work, building VIGILs;
  `server/modes/conquest/invasion/masonry.js`).
- FX kinds `rail_charge` and `rail_beam` (railgun emplacement and tank railgun).
- Vehicle type `gunship` exists only in Invasion (`INVASION_TYPE_IDS`); it is a
  hull variant of `helicopter`.

## As built (foundation, 17 Dec 2026)

The mode runs end to end in the real game. What you need to know:

**Server** (root `server/modes/conquest/invasion/`, entry `policy.js` with
`units`, `structures`, `lines`, `waves` (wave director), `economy`, `support`,
`allies`, `hulls` (vehicles), `destruction`):

- Unit logic: `units/behaviors/<id>.js`. Options for `defaultBehavior({...})` are
  documented atop `_default.js`; a file may instead export its own
  `{spawn, update, onDamage, onPartDestroyed, onDeath}`. Behaviors touch the world
  only through `units/api.js`.
- Structures: `structures/kinds/<kind>.js` with hooks
  `build/stage/remove/tick(s, dt, ctx)`; `_voxel.js` is the shared voxel look;
  catalog in `shared/invasion/build.js`.
- Calls: `support/calls/<id>.js`, `execute(call, ctx)`; return true to keep
  receiving `tick(call, dt, ctx)`.
- New damage paths: before `body.takeDamage(...)` call
  `body.markHit(zoneId, [x,y,z], cls)`; cls `explosive|he|at|autocannon|aa` ignores
  armor, `small|fire|collision` does not. Units are in `ctx.targets` and
  `engine.mode.policy.choir.bodies()`. Victims with `unitBody` die through
  `engine.killPlayer`. Kill events carry `vtype` (unit victim) / `ktype` (unit killer).
- A refused player action comes back as `['refused', playerId, actionType, reason]`.
- `match.conquest.invasion.structures` is present only on change (max 5 Hz) plus a
  1 Hz keyframe; keep the last value. Rows:
  `[id, kind, line, x, y, z, facing, hp, maxHp, stage]`. `phaseEndsAt` and
  `calls[].readyAt` are server milliseconds.
- Test fixture for a synthetic engine: copy `fixture()` from
  `tools/invasion/core-test.mjs`. In tests set `policy.debugEnabled = true`. Free
  placement: `policy.structures.place(kind, cell, facing, null, {free: true, instant: true})`.
- Test WebSocket clients send `contract: 12` in the create/join frame.

**Map** (`shared/world/longwatch/`): everything of one sector lives in
`sectors/<id>.js` (`height`, `cliffs`, `water`, `surface`, `bridges`, `roads`,
`lanes`, `line`, `base`, `landmarks`, `dressing`, `signs`, `paint(api)`). Read the
header of `paint.js` for the api. Sector files are imported by client and server
for all maps: save only parseable files. Heights cross-fade over 14 m at sector
edges; non-cliff ground is relaxed to 1 m steps. The paint guard drops solid
writes over lanes (2-7 m above ground) and over spawns, deploys and pads (1-7 m).
Avoid floating voxels. Feet are at top voxel + 1.02; east is `YAW_EAST` (-PI/2).
`invasion.lines[i].lanes` = `[{id, points: [[x, z]]}]`; `lines[0]` is Dornfeld.
Check with `node tools/invasion/map-preview.mjs --sector <id> --scale 3 --out <png>`
(then Read the PNG) and `node tools/invasion/map-test.mjs`.

**Client** (`public/js/invasion/`): `index.js` wires the modules and documents
`ctx` and `frame` in its header. Fill your module's existing file; do not edit
`index.js`. `ctx.fx` helpers are documented atop `fx/router.js`. Model API is
documented atop `units/kit.js`. main.js hands `inv_fx` only to this client; all
other gameplay events reach the client too. A module that needs CSS injects its
own `<link rel="stylesheet" href="/styles/invasion-<name>.css">` in `create` and
removes it in `dispose` (no edits to `css-bundles.json`).

**Looking at things:**

- One unit, four views, about 3 s:
  `node tools/invasion/capture-unit.mjs <id> --out /abs/x.png --state windup --zones [--t 0.6] [--lost kneeL,kneeR] [--aim 20,10] [--size 900x640]`
  (states: idle move windup attack special special2 stagger jump climb dying).
- The real game, scripted:
  `node tools/invasion/capture-game.mjs --out <dir> --bots 0 --script <steps.json> --timeout 560`.
  Options and step types are documented atop the tool;
  `tools/invasion/capture-game-smoke.json` is a working example. Useful steps:
  `{"god":true}`, `{"tp":[x,z]}`, `{"debug":"skip"}`, `{"debug":"wave:12"}`,
  `{"debug":"line:5"}`, `{"debug":"killall"}`, `{"debug":"supply:5000"}`,
  `{"debug":"spawnat:acolyte_797_108"}`, `{"debug":"build:wall_790_94_0"}`,
  `{"act":"inv:ready"}`. Units rush a nearby soldier: enable god mode before
  framing a screenshot. Dornfeld post is at 800,160; flat test ground at about
  x 788-806, z 91-109. `window.__vb.stats.invasion` has state, units, view.
- Tests: `node tools/invasion/core-test.mjs` (1 s), `client-test.mjs` (0.3 s),
  `map-test.mjs` (1 s).

## File owners in the content phase

About fifty agents run at the same time. Edit only your row. Keep every file you
own parseable after every single edit (for a big rewrite, write the new version
to your scratch directory and copy it over in one step).

A unit has two agents: the model agent owns the look, the behavior agent owns def
and behavior. They meet in the `UNIT_STATE` values and the hit zones of the def.

Edit only your row. Everything else is read-only
for you: put what you need from it into the `requests` of your report. A tiny
additive seam in an unowned file is fine if your feature cannot work without it;
list it in the report.

| Task | Owns |
| --- | --- |
| unit-engine | `server/.../invasion/units/{api,system,nav,body,grid}.js`, `units/behaviors/{_default,index}.js`, `public/js/invasion/units/{view,kit}.js`, `units/models/{_rig,index}.js`, `public/js/invasion/fx/router.js`, `shared/invasion/wire.js`, `tools/invasion/{core-test,client-test}.mjs`, `tools/invasion/capture-unit.mjs`, `public/js/capture/invasion-capture.js` |
| model `<id>` | `public/js/invasion/units/models/<id>.js` |
| behavior `<id>` | `shared/invasion/units/<id>.js`, `server/.../invasion/units/behaviors/<id>.js`, `tools/invasion/units/<id>-test.mjs` |
| sector `<id>` | `shared/world/longwatch/sectors/<id>.js` |
| walls | `server/.../invasion/structures/index.js`, `structures/kinds/{_voxel,index,wall,steelwall,sandbags,gate,wire,traps}.js`, `shared/invasion/build.js`, `public/js/invasion/fx/structures.js` |
| defences | `structures/kinds/{mgturret,atturret,mines,ammo}.js`, `public/js/invasion/fx/defences.js` |
| destruction | `server/.../invasion/destruction.js`, `public/js/invasion/fx/destruction.js` |
| hotbar | `public/js/invasion/build/**`, `public/styles/invasion-build.css` |
| hud | `public/js/invasion/hud/**`, `public/styles/invasion-hud.css`, the Invasion branches in `public/js/ui/**` |
| support | `server/.../invasion/support/**`, `public/js/invasion/support/**` |
| director | `server/.../invasion/{director,economy,lines,layout,policy}.js`, `shared/invasion/rules.js`, `shared/invasion/actions.js` |
| allies | `server/.../invasion/allies.js`, Invasion branches in `server/bots.js` and `server/bot-vehicle-combat.js` |
| vehicles | `server/.../invasion/vehicles.js`, Invasion branches in `server/sim/vehicles*.js` |
| audio | `public/js/invasion/audio.js`, `public/js/invasion/audio/**` |
| sky | `public/js/invasion/fx/sky.js` |
| ambience | `public/js/invasion/fx/ambience.js` |
| pickups | `server/.../invasion/pickups.js`, `public/js/invasion/fx/pickups.js` |
| radio | `public/js/invasion/radio/**`, `public/styles/invasion-radio.css` |
| tutorial | `public/js/invasion/tutorial/**`, `public/styles/invasion-tutorial.css` |
| codex | `public/invasion-codex.html`, `public/js/invasion/codex/**`, `public/styles/invasion-codex.css` |
| war-engine | `server/.../invasion/wardamage.js` (+ `wardamage/**`), `tools/invasion/wardamage-test.mjs` |
| war-fx | `public/js/invasion/fx/wardamage.js` |
| war `<sector>` | `shared/invasion/wardamage/<sector>.js` |
| outposts | `server/.../invasion/outposts.js`, `tools/invasion/outposts-test.mjs`, `tools/invasion/front-rules-test.mjs` |
| front-hud | `public/js/invasion/hud/front.js` (push sides, closed entries; also feeds the Conquest minimap compass) |
| outposts-fx | `public/js/invasion/fx/outposts.js` |
