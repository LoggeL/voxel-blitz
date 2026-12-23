<div align="center">

# VOXEL BLITZ

Fast rounds. Destructible arenas. Straight into your browser.

[![Fast CI](https://github.com/LoggeL/voxel-blitz/actions/workflows/ci.yml/badge.svg)](https://github.com/LoggeL/voxel-blitz/actions/workflows/ci.yml)
![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![three.js](https://img.shields.io/badge/3D-three.js-111111?logo=threedotjs&logoColor=white)

[Get started](#get-started) · [Screenshots](#screenshots) · [Controls](#controls) · [Developer guide](docs/development.md)

</div>

![VOXEL BLITZ main menu with Quick Play, account creation and a career preview](docs/screenshots/main-menu.png)

A multiplayer voxel arena shooter with destructible cover, sixteen weapons and bots that keep the action moving. Jump into Quick Play, invite friends to a custom lobby, or work on your aim in the Killhouse.

## Inside the arena

Combat attacks deal 20% less damage than the original balance. A close rifle body hit deals 20 damage, so an unarmored player survives four hits and dies on the fifth. Armor, headshots, range falloff and weapon handling still apply.

- **Reshape the arena.** Chip away at cover, break the glass out of a window or bring down an unsupported section of a building. The server keeps openings and rubble in sync for late arrivals.
- **Pick a goal in the [Armory](docs/progression.md#inside-the-armory).** Preview your next unlock, browse matching sets and pin one reward to the main menu. New arrivals stay marked until you review them.
- **Drive the [Conquest tank](docs/conquest.md#driving-the-tank).** The tracks leave separate trails as you pivot. The suspension follows the ground, and the camera slips around low walls.
- **Risk a supply run.** Armor, Medkits and Ammo appear on exposed ground in Fun, Team Deathmatch and Chaos Lab. Walk over one to collect it.
- **Use the map as ammunition.** Tap the [QV-6 QUARRY](docs/weapon-design/quarry.md) for a pressure ring. Hold over cover to pull a block free, turn and release to throw it. Glass flies fast and metal hits hard.
- **Find your weapon.** Bank LONGARC bolts off walls, catch returning RIPTIDE discs or float a charged SUDSBLASTER bubble into a doorway. The arsenal also includes rifles, a shotgun, a revolver, an LMG, a minigun, a flamethrower, the HAVOC rocket launcher and the IRON PICK. Bring cookable frags, laser claymores and pulse shocks.
- **Play with friends or bots.** Up to 32 players per room, with 16 per team, lobby discovery, invite links, QR codes and optional lobby passwords.
- **Feel every shot.** Procedural weapon models, recoil, aiming down sights, staged reloads, tracers, hit feedback and layered audio.
- **Play on desktop or touch.** Mouse and keyboard controls, a radial weapon wheel and mobile touch controls.

| Mode | What you play |
| --- | --- |
| Fun | Free-for-all with the full arsenal and fast respawns. Quick Play drops you into a live room, as it does for Team Deathmatch, Conquest and Invasion. |
| Chaos Lab | Kills and hidden $300 cash bundles earn credits for 63 cumulative upgrades across all sixteen weapons and five throwables. Open the lab with B; upgrades survive death. |
| Team Deathmatch | Two teams race to 40 kills. |
| Search and Destroy | Plant or defuse the bomb, buy your loadout and make each life count. |
| Gun Game | Every kill advances your weapon. Finish the ladder to win. |
| Bastion | Cooperative linear defense for 1–4 players on Reactor 9 or Causeway: staged objectives, buildable walls and sentries, eight enemy tiers including vehicles, and a timed extraction. |
| Conquest | Capture flags and drain enemy tickets on Frontier, Redrock Canyon or Ironfjord. |
| Training | Respawning range targets and a timed four-stage Killhouse course. |

### Structural damage in Conquest

Cut the support under the roadside sign at Juniper Post in Redrock Canyon. Watch it lean into the canopy and break through the roof. The same rules apply to tall, narrow sections across all three Conquest maps, including the Hollin Depot sign on Frontier and the Borealis stacks on Ironfjord. Broad roofs still break into falling panels.

The server resolves the fall, damage along its path, secondary collapses and solid rubble. A player joining during a fall receives the same motion and clock. Small fragments bounce off nearby surfaces locally and have no effect on movement or damage. Run `node tools/multiplayer-fracture-test.mjs` to compare four clients before and after the collapse.

### West Quay demolition

Choose **Demolition** next to Killhouse or open [West Quay](http://localhost:8070/demolition.html) after starting the game locally. Click to swing the hammer, move with WASD, jump with Space and hold Shift to run. Keys 1 through 6 take you to the concrete wall, window, timber shutter, canopy, signal tower and glass walkway. The tower at site 5 falls away from the side of its striped pedestal that you strike. Q toggles quarter speed, M toggles audio and R rebuilds the yard. On touchscreens, drag left to move, drag right to look and tap Swing.

The yard runs locally in the browser at 60 simulation steps per second. It shares the game's sky, particle field, material effects and sounds. Run `node tools/demolition-test.mjs` to check the six sites and their jobs.

Every site has a job: level the hall, break every pane of the ticket hall, bring down the kiosk, drop the canopies without the hall, put the tower's cab on the painted mark, or clear the glass bridge against the clock. The count starts with your first swing in an untouched yard, and fewer swings are better, so let one collapse do the work of the next. Your results are on the **Records** page.

### Records

**Records** in the main menu shows the best Killhouse times, the highest Invasion waves by difficulty and the best result of every yard job, of all time or of this week. In a lobby the same page compares only the people in it. You need no account to be listed.

## Screenshots

Actual browser captures from the game. Arena shots use the built-in fixed-camera capture view, without the gameplay HUD.

| Solstice | Caldera |
| --- | --- |
| ![Solstice arena with a solar-observatory ring and glass structures](docs/screenshots/solstice.png) | ![Caldera arena with industrial cover and elevated walkways](docs/screenshots/caldera.png) |
| Solar observatory, biodome and turbine hall. | Obsidian Gate and Ember Refinery. |

![Killhouse covered firing line with target lanes and orange floor markings](docs/screenshots/killhouse.png)

The Killhouse firing line. Practice here, then head into the timed course.

Nineteen maps ship with the game: Foundry, Depot, Citadel, Solstice, Caldera, Nuketown, Dust 2, Minecraft B5, Waterworld, Bikini Bottom, Harbor, Canyon, Killhouse, Reactor 9, Causeway, Ashfall, Frontier, Redrock Canyon and Ironfjord. Frontier covers 1024 × 1024 blocks for Conquest, with capture flags, Jeeps, Tanks, Helicopters, Jets, detailed airfields, rocky ridges, groves, industrial landmark detail and roadside cover. Harbor and Canyon cover 192 × 144 blocks, 2.25 times the area of the original arenas, with 16 spawn anchors per team and two S&D sites; Causeway shares those dimensions as a linear defense causeway. [Bastion](docs/pve-bastion.md) uses Reactor 9 and Causeway. Create a custom Bastion lobby, ready up and start; B opens supplies, N builds, E repairs the objective between waves. [Dust 2](docs/maps/dust2.md) brings Long A, Short/Catwalk, Mid Doors and B Tunnels to the destructible voxel world. Select it in a custom lobby for Fun, Chaos Lab, Team Deathmatch, Search and Destroy or Gun Game. [Minecraft B5](docs/maps/minecraft-b5.md) is a block-for-block replica of `ttt_minecraft_b5` with a swimmable ocean, working Nether portals and the Nether below the island. [Bikini Bottom](docs/maps/bikini-bottom.md) is an original undersea town inspired by the cartoon: the Krusty Krab (site A) faces the Chum Bucket (site B) across a boating school whose flume shoots riders into Goo Lagoon. [Waterworld](docs/maps/waterworld.md) replicates `ttt_waterworld`, the Leith Waterworld leisure pools with their flumes, changing rooms, traitor room teleport and glass foyer. See the [map compatibility table](docs/development.md#map-compatibility) for supported modes.

## Get started

You need **Node.js 20+** and npm.

```bash
git clone https://github.com/LoggeL/voxel-blitz.git
cd voxel-blitz
npm ci
npm start
```

Open [localhost:8070](http://localhost:8070), enter a name and choose **Quick Play**. A fresh quick room starts with at least five bots, so you can play on your own immediately.

For persistent hosting, use the [PostgreSQL container stack](docs/development.md#container-deployment): copy `.env.example` to `.env`, set its database password, then run `docker compose up -d --build`. Plain `npm start` without database configuration keeps the local JSON store.

For a match with friends, choose **Create Lobby**, share the invite link or QR code, then have everyone ready up. The host starts the match. Remote players need access to the same running server.

In Team Deathmatch, Search and Destroy and Conquest, the lobby host assigns humans and bots to Alpha or Bravo before starting. Asymmetric matches such as 2 vs 6 are supported, with a maximum of 16 per team within the map's total player limit. Conquest has 16 total slots and starts with balanced teams by default. Assignments survive map changes and match launch; changing a team resets everyone's ready status. Humans joining a full live room replace a bot on its existing team.

The host can also choose **Easy**, **Normal** or **Hard** for each bot in the lobby. Difficulty affects awareness, reaction time, aiming and burst pauses. Choices survive map changes and reset readiness when edited. Bots can notice distant players in clear sight; small silhouettes and partial cover take longer to recognize.

To use a different port:

```bash
PORT=8080 npm start
```

## Career and shop

Open **Career** in the main menu to see your level, XP and the unlock tree. Kills, objectives, active play and completed matches earn XP. Every reward -- weapon optics and grips, skins, death signatures, sound kits, HUD themes, callsigns, reticles and nameplates -- opens automatically once its requirements and the node before it are complete. Nothing is bought, and no cosmetic changes combat stats. Training grants no career rewards.

You can play immediately as a guest. Use **Create Account** in the main menu or **Save your career** in the career page to create an optional account. Registration transfers this browser's guest XP and unlocks to the new account once. **Log in** on another device loads that account's career; it does not merge that device's guest progress.

Accounts use a username and a password with 12 to 128 characters. Save the private recovery code shown after registration: it lets you reset a forgotten password and is replaced after use. When email recovery is configured, add and confirm an email at registration or in account settings. Use **Forgot password? Email a reset link** to request a link that expires in 30 minutes. Resetting the password signs out all existing sessions. Account settings also let you change your password or log out. Your account username becomes your player name.

Guest progress stays linked to this browser through a cookie, so clearing cookies loses access to it. Account progress survives cookie clearing and is available after logging in again on the same game server. The recommended container stack stores accounts and careers in PostgreSQL; retain and back up its database volume. Existing JSON deployments keep their `/app/data` volume until they complete the [documented migration](docs/development.md#import-existing-json-data).

![Career and shop with a PostgreSQL test profile, equipped cosmetics and level progress](docs/screenshots/career-shop.png)

The shop groups HUD themes and callsigns into illustrated cards with level requirements, prices and equipped states. This browser capture uses a test profile after registration, purchases and a PostgreSQL restart.

The **Music** slider is available in the main menu, lobby, lobby browser, account, career and settings screens. Its 0–100% setting stays synchronized between screens and is saved in this browser, independently of game effects volume.

## Controls

These are the default keys. **Settings → Keyboard** lets you rebind 39 actions, clear a binding or restore defaults. Changes are saved in this browser, and the HUD shows the current bindings. Escape remains available for menus.

| Input | Action |
| --- | --- |
| `WASD` / mouse | Move / look |
| Hold `Q` / `E` | Lean left / right: peek around cover with head and weapon while the feet stay put |
| `Shift` / `Space` / `Ctrl` or `C` | Sprint / jump / crouch |
| `Space` again in midair | Grab a reachable ledge and pull up, even after releasing movement keys |
| Left / right mouse | Fire / aim down sights |
| `R` | Reload |
| `V` | Quick pickaxe hit for melee or block mining; returns to your weapon |
| `J` | Use or cancel your medkit: stand still for four seconds to fully heal. One per life, consumed only on completion. Movement, damage and combat actions interrupt it. |
| `1–9`, `0` or scroll wheel | Switch weapons |
| Hold `K` or middle mouse | Point and release to select. Scroll inside a group, or return to the center to cancel. |
| Hold and release `G` / press `H` | Throw / change throwable |
| `T` / `B` | Objective interaction, or enter/exit a nearby Conquest vehicle / S&D buy menu, Chaos Lab or Bastion supplies |
| `Tab` / `Escape` | Scoreboard / settings and pause menu |

WASD drives Conquest ground vehicles, Space brakes, the mouse aims and left click fires a tank's cannon. Moving vehicles coast after the driver exits. Helicopters use W/S cyclic movement, Space/Shift climb/descent and Ctrl/C hover braking. Jets use W/S throttle and Space/Shift pitch assistance. In both aircraft, mouse movement controls pitch and bank, A/D banks and Q/E applies rudder or yaw pedals. Thrust, bank, airspeed and momentum govern flight. Left click fires mounted rockets or cannon; T enters or exits. Jeeps and Helicopters carry four people; Tanks have a driver and independent gunner. Each team has two of every vehicle, providing eight hulls and 22 seats. Destroyed vehicles break into model parts and leave a wreck until respawn. Aircraft touch controls provide UP, DOWN, FIRE and BRAKE. See [Conquest](docs/conquest.md) for flight and bot behavior.

In Team Deathmatch, Search and Destroy and Bastion, Y pings what you aim at for your team and U held opens six quick calls; see [team pings](docs/pings.md).

See the [full controls](docs/development.md#controls) for charge weapons, sniper zoom, ladders and spectator controls.

## Run and develop

One Node.js process serves the client and runs an authoritative 60 Hz simulation over WebSockets. The client uses three.js and native JavaScript modules. There is no frontend build step.

```bash
npm test                  # Core contracts and gameplay/protocol checks
npm run browser:smoke     # Browser menu, lobby and gameplay flow
npm run maps:capture      # Deterministic map screenshots
npm run weapons:capture   # Weapon inspection renders
```

Browser checks and capture tools require a Chromium-based browser. Generated QA artifacts go into the ignored `.artifacts/` directory.

| Directory | Purpose |
| --- | --- |
| `public/` | Browser client, UI, rendering and assets |
| `server/` | HTTP/WebSocket server, rooms, simulation and bots |
| `shared/` | Map generation, movement, combat and mode rules |
| `tools/` | Tests, visual captures and audio checks |

For hosting, forward HTTP and WebSocket traffic to the same port. Match state lives in memory and resets when the server restarts. The [developer guide](docs/development.md) covers the protocol, weapon behavior, settings, testing and [container deployment](docs/development.md#container-deployment).

## Asset credits

West Quay and Conquest use the browser module from `@dimforge/rapier3d-compat` 0.19.3 under the [Apache 2.0 license](public/js/vendor/RAPIER-LICENSE.txt).

Audio sources and usage terms are recorded in [audio credits](public/assets/audio/LICENSES.md). The bundled QR generator includes its [license notice](public/js/vendor/qrcode-generator-2.0.4.LICENSE.txt). Generated audio has separate usage terms from the CC0 recordings.

Menu and shop layouts were built from [ImageGen screen references](docs/design/armory/README.md). The generated artwork, exact prompts and source manifest are in [the armory asset directory](public/assets/ui/armory/).
