# VOXEL BLITZ

Browser multiplayer voxel arena shooter. One Node process serves the game **and**
runs the authoritative 60 Hz simulation over WebSockets; clients are plain
three.js ES modules (no bundler). Ten hand-tuned weapons with a full "gun UX"
stack: procedural viewmodels, staged timer-driven animations, bloom/recoil,
ADS, tracers, shell ejects, muzzle flash + barrel heat shader, block-shatter,
damage numbers, hitmarkers, killfeed, a full-screen sniper optic, a radial
weapon wheel, synthesized WebAudio layers, transient-aligned licensed firearm
samples, and menu music.
Every weapon has a dedicated generated HUD silhouette. With `?debug=1`, the HUD
shows round-trip history, arrival jitter, the adaptive snapshot buffer, and FPS.
The live HUD shows four server-authoritative throwables per life: cookable frags,
laser-tripped claymores, concussive pulse shocks, and Molotov cocktails. Holding a
throwable raises it into the hand, then animates pin extraction or bottle ignition
with the matching sound. A Molotov breaks on impact and leaves ground fire for
6.5 seconds. Its 3.2 m footprint follows exposed terrain and deals 24 damage per
second, subject to team rules, cover and spawn protection.

Firearm hit rays have no weapon-specific maximum distance; damage falloff and
terrain cover still apply. The flamethrower jet reaches 28 m. Normal jumps onto
one-block ledges skip automatic vaulting; a deliberate second jump press can
still grab a ledge in the air. Reloads have weapon-specific hand and ammunition
motions, with exchange magazines leaving the view before a replacement enters.
Use `/weapon-feel-preview.html` to inspect reload phases and throwable handling.

## Frame rate

In the in-game menu, open Display to select 30, 60, 90, 120, 144, 165, 240,
or 360 FPS, or Display sync (no game cap, the default). The local preference
persists as `vb-fps-mode`. Caps skip WebGL renders while input, prediction,
animations, and network processing continue on each browser callback.

The FPS toggle shows actual rendered frames per second and a short limit
explanation. The Display panel adds measured browser callback cadence, mean
CPU callback time, and render submission time. Measurements reset after a
mode change, visibility change, a long suspension, and a new match. At least
one second of fresh timing is required before reporting a limit.

The selected cap is known; frame-work pressure is a heuristic. Browser pacing
is observed timing, not detected monitor Hz. The browser normally synchronizes
callbacks to display refresh and may suspend them in hidden tabs
([MDN requestAnimationFrame](https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame)).
GPU execution time is unavailable, so the panel cannot isolate GPU, display,
power-management, and browser-scheduling limits. Non-divisible caps can have
uneven frame spacing. No mode overrides browser synchronization.

Run `npm run fps:test` for pacing across callback cadences, measured render
counts, limit explanations, persistence, and lifecycle resets.

## Map power-ups

Fun, Team Deathmatch and Chaos Lab have pickups on exposed ground across all six
combat maps. Walk over one to collect it. Armor adds 50 protection (up to 100),
Medkits restore 35 HP (up to 100), and Ammo refills spare magazines for owned
weapons without changing the loaded magazine or an ongoing reload.

The first Armor spawns after 12 seconds. Further random pickups spawn every
18 to 28 seconds, expire after 30 seconds, and avoid the previous location when
another pad is available. Full players leave unneeded pickups for others. Bots
can collect them too. Armor absorbs damage before HP and resets on death.
Each map has four exposed sites away from player spawns; damaged or blocked pads
are skipped. S&D, Gun Game and Training do not spawn pickups.

`shared/powerups.js` contains tuning and labels. `shared/powerup-sites.js` checks
current terrain; `server/sim/powerups.js` owns scheduling and collection.
Run `npm run powerups:test` for simulation and protocol checks, and
`npm run powerups:browser` for Chromium rendering and live-client validation.

## Chaos Lab

Create a lobby, select **CHAOS LAB**, ready up and start. The full weapon roster is available.
Start with $600, earn $300 per kill, and open the upgrade shop with **B** (or the touch
BUY button / gamepad D-pad right). All sixteen weapons and five throwables each have
three cumulative upgrades costing $300, $600 and $900. Money and upgrades survive
respawns for the current match; joining a new room starts fresh. Kills also restore
one grenade of each type, up to five. The shop does not pause combat. Bots buy upgrades too.

Experiments include Tesla chain hits, shotgun bowling bolts, wall-piercing explosive
sniper rounds, rocket-fed LMG salvos, revolver pinball rings, eight-bounce LONGARC
multiball with explosive bumpers, homing cluster rockets, tunnel rails, pickaxe
shockwaves, frag offspring, long-wire claymores and vacuum-to-launch pulse bombs.
The QUARRY can pull from 27 m, shove 50% harder and throw blocks 25% faster.
The shop describes all 63 stages before purchase, with artwork for every weapon and
grenade. Cluster children cannot reproduce;
rooms cap live projectiles at 192 and clients retain at most 96 blast visuals.

Flamethrower upgrades add side jets, periodic forward backdraft shockwaves and rockets.
Minigun upgrades add body piercing, periodic ricochet fans and ring salvos. RIPTIDE
upgrades seat a third disc (Third plate), fire a 2.5 m pulse at every wall contact and
catch (Razor wake), and stretch the out leg to 800 ms with five-body pierce (Long tether).
SUDSBLASTER upgrades blow a free twin bubble off to the side (Double bubble), stick
bubbles to walls and ceilings as 5 s proximity mines (Clingfilm) and scatter five mini
bubbles from every pop (Foam party). These
effects stack while fuel consumption, spin-up and heat still follow the base weapons.

Validate with `npm run chaos:test` and `node tools/chaos-browser-smoke.mjs`.

Projectile performance checks: `npm run projectiles:test` compares server contact
and homing behavior against frozen reference algorithms, checks the conservative
collision envelope across weapon poses, and reports component timings and update
sizes. It also checks client light/smoke budgets and instanced rocket transforms.
`node tools/projectile-render-smoke.mjs` renders a 192-rocket salvo in WebGL and
checks draw calls and GL errors. Timings are local microbenchmarks, not live match
latency measurements. For live diagnosis use `?debug=1` to compare FPS against
round-trip and arrival jitter during salvos.

Swept rocket/bolt contacts reject distant players before constructing body hitboxes.
Homing checks eligible targets nearest-first and stops at the first visible target;
steering still runs every simulation tick. Correction packets keep their 100 ms
cadence and use the same two-decimal wire precision as launch packets.

## Continuous flamethrower

Hold fire to sustain the F-4 FIRESTORM jet. A 160-unit tank supplies eight seconds
of fire, with 20 authoritative packets per second travelling at 30 m/s up to 28 m.
Packets sweep against terrain and posed player hitboxes, stop on contact, and
ignite victims for four seconds at 7 HP/s. Further hits refresh one burn without
stacking its rate. Burning holds panic at least at 95%; death, respawn and round
boundaries clear it. Already-emitted fire keeps travelling when the trigger is released.

`shared/flame-rules.js` defines shared flight and cadence values. The server bounds
fire to 512 packets. The client renders a fixed 512-particle batch in one draw call;
local emission follows the current nozzle and stops immediately when fire is blocked.
A sustained WebAudio noise loop replaces discrete gun reports and fades on release.

Run `npm run flamethrower:test` for combat, hitbox and client cadence checks;
`npm run audio:test` includes the flamethrower audio suite.
`node tools/flamethrower-render-smoke.mjs` verifies a sustained stream, nozzle continuity,
range, wall clipping, pool limits, release behavior and WebGL rendering.

## Run

```bash
npm install
npm start            # http://localhost:8070  (PORT env to override)
```

The main menu offers Quick Play, a lobby browser, custom lobbies, room codes, and a Killhouse shortcut:

- **Quick Play** has a row of modes under the button: Fun, Team Deathmatch,
  Conquest and Invasion (`shared/quick-play.js`: label, rooms' maps, how full a
  fresh room starts). It enters the fullest live quick room of that mode with a
  free place, or creates one immediately on the next map of the list; humans
  replace bots as they join. The admission frame carries `quick` for every mode
  but Fun. The menu remembers the choice, and the hint shows how many people play
  the mode right now (`quick` in `GET /api/lobbies`).
  Custom lobby settings do not change quick play. The INVASION tile still opens
  an own lobby.
- **Find a Lobby** lists custom rooms with their host, mode, map, human occupancy,
  match status, and password requirement. Refresh reloads the directory. Join
  directly without typing a code; full rooms are disabled. Quick Play and
  Training rooms are not listed.
- **Create Lobby** immediately creates a joinable waiting room and puts its code
  in the browser URL. The host can change mode, compatible map and `0–31` bots
  while friends join. Changes reset everyone's readiness. Every human, including the host, marks ready;
  the host starts the match after all humans are ready. Expand "Set a lobby
  password" before creating to protect the room, or leave it empty for open access.
- **Join** accepts a five-character invite code and inherits the room's
  authoritative mode and map. It may enter either a waiting lobby or a match
  already in progress. Expand "This lobby has a password" for protected rooms.

**Enter Killhouse** creates a Training lobby directly with your current name and
no combat bots. Ready up and start to enter the covered firing gallery. The
facility has nine respawning range targets, four numbered course rooms with eight
stage targets, skylights, a marked start portal, and a return door beside the finish.
The menu preview is a capture of the same geometry used in the game.

The lobby displays its mode, map, roster, invite code, a QR button, and copyable invite URL,
constructed as `${location.origin}${location.pathname}?lobby=${code}`. Loading
that query preselects Join and pre-fills the normalized code. Codes are
case-insensitive, uppercase on the wire, and use
`ABCDEFGHJKMNPQRSTUVWXYZ23456789`. The QR button opens a large, locally generated
code for the full invite URL. Escape, Close or clicking the backdrop returns to
the lobby without disconnecting.

On landscape phones and other short windows (600 px or wider, under 600 px
tall) the lobby stays on one screen and the map preview sits beside the mission
menus: each menu is a 44 px field with its caption inside, and only that menu
column scrolls. Up to 1000 px wide the mission card also takes some width from
the roster; long map, mode and operator names wrap there instead of being cut.
`node tools/session-menu-design-test.mjs` checks that preview, room code and
Start/Ready/Leave are on screen.

The Operators card offers Overview, List and, in team modes, Teams views
(`public/styles/lobby-roster.css`). Roster text is 11 px or larger, and the
roster never nests two scroll areas: desktop and tablet scroll the list, short
landscape scrolls the card, portrait phones scroll the page. On phones, name and
ready state stack beside the 40 px menus (below 360 px the menus drop under the
name). Above 900 px the Teams view keeps both teams side by side on screens at
least 600 px tall: container queries on the roster card first drop the bots'
constant AUTO-READY tag and then move the menus under the names. Narrower windows
and phones list the teams below each other. `npm run lobby:large:browser` checks
text size, row height, reachability and the side-by-side teams.

Lobby passwords are case-sensitive, support up to 64 characters, and are
checked by the server on every join, including invite links. The server keeps
salted scrypt hashes in memory and never includes passwords in directory or
lobby frames. At most two derivations run at once (16 may queue, beyond that
admission closes with 1013), and a room refuses guesses for a minute after 8
wrong passwords. The client retains the password in memory for automatic reconnect;
it is not saved in preferences or invitation URLs.

Headless clients can join quick play from additional shells:

```bash
node tools/bot.mjs --name BotOne
```

The standard verification commands are:

```bash
npm run smoke        # base gameplay/protocol smoke
npm run lobby        # room lifecycle and lobby protocol smoke
npm run modes:lobby  # selected mode/map lobby and wire contracts
npm run modes:bots   # deterministic bot behavior in Fun, TDM, S&D, and Gun Game
npm test             # refactor/weapon/client contracts, gameplay, lobbies, bot modes
npm run refactor:test # hitbox equivalence and RIVET model fit, server contexts/terrain, FX budgets/cleanup, test-server isolation
npm run menus:test   # menu Back/Forward history, killhouse run overlay, scoreboard reveal rules
npm run container:smoke # HTTP + WebSocket check against BASE_URL or localhost
npm run browser:smoke   # connected touch-mode menu, play, input, pause, and quit flow
npm run browser:ui      # HUD/shop DOM mutation budgets and session input lifecycle
npm run wheel:test      # gesture order and device handoff
npm run wheel:browser   # pointer lock, keyboard, touch and simulated gamepad
npm run conquest:tank:browser # occupied tank, driving, terrain, views and exit
npm run blocks:browser  # rendered damage, break edges and reset
npm run duel:browser    # duel flow and duel scoreboard
npm run sniper:browser  # scoped sniper client flow
npm run weapons:blender:browser # Blender weapon templates and materials
node tools/client-refactor-test.mjs --browser # shell batching, pixels and GPU cleanup
npm run audio:mix       # actual sample + synth + echo + limiter browser render
```

Visual capture flows run without a multiplayer session and write ignored QA
artifacts under `.artifacts/`:

```bash
npm run maps:capture
npm run weapons:capture
npm run avatars:capture
npm run skybox:capture
npm run menus:design:capture
npm run gore:capture
npm run weapons:capture -- --weapon revolver
npm run weapons:capture -- --state scoped
npm run audio:audit
```

The weapon flow renders every gun in a fixed inspection range in three stable
states: `held`, fully aligned `scoped`/ADS, and `firing` with the real recoil,
muzzle flash, and heat shader advanced to a deterministic frame. The complete
run writes 30 PNGs plus `index.html` and `manifest.json` to
`.artifacts/weapon-renders/` for side-by-side visual review.
The avatar flow renders those same canonical models on remote-player bodies in
front, profile, firing, ADS-profile, crouched-profile, prone-profile and
swim-profile views, plus one representative ally-spectator shot and one
treading-water shot. The matrix is written to `.artifacts/avatar-renders/`.

`npm run weapons:icons` renders the weapon, throwable, gadget and Conquest
deployable icons from the live models in a muted headless browser
(`tools/render-hud-icon.mjs`).
The capture flows validate that each model still fits both the first-person view
and remote-avatar presentation.

`npm run audio:audit` checks the complete OGG and WAV inventory against the
game manifests, including the streamed beds, announcer packs, cosmetics and
mode-specific banks. It writes waveforms, spectrograms, metrics and a comparison
page to `.artifacts/audio-audit/current/`. A report must start within 15 ms
and a weapon reload contact within 30 ms. The six conventional families also
have a shared peak budget and a spectral order across their takes.

`npm run audio:test` exercises the game events, individual sound banks,
stereo positioning, underwater transitions, cleanup and fallback paths.
`npm run audio:mix` renders the production mix in Chromium's
`OfflineAudioContext`, including the master limiter and soft ceiling. It
measures timing, mixed RMS, peaks, clipping and tails. A 32-block collapse
checks the debris budget. A separate overload fills the positional pool and
checks priority. See [the listening guide](audio/listening.md) for a manual pass.

Automated browser sessions and captures mute their audio output.

The fast `npm test` suite runs on every push and pull request. Scheduled/manual
extended QA keeps audio, deterministic Chromium captures, and the built
container smoke separate so normal development does not inherit their runtime.

For deterministic manual menu QA, `?debug=1&ui=settings` opens the pause/settings
surface without requiring pointer lock, and `?debug=1&ui=wheel` force-opens the
radial weapon wheel the same way. Main and waiting-lobby
states remain reachable through their normal controls. The 3D scene is graded
through a bounded combat post-process with subtle detail recovery and
pain/panic feedback; DOM HUD stays untouched, and `?shader=off` exercises the
direct-render fallback.

The pause menu's left rail (title, match line, exits, notice, music) is meant to
fit without scrolling, with Conquest's RESPAWN as the third exit, from 568×320
landscape and 320×568 portrait up to desktop (`public/styles/session-menu.css`,
`tools/session-menu-design-test.mjs`). The match line leaves out the battlefield
size. Short screens put the music control on one row, tighten the exits and, at
toolbar heights (about 360 px), drop the multiplayer note. Beside the settings a
rail that is still too short scrolls rather than squashing a button. The live
Conquest board wraps a long callsign on a portrait phone instead of cutting off
VEH and REV.

## Multiplayer lifecycle

Every admitted client receives a JSON `welcome` carrying the authoritative
`gameMode` and `map`, immediately followed by exactly one binary frame for that
room's current map (`welcome.mapBytes` is its length). A client that sends
`mapCache` in its admission frame (the browser always does, even empty) gets a
V3 frame instead of the legacy serialization; see *Map frames and the map
cache* below. Room members also receive immutable full `lobbyState`
replacements after membership, settings, readiness, phase, or host changes.
Changing the waiting-room arena sends a `lobbyConfig` header with new spawn and
map metadata, then the replacement binary map, then `lobbyState`. Quick rooms remain live and bypass
the waiting UI.

- A created public room remains paused in `waiting`. Every human—including the
  host—must mark ready; bots never participate in readiness. Only the host can
  start, and Start remains gated until all humans are ready.
- Starting changes the room to `live`, attaches its bots, and starts its
  authoritative 60 Hz engine. A human may join a live public room later and
  receives that room's current, already-mutated map before gameplay begins.
  Combat bots fill at most eight total slots; late joins take an available bot
  when the mode permits takeover.
- If the host leaves, the earliest remaining human becomes host. When the last
  human leaves normally, the engine stops, bots are disposed, and the room/code
  is released. After an abnormal last-player disconnect, the room stays available
  for 30 seconds. The client retries connection up to six times (not after a
  server kick such as a karma ban, whose reason it shows). Reconnection is
  a fresh admission with the same name and code, so personal score, loadout and
  host ownership are not reserved; Quick Play re-enters matchmaking.
- Each room owns a fresh map-specific voxel world, `GameEngine`, mode
  controller, optional `BotManager`, and room-scoped broadcasts. Damage, chat,
  ticks, mode events, block deltas, and world mutations never cross room
  boundaries.
- Capacity is 32 participants per room (at most 16 per team), 16 active rooms
  per server process, and 256 WebSocket connections globally. Bots share room
  capacity and can be replaced by humans joining a live match. Duel remains
  limited to two humans and Bastion to four.

Malformed admission closes with code `4002`, an unknown invite with `4004`,
and a full room or 16-room exhaustion with `4005`; the server sends a JSON
`{t:'error',msg}` first.

### Map frames and the map cache

`shared/world/serialize.js` defines three map encodings: V1 (raw, small arenas),
V2 (run-length records, Frontier: 2.0 MB, about 0.5 MB after
`permessage-deflate`) and V3, the template frame:

```
'VB', 3, kind, fingerprint (8 bytes), uint32 template length, uint32 patch count,
[template: the map's pristine V1/V2 bytes], patch: (uint32 voxel index, uint8 block) ×n
```

Kind 0 carries the template, kind 1 only its fingerprint (`mapFingerprint`, two
32-bit hashes of the pristine bytes as 16 hex characters). The patch lists every
cell that differs from the template, so blocks destroyed or built before the join
are part of the world the client decodes; partial `blockDamage` still rides the
welcome. Template-backed world states keep the set of divergent cells
(`createStateApi`), so `world.mapFrame({ cached })` costs O(changed cells): a
join into a damaged Frontier no longer re-encodes 47 M voxels on the server
(about 60 ms of tick time per join on an M-series core, more on the production
vCPUs). The patch is written straight from that set (`encodeMapFrame({ cells,
blocks })`); with 200 k changed cells the template frame (3.0 MB) takes about
1.5 ms and the reference (1.0 MB) about 1 ms on an M-series core, under 0.5 ms
with a few thousand. A live match changes the world nearly every tick, so the
per-mutation frame cache rarely hits for a join; expect 2 to 3 times these
figures on the production vCPUs.

The admission frame's optional `mapCache` is a list of at most 8 fingerprints
the client holds. `lobby.js` `mapFrameFor` sends a reference when the room's
template is in that list and the template otherwise; a template sent on a
connection counts as held for later lobby map changes on it. Clients without
`mapCache` (older pages, the headless protocol tools) keep receiving V1/V2.

In the browser, `public/js/engine/map-cache.js` keeps every received template in
memory for the page and in Cache Storage (`vb-map-templates-v1`, newest 6,
both within `MAP_CACHE_BYTE_BUDGET` = 4 MB, enough for Frontier and Redrock Canyon
together, oldest evicted first, so a changed
Frontier generator's new template pushes the stale 2 MB one out; a page load
deletes entries past the budget without hashing them),
verifies each against its fingerprint when it arrives and when it is read back
(a damaged entry is dropped, never announced), and announces what it holds.
`deserializeWorld(frame, { resolveTemplate })` applies the patch to the cached
template. A reference the page cannot serve fails the boot and drops that
fingerprint, so the retry downloads the template.


## Bastion

Bastion (`bastion`) is cooperative linear defense for one to four humans on the
two PvE maps Reactor 9 (`reactor`, three stages) and Causeway (`causeway`, five
stages). Each stage has its own objective, enemy direction, defender points, supply
point, build zone and wave rows; clearing a hold stage pays a stage bonus and
regroups the team at the next line, and the final stage is a 150 s extraction
hold with a last-stand loop. Eight enemy tiers (runner, breacher, heavy, brute,
juggernaut, buggy, APC, walker) scale body, hitboxes and eye height with
`bodyScale`; vehicles are NPC rows with `npcVehicle` and a combat box that follow
the stage's vehicle route and ram destructibles. Between waves defenders build
sandbag lines, barricade walls (`BARRICADE` block 85), sentry turrets and ammo
crates through the ordinary buy frame, gated by the shared `canPlaceStructure`
rules and a per-stage budget (48 voxels, 2 turrets, 1 crate). Enemies breach
built cells through a second cost-weighted navigation field. The layout registry
`shared/world/bastion-layouts.js` feeds the policy, the engine's defender
collision and the client. Human admission stays separate from NPC simulation and
snapshots. Late joins wait for a break, and solo has one emergency return. The
active enemy caps are 6/9/10/10 for one to four players (vehicles 1/1/2/2). See
[the rules and implementation](pve-bastion.md).

Run `npm run bastion:test` for directed simulation on both maps and real WebSocket coverage.

## Game modes and maps

### Fun

Fun is a free-for-all with no teams, no score-limit reset, the complete
sixteen-weapon loadout, and a **1500 ms** respawn. Quick Play uses shared live Fun
rooms with join in progress and no ready gate.

### Team Deathmatch

Team Deathmatch assigns each player to the lower-population `alpha` or `bravo`
team, disables friendly fire, provides the complete sixteen-weapon loadout, and
uses team-specific spawn pools. Enemy kills increment the team score. The first
team to **40** wins; the result approval phase follows, then team and player
scores reset and everyone respawns, or the room moves to the map that won the vote.
Deaths respawn after **3000 ms** during the live phase.

### Search and Destroy

Search and Destroy assigns persistent `alpha`/`bravo` teams to attacker and
defender roles and disables friendly fire. Roles swap after **6 completed
rounds**; the first persistent team to **7 round wins** wins the match. Each
round is **10000 ms prep**, **90000 ms live**, followed by the result screen (see below). Players do
not respawn during a round; late joins during live spectate until the next
round.

After a round or match ends in Duel, TDM, Gun Game, S&D, or Bastion, the result
screen shows the final scoreboard and a **Continue** button. At least **40%**
of connected human players must approve, rounded up, before a **five-second**
server countdown starts. Bots do not count. Each player can approve once per
result, including dead players and spectators. Joins and disconnects update
the required count; if approval falls below it, the countdown is cancelled
and restarts with five seconds once enough players approve. Results preserve
players and scores from the round end even if someone leaves. The client sends
`{t: "continue", roundId}` using the token in `match.continuation`; the server
identifies the voter from the admitted socket and rejects old round tokens.

**The next map.** When a match is decided (not between S&D rounds, not in TTT or
Invasion), the footer offers up to three other maps the mode and the players fit
on, those the room has not played lately first, plus **Same map again**
(`shared/map-vote.js`). A click votes and approves in one:
`{t: "continue", roundId, map}`; it can be changed until the countdown ends. The
countdown is **ten seconds** here, and three once everybody has voted; most votes
win, on a tie the entry further left. `match.continuation` carries `maps` and
`mapVotes`. The room then goes back to `waiting` for a moment, sends every member
the new arena the way a lobby change does (`lobbyConfig` plus map frame) and
starts again (`LobbyManager._nextArena`): sockets, code, host, human teams, bots
and difficulties stay. The client releases the old arena and boots the new one
without a menu or a lobby (`Session._followToNextArena`, `PregameFlow.follow`).
Only clients that announce `mapVote: true` on admission can do that; with an older
page in the room the plain approval remains. If the new arena cannot be built, the
match goes on where it is.

S&D results **between rounds** do not wait for that vote. They continue on their
own after **6000 ms** (`MODE_RULES.snd.roundResultMs`, sent as
`match.continuation.autoMs`), shown as `NEXT ROUND IN` with the time left
draining along **Continue**. The same 40% vote skips the rest of the countdown,
at the earliest **1500 ms** after the round ended (`roundResultMinMs`), so a
jump key on the focused button cannot make the result flash past. A vote that
drops below quorum again restores the automatic deadline. The result of the
deciding round (match won) waits for the vote as described above.

One attacker carries the bomb. An attacker holds **E** inside A or B for
**3000 ms** to plant. A defender holds **E** within 2 world units for **5000 ms**
to defuse. A dropped bomb is picked up by an attacker within 1.4 units, and a
planted bomb explodes after **40000 ms**. Explosion, completed defuse,
elimination, then unplanted time expiry is the outcome priority; a planted bomb
keeps the round live after attacker elimination.

The plant and the defuse are animated from the row's `interaction`, which is
on every row (presentation only; see *Interaction animations* in
docs/conquest.md). The holder kneels and works the bomb in first and third
person, and the gun is stowed for the hold. The bomb lies where it was planted
or dropped (`public/js/fx/interact-props.js`), and its red LED blinks faster
as the fuse runs down (1 s, then 450 ms under 10 s, then 180 ms under 3 s).

The S&D economy starts at **800 credits** and caps at **16000**. A kill awards
300, a plant 300, and a round win 3250. Consecutive round losses award
1400/1900/2400/2900/3400. Press **B** during prep while alive to buy; buying
owns and refills the weapon:

| weapon | price |
|---|---:|
| revolver | 0 |
| knife | 500 |
| SMG | 1250 |
| shotgun | 1800 |
| SUDSBLASTER | 2200 |
| flamethrower | 2400 |
| rifle | 2700 |
| RIPTIDE | 3000 |
| DOPPLER | 3100 |
| LONGARC | 3500 |
| QV-6 QUARRY | 3500 |
| lance | 3800 |
| LMG | 4000 |
| HAVOC | 4300 |
| sniper | 4750 |
| minigun | 4800 |

Dead/new players begin the next round with the revolver. Round survivors retain
their purchases and remaining ammunition. Weapons cannot fire during prep.

The desktop armory shows all sixteen weapons at once as picture tiles in digit
order (`1`-`9`, `0`; the rest by click or Tab + Enter) with price, short class and
damage meter, plus an inspector for the hovered, focused or key-bought weapon
(damage, headshot, fire rate, ammunition, reload, falloff, close-range hits to
kill, and what a purchase leaves or still needs). The prep countdown at the top
turns red for the last three seconds. Every number comes from the shared weapon
rules (`public/js/ui/snd-armory.js`, `docs/design/wave-2026-12-05/hud-4-buymenu/`).

On touch the same armory is one screen of rows (picture, name, short class,
damage, price or `OWNED`) with that inspector beside them, below them in
portrait. A row tap only selects; nothing is bought until the inspector's confirm
button (`BUY`, `REFILL` or `EQUIP` with price and what is left) is tapped. One
row tap arms it for one order: it is inert after opening and again after every
purchase, because the server charges a repeat purchase in full even for a full
weapon. Digit keys still buy at once
(`docs/design/wave-2026-12-05/mobile-2-notes/`).

### Gun Game

Gun Game is a free-for-all with a **1500 ms** respawn. Every kill advances the
player through rifle, SMG, shotgun, sniper, LMG, F-4 FIRESTORM, rocket, LONGARC,
GV-4 RIPTIDE, SB-1 SUDSBLASTER, VOLTLANCE, revolver, M-6 FURNACE minigun, and finally the IRON PICK
pickaxe. A kill with the IRON PICK wins; a
**5000 ms** result phase follows before progression and scores reset.

### Training

Training runs on Killhouse with all ten weapons, nine range targets, and eight
course targets. Range targets respawn after 1200 ms. Course targets respawn
after 4000 ms during practice and stay cleared throughout a timed attempt.
Step onto the start pad to begin the four-stage course. Each cleared stage
opens its gate; crossing the finish records the time and personal best.

The room has one physical course and permits one timed runner at a time.
Other players can use the range while it is occupied, but cannot reset the
runner's gates or clear their course targets, and their run overlay reads
**COURSE IN USE** until it is free. Returning to the start restarts the
attempt. Death or disconnect releases the course for the next runner. No spawn
point lies on the start pad, so respawning never starts a run.

### Records

`shared/records.js` lists the boards and how each one is ordered: `killhouse`,
`invasion-<difficulty>` and `yard-<job>`. `server/records.js` keeps the best
result and the best result of the ISO week (UTC) of every player, up to 5000
players a board.

- **Killhouse** results come from the server's own `run_finish` event, **Invasion**
  waves from the same judgement that books a survived wave in the career
  (`InvasionCareer.onWave`). Neither can be sent by a client.
- **Yard** results come from the browser, because West Quay has no server match.
  `yardResult()` refuses what no hammer can do (too few swings, faster than the
  swing, off the mark), and `POST /api/records/yard` takes 60 jobs in ten minutes
  from one player. That stops nonsense, not a determined cheat. Do not hand out
  rewards for these boards.
- `GET /api/records?period=all|week` returns the first ten of every board and the
  caller's own place. `?lobby=1` compares only the careers in the caller's room.
- A player is stored and compared as a hash of the career identity, because a
  guest's identity is the secret in its cookie. Registering moves a guest's
  results to the account.
- Results are written behind to `records.json` in `VB_DATA_DIR`, or to the table
  `vb_records` (migration 6). A server from before migration 6 refuses to open a
  database that has it. A failed save is repeated with the next one and
  never stops a match or a career reward. A damaged `records.json` is put aside
  as `records.json.damaged-<time>`.

The page (`public/js/ui/records-page.js`, design in `docs/design/nine/`) loads on
the first click. `npm run records:test` covers boards, routes and saving.

### Trouble in Terrorist Town: traitor traps

Traitor traps are Garry's-Mod-style wall buttons that only living traitors
can press during the live phase. They are pure data in
`shared/world/traps.js` (`MAP_TRAPS[mapId]`, mirrored as `meta.traps`):
`{id, name, detail, button:{x,y,z,face}, uses?|cooldownMs?, effect}`. `button`
is the integer standing cell in front of the wall the plate hangs on (`face`
is `x-|x+|z-|z+`); a trap with `uses` is spent after that many presses, one
with `cooldownMs` re-arms after the pause. Effect kinds, all run by
`server/modes/ttt-traps.js`:

| kind | fields | behaviour |
|---|---|---|
| `explosion` | `x,y,z,radius,damage,terrainRadius,terrainPower,maxDestroyedBlocks` | owner-less blast through `ProjectileSystem.explode` (`projectileExplode` event with `type:'trap'`, terrain carving) |
| `lava` / `flood` | `region,durationMs` | air cells of the inclusive voxel box become `MC_LAVA`/`MC_WATER`, restored after the duration |
| `door_lock` | `region,durationMs` | air cells become `MC_IRON` (cells a living body occupies are skipped), restored after the duration |
| `collapse` | `region,durationMs` | solid non-bedrock cells become air, restored when no body stands in them |
| `electrify` | `regions,durationMs,damage,intervalMs` | feet inside any box take `damage` every `intervalMs` |
| `gas` | `fields,region,durationMs,damage,intervalMs` | smoke fields (`smoke-trap-N`, authored radius) plus the same damage volume |
| `fire` | `points,durationMs` | molotov ground fire ignited at each point, expiry stretched to `durationMs` |

Every block change goes through `pushBlockDelta`, so clients receive the
normal `tick.blocks` deltas and remesh; a round end (`post`) reverts all
changes at once and re-arms the buttons. Trap damage is world damage: hits,
kills and corpses carry the weapon key `trap` and never the traitor. A
traitor within 1.6 m of a button (`TRAP_RULES.useRange`) triggers it with the
interact key (server-side edge on `keys.interact`) or with the buy request
`ttt:trap:<id>`; innocents, dead players, other phases, range, cooldown and
spent uses are refused silently. The traitor's private `ttt.traps` roster
lists every button with `state` (`ready|cooldown|used`), `cooldown` seconds
and `uses`; innocents receive no roster. Clients draw a pulsing emissive
plate on the wall for traitors only (`public/js/engine/ttt-traps.js`), show a
`[E] Falle: …` prompt in range, list the roster in the TTT controls and in the
traitor shop, and play the alarm cue at the effect origin for everyone when a
`trap` event arrives (explosions keep their own blast sound). Traitor bots
walk to a ready button within 28 m and press it when an innocent stands inside
its effect (`trapEffectContains`).

Authored traps (button standing cell → effect):

| map | trap | button | effect |
|---|---|---|---|
| `minecraft_b5` | TNT (1 use) | 59,43,57 (T room, south wall) | explosion at 45.5,51.2,27.5 (mine station), r 8, 140 dmg |
| `minecraft_b5` | Lava Flood (1 use) | 59,43,51 (T room, INCINERATOR wall) | lava over the village square x 66–75, z 24–33, y 42 for 8 s |
| `minecraft_b5` | Lockdown (45 s) | 59,43,56 (T room, west wall) | iron in the corridor gap x 57–58, y 43–44, z 54 for 20 s |
| `waterworld` | Pool Shock (60 s) | 193,11,10 (traitor hall, east wall) | electrify the east pool x 146–190, y 2–8.5, z 34–66 for 12 s |
| `waterworld` | Chlorine Leak (50 s) | 185,11,24 (traitor hall, west wall) | smoke at 156.5/170.5/184.5, 11, 30.5 plus damage on the deck x 146–194, z 26–34 for 14 s |
| `waterworld` | Tester Sabotage (40 s) | 183,11,22 (teleport antechamber) | electrify both flume tester volumes for 25 s |
| `foundry` | Forge Tap (1 use) | 28,13,77 (South Tower) | lava on the North Forge floor x 56–64, y 14, z 23–29 for 8 s |
| `foundry` | Crane Charge (1 use) | 24,13,76 (South Tower) | explosion at 65.5,14.8,46.5 (Center Crane), r 8, 130 dmg |
| `foundry` | Tower Lockdown (45 s) | 28,13,79 (South Tower) | iron in the tower doorway 26, y 12–14, 75 for 20 s |
| `nuketown` | Bus Bomb (1 use) | 75,16,50 (moving truck) | explosion inside the school bus at 55.5,17,44.5, r 7, 130 dmg |
| `nuketown` | Fallout (50 s) | 75,16,54 (moving truck) | smoke at 46.5/64.5/82.5, 15, 39.5 plus damage on the street x 40–89, z 36–41.5 for 14 s |
| `nuketown` | Gas Main (40 s) | 85,16,50 (moving truck) | ground fire on the yellow house porch at 60.5,15,58.5 for 12 s |
| `bikini_bottom` | Grill Fire (1 use) | 21,16,38 (Krusty Krab kitchen, back wall) | ground fire at 23.5/27.5/24.5, 15.05, 44.5/47.5/51.5 in the dining room (site A) for 12 s |
| `bikini_bottom` | High Tide (45 s) | 36,15,69 (lifeguard hut) | flood the Goo Lagoon beach x 37–45, y 15–16, z 71–80 for 8 s |
| `bikini_bottom` | Jelly Sting (40 s) | 95,15,74 (Treedome drum) | electrify the Jellyfish Fields x 96–112, y 14.5–17, z 68–81 for 10 s, 7 dmg every 450 ms |

`node tools/ttt-traps-test.mjs` (part of `npm run ttt:test`) checks every
button on every map (solid floor, air at feet and body, a solid wall behind
the plate, connectivity to the spawn set, effects inside the world and off the
button) and drives a real engine through role, phase and range gating, uses,
cooldowns, block restore, damage volumes, smoke and fire fields, private
state, round reset and bot presses.

### Map compatibility

Harbor, Canyon and Causeway are 192 × 144 × 40 voxels; Minecraft B5 is 128 × 96 × 88 so the Nether fits under the island; Waterworld is 200 × 188 × 36, the whole leisure centre and its foyer at 32 Source units per voxel. Existing maps retain 128 × 96 × 40 dimensions. Binary world headers carry each map's actual dimensions; voxel indices, chunk counts, projectile bounds and spawn pools use those dimensions.

| map id | modes | identity |
|---|---|---|
| `harbor` | Fun, Chaos, TDM, S&D, Gun Game | large cargo dock with permeable warehouses, container lanes and a central crane |
| `canyon` | Fun, Chaos, TDM, S&D, Gun Game | large dry river arena with mesas, ruins and aqueduct arches |
| `reactor` | Bastion | staged core defense: North Gate pump, reactor ring and Service Bay extraction behind three shielded ingress galleries with destructible courtyard cover |
| `causeway` | Bastion | linear five-objective causeway with alternating side breaches and a vehicle road |
| `foundry` | Fun, TDM, S&D, Gun Game | industrial Foundry with A/B sites |
| `depot` | Fun, TDM, Gun Game | Depot 07, a point-symmetric rail goods yard (`docs/maps/depot.md`): signal box, two freight tracks, goods sheds, container yards under gantry cranes |
| `citadel` | Fun, TDM, S&D, Gun Game | Citadel with Courtyard A and elevated Compound B |
| `solstice` | Fun, TDM, S&D, Gun Game | desert solar observatory with a biodome, heliostat ring, and turbine hall |
| `caldera` | Fun, TDM, S&D, Gun Game | volcanic caldera with Obsidian Gate A and elevated Ember Refinery B |
| `nuketown` | Fun, Chaos Lab, TDM, S&D, Gun Game | furnished houses, school bus, moving truck and backyard routes |
| `dust2` | Fun, Chaos Lab, TDM, S&D, Gun Game | Long A, Short/Catwalk, Mid Doors, B Tunnels and raised A site |
| `killhouse` | Training | weapon-test firing range with respawning dummies and a timed 4-stage killhouse course |
| `minecraft_b5` | Fun, TTT, 1v1, Chaos Lab, TDM, Gun Game | block-for-block replica of `ttt_minecraft_b5` (`docs/maps/minecraft-b5.md`): island village, lighthouse, mine rails, swimmable ocean, working Nether portals and the Nether below |
| `waterworld` | Fun, TTT, 1v1, Chaos Lab, TDM, Gun Game | block-for-block replica of `ttt_waterworld` (`docs/maps/waterworld.md`): Leith Waterworld leisure pools, rideable flumes with the tester volumes, changing rooms, cafe mezzanine, traitor room teleport and the glass foyer |
| `bikini_bottom` | Fun, TTT, 1v1, Chaos Lab, TDM, S&D, Gun Game | original undersea town inspired by the cartoon (`docs/maps/bikini-bottom.md`): Krusty Krab (A) versus the raised Chum Bucket (B), Conch Street houses, a boating school whose flume shoots riders into Goo Lagoon, Treedome and Jellyfish Fields |

## Mode-specific HUD and scoreboards

The top summary and Tab scoreboard use each mode's own rules:

| Mode | Live summary | Scoreboard |
| --- | --- | --- |
| Free-for-All | Your rank and kills | Rank, player, kills, deaths |
| Team Deathmatch | Team scores and first-to-40 target | Separate team tables with kills and deaths |
| Search & Destroy | Round, clock/fuse, team rounds, attack/defend roles, remaining lives | Separate team tables with kills, deaths, alive/out, and bomb carrier |
| Gun Game | Current weapon level out of ten | Ranked weapon progression and weapon names |
| Training | The existing course HUD | Participants, without competitive counters |

Clocks only appear in the S&D match summary. Final-result countdowns and Training
run timing remain with their respective overlays. The compass and permanent
roster cards are omitted; S&D keeps a compact remaining-lives strip on desktop.

In TTT a role chip (`public/js/ui/ttt-controls.js`) shows the role, objective,
karma and damage factor from the player's own wire row. A dead player or late
joiner keeps the chip as `SPECTATOR · Wait for the next round` with karma and
damage factor, without any action prompt or body report; the shared spectator
card still names the followed player. A death during preparation is undone at the
round start, so there the chip says `Wait for the round to start` and the card
`ROUND STARTING`. The chip is hidden during the death cut and after the round.
A mid-round joiner has no death on his row, so like a held Conquest body he gets
no death cut and no `ELIMINATED` note (`public/js/main.js`).

## Controls

| input | action |
|---|---|
| `WASD` | move (`Shift` sprint); `W` / `S` climb up / down while touching a ladder |
| `Shift` while stationary | steady yourself while aiming until the finite breath budget is spent |
| `Space` | jump; press again in midair to grab a reachable ledge; climb up while touching a ladder |
| `Ctrl` / `C` | crouch; climb down while touching a ladder |
| `X` | toggle prone: 0.65 s to lie down, 0.8 s to stand up; crawl at 1.15 m/s; no jumping or sprinting until upright |
| mouse1 / mouse2 | fire / ADS (`F` also aims; ADS is hold or toggle per the settings panel, toggle by default on trackpads) |
| `Z` | scope zoom step (sniper 5× ↔ 2.5×, RX-8 launcher sight 2.5× ↔ 1.5×) |
| `R` | reload; shotgun shells seat one at a time and firing interrupts the load. With the GV-4 RIPTIDE, `R` never reloads: it turns every disc still on its out leg home at once |
| hold/release `G` | charge and throw the selected throwable; longer holds throw farther, and a frag cooks while held (hold past the fuse and it goes off in your hand) |
| `H`, or wheel while holding `G` | cycle the throwable: M-4 FRAG (2), LIMPET CHARGE (1, sticks to walls and players), PULSE SHOCK (2, impact concussion), MOLOTOV COCKTAIL (1, ground fire) |
| mouse1 with the LONGARC | automatic coilgun; every bolt ricochets off one wall |
| hold/release mouse1 with the VOLTLANCE | charge the rail-lance; release fires a lance that spears up to six enemies on the line, and only a full charge crosses up to two walls |
| mouse1 with the GV-4 RIPTIDE | throw a magenta disc; it cuts out for 550 ms (or to its first wall), loops back and is caught to reload. Two discs; with both out the launcher is empty. A disc that hits a wall on the way home sticks there: walk over it or wait 4 s for a replacement |
| mouse1 with the IRON PICK | hold to mine nearby blocks; harder materials require more swings. No ammo or reload. Hits on players: 2.5x backstab, 1.5x crit while falling, every hit shoves the victim and a sprinting hit knocks it back hard |
| `1-9` / `0` / wheel | weapon slots (`1-9` and `0` also pick directly while the weapon wheel is open) |
| hold `Q` / `E` | lean left / right: the upper body rolls about the hips so head and weapon peek ~0.3 m past cover (0.22 s in or out); walls limit it, and a forward sprint, prone, swimming, vaulting or ladders hold you upright. The leaned head is a real target and shots leave from the leaned eye |
| `Q` / `E` while dead | previous / next spectator target |
| hold `K` / middle mouse | open the radial weapon wheel: aim freezes, mouse motion points at a segment, scroll steps through weapons (inside a pointed category, through its weapons), releasing the held control or clicking equips, and a centered release, `Esc`, or right mouse cancels. It lists only carried weapons with magazine / spare ammo; more than eight are grouped into eight categories (RIFLES, CLOSE, PRECISION, HEAVY, LAUNCHERS, SPECIAL, SIDEARM, MELEE) whose weapons show in a tray beside the ring. A flick past the outer ring equips at once only on a one-weapon segment |
| `T` | hold S&D interaction |
| arrow keys while dead | previous / next spectator target |
| `B` | open/close the S&D buy menu |
| `Tab` | scoreboard |
| `Escape` | close an overlay, or open settings / resume / quit to main menu |

A standard-mapping gamepad works alongside the keyboard once the match is live:
left stick moves (`L3` sprints, full deflection auto-sprints), right stick aims
with a dead zone and expo curve, `RT` fires, `LT` aims, `A` jumps, `B` taps to
toggle crouch or holds, `X` reloads, a quick `Y` tap swaps or — while `RB`
grenade is held — cycles the throwable, holding `Y` opens the radial weapon
wheel (the right stick points at a segment, d-pad up/down steps through weapons,
`RT` equips, `B` or `Y` again cancels), `LB` returns to the previous weapon, `RB` holds a
grenade charge, `R3` steps scope zoom, the d-pad cycles
slots (up/down), holds the S&D interaction (left) and opens the armory (right),
`Back` shows the scoreboard, and `Start` pauses. Look Sensitivity scales mouse,
controller and touch look together. Gamepad Base Speed sets the full-stick turn rate
in radians per second at the default Look Sensitivity of 3.0; raising Look
Sensitivity to 6.0 doubles that rate. Both preferences persist across sessions.
These controls and aim assist live in the settings panel; aim
assist only ever slows pad and touch look near a visible enemy and never
touches a mouse.

Trackpads are detected from their scroll stream (or forced under Pointing
Device in settings): look runs 2.4× hotter with a light two-frame smoothing,
two-finger scrolling steps one weapon per flick instead of racing through the
roster, and ADS defaults to toggle so nothing needs to be held with a second
finger. Pointer lock requests raw (unaccelerated) mouse deltas where the
browser offers them. Clicking into desktop play also requests fullscreen.
While gameplay owns the pointer in fullscreen, supported browsers are asked to
capture the game keys through Keyboard Lock, including W with Ctrl or Command.
Game key events cancel browser defaults during play. Escape remains available
to exit, and keyboard capture is released on pause, pointer/fullscreen loss, or
teardown. Browsers may deny or not support capture; C is also available for
crouching without holding Ctrl.

On touch/coarse-pointer devices, the game runs without pointer lock. The left
stick follows your thumb and auto-sprints at its outer edge. Drag the screen to
aim, or drag FIRE to aim while shooting. AIM and CROUCH support tapping to toggle
or holding. JUMP and FIRE stay near the right thumb, with CROUCH and MELEE (the
quick pickaxe hit) in the next column; LOAD appears when you can reload. The ammo
panel is the weapon control: tap it for the next weapon, drag it down for the
previous one (the pressed card names the drag and confirms it), or hold it to open
the weapon wheel. Lift and the wheel stays open. Touch a single item to select
it or move through a group to one of the cards. Releasing on a group opens
its tray. Tap a card or tap the same group again to confirm.
Tap the centre to cancel. USE appears during live S&D rounds and BUY during
S&D prep. Pause stays in the upper-left corner. Controls disappear while dead,
spectating, or in a menu.

The wheel keeps input in order even when the press and release arrive in
one frame. Only the initiating device can complete the gesture. Selection is
separate from the equipped item. Before a selection takes effect the session
checks the current seat, mode, player and list of available items. See the
[design comparisons](design/armory-v3/README.md) for all three layouts.

The mobile HUD keeps health, ammo, match status, and objectives. Extra grenade,
prone, lean and zoom touch controls are omitted. CROUCH and MELEE show only on foot,
MELEE only while attacking is allowed; a latched crouch stays down while the wheel,
grenade pouch or scoreboard is up. A tap on the aim
surface never fires. There are no automatic fullscreen or rotation requests,
rotation banners, or vibration effects. Settings retain control size, handedness,
and look sensitivity. All three sizes keep touch targets at least 44 pixels and
support portrait and landscape. On landscape screens up to 332 px high (568x320)
LARGE takes 66 px FIRE and 48 px buttons, because its full stack reached the pause
button and the top cards. Append `?touch=1` for desktop QA.

Tapping the match header (or the Titanfall / Conquest score bar) opens the
scoreboard; X or any tap closes it. Its title and column labels stay on top while
it scrolls, and the cards behind it hide. The touch kill feed shows two rows with
weapon icons in the top-right corner. A destroyed vehicle reads as hull icon, red
cross and crew count (`+2`); narrow phones drop the type name. Bastion on screens
up to 760 px wide shows one row below its header.

On-screen prompts follow the device in use: an active pad, then touch, then the
keyboard (`hintDevice` / `promptLabel` in `public/js/keybindings.js`; write new
prompts through them instead of calling `bindingLabel` alone). Touch prompts name
the on-screen button or nothing: the killcam shows only SKIP REPLAY, the spectator
card PREV and NEXT (only while there is someone to cycle to), and the pause rail
no ESC line. The KEYBOARD settings tab stays hidden on touch devices until a
hardware key is pressed. The LOAD button turns into ROTATE in Bastion build mode
and into RETURN while a RIPTIDE disc is on its out leg.

## The guns

| gun | mode | rate | ammo | feel identity |
|---|---:|---:|---:|---|
| **VK-77 RAPTOR** rifle | automatic | 660 rpm | 30 + 6 mags | climbing-descent burst cadence, amber rail accents |
| **HORNET SMG** | automatic | 900 rpm | 36 + 6 mags | fast springy low-kick spray, tan polymer |
| **M-DOCK 12** shotgun | pump | 90 rpm | 7 + 6 mags | tight ADS buckshot, firm pump shove, staged clack-clack |
| **LONGSHOT MK-II** bolt sniper | bolt | 42 rpm | 5 + 6 mags | 5× full-screen optic, rotary long-throw bolt, canyon echo crack; the round flies at 460 m/s with drop (zeroed 100 m, see *Sniper ballistics*) |
| **BASTION LMG** | automatic | 720 rpm | 60 + 4 mags | heavy sustained fire and the slowest viewmodel settling |
| **IRONCLAD .44** revolver | semi-automatic | 300 rpm | 6 + 8 mags | high-damage precision sidearm with fast handling |
| **LN-03 LONGARC** | automatic | 300 rpm | 8 + 6 mags | coilgun: every bolt ricochets off one wall — bolts never pierce bodies or terrain and fizzle once the reflection runs out |
| **RX-8 HAVOC** | semi-automatic | 45 rpm | 1 + 5 tubes | slow authoritative rocket (42 m/s, 2.4 m/s² drop) with splash, terrain carve, direct-hit bonus, and a self-knockback tuned for rocket jumps; 2.5× launcher sight with rangefinder and drop ladder (see *RX-8 launcher sight*) |
| **CL-9 VOLTLANCE** | charge (hold/release) | 100 rpm | 4 + 5 mags | siege rail-lance: a tap flings a weak dart, a charged lance spears up to six enemies on the line with 0.9-per-body falloff, and only a full charge crosses up to two walls decaying 0.72 per wall; rising cell whine and violet lance glow |
| **IRON PICK** | melee | 120 rpm | no ammo — swings are free | iron pickaxe: material-dependent mining with cracks and block debris; hits deal 58 (46.4 after scale), Minecraft-style falling crits ×1.5 (69.6 — crit + hit kills), 2.5x backstabs (116, lethal), a ~1 m shove on every hit and a ~2.6 m sprint knockback (`shared/melee.js`); bots close in, sprint and hop for crits |
| **GV-4 RIPTIDE** | semi-automatic throw | 150 rpm | 2 discs, reloaded by catching | disc launcher: a toothed magenta disc cuts out 34 m/s, bending gently onto a body just off its line, loops home at 30 m/s and pierces up to three bodies on each leg (out 43.2, back 57.6 after scale, head ×1.5); `R` turns discs home early; wall-stuck discs are picked up or fabricated after 4 s. No reach past about 20 m (`docs/weapon-design/glaive.md`) |
| **SB-1 SUDSBLASTER** | charge (tap or hold/release) | 300 rpm | 12 + 4 tanks | bubble launcher: a tap fires a fast Soap Shot (35.2 after scale, three kill; 3.0 m forgiving splash), a 0.6 s hold blows a Big Bubble (68 direct, 4.2 m splash, strong upward shove) that pops on any enemy within 0.8 m of its film and lets go on its own at 1.5 s. Drag bleeds every bubble toward a terminal rise, so shots hook upward and nothing flies past about 27 m. Pops splash, shove upward and soak (×0.6 move speed, ×1.25 damage from the next bubble pop); they never damage terrain or their owner. Enemy bullets pop bubbles in flight; a Big Bubble takes two (`docs/weapon-design/bubble.md`) |
| **[QV-6 QUARRY](weapon-design/quarry.md)** | charge (tap or hold/release) | 150 rpm | 6 cells + 4 packs | Tap for a 35.2-damage pressure ring. Hold for 0.4 s over visible cover within 18 m to extract a block, aim and release. A block deals 65.6 to 92.8 body damage depending on material. The hold ends automatically after 5 s. |

Gun timing lives in `public/js/guns/defs.js` (timer table per weapon); shared
ballistics/damage in `shared/combatmath.js`; the LONGARC's bouncing bolts in
`shared/bolt-rules.js`; the RIPTIDE discs in `shared/glaive-rules.js`; the SUDSBLASTER bubbles in
`shared/bubble-rules.js` and the QUARRY in `shared/quarry-rules.js`. Authoritative resolve in
`server/game.js`. The server re-samples every shot's spread cone itself from
your reported view angles — client damage claims are never trusted.

## Feel and settings
Weapon mass is part of the shared definition: rifle 3.4 kg, SMG 2.3 kg,
shotgun 3.6 kg, sniper 5.2 kg, LMG 8.4 kg, revolver 1.4 kg, longarc 4.1 kg,
rocket 9.6 kg, lance 3.8 kg, knife 0.9 kg, minigun 11.8 kg, flamethrower 5.8 kg,
RIPTIDE 3.1 kg and SUDSBLASTER 2.6 kg. Mouse aim and
server authority remain immediate. The procedural gun owns a separate angular
orientation with weight-limited speed and acceleration, so heavier weapons trail
farther during a turn and settle more slowly after the mouse has stopped.

In first person, the legs, carried weapon and footstep sound follow the same
stride. Each boot samples the floor beneath it. On landing, the downward speed
at contact sets the knee bend, weapon settle and strength of the surface sound.
The horizon and aim stay steady.

Remote carriers hold the IRON PICK low and swing it as a side-arm cut from outside
the right shoulder, across the chest, to low on the left (`pickaxeRemoteSwing` in
`public/js/guns/pickaxe-swing.js`). The pick stays under the chin throughout: the
fist rides right of and ahead of the face, so a raised pick would hide the face
from viewers on that side. Aiming down brings the fist up to the throat, so the
cut then ends out to the right instead of crossing the chest.
`tools/avatar-motion-test.mjs` checks the height through the whole swing, the
chest clearance while aiming down, and that going prone mid-swing turns the head
without a jump. This is presentation only; the first-person swing, hit
zones and melee rules do not depend on it.

For infantry gunfire in a live match, the local firing animation starts on the
trigger pull. Wall particles and their associated audio use the contact point
and material from the server, including when a hit destroys the block.

Swimming animates from the authoritative `swimming` snapshot flag plus
`grounded` and `moveSpeed`: floating (swimming without touching the bottom)
blends over ~0.5 s into a swim pose, while wading in shallow water keeps the
walk. `shared/player-stance.js` (`SWIM`, `stepSwim`, `swimCycle`) drives both
bodies. Third-person avatars lean the torso and hips forward, lift the chin,
trail the legs with an alternating flutter kick whose rate follows the stroke
effort, and carry the weapon low and canted with both hands; treading water is
near-upright with a gentle bob and quiet legs, and aiming lifts the gun back to
the sight line. Crouch (the dive input) and prone keep their hitbox-backed
stances underneath. Combat hitboxes deliberately stay in the upright stance
(lag-compensated shots replay poses without the swim flag), so every swim angle
is sized to the standing zone envelope and `tools/hitbox-model-test.mjs` checks
the whole stroke cycle against the RIVET geometry. The first-person body uses
the same cycle with wider angles; `npm run avatars:capture -- --view swim-profile`
(plus `swim-tread`) renders the poses for review.

Incoming hits and nearby
unobstructed enemy shots or explosions build panic; health damage builds pain.
Armor absorbs wounds while retaining a smaller impact cue. Panic recovers fully
at any health, and the pain floor is only 9% at 25 HP. Shared condition rules
keep prediction and authority consistent, with smaller condition spread penalties.
Panic mainly appears as breathing sway and a peripheral pulse; pain produces a
brief directional sting and grunt. The center view and crosshair remain clear.

While grounded and stationary, aim and hold Shift to steady yourself for up to
2.4 seconds and recover panic faster. Crouching improves recovery further.
Movement, jumping, reloading, deployment, and grenade handling cancel the action.
Exhausted breath needs release and recovery before reuse. The server owns the
reserve and sends it with snapshots so the local budget stays synchronized.
Pain and panic meters can be enabled in settings. Reduced motion defaults to the
OS preference, can be overridden in the accessibility settings, and persists as
`vb-display-reducedMotion`. It changes cosmetic motion without changing aim rules.

Near misses are capped and rate-limited, with a slowly replenishing shared
suppression budget. Repeated fire cannot permanently lock panic. Solid cover
blocks suppression, and direct hits do not also receive near-miss panic.

Weapon handling also follows Panic/Pain: reaches hesitate and recover before
their contact, hands regrip during reloads and manual cycles, and pain adds a
small guarded pose. A stable action variant avoids frame-dependent random
motion. Ammo, reload completion and timed mechanical contacts keep their
existing authority. Interruptions restore weapon parts safely and blend the
remaining pose home. Reduced motion removes this added choreography.

Environmental audio reads the live voxels through `shared/world-acoustics.js`.
Material and wall thickness attenuate and filter positional sounds; nearby
openings can redirect their apparent arrival. Bounded probes estimate open
space, rooms and tunnels, driving three shared room responses in WebAudio.
Destroyed or replaced blocks invalidate those estimates after their server
snapshot is applied, including voices that are already playing. Surface chips
do not change the acoustic opening until the voxel is actually removed.
Under load, unfinished paths resume with a fixed work budget; new unknown
paths wait silently instead of bypassing walls.
This is a bounded acoustic approximation, not a full wave simulation.
The ordinary HRTF/distance mix and existing Conquest arrival delays remain in
use. UI/music stay dry; local gunshots and footsteps gain room response without
attenuating their direct sound. Match teardown clears room tails and caches.

`npm run stress:test` and `npm run acoustics:test` cover the motion, geometry
and audio graph. `npm run stress-acoustics:browser` starts an isolated real
server, damages the player and destroys a wall through production simulation,
and records live WebAudio plus gameplay screenshots under
`.artifacts/stress-acoustics/`.
For visual QA on macOS, use a full installed Chromium browser with
`VB_BROWSER="/path/to/browser-executable" VB_LIVE_HEADED=1 npm run stress-acoustics:browser`.
The headed run also captures calm/stressed reload videos. Some headless
builds render too slowly for reliable live input and transient-event capture.

Scoped weapons (the stock sniper, or any 2× or stronger attachment optic) enter
their circular full-screen optic at 72% ADS, where the spread cone has already
settled and below which kills count as no-scopes. The outside
mask is opaque and the reticle is first-focal-plane: lead dots every 2 mil
along the horizontal wire and, for the sniper, a bullet-drop ladder under the
centre (marks at 150–500 m, numerals at 200/300/400/500 m, `ZERO 100 M`), all
scaled to one milliradian of the live field of view so they stay true at 5×,
2.5× or a 10× precision scope (`public/js/ui/sniper-scope.js`);
the first-person weapon hides only while fully scoped.

### RX-8 launcher sight

The RX-8 HAVOC's factory sight is a 2.5× scoped optic (`WEAPONS.rocket.scoped`,
`zoom: 2.5`; `Z` steps to 1.5×), so ADS past 72 % enters the same tube as the
sniper with its own reticle (`scopeReticleKind`, class `launcher-sight`): an
amber aim chevron on the line of sight and a drop ladder of bars at 50, 100 and
150 m. Each bar sits at the elevation that puts the rocket back on the sight line
at that range, from the authoritative launch and integrator (`rocketLaunch` /
`stepRocket`, 42 m/s, 2.4 m/s², muzzle 0.16 m under the eye, one step per
60 Hz tick): `rocketSightMarks` in `shared/rocket-rules.js` gives 37 mil at 50 m
(a centre hold falls 1.8 m), 70 mil at 100 m (6.9 m) and 104 mil at 150 m
(15.4 m). The rocket self-destructs after 4 s, about 167 m on a level line, so
the 200 m bar is left out. Bars are as wide as a tank hull (3.9 m) at their
range, a stadia check against the readout. Like the rifle marks they are mil
counts times `--scope-mil`, so a bolt-on 2× tube or the 1.5× step stays true.
The reflex optic keeps the open 1.15× sight without the overlay.

The rangefinder readout (lower left of the chevron) shows the distance to the
solid block, hull (shared hull boxes, live or solid wreck, never the shooter's
own) or standing body under the aim point, `---` past 300 m or into open sky,
and flags readings past the rocket's reach as OUT OF REACH. The world cast is
`WorldView.pickSolidRay`, which passes water like the server's rocket cast.
`LauncherRangefinder` (`public/js/ui/launcher-rangefinder.js`, sampled from
`main.js` at 10 Hz only while the sight is up) also keeps the last return for 3 s
(RANGE · HELD) because a held-over aim usually looks past the target, and flies
the shared integrator against terrain and hulls for a green impact diamond where
the rocket would end (dashed amber for a self-destruct in the air). The killcam
replays the reticle without a reading. Bots are unchanged: they already aim
rockets with the same speed, gravity and lifetime (`ballisticAim`).
`node tools/rocket-sight-test.mjs` (in `weapons:feel:test`) checks the marks
against the integrator, the reach, the rangefinder (water, hulls, bodies, out of
range, throttle and memory), the impact estimate and the HUD wiring.

### Sniper ballistics

The LONGSHOT MK-II no longer hits instantly: `WEAPONS.sniper.ballistic`
(`{ speed: 460, gravity: 13, zeroM: 100, maxFlightS: 3 }`) and
`shared/bullet-ballistics.js` define one drag-free arc used by the server,
the streak, the scope ladder and the bots. The bore is tilted up by the zero
angle, so the round crosses the sight line at 100 m and the drop below it grows
linearly in mil: holdover 1.5 mil at 150 m (23 cm), 3.1 at 200 m, 4.6 at 250 m
(1.15 m), 6.1 at 300 m, 9.2 at 400 m; it rides 8 cm high at 50 m. Flight
time is 0.11 s at 50 m and 0.54 s at 250 m, so movers need lead (a 4.4 m/s
strafer at 250 m: about 2.4 m). Damage falloff, headshots, wall penetration,
ricochets, hulls, claymores and bubbles are unchanged: the round walks the same
contact code as hitscan (`walkRoundLeg` in `server/sim/combat.js`), one chord
of its arc per tick.

Authority and lag compensation: the firing tick flies the first 1/60 s
(7.7 m, so close shots land in the same tick as before), the room's
`flyingRounds` list carries the rest and `stepFlyingRounds` advances it once per
tick before new shots. Every chord tests bodies rewound by the shooter's view
age captured at the trigger, so at flight time τ the round meets each body where
the shooter's screen showed it τ after the shot, which is where the local
streak flies. Bots shoot the live world as with hitscan. A round ends on a stop,
after 3 s, below the world or when its shooter leaves; it then publishes one
`bullet` event (`{id, w, paths, hitVictims?}`, segments cut at contacts and
every 0.125 s) that ends the clients' streak where authority stopped it, draws
penetration or ricochet legs, plays the flyby crack and applies suppression.
The `shoot` event of a flying round carries no `paths`. A sphere broad phase in
`nearestVictim` keeps a chord at about 8 µs with 64 bodies.

The streak (`TracerFX.launchRound`) rides the same arc from the visible barrel,
easing onto the true path over 30 m, and dusts the wall when it arrives.
`Session` subscribes `bullet` with the other gameplay kinds and `CombatFeedback`
settles it (`TracerFX.settleRound`); the viewer's own predicted round has no
shooter id, so the viewer's `bullet` settles their oldest local round of that
weapon. The killcam records and replays `bullet` the same way.
Bots hold over and lead with `ballisticIntercept` (lead scaled 0.8–1.0 by skill).
`node tools/sniper-ballistics-test.mjs` (in `sniper:test`) covers the table,
same-tick close hits, 230 m holdover headshots, 330 m holds, client/server arc
parity, a lag-compensated lead on a crosser, the streak, the bots' hit rate and
the live `bullet` pipeline (Session subscription, own-round settle, remote crack).
`bullet-material-test` checks the ricochet mirror exactly for hitscan and within
the arc's curvature for the flying round. Authoritative death
state drives a 1.2–1.5 second remote collapse and a deterministic local camera
fall/roll, with every transform restored on respawn.

`Escape` opens the in-game settings panel. Sensitivity (0.0008–0.012 rad per
pixel, default 0.003, shown ×1000 in the UI), master volume (0–1), and field of
view (65–100) apply immediately and persist under `vb-sens-v2`, `vb-volume`, and
`vb-fov`. Look input is scaled by the live zoom while aiming, so a scoped shot
turns at the same on-screen rate per pixel as hip fire. Resume closes the panel and returns to
play; Quit to Main Menu cleanly leaves the active match. While dead, a
collision-safe chase camera follows legal living targets and displays the
authoritative respawn deadline; S&D deaths remain spectators until the next
round. Audio unlocks idempotently after a user
gesture, and routes every sound through the persisted master-volume control.

Reloading drops the active magazine immediately, including its remaining
rounds. Completing the reload consumes one full spare magazine; interrupting it
does not restore the dropped magazine. The HUD and buy menu therefore expose
spare magazine counts instead of a loose reserve-round total. The shotgun is
the exception: its tube keeps every chambered shell, seats one shell every
0.36 s after a 0.42 s start, and a trigger pull interrupts the load with every
seated shell usable (the loose remainder of that spare is lost).

Camera recoil is a deterministic per-weapon pattern with a small jitter. A
fraction of each kick stays on the true aim; once fire pauses for the weapon's
reset window, each gun's recovery fraction (48–72%) walks that climb back over
about 100 ms, while any mouse compensation you applied during the spray is
subtracted first so a controlled spray never over-recovers. Idle sway grows with
the magnification you look through, which is what holding breath is for; a
breath meter appears under the crosshair while aiming and the sniper optic can
step between 5× and 2.5×.

Hit confirmation is layered: body and headshot marks, a heavier red kill mark
with its own confirmation tone, damage numbers that stack into one growing total
per target, a pain vignette that points at the shooter, and a low-health
heartbeat under 35 HP. Dying shows a recap (weapon, markers, range, and the
killer's remaining health) and the spectator camera opens as a 2.6 s kill cam
on the killer before rotating. Remote players show reload and weapon-draw poses
alongside firing, ADS, and crouch.

Own-damage overlays are the lowest layer of `#hud` (`--z-lowhp`), so every
readout, the rank chip included (it lives in `#hud` with `data-hud-persist`),
stays above the blood. While dead, ammo, grenades and the rank chip hide; the
replay also hides the grey death veil. Once the spectator card is up, the death
note and recap move under the match header (`--death-line`) so the killer stays
visible. A killer's death signature card makes the note taller, so that line
then sits lower (with a smaller card on short screens). Conquest's deploy screen
names the killer itself and hides note and recap while it is open. The spectator
camera picks an open side for a new target and looks over it when walls would put
the lens inside it. Only `killcam.actors` (bodies,
hulls, replay viewmodel) takes character lighting; replayed effects stay stock
like the live ones, so they reuse the programs linked at match load.

Damage direction (`public/js/ui/damage-direction.js`) draws one blade per source
on a ring around the crosshair: red for wounds, steel blue for hits armour
absorbed, three weights by damage, up to six at once, full for 0.9–1.5 s and
then fading over 0.8 s. The source is a world point fixed at the hit, so the
blade turns with your view but never tracks an enemy who has moved. The layer
sits under the held scoreboard and rises over the sniper scope.

The point is the optional `from` of the `hit` event, `[x, z]` or `null`. Name it
at the emitter whenever the damage does not come from the attacker's body:
blasts (their centre), mounted and titan beams (the muzzle; an auto-titan's
owner stands elsewhere), direct titan rounds, titan smoke, melee, thermal shield
and travelling waves (the hull or launch point), and QUARRY impacts (the
launch point). `null` means no direction: burns, Molotov fire, the burning
titan firewall, electric smoke on a rider, collapses, flood and map hazards.
`stampHitSources` gives every remaining hit its attacker's position at that
tick; drowning, lava and falls have no attacker. TTT bystanders get neither the
attacker nor `from` before the round ends. Directionless damage darkens the
border evenly, but leaves a directed wound that is still showing where it is.
Hits on a vehicle hull use the vehicle panel's zone flash instead.

Server corrections land on the predicted body immediately while the camera
eases through a decaying offset (about 75 ms, 140 ms for a hard snap), and a
locally started reload survives snapshots that predate its input for 400 ms so
reloads never stutter on a slow link.

## Architecture

```
shared/    mode/map rules, movement/collision, world generation, raycasts, weapon/projectile rules
server/    HTTP/ws host, room manager, authoritative 60 Hz sim, modes, bots
public/js/
  engine/  input, snapshots, timing/smoothing, chunk mesher, sky, combat shader
  guns/    defs (feel tables) + viewmodel rig (procedural models, staged anims)
  weapons/ pooled FX: tracers, impacts, shatter, shells, projectiles, ricocheting bolts, shake
  ui/      menu/lobby, match/network HUD, buy dialog, scoreboard, combat feedback
  session/ connection lifecycle and weapon-wheel coordination
  player/  prediction, camera, recoil, aim assist, spectator view
  audio/   sample bank + procedural WebAudio fallback, mix, music, voice limits
tools/     fast contracts plus isolated visual, audio, and container QA flows
```
Client prediction and server movement share `shared/player-movement.js` for
physics constants, body collision, ground probes, and wall sliding. Wheel
coordination lives in `session/weapon-wheel-controller.js`; the DOM overlay
stays in `ui/weapon-wheel.js`. Training progression and gate ownership live in
`server/modes/training/course.js`. Projectile contact checks follow each
flight segment in order, including ricochet legs, and damage falloff uses the
full traveled path.

`server/sim/context.js` creates each room's simulation callbacks once, with live
clock and mode access. Hitbox queries reuse pose calculations and evaluate swept
distances without allocating a point for every sample. Shell casings share one
instanced batch; idle effect pools skip GPU uploads. The HUD and shop update DOM
properties only when their displayed values change, while timed effects keep
animating. `refactor:test` and `browser:ui` protect these behavior and cost limits.

Foundry, Depot, Citadel, Solstice, Caldera, Nuketown, Dust 2, Bikini Bottom, Killhouse, Reactor 9 and Causeway are deterministic templates. Every room receives a
fresh mutable clone of its selected map. The current room map travels in the
single binary admission frame (a V3 template or reference plus the changed
cells for browsers, see *Map frames and the map cache*); subsequent block
destruction is room-scoped
and streams as index deltas inside immutable client snapshots. Each tick also
carries authoritative `match` state and player `team`, `credits`, `owned`,
`bomb`, and interaction fields. Mode and combat events remain attached to their
owning snapshots and are dispatched once by the interpolation/event drain.
Measured RTT pings are independent of tick-arrival jitter. Remote transforms
use an adaptive 18–180 ms presentation buffer, shortest-arc interpolation, and
strictly capped extrapolation through short packet gaps. Server tick time is
mapped onto the page clock, and bounded hit rewind follows the target age the
client actually presented. Hit markers and kills the local player caused
bypass that buffer and surface the frame their snapshot arrives; remote
bodies, gore and everything else keep their delayed, ordered presentation.

Each room serializes a tick snapshot once and hands the same string to every
member, so broadcast cost grows with room size instead of its square. The
server offers `permessage-deflate` with context takeover for frames above
300 bytes: consecutive snapshots repeat almost every byte, so a 16-player tick
shrinks from about 20 KB to roughly 1.3 KB on the wire (1.2 MB/s to under
80 KB/s per member at 60 Hz). That headroom is what keeps home and mobile links from
queueing snapshots behind each other, which players otherwise see as rising
ping. Pings, pongs and lobby state stay below the threshold and never wait on
zlib. Clients that decline the extension receive identical plain frames.
`node tools/network-transport-test.mjs` (part of `connection:test`) protects
both properties against a real server.

The game's own client opts into diffs: it gets only what differs from the tick it
was sent before, which is about a sixth of the JSON to parse and less than half
the bytes on the wire (Invasion horde with 12 soldiers: 17.3 KB to 2.7 KB per tick,
1.5 KB to 0.6 KB compressed). The rebuilt snapshot equals the full one; parts that
did not change are the same objects as before.

A browser takes messages off the socket long before the page reads them, so a
computer that cannot keep up does not show on the server's socket. The client
therefore reports how many ticks it has read. When the oldest unread one is older
than the line's round trip plus 100 ms, the server skips ticks and merges their
events and edits into the next (`server/protocol/tick-backlog.js`). A page below
40 frames per second also asks for 30 snapshots a second, below 18 for 20, and
takes all snapshots of one frame as one. `PING` shows the line alone; time spent
waiting for the page shows as `THIS DEVICE IS n MS BEHIND`, and as `linkMs` and
`queueMs` in `net.networkStats`. `node tools/slow-client-test.mjs` runs the real
pacing and client on a simulated clock.

### Keeping the ping low

The line to the server is as short as it is. What can be saved is everything around
it (`node tools/network-line-bench.mjs --base <older checkout>` compares two versions
on simulated lines, `node tools/second-line-test.mjs` proves that nothing is lost):

- **Two sockets.** TCP delivers in order: one lost packet holds back everything sent
  after it for a round trip or more. The welcome therefore carries a random `line` key,
  and the client opens a second socket with `{t:'line', key}`. Snapshots take turns
  on both (`server/protocol/tick-lines.js`). Each line is a chain of its own: diffs
  build on the tick it carried last, and it carries the deltas of all ticks since then,
  so a snapshot lost on one line is made good by the next one on the other. A line
  whose snapshots stay unread 35 ms longer than its round trip explains is left alone
  until it recovers. Snapshots carry the tick number `n` and `k`, the events and block
  edits of each earlier tick in them, and the client drops what it knows. Everything
  the client sends goes out twice with a counter `u`; the first copy counts. The first
  socket alone carries the map, lobby state and chat, and it alone decides whether a
  player is connected. Losing the second costs nothing but its advantage; it is opened
  again. A new lobby map closes it, and the client reopens it with the new world.
  `net.networkStats.lines` says how many are in use. Old clients and old servers play
  on one socket as before.
- **An exact tick.** `setInterval` counts whole milliseconds, which made rooms on the
  production host 2.7 % too fast. `server/sim/ticker.js` gives every tick a due time
  of its own (16.667 ms on average, 0.15 ms of jitter). A room catches up at most two
  ticks after a stall.
- **A buffer as large as needed.** For every snapshot the client notes how much delay
  would have sufficed for the moment before it came, and covers 97 % of the last four
  seconds (`network-timing.js`). A clean line needs 19 ms instead of 30. When the page
  itself stood still for a moment, what had queued up meanwhile does not count.
  Neither do the first three seconds after a map has loaded, nor a room clock that fell
  behind: a match starts with 40 ms, where it used to start with 180 and take ten
  seconds to come down.
- **Presses do not wait.** An input with something new in it (a key, the trigger,
  another weapon) goes out with the frame it was made in, not in the next of the 60
  slots per second (`local-player.js`).

| Line (3 × 60 s, median/95 %/99 %) | screen behind the room | press to effect |
|---|---|---|
| cable | 45/45/45 → 29/30/30 ms | 44/63/66 → 45/63/66 ms (at 144 frames a second 39/51/55 → 36/46/48) |
| wifi, 1 % loss | 78/127/179 → 49/79/96 ms | 58/99/294 → 56/77/201 ms |
| mobile, 2 % loss | 120/233/263 → 91/162/184 ms | 107/509/980 → 97/163/344 ms |
| 5 % loss | 158/248/264 → 110/139/151 ms | 103/703/1140 → 87/160/345 ms |

## Client boot and asset loading

`public/index.html` shows the startup screen as plain HTML, then `js/boot.js`
imports `js/main.js`. The generated `modulepreload` block (`npm run
preload:build`, checked by `npm run static:test`) lists only that static graph:
142 modules, about 0.6 MB on the wire, which is the HUD, session and lobby
code, accounts, career, input, the audio facade and the shared rules. The
startup stages are game systems, account and career; the screen closes and the
menu takes input as soon as `career.start()` resolves (`window.__vbBoot.readyMs`).

Everything else loads through the asset scheduler (`js/boot/asset-scheduler.js`)
after the menu has painted, one task at a time, in the order a match needs it:

1. `models`: `engine/blender-assets.js`, which brings three.js, the glTF loader
   and the Blender templates with their shared textures (most of the
   bytes).
2. `runtime`: `boot/match-runtime.js`, the world view and chunk mesher, combat
   effects and post-process, weapon and avatar factories, killcam, spectator
   camera and TTT controls.
3. `audio`: the built-in sample bank decoded through `sfx.preloadSamples()`.
   Menu music and UI cues never wait for it, and the join gesture only waits
   for the context to resume.
4. `armory`: the weapon customization dialog. `main.js` mounts the ARMORY menu
   button at once; a click opens the dialog once the module has arrived.
5. `art`: HTTP-cache warm-up for the skyboxes and the HUD weapon and throwable
   icons.

While tasks run the menu shows a small "PREPARING ASSETS n / 5 · stage" line
(`#asset-status`) that hides when the scheduler is idle or a match is running.
Joining or creating a match calls `assets.require(['models', 'runtime',
'audio'])` from `Game.ensureRuntime()`: outstanding tasks become stages of the
arena screen, followed by the mesh sectors, so no frame renders before the
Blender templates exist; tasks that already finished add no stage. A failed task
is retried by the next request. `window.__vbAssets.status` exposes the task
states. `npm run boot:profile` reports the menu-ready point and the background
total; `npm run boot:browser` (part of `browser:ui`) parks the Blender and sample
requests at the network layer and proves that the menu responds and that quick
play waits on the arena screen for exactly those assets.

Measured with `npm run boot:profile` (headless Chromium against the local
server): a cold start has an interactive menu after about 120 ms with 166
requests and 0.7 MB on the wire (before: 645 ms with 346 requests and 9.2 MB
ahead of the menu); the background tasks then bring the page to about 400
requests and 9.7 MB. A warm start reaches the menu after about 130 ms with
0.1 MB. Menu music starts after the first paint because `new AudioContext()`
can block on the previous page's context teardown right after a reload.

### Asset delivery pass

After exporting a Blender asset run `node tools/optimize-assets.mjs` (needs
`cwebp` on `PATH`). It rounds normals and UVs to a fine grid so the server's
brotli finds more redundancy, and writes WebP siblings for the listed large
textures. The Blender builders keep reading the JPEG/PNG originals.
`npm run static:test` fails while the pass is outstanding. Positions are never
rounded: the aiming stock tuck splits pieces by authored coordinates. TB-4
geometry is left as exported because its test compares it byte for byte with
the portable GLB.

### Joining a large map

`Game.bootLive` (`main.js`) turns the map frame into a playable first frame.
For Frontier (768 × 80 × 768) the stages and their order are:

1. The Frontier metadata (terrain-derived spawns, flags and pads) is derived
   by `engine/frontier-meta-worker.js` 1.5 s after the menu is up and primes
   `shared/world/metadata.js`; a join before that derives it on the main thread
   when the `welcome` or a Frontier lobby state arrives, while the map frame is
   still on the wire.
2. `rt.prewarmWorldView` starts the light bake worker, then the frame is
   decoded (template from the frame or the map cache, plus the patch). The
   prewarmed worker has its own error handler: if its script fails to load
   before the bake takes it, the bake starts a fresh worker (and falls back to
   the main thread if that fails too) instead of waiting on a dead one.
3. The `WorldView` constructor starts the light bake: the worker gets a copy of
   the raw voxels (`worldBlocks()`) and classifies and bakes the whole volume
   while the main thread works on. `ready()` hands the boot's `yieldControl`
   and `isActive` to that bake, so a main-thread fallback still runs in time
   slices and stops on Cancel.
4. `ready()` meshes the 9 × 9 chunks around the spawn (`SPAWN_MESH_RADIUS`),
   then builds the far terrain and the distant voxel shell (their load-time
   scans read the raw voxels), then waits for the light.
5. Loadout, effects and shader warm-up; the killcam copies the decoded voxels
   instead of re-encoding and decoding the map. The spawn ring may hold no
   leaves or fluids (both Frontier HQs have none), so the WorldView keeps one
   zero-area triangle per terrain material (`ChunkStore.warmupGroup`) in the
   scene until warm-up is done (`releaseShaderWarmup`): every terrain program
   is linked before play rather than when the first such chunk streams in.

The rest of the detail working set streams in nearest first during play (three
chunks per frame, `ChunkStore.update`); the far terrain keeps a coarse surface
under every chunk still queued.

`npm run join:profile` (`tools/conquest-join-profile.mjs`, one muted headless
CDP browser; run it through `.conquest-work/heavy.sh` on a shared machine)
hosts a live 16-slot Conquest match from a protocol client and joins it from
the browser `--runs` times: the first join on an empty profile (cold), later
ones after a reload (warm: HTTP and map cache filled). It prints the
`vb:join:*` User Timing stages, long tasks, the light bake split, the map cache
stats, the first seconds of play and an over-internet transfer estimate;
`--cpu` adds the busiest functions per stage and `--shots <dir>` saves frames.

Measured locally (Apple silicon, Metal, ultra tier), click to the first live
frame: 4.95 s cold before (5.2–5.7 s warm), now 0.68–0.75 s cold and 0.66–0.67 s
warm. The largest single costs were the mesher's per-voxel string-keyed damage
lookups (0.8 s), meshing the whole 11-chunk working set before play (3.2–4 s),
the main-thread light classification (0.45 s), the distant shell (0.35 s) and
the Frontier metadata (0.25 s). Over the internet a cold join adds the
0.5 MB deflated map frame (about 0.16 s at 50 Mbit/s and 25 ms RTT, 0.34 s at
16 Mbit/s and 40 ms); a rejoin with the template cached receives 20 bytes plus
5 bytes per changed cell.

## Connection diagnostics

In a live match, open **Settings > Connection > Check connection**. The check
records for 60 seconds and continues when settings close. Resume playing to
capture the affected situation, then return to copy the report. Stop saves a
partial report; a disconnected socket also ends recording with a partial report.
Reports remain in memory until the next check or page reload. Nothing is uploaded
automatically. The copied report includes UTC time, host, room code, mode, map,
browser version, server package version, measurements and per-probe samples.

The existing 1.5-second WebSocket echo requests opt into diagnostics only while
recording. Browser RTT uses uncapped timestamps instead of the smoothed HUD value.
Server RTT uses separate, payload-matched WebSocket control frames; stale or
duplicate server measurements are excluded from the RTT summary. Servers without
diagnostic support still provide browser RTT and frame measurements. Missing
server values are shown as unavailable, never zero.

Frame times use actual frame timestamps rather than the simulation's capped
delta. Hidden-tab intervals are excluded from frame statistics and reported
separately; settings-closed frames have their own summary. The report also records
snapshot arrival jitter, interpolation buffer, client/server send queues, room
tick duration and interval maxima over overlapping two-second windows, plus
process CPU and event-loop delay over approximately one-second windows. The
event-loop monitor has 5 ms sampling resolution, so an idle server reads about
5 ms (it was 20 ms before). Process CPU uses one full core as 100%. Window percentiles are not
percentiles of all individual ticks. Both RTTs include processing delays. Each
server sample also carries the window's event-loop utilization (0–1, the busy
share of the one JS thread), its garbage-collection pauses (`gc: {count,
totalMs, maxMs}`), the room's `longTicks` count, the socket's `skippedTicks`
(snapshots the client was not sent) and `mergedSends` (snapshots sent carrying
the skipped ones' deltas), the `snapshotHz` it asked for and `unreadMs`, the age of
the oldest snapshot its page has not read. They appear in the per-probe samples of a copied
report. The server log names every room tick of at least `max(25 ms, 2 × tick
interval)` (33.3 ms at 60 Hz) with its slow phases, at most one line per room per
second; see *Server load* in [docs/conquest.md](conquest.md).

Each snapshot also records its relative client reception time, original server
timestamp, reception gap and consecutive server-clock step. These clocks have
different origins: compare consecutive steps, not absolute client/server times.
Foreground summaries exclude intervals crossing a visibility change. Raw history
is capped at 2,400 snapshots, with an explicit omitted count. The report compares
arrival gaps with the advertised tick interval and flags burst delivery, larger
server-clock steps, and a buffer staying within 10 ms of its 180 ms maximum in
at least half of ten or more probes. These are observations, not proof of a
specific network fault; browser scheduling can also compress deliveries.

Unanswered echoes over five seconds, late replies, and replies still in flight
at the end are counted separately. They are **not packet-loss percentages**:
WebSockets use TCP, which retransmits lost packets. No route trace is performed.
For persistent issues, compare LAN/WLAN, paused uploads and another connection,
then run `pathping -n HOST` on Windows or TCP MTR to the game's HTTPS port while
the issue occurs. If a proxy fronts the host, that trace reaches the proxy;
operators need separate evidence for the path from the proxy to the game server.

`npm run connection:test` checks recording lifecycle, missing/late measurements,
background timing, uncapped frame/RTT values and the real WebSocket protocol.

For an operator comparison, establish a loopback-only SSH forward to the running
game container, then run:

```sh
node tools/connection-route-check.mjs --public wss://GAME_HOST --direct ws://127.0.0.1:TUNNEL_PORT --output .artifacts/connection-routes.json
```

This creates a temporary password-protected room with two protocol clients and
records both routes simultaneously for 60 seconds after warmup. It saves raw
reports, then closes both clients. No DNS or public port change is needed. The
direct route includes SSH overhead, and Node clients do not measure rendering
or browser frame stalls. A difference narrows the issue to the differing routes;
it does not isolate Cloudflare, the ISP, TLS, or another individual hop.

## Container deployment

### Precompressed static files

The Docker build writes a Brotli quality 11 copy of every compressible static
file (`node server/precompressed.js`, into `precompressed/`), and
`server/static.js` serves it instead of compressing at quality 5 on the first
request. Copies are named by the SHA-256 of the source bytes, so a changed file
never gets an old copy and image-layer timestamps do not matter. Without a copy
(`npm start`, gzip clients, anything outside the build) the server compresses on
the fly as before; ETag, `Vary`, 304 and traversal behaviour are the same.

Blender geometry and the vendor bundles are compressed in their own build stage,
which Docker caches until one of them, the compressor or the base image changes;
the final stage compresses only the remaining files. The step uses half the cores
(at most four jobs) because the production host runs the game while it builds,
and prints its time and peak memory in the build log.

Measured on 2026-12-05: 759 files, 42.7 MB raw, 10.59 MB at quality 5 and
8.52 MB at quality 11. A cold `npm run boot:profile` load transfers about 2 MB
less: geometry (`.bin`) 6.83 to 5.21 and JavaScript 2.57 to 2.31 in the tool's
MiB. Compare those rows, not the "all assets" total, which varies with how many
PNG thumbnails had loaded. On a loaded M5 Pro with three jobs the cached stage
took about 14 s (39 CPU seconds, 240 MB peak RSS) and the per-deploy step 3.3 s
(150 MB). Neither the Alpine image build nor the Haswell production host has been
measured; the build log has the figures.

### Version tag

The main menu and the lobby show `v<version> · <build>` in the corner (on phones at
the end of the page). `server/version.js` reads the version from package.json (bump it
for a release) and takes the build id from `GIT_SHA` / `SOURCE_COMMIT` when the deploy
sets one, else from a 7-hex hash of server/, shared/, public/js, public/styles and
index.html, so every code deploy shows a new id. `/api/version` and `/healthz` report
both; `tools/build-version-test.mjs` (in `static:test`) pins them.

The recommended stack is one Node.js game container and one PostgreSQL 18
container. `compose.yaml` connects PostgreSQL only to an internal network, exposes
only the game port, waits for database health, and retains database files in the
named `postgres-data` volume. The game runs as the unprivileged `node` user. HTTP
and WebSocket traffic use the same port; there is no frontend build step. Rooms,
maps, scores, and invite codes remain in memory and reset on a game restart.

Copy `.env.example` to `.env`, set `POSTGRES_PASSWORD` to a generated hexadecimal
password (for example, `openssl rand -hex 32`), and start the stack:

```bash
docker compose up -d --build
docker compose ps
curl --fail http://127.0.0.1:8070/healthz
```

The health response identifies `persistence: "postgres"`. Compose binds the game
to localhost by default; configure `BIND_ADDRESS`, `PORT`, and the HTTPS reverse
proxy for the host. PostgreSQL has no published port. Set `VB_PUBLIC_ORIGIN` to the
public HTTPS origin and preserve `Host` and `X-Forwarded-Proto` through the proxy.
The `.env` file is ignored by Git. PostgreSQL 18 stores its data beneath the
mounted `/var/lib/postgresql` directory, following the [official image's volume
layout](https://hub.docker.com/_/postgres).

Outside Compose, set `DATABASE_URL` and run `npm start`. Schema migration runs
before the HTTP server starts; `npm run db:migrate` also checks/applies it while
the game is stopped. `DATABASE_URL` or `VB_PERSISTENCE=postgres` selects the real
database store. A database connection failure never falls back to JSON. For an
existing deployment without either setting, the legacy JSON store remains
available and logs a migration notice once at startup. This compatibility path
and the Dockerfile's `/app/data` volume preserve existing installations until
their host configuration and data are migrated. Local test fixtures explicitly
use `VB_PERSISTENCE=file` with a throwaway `VB_DATA_DIR` and ignore an inherited
`DATABASE_URL`; only tests that pass their own `DATABASE_URL` use PostgreSQL.

Back up PostgreSQL with `docker compose exec -T db pg_dump -U voxel -d voxel -Fc >
voxel-backup.dump`. Keep that private backup outside the repository and verify
restoration on a separate database. A named volume is persistent storage, not a
backup. Do not use `docker compose down -v` on the deployed stack when retaining
accounts and progress.

### Import existing JSON data

Stop the old game writer and take an unchanged backup of its complete data
directory before switching the deployment. The importer accepts guest files,
`accounts/`, `account-careers/`, and `career-claims/`. Point it at the backup and
the new database, while the new game remains stopped:

```bash
docker compose up -d db
docker compose run --rm --no-deps --volume /absolute/backup/data:/legacy:ro game \
  npm run db:import-json -- /legacy
docker compose up -d game
```

For a Node process outside Compose, use `DATABASE_URL=... npm run db:import-json
-- /absolute/backup/data`. Credentials, hashed sessions, recovery codes, careers
and claims retain their existing identities. The importer validates every source
file before a single transaction imports the batch. A checksum manifest makes
an unchanged repeat import a no-op, even when gameplay has since advanced. A
changed previously imported file, malformed profile, duplicate identity or
conflicting target row fails the import. Source files are never modified or
deleted. A legacy claim whose first account-profile write was interrupted
recovers that profile from its saved snapshot. Verify account login, career
totals and equipped cosmetics before completing the host cutover.

`npm run postgres:test` starts its own PostgreSQL container and named volume for
real SQL/HTTP, migration, rollback, timeout, concurrency and restart checks.
`npm run postgres:container` builds the actual Compose stack, checks HTTP/WS,
private database networking and restart persistence. Both harnesses remove only
their own randomly named resources. The dedicated PostgreSQL CI job runs both
commands; ordinary direct simulation fixtures keep their explicit file adapter.

`npm run postgres:browser` checks registration, guest transfer, purchases, SQL
read-back, database/game restart and another browser's login against a real
PostgreSQL container. `npm run armory:browser` checks the responsive menu and
shop, filters, account entry points and purchases. `npm run music:browser`
checks the slider across all six menu screens and measures the actual audio gain.

Weapon scrolling also works while scoped. Switching stows the old weapon before drawing the new one (0.96–1.42 seconds); firing and aiming resume after the swap finishes.


## Career persistence and combat balance

`server/career.js` owns XP, career credits, purchases and equipment. Gameplay snapshots provide kill and objective rewards; active input accumulates play time. Final matches award a completion bonus after at least ten seconds of active participation. Intermediate S&D rounds, training, suicides and idle connections do not award completion bonuses. Career credits are separate from S&D, Chaos and Bastion match currencies.

Guest profiles use a random HttpOnly, SameSite browser cookie. Signed-in profiles use the server-resolved account identity, so the same account shares XP, credits and cosmetics across devices. Only registration transfers the current guest profile, once. Logging in never merges guest profiles. Registration keeps the original guest identity and recovery snapshot privately with the account. PostgreSQL atomically copies the latest committed guest profile into the account and publishes a unique claim, which invalidates the old guest token. If transfer storage is unavailable, the account response carries a visible warning and the career returns 503 until the transfer can finish. Later account reads or logins retry the same transfer, including after a restart. Existing gameplay sockets revalidate their original identity before awarding XP; logout, session expiry, password changes and recovery stop rewards on revoked sessions without interrupting play.

`server/persistence/postgres.js` stores accounts, separate hashed sessions, careers, unique guest claims and reward receipts in PostgreSQL. Auth responses wait for the commit before issuing a cookie or changing the account cache. Purchases serialize balance and ownership checks with their update in one transaction. Gameplay observation stays synchronous at 60 Hz and writes only actual reward deltas. Each reward has a persistent receipt so retries cannot award twice. Transient transaction timeouts, lock conflicts and serialization failures retry the same queued reward before later writes proceed; health reports 503 while it is delayed. Graceful shutdown waits for outstanding writes and reports failure if it cannot finish. Data already committed remains durable across process and database restarts; an abrupt termination can still interrupt work that has not committed.

This runtime supports one game writer per database. A session-level PostgreSQL advisory lock protects the account and claim caches; a second game process or importer is rejected. All transaction statements use the same dedicated connection, as required by [node-postgres](https://node-postgres.com/features/transactions). Losing that connection releases the lease and terminates the game process with a failure exit code. Compose's restart policy starts a new process, acquires the lock and reloads persisted identities. It does not rely on Docker health checks alone to restart the process. A permanent reward error makes persistence unavailable and fails shutdown instead of silently dropping progress.

The compatibility file adapter writes JSON under `VB_DATA_DIR` (default `./data`): guest files at the root, account profiles under `account-careers/`, claims under `career-claims/`, and credentials under `accounts/`. Its purchases flush immediately and rewards flush every second and on graceful shutdown. Preserve the entire directory while using that adapter; unflushed legacy rewards can be lost on abrupt termination.

`server/accounts.js` provides `GET /api/account` and JSON POST endpoints `/api/account/register`, `/login`, `/logout`, `/password` and `/recover`. Usernames contain 3 to 20 ASCII letters, numbers, underscores or hyphens and are unique without case distinctions. Passwords contain 12 to 128 Unicode code points. Registration and recovery return a private recovery code once; only its hash is stored. Accounts and recovery codes work without an email provider.

Optional email recovery uses `server/account-email.js` and the [Resend email API](https://resend.com/docs/api-reference/emails/send-email). Configure `RESEND_API_KEY`, `VB_EMAIL_FROM` (for example, `Voxel Blitz <noreply@your-verified-domain.example>`) and `VB_PUBLIC_ORIGIN` (the exact public HTTPS origin, without a trailing slash). These are server environment variables, never frontend variables or build arguments. Compose passes them to the game container; for direct local Node runs, export them or use `node --env-file=.env server/index.js`. HTTP origins are accepted only on loopback for local tests. Missing configuration leaves code recovery and guest play available and explains email unavailability in the dialog.

Registration accepts an optional `email`. Existing accounts add or replace it through `POST /api/account/email` with `{ email, currentPassword }`. A confirmation email links to `/#account-verify=<token>`; the page removes the token from the address bar and requires an explicit confirmation button, which calls `POST /api/account/verify-email` with `{ token }`. Each account has at most one confirmed recovery email, and confirmed addresses are unique. A replacement stays pending until confirmed; the previous address remains active in the meantime. Provider failure during registration still returns the recovery code and a warning so the player can retry from account settings.

`POST /api/account/forgot-password` accepts `{ email }` and returns the same generic response for verified, unverified and unknown addresses. Mail submission happens independently of the public response; provider failures produce only a redacted server message. Email requests are limited to three per normalized address and fifteen per source IP in ten minutes. `/#account-reset=<token>` opens the new-password form; `POST /api/account/reset-password` accepts `{ token, newPassword }`. Confirmation and reset links expire after 30 minutes, store only purpose-bound SHA-256 hashes, survive restarts and can only be consumed once. New reset requests replace earlier links; password changes and recovery invalidate outstanding links through the account credential version. Email replacement also revokes outstanding reset links. Successful email resets revoke all sessions and require a fresh login. Account email metadata stays separate from the public player identity.

PostgreSQL migration 3 adds the recovery metadata and a unique index on confirmed emails. Existing migrations are unchanged. JSON records without email fields remain valid. Run `npm run accounts:test` for account and email contracts, `npm run accounts:email:postgres` for the same email flow against a temporary real PostgreSQL container, and `npm run postgres:test` for persistence/import regressions. The mail tests use an injected transport, not real player addresses.

Credentials use asynchronous scrypt with `N=131072`, `r=8`, `p=1` and a random salt, following the [OWASP scrypt baseline](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html). [Node's scrypt API](https://nodejs.org/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback) runs behind a bounded queue (two active jobs and eight queued). Each account keeps up to ten random sessions, stored as hashes with a 30-day expiry. Password changes and recovery revoke all previous sessions. Cookies are HttpOnly, SameSite=Strict and Secure on HTTPS. Account writes require same-origin JSON requests and `X-VB-Account: 1`, with bounded bodies, timeouts, and IP/username attempt limits. Browser WebSockets reject foreign origins. Corrupt credential storage disables account operations without requiring an account to play.

For a TLS reverse proxy, preserve the public `Host` and set `X-Forwarded-Proto: https`; optionally set `VB_PUBLIC_ORIGIN=https://your-game.example` to pin the expected account request origin. Serve production accounts over HTTPS. The limiter uses the socket address rather than trusting a forwarded client IP, so users behind one reverse proxy share its IP limit (60 account writes per ten minutes). Each username also has a 12-attempt limit per ten minutes.

The server applies `shared/combat-balance.js` once at entity impact: rifle and other hitscan shots, melee, bolts, explosions, flame contact, afterburn, ground fire and Chaos chain hits all use a 0.8 damage factor before armor. Terrain destruction and mining retain their own damage rules.

Additional checks:

```bash
npm run balance:test
npm run career:test
npm run career:browser
npm run accounts:test
npm run accounts:browser
npm run keybindings:test
npm run keybindings:browser
npm run lobby:large:test
npm run lobby:large:browser
npm run maps:test
```


## Bot difficulty and distant perception

The lobby host chooses Easy, Normal or Hard separately for each bot. Easy remains
the default. The server validates slot ids and levels, rejects changes after
launch, resets readiness on edits and preserves choices for retained slots across
map and mode changes. Player health, weapon damage and movement physics are shared
with humans on every difficulty.

Sight acquisition limits are 104, 120 and 140 metres. Recognition is probabilistic:
stance-aware voxel/smoke rays estimate exposed body area, and its projected angular
area decreases with squared distance. An exponential evidence threshold is sampled
once per new sighting, then accumulated after the difficulty's minimum reaction
time. This is a game salience model rather than an exact rendered silhouette.
Full cover blocks detection, partial cover delays it, and hidden positions never
refresh a bot's last-seen memory. Difficulty also controls aim error, turn speed,
burst pauses and memory duration.

Run `npm run bots:difficulty:test` for probability, authority and real WebSocket
checks; `npm run bots:difficulty:browser` covers host/member controls, mobile
layout, map changes and a live match start.

### Account keybindings

Signed-in players load keyboard bindings from `GET /api/account/keybindings`. Changes and resets use authenticated, same-origin `POST` requests with the current `userId` and normalized `keybindings`. PostgreSQL migration 4 adds the nullable `vb_accounts.keybindings` JSONB column. Existing accounts adopt the guest browser bindings on first use; subsequent sign-ins load the saved account settings. Guest and account browser caches are separate. Failed synchronization retries while the page remains open.

`npm run keybindings:test` checks input and account synchronization, including account switches and edits during loading. `npm run postgres:test` verifies account isolation, access checks, cross-device reads and persistence after app/database restart.
