# Voxel Blitz — Build Contract

This is the authoritative implementation contract. Reuse the shared modules and
room/client interfaces below; do not fork their logic into a second convention.

## Fixed architecture
- `node server/index.js` serves `/public` statically and hosts `ws` on the same
  port (`PORT`, default `8070`).
- The browser uses plain ES modules and vendored three.js r180; there is no
  bundler or frontend build.
- Shared sim modules imported by both sides are `shared/worlddata.js`,
  `shared/modes.js`, `shared/raycast.js`, `shared/combatmath.js`, and
  `shared/noise.js`. `shared/player-movement.js` owns the shared `PHYSICS`,
  movement constants, body collision, ground probe, and axis-slide helpers.
  `shared/grenade-rules.js` is the shared throwable roster
  (`frag`, `limpet`, `pulse`), per-type inventory, charge/cook, clamp,
  throw-profile, and flight-integrator contract; `shared/rocket-rules.js` is the
  shared rocket launch/flight/blast contract, and `shared/bolt-rules.js` is the
  shared bolt launch/flight/ricochet contract.
- One room owns one map clone, `GameEngine`, `ModeController`, optional
  `BotManager`, and room-scoped transports. The server remains authoritative at
  60 Hz.

## Career progression

- `shared/career.js` owns one unlock tree, imported unchanged by client and
  server; `shared/career-mastery.js` owns the mastery tiers, badges, score
  formulas and `MASTERY_WEAPON_IDS` and is re-exported through it. A node opens
  automatically when its own requirements are complete and its parent is already
  open; nothing is bought and there is no currency. `CAREER_CATALOG ===
  PROGRESSION_TREE` (126 frozen nodes). Branches are `weapons`, `character` and
  `presentation` (track `level`, 59 nodes) and `mastery` (track `mastery`, 67
  level-1 roots: four tiers for each of the 16 mastery weapons plus three arsenal
  rewards).
- `MASTERY_WEAPON_IDS` covers the active roster of rifle, smg, shotgun, sniper,
  lmg, revolver, longarc, rocket, lance, knife, minigun, flamethrower, glaive,
  bubble, quarry and doppler. Retired weapons retain separate stats, earned
  rewards and arsenal credit. Module load throws unless each id is in `WEAPON_IDS` and not
  `gadgetOnly`. The kit-only weapons (stinger, chargerifle, archer, thunderbolt,
  kraber) still record kills but carry no tiers. Arsenal counts are literals
  (`armorer` 5 SPECIALIST, `nameplate-arsenal` 15 ELITE, `armsmaster` 15 MASTER),
  so appending a weapon never raises an earned gate.
- XP curve: `xpForLevel(L) = L <= 51 ? (L-1)^2*100 : 250000 + (L-51)*9900`, no cap,
  a display-only service star every 5 levels after 100 (`careerLevelXp` aliases
  it). `careerLevel(xp) >= legacyCareerLevel(xp)` for every xp, so levels only
  move up (980,100 XP: level 100 before, 124 now); nothing changes below
  250,000 XP, so the Conquest kit levels (3/5/7/9) are unaffected.
- Gate kinds: every node has a `level` gate and at most one extra gate:
  `masteryTier` (+ `weapon`), `combatScore` or `arsenal {tier, count}`.
  `masteryKills`/`pvpKills` are gone. Module load throws unless a gated node is a
  leaf whose level equals its parent's (1 for a root), tiers and weapons exist,
  per-kind data is present, `amber`/`rookie` stay level-1 roots and mastery nodes
  are level-1 roots; the parent-first, same-branch, non-decreasing-level topology
  checks still apply.
- Monotonic-gate rule: a gate may only go down. The 40 `LEGACY_NODE_IDS` (34
  original plus the six IRON PICK Blockworks skins) keep id, kind, branch, parent
  and weapon; every legacy level gate is at or below its old value;
  `masteryScore >= kills` and `combatScore >= pvpKills`. Gates are still
  re-checked on owned nodes (a forged `owned` entry reads `status: 'locked'`),
  and because gates only go down this can never re-lock a legitimate reward.
  `career-gates-test` pins the old gates and brute-forces seeded legacy profiles.
  `CATALOG_ALIASES` is resolved before `validateProfile`'s unknown-id check.
- Grants are permanent and come from one forward `reconcileCareerUnlocks` pass.
  `LOADOUT_SLOTS` is the slot table; `EQUIPPABLE_SLOTS` is derived from its wire
  slots and keeps the same five ids in order, `PROFILE_SLOTS` from its local
  slots. A standard reset clears a slot; `theme` resets to `amber` and `title` to
  `rookie`. All Gun Game weapons keep their handling, damage and hitboxes.
- Rewards pay XP only. Human kills feed `mastery[w].kills` and `pvpKills`;
  non-team bot and Bastion NPC kills feed `mastery[w].botKills` (counted 1/4
  toward mastery score, at most 40 per weapon per match per profile, kept across
  reconnects, reset when the post phase ends or every 10 minutes in Fun/FFA and
  Chaos). Training, self, teammate, TTT same-side and Titanfall NPC kills pay
  nothing. Conquest teamplay (`CAREER_REWARDS.conquestObjective`) pays 15 XP per
  major award, now including `vehicle_destroyed` and `vehicle_disabled`, and 3 XP
  per minor award, now including `vehicle_damage` (minor capped at 30 XP per
  minute); ribbons 20, medals 50. `CAREER_REWARD_RULES` rows carry their `xp`.
  A legacy `credits` field is accepted on read and dropped; the PostgreSQL
  `credits` column is never read or written. Migrations are unchanged.
  In-match economies (S&D, TTT, Chaos, Bastion, `WEAPON_PRICES`) are untouched.
- Optics, grips and the StatTrak counter are tree nodes. Ownership stays out of
  `shared/weapon-attachments.js`; `assertUnlockedAttachments` gates the save path
  and `allowedWeaponLoadout` filters once at admission, feeding
  `welcome.weaponLoadout` and the server entity from one value. Stored selections
  are never rewritten on read, and `validateProfile` does not gate attachments.
- Player snapshots carry
  `cosmetics:{weaponSkins,characterSkin,signature,sound,reticle,nameplate}` with
  server-validated catalog IDs; kill events carry the killer's cosmetics.
  `:root[data-reticle]` follows `careerView.equipped` in the menu and the self
  snapshot row in a match; theme and callsign are local only. Local weapons,
  remote avatars and killcam snapshots use the same reversible skin modules.
- HTTP: one `CAREER_ROUTES` table for `GET /api/career`, `POST /api/career/equip`,
  `POST /api/career/attachments` and the compatibility alias
  `POST /api/career/purchase`; `equipOnly` is accepted and ignored,
  `X-VB-Career: 1`, 2,048-byte cap, `no-store`. `careerView` carries
  `unlockedParts` and `mastery[w].botKills`.
- UI: one ARMORY dialog, `dialog#career-shop`, owned by `ProgressionTree`
  (`public/js/ui/progression.js`, alias `ArmoryScreen`) with CAREER, LOADOUT, WEAPONS,
  UNLOCKS (id `progress`) and MASTERY tabs and one inspector (`#armory-inspector`,
  `#armory-action`, `#armory-status`) holding a single lazy `ModelViewer`
  disposed on close. `#career-open` (label ARMORY) and `#career-menu-preview` open
  CAREER. A local target, then unreviewed grants, then upcoming goals determine
  the initial selection. The stage and toolbar move back into the inspector on
  secondary tabs. Tracking a reward never writes a grant. Escape
  goes through the dialog's `cancel` event and `close()`, and the close handler
  is idempotent, so teardown never waits for a native `close` event. Focus is kept
  across rebuilds and a filtered UNLOCKS jump clears the filter first. UNLOCKS
  lists the Conquest classes as display-only level rewards (`KITS`,
  `kitUnlockLevel`). The WEAPONS tab body is the lazy `WeaponBench`, saving
  attachments on select (250 ms debounce, latest wins, rollback on rejection).
  Network calls live in `public/js/ui/career-store.js` (through `careerFetch`,
  friendly messages on transport errors); NEW flags are per viewer in
  localStorage (`vb-armory-seen:v1:<user|guest>`), seeded on first run with the
  owned legacy ids except the six lowered-gate rewards (overdrive, high noon,
  foundry, revenant, ashforged, runebound pickaxes) the old gates had not yet
  granted, so those read NEW. The same key holds the optional tracked id.
  Opening the page, refreshing, hovering or focusing does not acknowledge NEW.
  Deliberate review keeps the item in the session queue so focus stays stable.
  The idle poll (15 s) never re-renders the closed
  dialog. `[data-cosmetic]` exists only inside `#progression-tree`, one per
  level-track node. Store words (credit, buy, purchase, price, shop) never appear
  inside `#career-shop`.
- Cosmetic kill, death and victory audio has separate saved volume controls,
  bounded cue lengths and no delayed replay after a loading miss. The match
  winner's kit supplies victory music; team wins use the highest-kill human
  winner, with player ID breaking ties. Late death feedback preserves it.
- `npm run career:test` covers tree invariants and gate rules, legacy gates and
  no re-lock (`career-gates-test`), career authority and the bot mastery cap,
  persistence, UI state (`career-armory-ui-test`), the ARMORY model, DOM contract
  and previews (`armory-model-test`, `armory-career-test`, `armory-dom-contract-test`,
  `armory-preview-test`), material isolation, audio lifecycle and shipped asset
  provenance. `node tools/cosmetics-career-test.mjs --postgres` checks
  migration/restart in isolated PostgreSQL. Browser checks (muted CDP):
  `armory:browser`, `career:browser`, `models:browser`. See
  `docs/progression.md` for the full node table.

## Run and contract harnesses
- `npm start` runs `node server/index.js` on `PORT` or `8070`.
- `npm run smoke` runs `tools/smoke.mjs` for the base gameplay protocol.
- `npm run lobby` runs `tools/lobby-smoke.mjs` for room and lobby behavior.
- `npm run medkit:test` covers timed healing, interruption, inventory, input/wire prediction and first-person hands.
- `npm run teams:test` covers host-only assignments, readiness, spawns, bomb ownership, bot balance and WebSocket launch.
- `npm run modes:lobby` runs `tools/mode-lobby-smoke.mjs` for selected
  mode/map lobby, wire, isolation, and lifecycle behavior.
- `npm run modes:bots` runs `tools/bot-mode-smoke.mjs` for deterministic bot
  behavior in Fun, TDM, S&D, and Gun Game.
- `npm run powerups:test` checks armor across damage paths, pickup authority,
  spawn scheduling, map placement, room/mode boundaries and snapshot lifecycle.
  `npm run powerups:browser` checks pickup rendering and the live client HUD.
- Standard `npm test` runs refactor regression checks, weapon/projectile
  contracts, atlas/client contracts, gameplay smoke, lobby smoke, mode-lobby
  smoke, and bot-mode smoke. `npm run refactor:test` checks frozen hitbox
  contacts, terrain destruction equivalence, live simulation contexts,
  effect upload budgets and resource disposal.
- `npm run browser:smoke` drives the connected touch-mode menu → Quick Play →
  live match, validates joystick/look/fire pointer lifecycles, then completes
  the pause/resume → quit flow in Chromium. `BROWSER_SMOKE_WIDTH`,
  `BROWSER_SMOKE_HEIGHT`, and `BROWSER_SMOKE_SCREENSHOT` opt into mobile visual
  capture. `npm run maps:capture`,
  `npm run weapons:capture`, and
  `npm run avatars:capture` produce deterministic Chromium review matrices;
  `npm run audio:audit` inventories and analyzes every bundled OGG;
  `npm run audio:mix` renders the production sample + synth + echo + limiter
  fire graph for every weapon in Chromium; and
  `npm run container:smoke` validates HTTP plus WebSocket behavior against
  `BASE_URL` or localhost.
- `npm run static:test` checks static delivery (gzip/brotli bodies, the Docker
  build's prepared Brotli copies, weak ETag revalidation with `no-cache`,
  immutable vendor bundles, traversal guard), that
  the generated `modulepreload` block in `public/index.html` is current
  (`npm run preload:build` regenerates it after adding or removing a module),
  the startup screen's weighted stage progress and the fluid surface shader
  (`public/js/engine/fluid-material.js`: water and lava buckets in the chunk
  mesher, one shared clock ticked from `WorldView.update`, disposal through the
  chunk store). `npm run boot:profile`
  opens the game in headless Chromium and reports the cold and warm boot:
  request count, bytes on the wire and the stage timings behind `window.__vbBoot`.
- Push/pull-request CI runs only `npm test`. Scheduled/manual extended QA runs
  audio, visual captures, and the built-container smoke separately so the fast
  contract gate does not accumulate browser/container test bloat.

## Protocol (WebSocket; JSON text except the map)
### Client → server
The first non-binary frame is exactly one admission shape:
- `{t:'join',name:string,bots?:number}` selects quick play. It joins the first
  live shared Fun room with capacity or creates one. `bots` defaults to zero and
  applies only to a newly created quick room. Fresh quick rooms rotate between
  `foundry`, `depot`, `solstice`, and `caldera`.
- `{t:'create',name:string,bots:number,gameMode?:'fun'|'tdm'|'snd'|'gungame'|'training',
  map?:'foundry'|'depot'|'citadel'|'solstice'|'caldera'|'nuketown'|'dust2'|'killhouse'|'bikini_bottom'}` creates a public waiting lobby.
  Omitted values default to `fun` and the first compatible map. An explicitly
  incompatible mode/map pair is malformed.
- `{t:'join',name:string,lobby:string}` joins a public waiting or live lobby and
  inherits its authoritative mode and map.

`bots` is an integer from `0` through `7`. Admission frames reject extra keys.
Names are sanitized to at most 16 characters after admission validation.

After admission:
- `{t:'team',id,team:'alpha'|'bravo'}` is accepted only from the current host
  in a waiting TDM or S&D lobby, for an existing human member. It updates the
  policy and entity team, chooses a team spawn and resets human readiness.
  S&D reassigns the bomb to an eligible attacker. Map changes and TDM/S&D
  switches preserve human teams. Bots balance at launch. Live changes and
  non-host requests (including self changes) are rejected.
- `{t:'configure',gameMode,map,bots}` changes a waiting room for its host only.
  Compatible mode/map and integer bots `0..7` are required. Changes reset all
  human readiness; training uses zero combat bots.
- `{t:'ready',value:boolean}` sets this human's readiness while a public room is
  waiting.
- `{t:'start'}` starts only for the current host, while waiting, after every
  human member (including the host) is ready.
- `{t:'input',seq:number,keys:{f:boolean,b:boolean,l:boolean,r:boolean,
  jump:boolean,sprint:boolean,crouch:boolean,prone:boolean,leanL:boolean,
  leanR:boolean,interact:boolean},yaw:number,
  pitch:number,weapon:number,wantFire:boolean,wantAds:boolean,reload:boolean,
  viewAge:number,throwGrenade?:boolean,grenadeCharge?:number,grenadeType?:number,
  grenadeCook?:number,grenadeHandling?:boolean,switchTo?:number}`
  routes only to this member's live room. A grenade throw is release-edge
  triggered after holding `G`; authority clamps `grenadeCharge` to `0–1`, maps
  it to the shared throw-speed/lift profile, clamps `grenadeType` into
  `GRENADE_TYPE_IDS` (`0` frag, `1` limpet, `2` pulse, `3` molotov), clamps `grenadeCook`
  (held milliseconds, timed fuses only) to the type's fuse, and consumes one
  grenade of that type for the current life only when the mode permits firing.
  A `grenadeCook` at or beyond the frag fuse detonates the grenade in the hand.
  `grenadeHandling` suppresses weapon fire, ADS, switching and new reloads
  while the hands prepare or throw an item. It cancels capacitor charging
  without firing; authority retains this interruption across coalesced inputs.
  `wantFire` held on a `charge`-mode weapon (VOLTLANCE) charges the
  capacitor and the shot leaves on release or when the hold reaches `holdMaxMs`.
  `viewAge` is the client's current presentation buffer plus measured RTT and
  is clamped by authority to `25–450 ms` before hit rewind. An optional `ack`
  is the number of ticks this page has read on the socket.
- `{t:'net',diff?:true,hz?:60|30|20,ack?:count}` tells the server how this client
  takes its snapshots: as diffs to the tick before (`d:1`, rebuilt by
  `applyTickDiff` in `shared/networking.js`), at a lower rate, and how many it has
  read. A client that never sends it gets every tick in full.
  Weapon slots clamp to `0–9`; keyboard digits are `1–9` with `0` for the
  tenth slot.
- `{t:'ping',nonce:safe-integer,diagnostics?:true}` receives `{t:'pong',nonce,link?}`
  from the same socket so the client can measure application-level round-trip
  time. `link` is the server's last WebSocket ping in ms, which the browser answers
  without waiting for the page. An opted-in reply also carries `diagnostics` with server RTT freshness,
  tick/process timing and queued bytes; ordinary replies omit this telemetry.
- `{t:'buy',weapon:'rifle'|'smg'|'shotgun'|'sniper'|'lmg'|'revolver'|'longarc'|'rocket'|'lance'|'knife'|'minigun'|'flamethrower'|'glaive'|'bubble'}` requests
  an S&D prep-phase purchase.
- `{t:'chat',text:string}` broadcasts at most 120 trimmed characters only to
  this member's room, with control/zero-width characters stripped. Each member
  may burst 3 lines, then 1 line/s; excess lines are dropped silently.
- Titanfall (`docs/titanfall.md` §3.6-3.7): admission frames may carry
  `titanfall:<contract version>`; a socket without a current version cannot
  enter or configure a titanfall room. `{t:'titanfall',<one key>}` with exactly
  one of `loadout:packed int`, `call:[x,y,z]|1`, `ability:'def'|'tac'|'ord'|
  'core'|'smoke'|'dash'|'melee'|'mode'`, `eject:1`, `tac:1` or
  `rodeo:'mount'|'rip'|'insert'|'dismount'` routes to the member's room
  (per-type gaps 250/500/250/100 ms; `loadout` is also accepted before the match).
  In titanfall only, `input` additionally accepts `jumpSeq` (uint8) and
  `titanHold` (6 bits); other modes ignore both.
Client binary frames are ignored. Sockets must admit within 10 seconds, may
send at most 180 messages/s, and may send at most 64 KiB per frame.

### Server → client
- Every successful admission sends
  `{t:'welcome',id,mapBytes,tickRate,spawn:{x,y,z},
  lobby:{code,role:'host'|'member'},phase:'waiting'|'live',gameMode,map}`
  immediately followed by exactly one binary frame of `mapBytes` bytes. The
  binary frame is the admitted room's current mutable map. `welcome.lobby.role`
  is admission-time information; later `lobbyState.host`, `gameMode`, and `map`
  are authoritative.
- A waiting-room mode/map change sends each member a `lobbyConfig` frame with
  the same fields as `welcome`, followed by the new binary map and `lobbyState`.
  The client replaces its pending gameplay spawn/map without replacing its socket.
- Room members receive full replacements
  `{t:'lobbyState',code,host,phase:'waiting'|'live',bots,gameMode,map,
  members:[{id,name,ready,bot,ping,team}]}` after create/join, readiness changes, start,
  leave, settings changes, and host migration. Bot rows appear only after the room is live.
  `team` is `alpha`, `bravo` or null. Only the current host sees team controls.
- At 60 Hz a live room sends
  `{t:'tick',now,match,players:[...],blocks:[{i,v}],powerups:[...],events:[...]}`.
  `powerups` is a full replacement array of active
  `{id,type:'armor'|'health'|'ammo',x,y,z,expiresAt}` rows. Coordinates use the
  floor's standing height; expiry uses the server clock. Late joiners receive
  the current pickups with their first tick.
  `match` has exactly
  `{mode,map,phase,phaseEndsAt,scores,winner,round,roundWinner,attackers,
  defenders,bomb}`. Team scores are `{alpha,bravo}` or `null`; S&D `bomb` is
  `{state,carrier,site,x,y,z,explodeAt}` and is `null` in other modes.
  Fun uses `live`; TDM and Gun Game use `live|'post'`; S&D uses
  `prep|'live'|'post'`. Gun Game's winner is a player id. Bomb state is
  `'carried'|'dropped'|'planted'|'defused'|'exploded'`.
- Each player row has exactly
  `{id,name,x,y,z,yaw,pitch,hp,armor,burning,panic,pain,exhaustion,
  breathReserve,breathExhausted,breathReleasedFor,spawnProtected,weapon,
  score,kills,deaths,ping,impulse,state,respawnAt,firing,ads,crouch,grounded,
  vaulting,proneT,leanT,moveSpeed,mag,reserve,reloading,reloadAck,reloadState,
  team,credits,owned,bomb,interaction,grenades,charge,minigun}`.
  On the socket only the recipient's own row carries the owner-only fields
  `medkit,reserve,reloadAck,reloadState,credits,grenades,impulse,teleport,
  concussedMs,exhaustion,breathReserve,breathExhausted,breathReleasedFor`
  (`OWNER_ONLY_FIELDS` in `server/protocol/snapshot.js`); every other row
  omits them, which keeps a 24-32 player tick inside the 32 KiB
  permessage-deflate window. The own row is byte-identical to the full row.
  `team` is `'alpha'|'bravo'|null`; `owned` is an array of weapon ids;
  `grenades` is the remaining per-type count array in `GRENADE_TYPE_IDS` order;
  `charge` is the normalized `0–1` capacitor charge of a held `charge`-mode
  weapon (`0` otherwise);
  `interaction` is `{kind:'plant'|'defuse',site,progress}` or `null`; `bomb`
  marks the carrier. `state` is `'alive'|'dead'`; `respawnAt` is the finite
  authoritative server deadline for an automatic respawn and otherwise
  `null`. `reserve` is a count of full spare magazines, not loose bullets.
  Panic, pain, and exhaustion are authoritative normalized values. Pain and
  panic meters are optional display settings. Breath reserve is normalized,
  exhaustion is boolean, and breath release age is clamped to 0–1 seconds;
  these fields reconcile the local finite steady-action budget.
- `armor` is 0 through 100 and absorbs incoming combat damage before HP,
  including fire and blasts. Death and respawn reset it. Successful collection
  emits `{t:'ev',kind:'powerup',id,pickupId,type,amount}` in `tick.events`;
  `id` is the collector and `amount` is the actual gained armor, HP, or spare
  magazine count. There is no client pickup command.
- Gameplay and mode events live in `tick.events`; they are not separate
  top-level deliveries. Combat events remain:
  - `{t:'ev',kind:'shoot',id,o:[x,y,z],d:[x,y,z],w,spread:[x,y,z],charge?}`
    (`charge` only on `charge`-mode weapons)
  - `{t:'ev',kind:'hit',attacker,victim,dmg,hs,vx,vy,vz,w?,mk?,q?}` (`w` on
    glaive and pickaxe hits; pickaxe hits add `mk` and `q`)
  - `{t:'ev',kind:'kill',killer,victim,w,hs}`
  - `{t:'ev',kind:'block',x,y,z,v:0,from}`; the same mutation appears in
    `tick.blocks` at `i=(y*SZ+z)*SX+x`
  - `{t:'ev',kind:'projectileLaunch',id,pid,type,o:[x,y,z],v:[x,y,z],fuse}`,
    with bolts additionally carrying `bn` (reflections left: 1 at a tap, 3 at a
    full charge), `{t:'ev',kind:'projectileStick',id,pid,x,y,z,fuse}` (terrain
    only: sent solely when a Chaos 2 SUDSBLASTER bubble clings to a wall or
    ceiling; there is no `to`/carrier field and `fuse` restarts the pop timer),
    and `{t:'ev',kind:'projectileExplode',id,pid,type,x,y,z,radius}` where `type`
    is `'frag'|'limpet'|'pulse'|'rocket'|'bolt'`; a `'bolt'` explosion is the
    harmless fizzle (radius 0.5, no blast, no knockback)
  - `{t:'die',kind:'die',id}` and
    `{t:'respawn',kind:'respawn',id,x,y,z}`
- Mode events use `{t:'ev',kind,at,...fields}`. Their kinds and supplemental
  fields are: `team_assigned`/`team_removed` (`id,team`), `team_score`
  (`team,score`), `phase` (`mode,phase,endsAt,round?`), `match_start`
  (`mode,scores`), `match_end` (`mode,winner,scores`), `round_start`
  (`round,attackers,defenders`), `round_end` (`round,winner,reason,scores`),
  `halftime` (`attackers,defenders`), `credits`
  (`id,amount,credits,reason`), `purchase` (`id,weapon,price,credits`),
  `bomb_assigned` (`id,round`), `bomb_drop` (`id,reason,x,y,z`),
  `bomb_pickup` (`id`), `bomb_plant` (`id,site,x,y,z,explodeAt`),
  `bomb_defuse` (`id,site`), `bomb_explode` (`site,x,y,z`),
  `interaction_start`/`interaction_cancel` (`id,action,site`), and the TTT
  `trap` (`id,name,effect,by:'traitor',x,y,z,button:[x,y,z]`) where `id` is
  the trap id, `x,y,z` the effect origin and `button` the standing point in
  front of the pressed plate; a `trap` event never carries a player id.
- Each retained client snapshot and all nested rows, match data, blocks, and
  events are immutable copies. A 32-entry newest-last ring retains tick events
  long enough for interpolation; the client drains each visible event exactly
  once in arrival order and keeps the most recently drained batch in
  `latestEvents`.
- The scene of the match (`shared/match-scene.js`): in TDM, Gun Game, S&D and
  Conquest a match with a moment worth showing carries `match.scene:{from,until}`
  (server clock) while its result is up, and every member is sent one
  `{t:'scene',v:1,...}` clip about a second after the end, never earlier
  (at most 150 KB; `server/sim/match-scene.js` writes it,
  `public/js/player/match-scene.js` reads it). Clients hold the result back
  until they have seen or skipped it; votes and countdown do not wait.
- Titanfall rooms (`docs/titanfall.md` §3.1-3.5) add, only in that mode: a
  player-row `tf` 8-tuple `[mv,titanId|0,loadout,flags,meter100,rodeoVehicleId|0,
  grapple|0,titanKills]` (`PLAYER_KEYS` stay exact), `match.titanfall`
  `{v,endsAt,scoreLimit,sc,bat,bay}` (at most 400 B), and titan vehicle rows
  with `tw` (6), `own` and `ab` (4). After each tick every member is also sent its
  own self-only `{t:'tfs',s:<tick now>,d:[12 numbers]}` frame; the tick itself
  is still serialized once for all members. Titan events (`titanfall_drop`,
  `titanfall_refused`, `titan_embark`, `titan_disembark`, `titan_doomed`,
  `titan_eject`, `rodeo_*`, `battery_*`, `core_*`, `oob_warning`) ride in
  `tick.events`; a destroyed titan reuses `vehicle_destroyed`.
- Recoverable command failures send `{t:'error',msg}`. Malformed first frames
  send the error then close `4002`; unknown public lobbies close `4004`; full
  rooms or room-capacity exhaustion close `4005`. Global capacity is 32
  sockets, with 16 active rooms and eight humans per room.

Validation rule: the server recomputes shot direction from stored yaw/pitch and
the shared `computeSpreadConeDeg()` result, including authoritative
panic/pain/exhaustion and stance, with only the documented aim tolerance. It
never accepts client damage claims.

## Module APIs (exact)
### shared/networking.js
Exports the frozen `NETWORK_PRESENTATION` bounds used by both client smoothing
and server rewind: buffer `30–180 ms` (default `40`), extrapolation at most
`75 ms`, and reported view age `25–450 ms` (legacy default `60`).

### shared/worlddata.js
Exports block ids `AIR` through `PALE`, `BLOCK_HP`, `GRENADE_RESISTANCE`, `SX`,
`SZ`, `SY`, `GROUND`,
`SEED`, the default-Foundry functions `getBlock`, `setBlock`, `heightAt`,
`findSpawns(n)`, `serializeWorld()`, `deserializeWorld(buf)`,
`rebuildHeightMap()`, `generateWorld()`, and
`createWorldState(serializedBytes?)`. It also exports `getMapMeta(id)` and
`createMapState(id,serializedBytes?)`.

Killhouse has a covered gallery and skylit course. Its spawn pools, target posts,
and landmarks use the ground floor at `GROUND + 1.02`, independently of the highest
roof voxel recorded by `heightAt`. Spawn and target validation checks the actual
feet cell and headroom. The four-stage gate metadata remains authoritative.

`createMapState` accepts `foundry`, `depot`, `citadel`, `solstice`, `caldera`, `nuketown`, `dust2`, `killhouse`, or `bikini_bottom` and returns an
independent `{mapId,meta,getBlock,setBlock,heightAt,findSpawns,serializeWorld,
rebuildHeightMap}`. Templates are generated and cached once, then cloned for
each room. `meta` is deeply frozen and has
`{id,name,modes,spawns:{fun,tdm:{alpha,bravo},snd:{attackers,defenders}},
sites,landmarks}`. Serialized map dimensions/header remain common across maps;
the map id travels in JSON. `createWorldState` remains the default Foundry API.

### shared/modes.js
Exports immutable `MODE_IDS=['fun','tdm','snd','gungame','training']`,
`TEAM_IDS=['alpha','bravo']`, `MAP_IDS=['foundry','depot','citadel','solstice','caldera','nuketown','dust2','killhouse','bikini_bottom']`,
`MODE_RULES`, `MAP_MODE_COMPATIBILITY`, S&D credit constants,
`WEAPON_PRICES`, defaults, validators/normalizers for mode/team/map/weapon ids,
`isTeamMode(modeId)`, `isModeMapCompatible(modeId,mapId)`,
`mapForMode(modeId,preferredMap)`, and `isTrainingDummyId(id)`. This is the browser/server source of
truth for mode ids, map compatibility, timings, and economy. `MAP_MODE_COMPATIBILITY.caldera`
covers the four combat modes.
`MAP_MODE_COMPATIBILITY.killhouse` covers only training.
`MAP_MODE_COMPATIBILITY.bikini_bottom` is `COMBAT_MODE_IDS` (Fun, TTT, 1v1, Chaos Lab, TDM, S&D, Gun Game).
Titanfall (Attrition, `docs/titanfall.md` §2.1) is appended last to `MODE_IDS`
(append-only) with `MODE_RULES.titanfall` `{label:'TITANFALL',title:'ATTRITION',
teams:true,friendlyFire:false,respawnMs:4000,scoreLimit:300,timeLimitMs:720000,
allowDraw:true,vehicles:'titans',points:{pilot:5,titan:10,grunt:1,spectre:2}}`.
It plays only on `frontier`, `harbor` and `canyon` (`COMBAT_MODE_IDS` is unchanged),
is an owned-loadout mode, and `isTitanfall(mode)`, `modeHasVehicles(mode)`
(conquest or titanfall) and `isCombinedArms` gate every titanfall branch.
`shared/lobby-limits.js` caps titanfall at `min(map limit, 16)` and lists it in
`hasLobbyTeams`.

### shared/titan-contract.js
Dependency-free, deeply frozen titan contract (`docs/titanfall.md` §2.2):
`TITANFALL_CONTRACT_VERSION=1`, `TITAN_TYPE_IDS` (`titan_ion`, `titan_scorch`,
`titan_northstar`, `titan_ronin`, `titan_legion`), `TITAN_TOPOLOGY` in the
`VEHICLE_TOPOLOGY` row shape, `TITAN_WEAPON_META`, `TITAN_ABILITIES`,
`TITAN_KILL_KEYS`, the pilot kit lists, the loadout pack
(`primary|at<<4|tactical<<8|titan<<12`) and the `tf`/`tfs`/`tw`/`ab` encoders.
`VEHICLE_TYPE_IDS` and `VEHICLE_WEAPON_META` stay conquest-only;
`shared/vehicle-defs.js` builds `VEHICLE_DEFS`, `VEHICLE_RULES`,
`VEHICLE_HANDLING`, `VEHICLE_WEAPONS` and `VEHICLE_MASS` over the conquest types
first, then the titans (handling `walker`, armour `titan`), and
`conquest-contract.js` resolves titan types through `vehicleMountOrder`,
`seatWeaponList` and `vehicleWeaponMeta`. Titan armour is the separate
`TITAN_ARMOR`/`TITAN_ZONES` table in `shared/vehicle-armor.js`; `ARMOR_MATRIX`
is unchanged.

### shared/player-hitboxes.js
`playerHitboxes(player)` defines oriented head, torso, hip, arm and leg volumes
using world position, yaw, pitch, crouch, weapon, ADS, reload and movement speed.
`rayPlayerHitboxes` and `pointPlayerDistance` drive hitscan, projectile sweeps and
sphere contacts. Headshot damage comes from the first body zone struck, with
rail corona grazes excluded. Movement retains its independent `PLAYER_HALF` collider.
The debug overlay consumes these same volumes. Arms follow settled weapon poses;
small margins and speed-dependent leg envelopes cover cosmetic animation.
Rewind samples retain pose fields alongside position. Player snapshots publish
`moveSpeed` so the debug overlay can reproduce the running-leg envelope.
A signed `leanT` (`-1` left … `1` right, `shared/player-lean.js`) rolls the
head, neck, torso and arm zones about the hip pivot; hips and legs stay put.

### shared/player-lean.js
Peek lean: holding `Q`/`E` (`keys.leanL`/`leanR`) steps `leanT` toward ±1 over
`LEAN.inS` (0.22 s) on the authority and in prediction with identical code
(`stepBodyLean`). The upper body rolls `LEAN.roll` (0.44 rad) about the hips,
carrying the eye about 0.30 m sideways standing (0.24 m crouched); the camera
cants only `LEAN.viewRoll`. A voxel ray from the upright eye clamps the lean so
the eye keeps `LEAN.headClear` (0.16 m) from walls. A forward sprint, prone,
swimming, vaulting, ladders and slide rides hold the body square. The server
player's `eyeX`/`eyeY`/`eyeZ` include the lean, so hitscan, melee, rockets,
bolts, discs and throwables leave from the leaned eye; snapshots publish
`leanT` for avatars, killcam replay and rewind.

### shared/combatmath.js
Exports `WEAPONS`, `WEAPON_IDS`, `CONDITION_RULES`, `GRAVITY`, `PLAYER_HALF`,
`EYE_HEIGHT`, `damageAtDistance(def,dist)`,
`chargeProfile(def)`, `chargeFromHold(def,heldMs)`, `chargeDamageMult(def,charge01)`,
`sampleSpreadDir(fwd,rng,halfAngleDeg)`,
`samplePelletDirection(def,fwd,rng,halfAngleDeg,pelletIndex)`, and
`computeSpreadConeDeg(def,bloomDeg,speedXZ,adsT,panic=0,exhaustion=0,
crouching=false,pain=0)`.
`CONDITION_RULES` is the single source for panic/pain/exhaustion gain, decay, and
recovery. The condition penalty is exactly
`(panic*0.10 + exhaustion*0.35 + pain*0.12) * (1 - adsT*0.45)` degrees;
crouching also applies each weapon's `crouchSpreadMult` to base spread/bloom.

The slot roster is exactly
`['rifle','smg','shotgun','sniper','lmg','revolver','longarc','rocket','lance','knife','minigun','flamethrower','glaive','bubble']`:

| slot/key | display name | mode | rpm | mag/spare mags | close→far damage @ end | head | pellets | hip/ADS cone | mass |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| 0 `rifle` | VK-77 RAPTOR | auto | 660 | 30/6 | 25→15 @ 65 | 1.85× | 1 | 1.35°/0.28° | 3.4 kg |
| 1 `smg` | HORNET SMG | auto | 900 | 36/6 | 19→10 @ 42 | 1.70× | 1 | 1.90°/0.75° | 2.3 kg |
| 2 `shotgun` | M-DOCK 12 | pump | 90 | 7/6 | 14.5→5 @ 50 | 1.35× | 9 | 3.60°/1.45° | 3.6 kg |
| 3 `sniper` | LONGSHOT MK-II | bolt | 42 | 5/6 | 95→68 @ 120 | 2.10× | 1 | 5.50°/0.02° | 5.2 kg |
| 4 `lmg` | BASTION LMG | auto | 720 | 60/4 | 22→14 @ 75 | 1.70× | 1 | 1.65°/0.48° | 8.4 kg |
| 5 `revolver` | IRONCLAD .44 | semi | 300 | 6/8 | 54→35 @ 80 | 1.90× | 1 | 1.15°/0.12° | 1.4 kg |
| 6 `longarc` | LN-03 LONGARC | auto | 300 | 8/6 | 88→62 @ 95 | 2.00× | 1 | 1.60°/0.08° | 4.1 kg |
| 7 `rocket` | RX-8 HAVOC | semi | 45 | 1/5 | projectile | 1.00× | 1 | 1.10°/0.25° | 9.6 kg |
| 8 `lance` | CL-9 VOLTLANCE | charge | 100 | 4/5 | 130→95 @ 95 | 2.00× | 1 | 1.20°/0.05° | 3.8 kg |
| 9 `knife` | IRON PICK | melee | 120 | 0/0 | 58→58 (flat) | 1.00× | 1 | 0°/0° | 0.9 kg |
| 10 `minigun` | M-6 FURNACE | auto | 1200 | 300/4 | 12→8 @ 70 | 1.70× | 1 | 1.35°/0.36° | 11.8 kg |
| 11 `flamethrower` | F-4 FIRESTORM | auto | 1200 | 160/5 | 6→2 @ 28 | 1.00× | 1 | 0°/0° | 5.8 kg |
| 12 `glaive` | GV-4 RIPTIDE | semi | 150 | 2 discs/0 | disc: out 54, back 72 | 1.50× | 1 | 1.20°/0.30° | 3.1 kg |
| 13 `bubble` | SB-1 SUDSBLASTER | charge | 300 | 12/4 | bubble: tap 16+28, Big 35+50 | 1.00× | 1 | 1.40°/0.50° | 2.6 kg |

Damage is flat to 20 world units by default; the shotgun starts falloff at 12
and the lance at 45. It then falls linearly to the table's far value at the
listed end.

`WEAPON_IDS` continues past the table: 14 `quarry` (QV-6 QUARRY), 15 `stinger` (AX-9 STINGER, Conquest Engineer kit only), then the four
Titanfall anti-titan pilot weapons (`docs/titanfall.md` §6): 16 `chargerifle`
(CR-6 LONGBOW, `charge`, fires only at full charge — `chargeReleaseFires(def,
charge01)` — 50 to a pilot, `hullDamage` 300 to a titan), 17 `archer` (AT-12
ARCHER, guided missile, `projectile:'archer'`), 18 `thunderbolt` (TB-4
THUNDERBOLT, arc orb, `projectile:'thunderbolt'`) and 19 `kraber` (KR-50
KRABER, scoped bolt rifle, `damageClass:'hmg'`). Those five kit ids carry
`gadgetOnly` and are listed in `GADGET_ONLY_WEAPON_IDS`; `FREE_WEAPON_IDS` is
every other id, including SP-2 DOPPLER at slot 20. Kit-only gadgets stay out of the free roster,
Bastion's armory or the default wheel. Appending ids grows every player row's
`mag`/`reserve` arrays (one entry per `WEAPON_IDS` slot) in every mode.

The [QV-6 QUARRY](docs/weapon-design/quarry.md) fires a pressure ring on tap.
After 400 ms the server can take a single eligible voxel in view and charge one
cell. The player row carries `quarryBlock` until release or cancellation.
The release uses the current aim. A held block never costs a second cell,
even on the last charge in a pack. Flight and impact use the launch event's
block id and Chaos tier, with profiles in `shared/quarry-rules.js`.

The LONGARC is `auto`: every bolt leaves at full power with no capacitor
charge. The LONGARC is `projectile:'bolt'`: its
shot event carries no hitscan; `shared/bolt-rules.js` owns the ricochet rules —
every bolt reflects off walls once (`BOLT_RULES.bounces`),
bolts never pierce a body or a wall, and the bolt fizzles (a small
`projectileExplode` pop with no blast) once the reflections run out or its
lifetime expires. The `rocket` is `projectile:'rocket'`:
its shot event carries no hitscan; `shared/rocket-rules.js` owns the launch
(speed 42, gravity 2.4, 4000 ms lifetime), the direct-hit bonus (100), the
splash (96 @ 4.8 radius, 0.55 self), knockback (11, 15.5 self), and the carve
(radius 3.1, power 145, 80 blocks). All remaining cadence, bloom, recoil, ADS,
reload, deploy, tracer, mass, and SFX fields are read from `WEAPONS`; do not
duplicate them.

The RIPTIDE (`glaive`) is `projectile:'glaive'`: `shared/glaive-rules.js` owns one
flight integrator for the server and client prediction. A disc leaves the eye at
34 m/s without gravity (hit radius 0.22), flies a straight out leg for 550 ms or
until its first wall contact (one reflection, 24 block damage), then steers home
to the owner's chest (`eyeY - 0.35`) at 30 m/s, turning at most 540°/s in a
level loop. Each leg cuts each body once, up to 3 bodies with ×0.85 per extra
body; base damage is out 54 and back 72 before `COMBAT_DAMAGE_SCALE`, head
×1.5 (zone from the disc centre line), and the same body cannot take its back cut
within 120 ms of its out cut. A disc within 1.4 m of its living owner is caught
into `mag[12]` (`projectileExplode` with `caught:true`), in any hand. R never
reloads: the identified reload request is acknowledged and `returnDiscs` turns
every out-leg disc home. A back-leg wall embeds the disc as an owner-only pickup
(1.3 m) that fabricates after 4000 ms (`glaiveStock` event); a 3.6 s lifetime
fizzle fabricates without a pickup; owner death or disconnect loses the disc.
`mag + inFlight + embedded + fab ≤ magSize` is enforced by one normaliser each
tick. Throwing needs a seated disc and fewer than `magSize` discs in the air.

The SUDSBLASTER (`bubble`) is `mode:'charge'` and `projectile:'bubble'`:
`shared/bubble-rules.js` owns one exact flight integrator for the server, the
client prediction, bots, the HUD rise ladder and the TTK simulation. A tap
(Soap Shot) leaves 0.55 m ahead of and 0.16 m below the eye at 32 m/s; holding
for `charge.ms` (600) blows a Big Bubble (13 m/s) that leaves on release or on
its own at `charge.holdMaxMs` (1500). Every profile field is lerped by
`charge01^2`. Drag bleeds speed toward a terminal rise (3.0 / 1.4 m/s), so
bubbles hook upward and nothing reaches past about 27 m. A pop deals
direct + splash before `COMBAT_DAMAGE_SCALE` (tap 16 + 28 @ 3.0 m with falloff
exponent 0.6, Big 35 + 50 @ 4.2 m), always shoves upward, soaks the victim
(`concussedUntil` and `soakedUntil`, ×0.6 move speed; the hit event carries
`soak` only when damage was dealt), and never damages terrain or its owner;
Gun Game keeps its player damage. A pop on a victim still soaked by an earlier
bubble deals ×1.25. A Big Bubble's film pops on any visible enemy body within
`proximity` (0.8 m at full charge) and that body takes the direct hit. An
owner's bubbles never pop each other; enemy hitscan pops a bubble without
stopping (a Big Bubble, `mix` ≥ 0.5, needs two enemy rays), teammates' bullets
pass through; walking into your own floating bubble after 220 ms bounces you
without damage. Each owner keeps at most 16 bubbles (a full room evicts that
owner's oldest) and a refused launch refunds the round. Chaos adds a twin
bubble (`twin:1`, never adopted as the local prediction), 5 s wall and ceiling
cling mines (8 per owner) and five mini bubbles per pop.

The VOLTLANCE (`lance`) charges over 2800 ms and taps for a damage multiplier
of 0.08. Charge increases damage, beam radius and penetration power. It can hit
six bodies with `playerFalloff` 0.9. Terrain uses the material energy rules below,
so wall count depends on hardness, remaining health, impact angle and charge.
`chargeProfile` exposes `ms`, `holdMaxMs`, `minDamageMult` and `damageExponent`.

The IRON PICK (`knife`) is the `melee` mode: `magSize` 0 and `spareMags` 0 mean a
swing consumes no ammunition and the reload path never engages (`reloadPlan`
seats 0 rounds). The swing arc (`melee.reach` 2.2, `melee.coneDeg` 110)
replaces ballistics — no tracer, flat 58 damage with no falloff, `headMult` 1.0
so there are no headshots. Swings aimed at terrain mine the contacted block
using its `MINING_HITS` count. When the strike lands from
behind the victim's facing (`dot(victimForward, swingDir)` above
`melee.backstabDot` 0.4) the damage multiplies by `melee.backstabMult` (2.5).
A swing by an airborne, falling attacker (not swimming, climbing, vaulting,
riding or prone) is a critical hit at `melee.critMult` 1.5; the multipliers never
stack. Every non-lethal hit shoves the victim along the swing yaw through the
impulse contract (`impulseSeq`): 4.5 m/s plus a 4.0 m/s hop, or 9.5 m/s plus
6.0 m/s when the attacker sprints, halving the victim's own horizontal speed;
large Bastion bodies resist by model scale and vehicles and objectives never
move (`shared/melee.js`). The hit event carries `w:'knife'`, `mk` (`backstab` >
`crit` > `knockback` > `strong`) and `q` (1 for the quick melee).

### shared/raycast.js
`raycastVoxels(solidAt,ox,oy,oz,dx,dy,dz,maxDist)` returns
`{x,y,z,nx,ny,nz,t}|null`, normalizes any finite nonzero direction, and
enforces `maxDist`.

## Lobby and room lifecycle
- Invite codes are five uppercase characters from
  `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, generated server-side, collision checked,
  and accepted case-insensitively. The share URL is exactly
  `${location.origin}${location.pathname}?lobby=${code}`. Invite admission is
  for public rooms; quick-room codes are not a public join surface.
- A room owns one fresh `createMapState(map)` result, one `GameEngine` with its
  sole `ModeController`, an optional `BotManager`, and transport callbacks
  scoped to its human members. The host can replace mode and map while waiting;
  they remain fixed after launch. Code, member ids and sockets survive configuration.
- Create and waiting-room join add the human to the paused engine and send
  welcome plus the room map immediately. Inputs are ignored until the room is
  live; a live late join is added to the already-running engine.
- Every human, including the host, must be ready. Bots do not count. A valid
  host start changes `waiting` to `live`, attaches configured bots, starts the
  engine, and broadcasts the replacement state.
- Direct quick-play clients share a live Fun room until it reaches eight
  humans. Quick play bypasses readiness, rotates Foundry/Depot/Solstice/Caldera for
  fresh rooms, and starts a new room immediately.
- Public live late joins are valid. They receive the current selected-map bytes
  without returning the room to waiting. An S&D live/post late join is assigned
  a balanced team and remains dead until the next round; a prep join may spawn
  and buy. An available bot is transferred only when the mode permits takeover.
  Combat bots are capped to the remaining slots in an eight-player roster.
- The first admitted human is host. If the host leaves, the earliest remaining
  human by admission order is promoted. When no humans remain, the engine is
  stopped, bots are disposed, member metadata is cleared, and the code is
  released. Abnormal disconnects (1006/1001) keep an otherwise empty room for
  30 seconds, cancellable by admission. Client recovery retries up to six times
  as a fresh admission; it does not reserve identity, score or host ownership.
  A failed admission rolls back engine, member, host, and metadata
  changes; an empty newly created room is destroyed.
- Chat, input, snapshots, block mutations, gameplay/mode events, lobby state,
  host changes, and map state never broadcast outside their owning room.

`LobbyManager` is constructed with
`{sendJson(meta,obj),sendFrame(meta,bytes),closeClient(meta,code,reason),tickMs}`
and exposes `quickPlay(meta,name,bots?)`,
`create(meta,name,bots,gameMode?,map?)`, `join(meta,name,code)`,
`ready(meta,value)`, `start(meta)`, `input(meta,msg)`, `buy(meta,weapon)`,
`chat(meta,text)`, `leave(meta)`, and `stop()`.

## Browser APIs (exact)
### NetClient
- Server clock mapping smooths ordinary jitter by at most 2 ms per tick. A
  startup backlog rebases excessive clock lead to at most the maximum
  presentation buffer (180 ms) ahead of receipt, keeping event delivery within
  snapshot retention while preserving monotonic timestamps.
`new NetClient()` is safe to construct/import without a browser WebSocket.

- `connect(url,name,{mode?:'quick'|'create'|'join',bots?:number,lobby?:string,
  gameMode?:string,map?:string})` sends the matching admission frame and
  resolves only after welcome/binary pairing. Assign
  `net.onMap = (bytes) => { ... }` to receive the map before resolution.
  Omitting `mode` means quick.
- State fields are `welcome`, `id`, `mapBytes`, `tickRate`, `spawn`,
  `latestSnapshots`, `latestEvents`, `latestLobbyState`, `latestMatch`, `ping`,
  `networkStats`, and `dirty`. Welcome, lobby, snapshots, rows, match data, and
  events are immutable copies. `latestLobbyState` is
  `{code,host,phase,bots,gameMode,map,members,selfId}`.
- `on(type,fn)` returns an unsubscribe function; `off(type,fn)` removes it.
  Observable types are `open`, `close`, `welcome`, `lobby`, `serverError`,
  `tick`, `chat`, and every combat/mode event `kind`.
- `isOpen()`, `sendInput(input)`, `setReady(boolean)`, `requestStart()`,
  `buyWeapon(id)`, and `close()` return or act on the current socket. Send
  methods return `true` only when handed to an open socket and a valid request.
- `interpolate(renderNowMs,delayMs?)` returns
  `{players:Map<id,row>,events,match}`. It excludes the local row, shortest-arc
  interpolates yaw, selects authoritative match state, and emits/drains each
  visible event once. `hit` events the local player dealt and `kill` events
  the local player scored are drained the frame their snapshot arrives, ahead
  of the presentation delay; every other event waits for it. With no override it uses the measured arrival jitter to
  adapt within a bounded 30–180 ms buffer and extrapolates at most 75 ms at a
  capped remote speed; state discontinuities snap to authority. Server tick
  time is mapped onto the local clock with bounded drift correction so packet
  bursts cannot compress authoritative movement into a speed spike.

### ConnectionDiagnostics
- Settings > Connection records one 60-second check, continuing after settings
  close. Stop or disconnect saves a partial report; copying is explicit.
- Browser echoes use raw RTT. Server RTT samples are separate and reject stale
  or repeated sequences. Missing measurements remain unavailable.
- Raw snapshots record client reception time, original server timestamp and
  consecutive gaps, capped at 2,400 rows with an omitted count. Foreground gap
  summaries exclude visibility transitions. Absolute client and server clocks
  are not subtracted to claim one-way latency.
- Findings flag a persistently near-maximum interpolation buffer, burst arrivals
  and server-clock steps above the advertised interval. They do not attribute
  those observations to a particular proxy or measure packet-loss percentages.

### HUD
- `buildMenu(onAction)` builds Quick Play/Create/Join and a Killhouse shortcut, and calls
  `onAction({mode:'quick'|'create'|'join',gameMode,map,name,bots,sensitivity,
  code})`. Create uses the selected compatible mode/map. Quick uses shared Fun
  admission with five takeover bots and automatic Foundry/Depot/Solstice/Caldera
  rotation; Join uses the code and inherits the room selection. Names trim to
  16 characters with `PLAYER` fallback; codes normalize to the invite alphabet
  and five characters. `?lobby=CODE` pre-fills and focuses Join.
  The Killhouse shortcut emits a normal create action for `training` / `killhouse`
  with zero combat bots and the current identity. Its preview uses the production
  firing-line capture; no synthetic telemetry or connection claim is displayed.
  `showJoinState(message,tone?)` reports menu admission state.
- `showLobby(state,{onReady,onStart,onLeave})`, `updateLobby(state)`,
  `hideLobby()`, and `showLobbyStatus(message,tone?)` own the waiting UI. It
  renders authoritative mode/map chips, code/link, and full roster; uses a real
  ready toggle with `aria-pressed`; shows Start only to the host; and disables
  Start until every human is ready. Copy uses
  `${location.origin}${location.pathname}?lobby=${code}` and reports success
  through the lobby's `aria-live` status. Leave returns to the main menu.
- `setupBuyMenu({onBuy,onClose})`,
  `setBuyMenuState({open,phase,credits,owned,chaosUpgrades})`,
  `toggleBuyMenu(force?)`, and `isBuyMenuOpen()` own the accessible S&D armory
  and Chaos Lab shop. S&D admits purchases during prep; Chaos admits them during
  live play. Both display authoritative prices, ownership/upgrades, and
  affordability. Closing or pausing preserves the current economy; session
  reset clears it. Closed shops retain incoming state and repaint when opened.
- Chaos Lab provides three cumulative upgrade tiers for every weapon and grenade.
  Minigun tiers add body piercing and periodic ricochet salvos; flamethrower tiers
  add travelling side jets, backdraft shockwaves and rockets. Extra jets reserve
  a fire-packet slot for the center stream and emit `shoot` events with
  `chaosFlame: true`; clients render them for local and remote shooters without
  replaying firing audio. `weaponImagePath()` supplies shared weapon artwork to
  the shop, wheel, HUD and kill feed; grenade shop artwork uses its own roster.
- `setupWeaponWheel({onPick,onCancel})`,
  `setWeaponWheelState({open,entries,x,y,step,highlight,setHighlight,
  pointerInteractive})`, `isWeaponWheelOpen()`, `requestWheelCancel()` (a
  guarded onCancel), and `weaponWheelHighlight()` own the
  radial weapon wheel. Entries are `{id,name,cls,icon,key,ammo,owned,current}`
  with a `slot` for the weapon’s wire index, `dry`/`empty` ammo flags, and either
  a kit `role` or a category `group`/`groupLabel`/`order`. The wheel's layout,
  selection, pointer capture and DOM rendering live in `public/js/ui/weapon-wheel/`.
  The session lists only
  weapons that can be drawn (the authoritative `owned` list in inventory modes,
  else the free roster) and does not open the wheel for an empty list.
  `wheelSegments(entries)` gives the ring one segment per entry, or, above
  `WHEEL_SEGMENT_LIMIT` (8) grouped entries, one per category with a tray for its
  other weapons. Highlight, `highlight` and `onPick` speak entry indices into the
  list last handed to the HUD; the session commits by that entry's id, so an
  inventory change under the open wheel never shifts a pick. A changed
  identity, seat or mode, lost capture, or an unreachable inventory item
  cancels the gesture. The active pointer owns the drag. Hover
  waits for release; a flick past `WHEEL_COMMIT_RADIUS` confirms only a
  one-weapon segment. `pointerInteractive` enables the touch pointer-capture path
  (release picks; on a category the first release opens its tray). Setup or the
  first entries update creates the wheel's DOM.
- `setMatchState(match,selfRow,players,serverNow)` renders mode/map, team scores,
  phase clock, S&D round/role/bomb state, interaction progress, credits, and the
  compact alive/dead player status strip from authoritative state. Team colors
  apply to HUD and scoreboard.
- `setupSettings({sensitivity,volume,fov,options?,device?,onChange,onResume})`,
  `setDeviceInfo({touch,pointerKind,trackpadDetected,padActive})`,
  `openSettings()`, `closeSettings()`, and getter `settingsOpen` own settings.
  Settings, buy, and lobby dialogs are mutually exclusive and suppress gameplay.
  `onChange` receives the full `{sensitivity,volume,fov}` object plus the device
  options `{adsMode,pointerMode,padSensitivity,aimAssist,touchSensitivity,
  touchSize,touchHand}`; device rows show by capability (pointer/ADS on
  desktop, layout rows on touch, pad sensitivity while a pad is active).
- `buildHUD()`, `menuDone()`, and `setState(state)` own the live HUD. State
  carries health, armor, weapon/ammunition, crosshair cone and beam radius, reload,
  compass yaw, ADS/scope zoom, breath, grenade selection/charge/cook, and weapon
  charge/heat/fuel values. Unchanged display values skip DOM writes; timed
  feedback continues until it finishes. `setScoreboard(boolean)`,
  `setScope(boolean)`, and `setTelemetry(frameDt,stats,atMs,frameStats?)` control the
  scoreboard, scope transition, and measured network/frame telemetry. Optional
  frame stats count rendered frames separately from browser callbacks and include
  the selected render cap and a qualified limit explanation. Display settings
  persist the cap as `vb-fps-mode` (native, 30, 60, 90, 120, 144, 165, 240, 360).
  Render caps leave input, prediction, and network processing on every callback.
- `killfeed(event)` resolves player names from the latest match roster.
  `hitmark(headshot|'body'|'head'|'kill'|'killHead')` keeps a visible kill mark
  from being downgraded by a trailing hit.
  `setPainImpulse(intensity01|{intensity,angleDeg})`, `clearDamage()`,
  `setDeathBrutality(value)`, `hideDeathNote()`, and
  `setDead(dead,killerName?,recap?)` own combat feedback and death presentation.
  `spawnDamage(amount,x,y,visible?,headshot?,stackKey?)` merges hits sharing a
  `stackKey` inside 420 ms into one growing damage number.
- `setupSpectator({onCycle})` and `setSpectatorState(state)` present the current
  target, respawn status, and target-cycle controls. `dispose()` releases all
  HUD-owned DOM, listeners, timers, and animation frames and is idempotent.

The game must not build, pointer-lock, or start live gameplay for a public room
until `lobbyState.phase === 'live'`. Quick play proceeds directly; a public
late join whose welcome/state is already live also proceeds directly.

### Input, rendering, effects, and viewmodel
- `WeaponWheelController` owns selection entries, ownership checks, and open,
  cancel, and confirm transitions. `Game` supplies its current live context;
  the controller talks only to Input, WeaponState, and the HUD facade. Touch
  look/combat cannot pass through the open overlay, and controller disconnects
  cancel holds without synthesizing throws, swaps, or crouch toggles.
- `new Input(canvas)` then `bind(onLockChange)`; poll `getKeys()` for movement
  plus held `interact`, read `yaw`/`pitch`, and drain fire, reload, weapon, and
  buy-menu edge consumers. `getGrenadeCharge(now?)` and `getGrenadeHoldMs(now?)`
  expose live HUD progress; `consumeGrenadeThrow()` returns the released
  `{charge,cookMs,type}` or `null`; `forceGrenadeRelease(now?)` lets the
  presentation release a fuse cooked to the end. `getGrenadeType()`
  and `cycleGrenadeType(dir)` own the selected throwable:
  `H` cycles it, and the wheel (or pad `Y`) cycles it while `G` is held instead
  of switching weapons. `Q`/`E` hold `leanLeft`/`leanRight`; `T` holds
  interact; `B` toggles the buy menu; `1–9`/`0`/wheel select weapons.
  The radial weapon wheel drains `takeWheelOpenRequest()` (a `K` press,
  where a centered tap closes without equipping; a middle-mouse press; pad `Y` held
  `PAD_WHEEL_HOLD_MS=260`; a quicker Y tap still swaps or cycles the
  throwable), `takeWheelRelease()` (the opening control released while open),
  `takeWheelCancelRequest()` (`Esc`, right mouse, or pad `B` while open),
  `takeWheelChanges(radius)` (relative mouse deltas, pointer positions, stick
  vectors, wheel scroll and d-pad steps in event order)
  and `takeWheelDirectSlot()` (`1`–`9` and `0` while open; `0–9` or `null`).
  `WheelGesture` stores movements before the first HUD frame and freezes them
  on release. The initiating control owns the gesture. A held trigger must be
  released before it can fire after closing. `wheelActive` also includes the
  pending interval, keeping mode-specific listeners out of the same gesture.
  `setWeaponWheelOpen(open)` reroutes devices while the wheel is up. Look
  deltas feed the wheel instead of the camera, fire/ADS/reload/grenade/zoom/
  buy/interact edges are suppressed, movement keys stay live,
  `wantFireHeld`/`wantAdsHeld` read false, and `clearTransient()` resets all
  wheel state; `isWeaponWheelOpen()` reports the seam state.
  `setGameplayEnabled(boolean)` gates input around lobby, settings, buy, death,
  and teardown.
- `TouchControls` owns coarse-pointer DOM and pointer lifecycles behind the
  `Input` seam. A coarse primary pointer or the `?touch=1` QA override enables it;
  devices without a pointer classification fall back to touch capability. It never
  requests pointer lock, fullscreen, or orientation locking. The floating stick,
  swipe-look, hold, and pulse callbacks feed canonical input state. The normal
  controls are fire, ADS, jump, contextual reload, weapon swap through the ammo
  panel, and pause. S&D retains contextual interact and buy controls. Crouch,
  grenades/type cycling, scope zoom, and weapon-wheel gestures have no mobile
  buttons. The aim surface only aims; it never fires on a tap. FIRE forwards drag
  deltas while held. ADS uses `resolveToggleRelease`: a tap under
  `TOUCH_TOGGLE_TAP_MS` latches, a long press holds. Pulse buttons activate once
  on pointer release; cancellation, capture loss, a second pointer, or hiding the
  button cannot activate them. A `wheelOpen` context collapses contextual buttons
  to the pause-only set. Disabling gameplay releases captured and latched controls.
  Size and hand options preserve separate touch targets of at least 44 CSS pixels.
- `new WorldView({getBlock}, mapMeta, {graphics, renderer})`; `graphics` is the
  tier profile from `engine/graphics-quality.js` (defaults to MEDIUM), `renderer`
  enables the one-off environment bake. `ready()` bakes the voxel light volume
  (`engine/voxel-light.js`) before meshing; call `await ready()` before rendering,
  `applyDeltas([{x,y,z,v}])`, `update(dt)`, `pickCameraRay(origin,dir,maxDist)`, and `dispose()`.
- `new CombatPostProcess(renderer,options)` owns the bounded scene render target
  and full-screen combat shader. Call `setSize(width,height,pixelRatio)`, then
  `render(scene,camera,{time,panic,pain,scopeActive})`; any shader failure must
  permanently fall back to a direct scene render. The scene always renders into
  the target (switching to the canvas would recompile every material), with
  `options.msaa`/`hdr`/`bloomLevels`/`fxaa`/`ssao` fixed per graphics tier at map
  load. Its target pixel ratio caps at the tier's render scale (`1.35` on HIGH,
  `1.0` on devices reporting at most 4 GB) and the canvas uses the same ratio.
  `?shader=off` is the deterministic manual fallback: grading, bloom and eye
  adaptation off, condition feedback and smoke still rendered. `npm run
  graphics:test` covers the tier rules and the pass structure; see
  `docs/graphics.md`.
- `new Effects(scene,camera,worldGetBlockFn,{onBounce?})` exposes
  `shoot(ev,{local?})` (a local rocket shot also spawns the predicted rocket),
  `impact(evHit)`, `explodeBlock(x,y,z,blockId)`, `spawnBrass(pos,velocity)`,
  `projectileLaunch(ev,{local?,fromSelf?})`, `projectilePreview(launch|null)`,
  `projectileExplode(ev)`, `update(dt)`,
  `shake(amount)`, getter `currentShakeXY`, and `dispose()`.
- `new ViewmodelRig(camera)` exposes `setWeapon(id)`, `fire()`, `ads(t01)`,
  `setCharge(t01)` (held capacitor charge: coil glow floor plus a rearward
  squeeze), `reload(dur,type)`, `pumpAnim()`, `boltAnim()`,
  `update(dt,{speed,grounded,verticalVelocity?,lateralSpeed?,forwardSpeed?,
  isSprinting?,crouch?,panic?,pain?,exhaustion?,aimSwayScale?})`, `bobAmt`,
  and `turnLag` (`{yaw,pitch,roll,x,y,speed,maxSpeed,...}`).
  It builds ten procedural models — one `build()` per weapon id from the
  `guns/models/*.js` registry wired in `guns/assemble.js`, adding
  `models/lance.js` (cell whine, violet lance glow) and `models/knife.js`
  (the IRON PICK: a 16x16 pixel sprite extruded 1 px thick, one merged mesh
  per palette role, built by `models/iron-pickaxe.js`; no reload or charge
  furniture). Its internal angular
  follower observes the
  completed camera orientation, caps weapon rotation speed and acceleration by
  `weightKg`, tightens toward the sight line with ADS, folds lag beyond its
  weight budget back into the pose (no hidden unwind), and affects only the
  rig—never camera or authority aim. `lateralSpeed`/`forwardSpeed` are body
  velocity in the camera frame and drive a mass-scaled lean/surge spring; the
  kick and body springs scale by `kickMassScale(weightKg)` from `guns/defs.js`.
- **Throwables and rockets:** `shared/grenade-rules.js` owns `GRENADE_TYPE_IDS`,
  `GRENADE_TYPES` (per-type fuse, cook/impact/wallMine flags, blast, knockback,
  concussion, carve, colour, and physics), `freshGrenadeLoadout()`,
  `clampGrenadeType`, `clampGrenadeCook`, `grenadeFuseAfterCook`, `grenadeThrowFuseMs`,
  `grenadeLaunch({x,y,z,eyeY,vx,vy,vz,dir,charge,type})`,
  `stepGrenade(g,dt,isSolid)`, and `predictGrenadePath(launch,isSolid,opts)`;
  `shared/rocket-rules.js` owns `ROCKET_RULES`, `rocketLaunch({x,y,z,dir})`, and
  `stepRocket(r,dt,raycast)`; `shared/bolt-rules.js` owns `BOLT_RULES` (speed
  52, gravity 3.0, radius 0.1, lifetimeMs 3000, bounces 1, blockDamage 18 per
  destructible wall contact, colour '#7dfcff'), `boltLaunch({x,y,z,dir})`, and
  `stepBolt(bolt,dt,raycast,{onTravel?,onBounce?})` — one swept reflection walk so prediction,
  presentation, and authority ricochet identically. `onTravel(from,bolt)` runs
  before each wall contact and can return true to stop at a body hit;
  `onBounce(contact)` reports every reflection. `traveled` accumulates flight
  distance for damage falloff. Bolts always fizzle harmlessly, including when
  terminated explicitly, and do not participate in explosive chain reactions. The server `ProjectileSystem`
  (`server/sim/projectiles.js`, `PROJECTILE_RULES`), the client `ProjectileFX`
  (`public/js/weapons/projectiles.js`), and the charge preview all run those
  integrators. `Effects.projectileLaunch(ev,{local?,fromSelf?})` spawns a
  predicted local projectile on release (and `Effects.shoot` does the same for
  a local rocket shot), and the authority `projectileLaunch` for the local id
  adopts the oldest pending prediction of that type (no pop, no double spawn;
  unconfirmed predictions time out after 1 s). `ProjectileFX.stick(ev)` applies
  an authority `projectileStick`: it freezes that projectile at the reported
  point and restarts its fuse (the combat feedback and killcam both route the
  event there). `Effects.projectilePreview`
  draws the type-coloured dotted arc and landing ring while charging; impact
  previews stop at the first contact. `LocalPlayer`
  `consumeLocalGrenadeThrow()` (`{charge,cookMs,type,at}`) and
  `grenadeLaunchState(charge,type)` feed that presentation; the composition
  root forces the release when a frag has been held for its whole fuse so
  authority detonates it in the hand. `ViewmodelRig.grenadeCharge(t01,type,holdMs,active)` /
  `grenadeThrow(charge,type)` draw, arm, hold and release separate throwable hands.
  `onGrenadeCue({cue,type,charge})` reports draw, pin/ignite, ready and throw;
  pin/ignite fires at the 0.24 s extraction contact. `cancelGrenade()` resets
  the pose and `grenadeActive` exposes occupied hands. `sfx.grenadePin()`,
  `sfx.grenadeThrow(charge)`, `sfx.explosion(pos,type)`, and
  the sustained `sfx.weaponCharge(level01,active)` whine cue them. HUD state
  renders one chip per throwable with remaining pips, the selected type name,
  `is-full` at max charge, `is-cooking`/`is-critical` with a `COOKING · n.ns`
  hint, and the LONGARC/VOLTLANCE coil meter (`charge01`).
- **Molotov fire:** `shared/molotov-rules.js` owns the 3.2 m footprint, 6.5 s
  duration, 24 DPS and 32-field/64-cell limits. `MolotovFireSystem` owns
  authoritative contact damage and publishes `fireFields` snapshots with
  `{id,ownerId,x,y,z,radius,createdAt,expiresAt,cells}`. Each cell is an exposed
  ground point `[x,y,z]`; walls and unsupported terrain block spread. The
  client `FireFieldFX` renders those cells in one bounded billboard draw and
  expires them against server time. It uses a separate local animation clock.
  Molotov contact contributes to the existing `burning` feedback without
  flamethrower afterburn. Round/room cleanup removes all fields.
  The three cumulative Chaos tiers extend radius to 4.2 m, duration to 9 s,
  then damage to 32 DPS; each thrown bottle freezes its purchased profile.
- `LocalPlayer.addRecoil(pitchRad, yawRad, weightKg?)` drives a velocity-impulse
  camera spring that peaks at the requested kick ~40–60 ms after the shot and
  recovers on a weight-scaled spring (slower for heavy guns), adds a coupled
  camera roll, and keeps 18% of the pitch kick on the authoritative aim so
  sustained fire must be controlled. `lookScale` exposes the live ADS look
  multiplier (`adsLookScale(liveFov, baseFov)` from `input-settings.js`).
- `new AimSway()` exposes `update(dt,{alive,grounded,stationary,shift,
  crouching,panic,pain})`, `reset()`, and its stable `readModel`. It applies
  deterministic stationary sway; crouching reduces it, while holding Shift
  while stationary and aiming suppresses it for a finite 2.4-second budget
  and accelerates panic recovery. Shared `conditions.js` owns eligibility,
  breath reserve, and recovery for prediction and authority. Releasing and
  recovering is required after exhaustion; movement and weapon handling cancel it.

### Audio
`sfx.setWorld(world|null)` attaches the live voxel facade for environmental
audio. It supplies `getBlock`, `dimensions`, and a monotonic `mutationCount`.
`sfx.invalidateAcoustics()` refreshes active voices after an authoritative block
batch; partial damage that leaves a solid voxel does not open a sound path.
`shared/world-acoustics.js` owns bounded material/thickness transmission,
nearby-opening routing and room probes. It caches by position and world
revision, with hard work/cache limits. The WebAudio graph uses three shared
room responses, smoothed per-voice filtering/gain/sends, and existing HRTF
distance attenuation. It does not add a second delay to Conquest propagation.
Direct paths take priority over optional reflection probes. Under overload,
unfinished paths resume in later frames; unknown new paths wait silently.
Terrain edits discard both cached paths and unfinished traces.
Local weapon/footstep dry sound remains direct; UI and music remain outside
environment processing. Teardown clears world voices and room tails.
`sfx.acousticsDiagnostics()` exposes copied read-only state for the browser
test. `npm run acoustics:test` covers geometry and graph contracts;
`npm run stress-acoustics:browser` exercises the connected game and captures
its actual post-limiter audio before and after server-authoritative destruction.

`sfx` exports:
`init():Promise`, `unlock():Promise<boolean>`, `dispose():Promise<void>`,
`setMasterVolume(value)`, `startMenuMusic(fetchImpl?)`,
`stopMenuMusic(fadeSeconds?)`, `loadSamples(manifest,fetchImpl?)`,
`fire(key,{muffled?:boolean,pos?:[x,y,z]}|[x,y,z]?)`,
`impact(kind:'stone'|'wood'|'glass'|'metal'|'flesh',volume,
{muffled?:boolean,pos?:[x,y,z]}|[x,y,z]?)`,
`reloadClick(step:1|2|3,weaponKey)`, `hitmark(headshot)`,
`killConfirm(headshot)`, `lowHealthPulse(level01,nowMs)` (rate-limited
heartbeat; silent at zero), `deathFar(volume?)`,
`footstep(volume?,{pos?:[x,y,z]}|[x,y,z]?)` (positional for other bodies,
gently alternating for the listener's own), `draw(weaponKey)`,
`bulletWhiz(volume?)`, and `setListener({fwd:[x,y,z],pos:[x,y,z]})`.
All sound methods are safe before initialization. `init()` and `unlock()` are
idempotent, every voice routes through the clamped master volume and limiter,
and `dispose()` closes the owned context and clears voices/timers. Fire and
impact support HRTF positions; the engine caps 48 voices total and 16
positional voices.
`painMoan(pain01,nowMs,{active,holding}?)` drives occasional local wound
vocals at 10% pain or higher. Nine ElevenLabs recordings provide three variants
per severity: light below 35%, medium below 70%, and heavy at 70% or higher.
Variants do not repeat consecutively; pain increases gain and frequency, with
randomized spacing and subtle pitch variation. Missing recordings use three
procedural vocal shapes. Voice lifetimes preserve each recording's full tail.
Moans never queue on audio unlock. Recovery, breath holding, death, settings,
spectating, and match teardown stop them through `stopPainMoans()`; fresh local
hit reactions take priority and panic breathing yields during a moan.
`BUILTIN_SAMPLE_MANIFEST` is the exact licensed local fire/reload asset set.
Sample decode/fetch failures retain procedural fallbacks. The menu uses the
licensed local loop through the same master bus; the offline audit inventories
every shipped OGG and checks fire onset, runtime peak headroom, RMS/crest
sanity, clipping ratio, and the weapon duration/brightness profile. The browser
mix audit additionally renders the complete local fire graph through the shared
master/echo module and asserts onset, limiter behavior, RMS, tail, and weapon
weight ordering.

### Server bots
`attachBots(engine,n,{difficulties,personalitySeed})` returns a `BotManager`; optional difficulties
is a map from stable bot slot ids to `easy`, `normal` or `hard`. Lobbies pass a
random `personalitySeed` per game (default 0 keeps tools deterministic). Bots submit
through the same `applyInput` and combat pipeline as humans, count toward room
capacity, and exist only while their room is live. They obey enemy eligibility,
friendly fire, weapon damage, ammo, reloads, spawn protection and mode objectives.

Hosts select each bot's difficulty in a waiting lobby using
`{t:'botDifficulty',id,difficulty}`. Invalid ids/levels, non-host requests and
live changes are rejected. Changes reset human readiness, survive map/mode
changes for retained slots and reach the actual live brains. Removing a slot
clears its choice. Bot lobby rows add `difficulty`; human rows omit it. Easy is
the default. The shared choices in `shared/bot-difficulty.js` set recognition,
aim error, turn speed, maximum skill, burst pauses and search duration.

Combat vision traces exact room-voxel rays to stance-aware torso, head, hips
and torso edges, checking smoke on each ray. New targets need a 110-degree
horizontal/100-degree vertical view cone; tracking uses 130 degrees horizontally.
Easy/Normal/Hard acquire up to 104/120/140 metres, with 12 additional tracking
metres. These are eligibility limits, not guaranteed detection distances.

Recognition uses visible projected body area divided by squared distance,
reduced by occlusion, stance and peripheral position. The core hitbox face
projections approximate a silhouette; they are not a pixel-accurate visibility
buffer. Each new sighting draws one exponential evidence threshold from that
bot's seeded RNG, then integrates visual evidence over time after a minimum
reaction delay (320/230/160ms by difficulty, with small per-bot variation).
Larger/closer/exposed targets are usually recognized faster; a distant head
can still be noticed. Hidden targets never contribute evidence. Fire still
requires recognition, aligned aim and a clear firing ray. Losing sight stops
fire immediately, cancels active charges and leaves only the last confirmed
position for 3/4/5 seconds. Respawn clears recognition and routes.

Depot/Harbor/Canyon use a shared room-local ground graph with swept body clearance,
safe goal connections and visible waypoint lookahead. Ground-level geometry
changes invalidate it. Bots turn toward nearby corners before moving and only
sprint when the next safe waypoint is sufficiently far away.
Roaming targets must be reachable on this graph. Depot spawns stay on the
courtyard floor, including beneath loading-bay roofs. Ground routes walk around
cover; bots on other terrain only jump toward a supported landing with enough
body/head clearance, using the actual movement direction. Stuck detection uses
horizontal progress so jumping in place cannot hide a blocked route.

`npm run modes:bots` covers perception, seeded probability/cover controls,
difficulty authority, objective behavior and combat. `npm run
bots:difficulty:browser` checks real host/member controls and match launch.

## Runtime gameplay contracts
- **Map power-ups:** Fun, TDM and Chaos Lab spawn Armor (+50, cap 100), Medkit
  (+35 HP, cap 100) and Ammo (refills owned weapons' spare magazines). The first
  pickup is Armor after 12 seconds, then a random type appears every 18 to 28
  seconds. Up to three exist per room; unclaimed pickups expire after 30 seconds.
  Each combat map has four exposed pads at least 12 units from player spawn
  pools, with open sky, solid standing space and multiple clear firing lanes.
  Live terrain checks remove invalid pads. Alive players and bots collect by
  proximity (1.3 horizontal, 0.75 vertical) with line of sight; a player who
  gains nothing leaves the pickup for someone else. Ammo preserves loaded
  magazines and reload progress. Round boundaries clear pickups, and S&D,
  Gun Game and Training keep their existing mode rules without pickups.
  `shared/powerups.js` owns balance, `shared/powerup-sites.js` owns placement,
  and `server/sim/powerups.js` owns collection and scheduling. `PowerupView`
  renders depth-tested symbols; `PowerupHud` shows armor and collection feedback.
- **Fun (`fun`):** free-for-all target eligibility, complete
  sixteen-weapon loadouts, friendly-fire/team logic not applicable, no score-limit reset, and
  `1500 ms` respawn. Shared quick rooms allow join in progress with no ready
  gate.
- **Team Deathmatch (`tdm`):** persistent `alpha`/`bravo` assignment chooses the
  lower human+bot population; friendly fire is disabled and every player owns
  the complete sixteen-weapon loadout. Enemy kills increment the killer's team
  score. First to `40` enters `post` (40% human approval + `5000 ms`), then team/player scores
  reset and all players respawn. Live deaths respawn after `3000 ms` at the
  player's team spawn pool.
- **Gun Game (`gungame`):** free-for-all target eligibility and `1500 ms`
  respawn. Players progress through the immutable shared order rifle, SMG,
  shotgun, sniper, LMG, flamethrower, rocket, longarc, RIPTIDE (glaive),
  SUDSBLASTER (bubble), lance, revolver, minigun, knife; a kill with
  the IRON PICK wins. The winner is shown during `post` (40% human approval + `5000 ms`)
  before progression and scores reset.
- **Search and Destroy (`snd`):** persistent `alpha`/`bravo` teams map to
  attackers/defenders, friendly fire is disabled, and roles swap after 6
  completed rounds. First to 7 round wins wins the match. Each round is
  `prep 10000 ms`, `live 90000 ms`, and `post`. A round's `post` ends by itself after `6000 ms`;
  40% human approval skips the rest, no earlier than `1500 ms`. The deciding round's `post` is
  40% human approval + `5000 ms`. Firing is disabled
  during prep and there is no round respawn. Every participant respawns at
  round start.
- **S&D objective:** one attacker carries the bomb. A carrier holds interact
  inside A/B for `3000 ms` to plant. A defender holds interact within 2 units
  for `5000 ms` to defuse. The fuse is `40000 ms`; dropped-bomb auto-pickup
  radius is 1.4 units. Carrier death/disconnect drops at the last position;
  during prep the bomb is reassigned to a remaining attacker instead.
  Tick outcome priority is explosion, completed defuse, elimination, then
  unplanted time expiry. A planted bomb keeps the round live after attacker
  elimination.
- **S&D economy:** players start with 800 credits; kill +300, plant +300, round
  win +3250, and consecutive losses +1400/+1900/+2400/+2900/+3400, capped at
  16000. Prices are revolver 0, knife 500, SMG 1250, shotgun 1800,
  SUDSBLASTER (bubble) 2200, flamethrower 2400, rifle 2700, RIPTIDE (glaive) 3000, longarc 3500, lance 3800,
  LMG 4000, rocket 4300, sniper 4750, minigun 4800. Only alive
  participants buy during prep. A purchase owns,
  selects, and refills that weapon. New/dead players start the next round with
  revolver; survivors retain purchases and remaining ammunition.
- **Training (`training`):** exclusive to `killhouse` — a weapon-test firing
  range with 17 respawning dummies that never shoot back, humans cannot hurt
  each other, a 4-stage timed killhouse run whose metal gates open as stages
  clear, all 10 guns unlocked, and zero combat bots (the bot slider does not
  apply). Range targets respawn after 1200 ms; stage targets respawn after
  4000 ms while idle and remain cleared during an attempt. `TrainingCourse`
  owns one active runner per room, splits, gates, and connection-scoped bests.
  Other humans may use the range but cannot clear that runner's stage targets
  or reset the course. Death/disconnect releases it; returning to the start
  restarts the active attempt. `match.course.runner` names the active runner
  (null when free), and no spawn lies on the start pad. Dummies have no
  respawn protection.
- **Map compatibility:** `foundry` supports Fun/TDM/S&D/Gun Game; `depot`
  supports Fun/TDM/Gun Game; `citadel`, `solstice`, and `caldera` support
  Fun/TDM/S&D/Gun Game; `killhouse` supports Training only. Foundry has A/B
  sites, Depot is a compact point-symmetric cargo map, Citadel has Courtyard A
  and elevated Compound B, Solstice is a desert solar observatory with a
  biodome, broken heliostat ring, turbine hall, compact linked lanes, and A/B
  sites, Caldera is a volcanic caldera with obsidian gate A, elevated refinery
  B, and a central vent, and Killhouse is a weapon-test firing range with
  respawning dummies and a timed 4-stage course. Every declared spawn
  has solid footing and two-block headroom.
- **Dust 2 (`dust2`):** supports Fun, Chaos Lab, TDM, S&D and Gun Game. T spawn
  connects to B Tunnels, Mid Doors and Long A; Short/Catwalk links Mid to the
  elevated A site. CT spawn connects both sites across the north. Doors, crates,
  tunnel ceilings, stairs and buildings use authoritative voxels. Spawn pools
  use the ground floor below tunnel roofs; expanded and recovery spawns stay
  inside the perimeter at that same floor height. A/B plant rectangles stay
  clear of cover, and four exposed power-up pads follow the common pickup rules.
  `npm run maps:test` covers route connectivity, spawns and live map admission;
  `npm run maps:capture -- --map dust2` renders overview, route and site views.
- **Minecraft B5 (`minecraft_b5`):** a block-for-block replica of
  `ttt_minecraft_b5.bsp` (one 32-unit Source block per voxel) in a
  128 × 96 × 88 world: the island, its ocean, the clouds and the Nether below.
  Supports Fun, TTT, 1v1, Chaos Lab, TDM and Gun Game. `shared/world/blocks.js`
  adds the Minecraft materials, walk-through ghost blocks (`MC_GHOST_*`), water
  and lava (`FLUID_BLOCKS`) and the portal film; `isSolidBlock` is the single
  solidity rule for movement, bots, spawns and every raycast. Players swim in
  fluid voxels (`SWIM_RULES`), map portals (`meta.portals`) move the
  authoritative body and publish `teleport` on the wire so prediction snaps,
  lava burns 12 HP every 250 ms, and the original ladders climb through
  `meta.ladders` with their wall face. `tools/compile-minecraft-b5-reference.py`
  regenerates `shared/world/minecraft-b5-data.js`; see `docs/maps/minecraft-b5.md`.
- **Waterworld (`waterworld`):** a block-for-block replica of
  `ttt_waterworld.bsp` (Leith Waterworld, 32 Source units per voxel) in a
  200 × 188 × 36 world: the pool hall with its three pools under the deck,
  the flumes and their tester volumes (`meta.tester`), the cafe mezzanine,
  changing rooms, traitor room and the glass-roofed foyer. Supports Fun,
  TTT, 1v1, Chaos Lab, TDM and Gun Game. `shared/world/blocks.js` adds the
  pool finishes (`POOL_TILE_BLUE`, `POOL_TILE_WHITE`, `POOL_FLOOR`,
  `POOL_PANEL`, `SLIDE_BLUE`, `SLIDE_YELLOW`); the pools are `MC_WATER`, the
  traitor room teleport is a map portal, bots navigate the deck through
  `meta.navigationFloor`, and every door and prop is non-blocking decoration
  in `public/js/engine/waterworld-details.js`. The two flumes are rides:
  `meta.slides` carries each flume's centreline path (the original
  `trigger_push` chain) and speed, and `shared/slide-rules.js`
  (`SLIDE_RULES`, `slideContact`, `stepSlideRide`) puts a body that enters a
  mouth on rails through the carved tube bore to the splash lane, prone,
  without collision or jumps and with a little steering, identically in
  prediction and on the authority (no wire change: position and `proneT`
  already travel). Free-for-all and team spawns are generated by the compiler
  (`meta.spawns.fun`, `tdm`), Trouble in Terrorist Town keeps the 66 original
  entities in `meta.spawns.ttt`, which `FunPolicy` prefers for its mode when a
  map authors one. The roofed hall exposes no power-up pad.
  `tools/compile-waterworld-reference.py` regenerates
  `shared/world/waterworld-data.js`; see `docs/maps/waterworld.md`.
- **Bikini Bottom (`bikini_bottom`):** an original procedural undersea town
  inspired by the cartoon, 128 × 40 × 96 with `GROUND = 14`, point-symmetric
  gameplay footprints (`P(x,z) = (127-x, 95-z)`). Supports all combat modes
  (Fun, TTT, 1v1, Chaos Lab, TDM, S&D, Gun Game), capacity 12. Site A is the
  Krusty Krab dining floor (floor y14), site B the raised Chum Bucket deck (floor y17);
  the Boating School in mid carries a rideable flume (`meta.slides`, the
  shared `SLIDE_RULES`) from its deck into the swimmable Goo Lagoon
  (`MC_WATER`). `shared/world/flatmap-bikini-bottom.js` builds the core and
  calls five region builders (`setpiece-bikini-bottom-{conch,krab,school,chum,south}.js`);
  `shared/world/bikini-bottom-data.js` owns the flume path and power-up pads.
  Ten materials (`BB_SAND` … `BB_ROAD`, ids 86–95) are destructible and have
  atlas tiles. Bots roam with `standHeights [13,17]` and no navigation floor.
  Three TTT traps (grill fire, lagoon flood, jellyfish sting). Client-only
  caustics, god rays, kelp, fish, jellyfish, bubble columns and the horizon
  live in `public/js/engine/bikini-bottom-details.js`. See
  `docs/maps/bikini-bottom.md`; `node tools/bikini-bottom-test.mjs` and
  `tools/bikini-bottom-lobby-test.mjs` run in `npm run maps:test`.
- **Settings:** sensitivity defaults to `0.003` rad/px, clamps to
  `0.0008–0.012`, and persists as `vb-sens-v2` (`SENSITIVITY_PREF_KEY`; the
  old `vb-sens` scale is ignored rather than clamped). Touch look runs at 1.4×
  the mouse value times the persisted touch multiplier (`vb-touch-sens`,
  0.5–2.5); trackpad look runs at 2.4× with a 72%-per-frame release filter.
  Device options persist under `INPUT_PREF_KEYS` (`vb-ads-mode` hold/toggle or
  auto, `vb-pointer-mode` auto/mouse/trackpad, `vb-pad-sens` 0.6–4.5 rad/s,
  `vb-aim-assist`, `vb-touch-size`, `vb-touch-hand`). Wheel switching follows
  `wheelSwitchStep`: line notches are whole steps, pixel deltas accumulate to a
  48 px notch, reversals reset the bank, and steps are limited to one per
  120 ms; three pixel-mode deltas of 40 px or less mark the pointer as a
  trackpad, which also defaults ADS to toggle. Look input is multiplied by `adsLookScale` while zoomed; master volume defaults to `0.80`, clamps to `0–1`, and
  persists as `vb-volume`; FOV defaults to `75`, clamps to `65–100`, and
  persists as `vb-fov`. Changes apply immediately. Escape opens the in-game
  settings overlay; Resume closes it and returns pointer-lock gameplay.
- **Scope:** only `sniper` at `adsT01 >= 0.72` receives the transitioning
  full-screen 5× circular optic through `HUD.setState`. Its outside mask is
  opaque; the reticle has crosshairs, mildots, and range ticks. The viewmodel
  hides only while fully scoped.
- **Audio:** licensed local fire/reload recordings and the menu loop augment the
  procedural WebAudio layers. Missing or undecodable samples fall back to the
  procedural implementation. Weapon reports, reloads, impacts, hitmarks,
  distant deaths, footsteps, draws, bullet whizzes, echo, music, and positional
  listener updates all route through `sfx` and the terminal limiter. Footfalls
  follow the avatar gait phase (`public/js/audio/footsteps.js`): grounded,
  upright bodies moving at 3.2 m/s or faster are audible, louder when
  sprinting; crouching, prone, swimming and airborne bodies are silent. Server
  bots hear the same thresholds plus gunshots (`server/bot-hearing.js`).
- **Authority:** one room engine simulates movement, ammo, reloads, spread,
  hits, grenades, rockets, destruction, death, score, and respawn at 60 Hz. The client
  predicts feel/FX but accepted shots and all damage are server decisions.
  Shooter-side rewind uses the client's bounded `viewAge` within a 500 ms
  history window so hit authority matches the target state actually rendered.
- **Throwables:** every fresh life carries 2 frag, 1 limpet, and 2 pulse.
  Holding `G` charges the throw for up to 1200 ms; releasing queues one throw
  edge with the shared `0–1` charge profile, the selected type, and the held
  cook time, which the server clamps before owning trajectory, fuse, blast
  damage/line of sight, knockback, and a resistance-limited terrain carve.
  `frag` (M-4 FRAG): 2600 ms fuse that starts at the pin pull, so the hold
  cooks it and a hold past the fuse detonates in the hand; 115 damage @ 5.4,
  0.72 self, carve radius 3.6 / power 150 / 110 blocks. `limpet` (LIMPET
  CHARGE): sticks to the first wall or player it touches (riding a player),
  arms a 1500 ms fuse on contact (3500 ms flight cap), a stuck player takes the
  full 140 @ 4.2 blast, carve radius 4.6 / power 200 / 160 blocks. `pulse`
  (PULSE SHOCK): detonates on impact, 38 @ 6.5, knockback 17, no carve, and a
  2000 ms concussion that slows the victim to 60% speed. Damage builds panic;
  uninjured nearby enemies receive the bounded ambient suppression response.
  Every blast sympathetically detonates other live explosives within 80% of
  its radius with line of sight. Metal is blast-proof.
- **Rockets:** the RX-8 HAVOC fires one authoritative rocket per tube (shot
  event plus `projectileLaunch`) that detonates on the first voxel or body it
  meets; a direct body hit adds 100 before the splash. The owner's own blast
  launches them with the stronger self knockback (rocket jump) at 0.55 self
  damage. Bots hold a `charge` trigger to ~90% and release, and buy the rocket
  after the LMG.
- **Hit confirmation:** shooter-side hitmarks, their confirmation sound, and
  world-anchored damage numbers share one camera-to-impact voxel visibility
  decision; intervening cover suppresses the complete confirmation. A kill by
  the local player promotes the mark to `kill`/`killHead` with `killConfirm`,
  damage numbers stack per victim, local damage carries the attacker bearing
  (`bearingDeg`), death shows `deathRecapText` (ray kills show the server shot
  length `dist` that also decides LONG RANGE), and the spectator camera opens
  on the killer for `KILL_CAM_MS` (2600) before its normal rotation.
- **Reload:** magazine weapons follow `reloadPlan(def,mag)` in one step.
  `WeaponActions` gives rifle/SMG, belt/drum, energy-cell and fuel-tank weapons
  separate removal and insertion paths. Swapped ammunition physically exits
  the camera frustum, remains hidden during exchange, then enters again with
  the support hand. The launcher opens its rear breech and receives a full
  rocket; shotgun shells and sniper top-loaded rounds have explicit feed
  meshes. The revolver uses its crane, extractor and speedloader sequence.
  Timed audio contacts still follow the canonical reload timeline; finishing
  or canceling restores the original parts and hand visibility.
  `guns/stress-handling.js` uses the reconciled Panic/Pain values to change
  reaches and regrips between these contacts, with a stable variant per action.
  Reload/cycle clocks, seated rounds and sound contacts retain their authority.
  Canceling restores moving parts immediately and blends the weapon pose home;
  weapon change, death and disposal clear the blend. Reduced motion disables
  the additional stress choreography. `npm run stress:test` covers these
  timing, cancellation and pose invariants.
  Weapons with `reloadStages` (shotgun: start 0.42 s, 0.36 s per round, end
  0.22 s) keep chambered rounds, hand one spare over as loose rounds at the
  first seat, seat rounds one at a time, and yield to the trigger with every
  seated round kept; the loose remainder is forfeited. Server and client mirror
  the same plan, and the client keeps a locally started reload for
  `RELOAD_ACK_GRACE_MS` (400) before a not-reloading snapshot may clear it.
- **Recoil recovery:** `WEAPONS[id].recoil.recovery` (0.48–0.72) is the
  fraction of accumulated aim climb (18% of pitch kicks, 10% of yaw kicks)
  walked back at 11/s once fire pauses for `resetMs`; look-input compensation
  during the spray is subtracted from the owed climb first.
- **Reconciliation:** corrections above 0.12 m move the predicted body by 28%
  per snapshot (snaps beyond 3.2 m land fully); the camera carries the negated
  correction as an offset clamped to 1.6 m that decays at 13/s (7/s after a
  snap), so corrections never pop.
  Titanfall pilots (`ctx.pilotRules`, `docs/titanfall.md` §4) run
  `shared/pilot-movement.js` in the same order on server and client
  (`pilotPreStep` → speed/`pilotAccel` → `pilotVertical` → collide →
  `pilotPostCollide`); with `pilotRules` false both integrators stay
  bit-identical to the stock rules. Jump presses travel as `input.jumpSeq`
  (uint8, one press consumed per tick). Above 0.25 m of error the client
  adopts the trailing `tfs` frame (velocity, wall, jumps, slide) only once its
  `jumpSeqAck` equals the local `jumpSeq`, never winding a run's wall or slide
  timer back; a grapple anchor comes from `tf`. Pilot prediction steps on the
  server's fixed 1/60 s (`PILOT_STEP_S`, `PlayerPhysics.stepPilotFixed`) at
  any display rate, latches a press made between two steps, and presents the
  camera and body between the last two steps (`pilotLerp`). A seated or
  riding pilot (integrate skipped) has its pilot motion cleared and its jump
  presses consumed in the policy's `beforeTick`.
- **Gamepad:** standard mapping via `readGamepadFrame`; sticks use
  `stickCurve` (move dead zone 0.18 linear, look dead zone 0.12 with expo
  1.75); button edges fold into the same Input queues as the keyboard; a pad
  counts as active for 2.5 s after input. Aim assist (`setAimAssist`) applies
  only to pad and touch look and slows it by at most 50%.
- **Touch context:** `visibleTouchActions(context)` decides which buttons
  exist; hiding a held or latched button releases it first.
- **Death:** snapshot `state`/`respawnAt` plus `die`/`respawn` events are
  authoritative.
  Remote avatars collapse for about 1.2–1.5 seconds before hiding; respawn
  restores every transform. Local death applies a deterministic camera
  fall/roll and respawn resets it. Fun respawns after 1500 ms, TDM after
  3000 ms, and S&D only at a round start.
- **Movement:** walk is 4.4, sprint 6.2, and crouch 2.2 m/s; jump velocity is
  8.2; eye height 1.62; ground acceleration 10/s; air control is 30% of that;
  gravity is 24. Sprint has a visibly stronger leg-driven cycle than walk.
  Forward jumps automatically grab ledges within two blocks of takeoff.
  A fresh airborne Space press checks ledges within two blocks above the
  current feet, using view direction when no movement key is held. Holding
  the original jump does not extend the automatic reach. Shared vault
  geometry checks landing support, body clearance, and the entire 0.48 s
  lift and pull path on both client and server; new obstructions cancel it.
- **Conditions:** panic gains `incomingDamage*0.012 + (headshot ? 0.22 : 0)`,
  clamps to `0–1`, and decays at `0.06/s` to zero regardless of health.
  Active fire retains its danger floor. Pain gains `healthDamage*0.012`,
  plus `0.12*(healthDamage/incomingDamage)` for a headshot. Pain above the
  residual floor `0.12*(1-hp/100)` decays exponentially with a 2-second
  half-life: `pain = floor + max(0,pain-floor)*2^(-dt/2)`. From full health
  and calm, a 25-damage unarmored body hit leaves pain at `0.165` after
  2 seconds and `0.0975` after 4 seconds, approaching its `0.03` floor.
  Panic clears in 5 seconds when standing without holding breath.
  Fully absorbed hits create impact
  feedback and panic without injury pain. Exhaustion gains `0.24/s` while
  sprinting, `0.14` per accepted jump, and `0.025` per accepted shot;
  otherwise it recovers at `0.18/s`.
  Stationary grounded ADS + Shift suppresses sway and adds `0.12/s` panic
  recovery for a finite 2.4 seconds, including when wounded. Crouching scales
  sway to 55% and panic recovery by 1.35. Movement, jumps, reloads, weapon
  deployment, and grenade handling cancel steadying. Breath refills after
  0.35 seconds released, at one full reserve per 2.4 seconds; exhaustion
  requires at least 35% reserve before reuse. Respawn resets conditions,
  breath, and suppression budgets.
- **Suppression:** enemy hitscan and bolt misses within 1.5 units add up to
  0.12 panic. Resolved shot segments and lateral voxel LOS prevent suppression
  through cover; pellets contribute at most one closest miss per shot.
  Explosions reach 1.6 times their damage radius for ambient panic, with
  distance falloff and LOS before terrain destruction. Direct-hit victims
  receive damage panic only. Self, teammates, protected and dead players are
  excluded. Ambient panic cannot raise panic above 0.35, shares a 450 ms
  cooldown and 0.30 budget, and refills at 0.025/s. Sustained misses therefore
  cannot replenish panic faster than normal recovery.
- **Condition feedback:** panic drives breathing, weapon restlessness, and a
  subtle peripheral pulse. Injury produces a short directional sting and grunt.
  Crosshair position has no cosmetic condition jitter; central shader pixels
  have no condition distortion. Reduced motion defaults to the OS preference
  and can be overridden in settings (`vb-display-reducedMotion`); it reduces
  cosmetic movement without changing actual aim sway or shot rules.
- **Weapon lag:** the procedural gun owns a separate angular orientation that
  follows the immediate camera with weight-limited speed and acceleration.
  Heavier weapons trail farther and settle more slowly; camera/authority aim is
  never delayed or altered.
- **Worlds:** Foundry, Depot, Citadel, Solstice, Caldera, and Bikini Bottom are deterministic 128×40×96 templates.
  Every room mutates an independent clone of its selected map. Block damage and
  serialized late-join state remain local to that room.
- **Bullet materials:** `BLOCK_HP` and `BLOCK_HARDNESS` in `shared/world/blocks.js`
  cover all 38 destructible materials. The distinct `BEDROCK` material fills
  every generated map at `y = 0`, has infinite resistance, and cannot be destroyed. Hitscan weapon definitions carry `penetration`.
  `shared/bullet-material.js` computes damage and energy loss from current power,
  material hardness, voxel path thickness and impact angle. Weak rounds chip cover;
  a breaking hit pays for the remaining fracture and continues if energy remains.
  Every penetration reduces subsequent damage and power. Hard surfaces (hardness
  at least 50) can reflect impacts below about 17 degrees from the surface when
  normal penetration is insufficient. Ricochets lose power and damage, with at
  most two reflections and 48 contacts per pellet. The bottom boundary (`y <= 0`)
  stops bullets and cannot take bullet damage. Rockets, flames and bouncing energy
  bolts retain their own projectile rules.
  Server `shoot.paths` contains per-pellet `{o,end,hit?,action?}` segments for
  authoritative penetration and ricochet presentation. Local ordinary tracers
  predict the first contact; confirmation adds continuations. Rails predict with
  shared material rules and replace their prediction with the confirmed path.
- **Block damage:** partial bullet damage and accepted mining swings leave a
  persistent shared state until the block is destroyed or replaced. Mining
  retains the per-material swing counts in `MINING_HITS`; bullet HP and mining
  counts remain independent, with the larger damage fraction driving the visual.
  Five cumulative stages remove quarter-block pieces from the textured terrain
  mesh, and matching debris appears when a stage advances. Collision and voxel
  picking retain the block until destruction. Welcome and lobby replacement
  frames carry full `blockDamage` rows; ticks carry only changed rows. A zero
  progress row clears damage. `npm run blocks:test` covers authority, replication,
  geometry and cleanup; `npm run blocks:browser` checks the WebGL stages and live
  client remeshing.

### Trouble in Terrorist Town traitor traps

- Trap definitions are shared data: `shared/world/traps.js` exports
  `MAP_TRAPS`, `trapsFor(mapId)`, `TRAP_RULES` (`useRange` 1.6, `botApproachRange`
  28, `weaponKey:'trap'`), `TRAP_EFFECT_KINDS`, `trapButtonPoint`,
  `trapWallCell`, `trapEffectContains`, `trapRegionBounds` and `isTrapRequest`.
  `getMapMeta(id).traps` is the same list (deep-frozen; `[]` for maps without
  traps). Each trap is `{id,name,detail,button:{x,y,z,face},uses?,cooldownMs?,
  effect:{kind,...}}` with `kind` one of `explosion|lava|flood|door_lock|
  collapse|electrify|gas|fire`.
- Client → server: a trap press is either the raw `keys.interact` rising edge
  while a living traitor stands within `useRange` of the button in the live
  phase, or the purchase request `{t:'buy',weapon:'ttt:trap:<id>'}`
  (`parseBuyFrame` accepts `ttt:trap:[a-z0-9-]{1,32}`). Both paths are refused
  silently for innocents, dead players, other phases, out-of-range presses,
  cooling or spent traps. The web client uses only the purchase request: it
  zeroes `keys.interact` in TTT so examine/pickup presses never fire a trap.
- Server → client: a successful press emits the `trap` mode event (above),
  then the effect's own traffic: `projectileExplode` with `type:'trap'` and
  `id:''` for explosions, `tick.blocks` deltas for lava/flood/door_lock/collapse
  (and again on restore or at round end), `smokeFields` entries `smoke-trap-N`
  for gas, `fireFields` for fire, and `hit`/`die`/`kill` rows with `attacker`/
  `killer` `''` and weapon `trap` for damage volumes. Corpses of trap victims
  report `weapon:'trap'`. No message ever names the traitor who pressed.
- Private state: the recipient's own player row `ttt` carries
  `traps:[{id,name,detail,x,y,z,face,effect,state:'ready'|'cooldown'|'used',
  cooldown,uses}]` only while that recipient is a living traitor in the live
  phase and the map has traps; every other row and every innocent omits the key.
- `node tools/ttt-traps-test.mjs` (in `npm run ttt:test`) is the contract
  harness: button placement on every map with traps, gating, uses, cooldown,
  block restore, damage volumes, fields, events, private wire, bots and reset.

## Container deployment

- Runtime is one Node.js 20+ process started with `npm start`; it serves static
  assets and WebSockets on the same `PORT`.
- A Dockerfile or Dokploy service installs from the lockfile, includes
  `server/`, `shared/`, `public/`, `package.json`, and `package-lock.json`, and
  routes HTTP plus WebSocket upgrades to the same internal port. There is no
  frontend build command or sidecar service.
- Rooms and worlds are in-memory. Container replacement clears active lobbies,
  invite codes, maps, and scores; the runtime contract requires no persistent
  volume.
- Hostname, TLS termination, health-check policy, and public URL are deployment
  configuration. This contract contains no environment-specific public URL.

## Done means
Implementations use the exact wire shapes, room boundaries, module names, and
observable behavior above. Contract changes update the relevant harness and
this document in the same change.


### Bastion cooperative defense

- `bastion` supports `reactor` and `causeway`. Create/configure normalizes friendly
  bots to zero and permits at most four human members. NPCs are held in
  `GameEngine.npcs`; the current stage objective and every player structure live in
  `objectives`. Combat target iteration includes objectives, while movement, player
  lifecycle and avatar snapshots exclude them.
- Layouts are registered in `shared/world/bastion-layouts.js` (`BASTION_LAYOUTS`,
  `PVE_MAP_IDS`, `bastionPlannedWaves`, `bastionHoldWaves`, `bastionStageOfWave`).
  `bastionDefenderSolid(layout, x, y, z)` replaces `reactorDefenderSolid` for
  authority and prediction: ingress boxes, authored solids and every stage's
  objective column are defender-solid above `GROUND`. A bare `{id}` map meta
  resolves through the registry. The deterministic maps have no random pickup sites.
- `shared/bastion.js` owns the rules, eight roles, enemy profiles, eight wave rows
  with per-player scaling and caps (6/9/10/10 alive, 1/1/2/2 vehicles), the piercing
  list, purchase parsing, repair eligibility and mode-specific weapon adjustments.
  `shared/bastion-build.js` owns the structure catalog, `structureFootprint` and
  `canPlaceStructure` with its ordered reason strings. The policy lives in
  `server/modes/bastion.js`; enemies, navigation, vehicles and structures in
  `server/modes/bastion/`. Phases stay `prep`, `live`, `supply`, `post`; a regroup is
  a `supply` phase with `match.bastion.stage.transition === 'regroup'`.
- A run walks the layout's stages: hold stages play their wave rows, pay
  `bastionReward(wave)` per wave and `stageBonus` per cleared stage, then
  `setStage(i+1)` and a regroup break that teleports defenders to the new defender
  points; the extract stage sets `holdEndsAt`, loops its last row without reward and
  ends `extracted` (beacon alive and a live defender within `extractRadius` at or
  after `holdEndsAt`) or `missed` after `extractGraceMs`. Other end reasons are
  `objective`, `team` and `abandoned`; `match_end` carries `stage`.
- `match.bastion` is a complete replacement: run/prep epochs, wave and planned
  `waves`, `stage` (index, count, id, name, kind, lane, wave, waves, transition,
  holdEndsAt, extractRadius, buildZone, next), `core` (alias of the current
  objective with model, half, hp, maxHp, lastHit), `held`, alive/queued counts, team
  credits/upgrades, readiness, `lanes`, `supply`, `structures` rows, `budget`
  (`barricadeVoxels`, `turrets`, `crates` as used/max) and `vehicles`. NPC rows
  carry `npcRole`, `npcAttack`, and when relevant `npcScale` and `npcVehicle`;
  defender rows carry `bastion` (including the last accepted `build`),
  `bastionUpgrades` and owned weapons.
- Supply and build actions use the existing buy frame with
  `bastion:<run>:<prep>:<request>:<action>[:item][:<x>:<y>:<z>:<facing>]`; building
  is `build:<kind>:<x>:<y>:<z>:<facing>` with `kind` in `STRUCTURE_KINDS`. The
  server rejects stale or repeated requests before mutation and applies
  `canPlaceStructure` with an occupancy check. Barricades are ordinary `BARRICADE`
  (85) voxels streamed as block deltas and reverted by `engine.restoreWorld()`;
  turrets and crates are structure objectives (`struct-` ids). Repairs reserve
  credits until completion. `bastion_clear` clears client combat hazards at phase
  boundaries.
- `engine.blockRevision` increments on every `pushBlockDelta`; enemy navigation
  rebuilds its walk and breach fields against it, so built and destroyed cells are
  visible to NPC routing on the next tick.
- Events: `bastion_wave {wave,total,stage,row}`, `bastion_supply`, `bastion_alarm`,
  `bastion_charge`, `bastion_lane`, `bastion_buy`, `bastion_pickup`, `bastion_clear`,
  `bastion_stage`, `bastion_regroup`, `bastion_extract`, `bastion_build`,
  `bastion_structure` (destroyed), `bastion_breach` (rate-limited), `bastion_vehicle`
  (spawn/deploy/destroyed) and `bastion_tier`.
- `npm run bastion:test` covers both maps: wave table and registry helpers,
  purchases and the build grammar, placement rules with budget and restoration,
  breach AI, sentry turrets, vehicles, objective damage per profile, full director
  runs to extraction with exact rewards, missed extraction and beacon loss, stage
  advance, reachability of every stage, scaled hitboxes, layout contracts, client
  construction and an actual WebSocket lobby with a Causeway build. See
  `docs/pve-bastion.md` for rules and the boundary between automated checks and
  pending human balance playtests.

## Personal medkit

- Each fresh `PlayerEntity.applySpawn` supplies one kit. `J` (or the contextual
  touch HEAL button) starts bandaging; another press cancels. The player must
  remain upright, grounded and still for `MEDKIT_SECONDS = 4`. Health becomes
  100 and pain becomes 0 only on completion; the kit is consumed at that point.
- Movement, crouch/prone, jump, sprint, damage (including armor absorption),
  firing, ADS, weapon changes, reload, quick melee, grenades, objective use,
  pause, death and a non-live phase interrupt without consumption.
- Inputs carry a positive safe-integer `medkitId` until acknowledged and a
  `cancelMedkit` flag for explicit cancellation. Authority retains request and
  interruption edges between ticks. The acknowledgement survives respawn to
  prevent replaying an old request. Damage for the entire tick resolves before
  healing can complete.
- Every player snapshot has `medkit:{remaining,active,progress,ack}`. Clients
  predict only the hands/handling state; health, consumption and progress come
  from authority. Canceled actions cannot be revived by older acknowledgements.
- `MedkitHands` replaces the first-person weapon while bandaging. `MedkitHud`
  shows inventory, remaining time and a progress bar without idle DOM writes.
