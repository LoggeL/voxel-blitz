# Career cosmetics

Cosmetics are nodes on the career unlock tree; see [progression](progression.md) for the tree itself, its branches and the full node table. This note covers how the cosmetics render, sound and persist.

The collections contain nine weapon skins, two character skins, three death signatures and three original sound kits. Six of the weapon skins form the Blockworks set for the IRON PICK (the `knife` slot): Timber, Cobble, Gilded and Deep Diamond open by level in a chain, Ashforged and Runebound are mastery leaves under Deep Diamond. The ARMORY redesign adds only data or CSS rewards: callsigns, HUD themes, nameplates and three CSS reticles. Every weapon remains playable in every mode where that mode permits it. Gun Game uses its own weapon order and applies the player's equipped skin to each matching weapon.

| Item | Slot | Level | Additional requirement |
| --- | --- | ---: | --- |
| Timber | IRON PICK skin | 3 | None |
| Ignition | Death signature | 5 | None |
| Cobble | IRON PICK skin | 7 | None |
| Arcade | Sound kit | 10 | None |
| Overdrive | Rifle skin | 12 | Rifle mastery SPECIALIST (score 250) |
| Gilded | IRON PICK skin | 20 | None |
| Salvager | Character skin | 25 | None |
| Circuit | Death signature | 25 | None |
| Revenant | Character skin | 25 | Combat score 10,000 |
| High Noon | Revolver skin | 34 | Revolver mastery ELITE (score 1,000) |
| High Noon | Sound kit | 35 | None |
| Deep Diamond | IRON PICK skin | 40 | None |
| Ashforged | IRON PICK skin | 40 | IRON PICK mastery SPECIALIST (score 250) |
| Runebound | IRON PICK skin | 40 | IRON PICK mastery MASTER (score 2,500) |
| Foundry | Minigun skin | 44 | Minigun mastery MASTER (score 2,500) |
| Overdrive | Sound kit | 50 | None |
| Sovereign | Death signature | 75 | None |

Every requirement must be satisfied, and so must the node before each item in the tree. Every item is granted automatically; nothing is bought.

## Slots and who sees them

`LOADOUT_SLOTS` in `shared/career.js` is the single slot table. The ARMORY's LOADOUT tab lists it in this order and prints the audience line for each slot. `wire` slots ride the snapshot `cosmetics` object (`EQUIPPABLE_SLOTS` is derived from it and keeps its five ids and order); theme and callsign stay local.

| Slot | Label | Standard reset | On the wire | Who sees it |
| --- | --- | --- | --- | --- |
| `characterSkin` | OPERATOR SKIN | standard | yes | Everyone in the match |
| `signature` | DEATH SIGNATURE | standard | yes | Players you eliminate, on their death card |
| `sound` | SOUND KIT | standard | yes | You on kills, your victims on death, the lobby when you win |
| `theme` | HUD THEME | amber | no | Only you: HUD accent and crosshair |
| `title` | CALLSIGN | rookie | no | Only you: career badge and menu card |
| `reticle` | RETICLE | standard | yes | Only you: your crosshair |
| `nameplate` | NAMEPLATE | standard | yes | Everyone, beside your name on the scoreboard |

Weapon skins are chosen per weapon on the WEAPONS tab (`equipped.weaponSkins[weapon]`), with a per-weapon standard reset. Resetting the theme equips Amber and resetting the callsign equips Rookie.

## Mastery tiers

Tiers come from `MASTERY_TIERS` in `shared/career-mastery.js`: INITIATED 50, SPECIALIST 250, ELITE 1,000 and MASTER 2,500 mastery score, where score is human kills plus a quarter of bot and Bastion kills (at most 40 counted per weapon per match). Every tier pays a reward on all 15 mastery weapons (`MASTERY_WEAPON_IDS`: every free-pick weapon; gadget-only kit and Titanfall weapons have no tiers): three mastery nameplates and a Master callsign each, plus the three arsenal rewards. Overdrive, High Noon, Foundry, Ashforged and Runebound are mastery rewards too. Quick-melee kills are knife-slot kills, so they count for IRON PICK mastery. See [progression](progression.md#mastery).

## Attribution and persistence

The server counts accepted kill events, including the actual weapon used before a Gun Game stage advance. Training, self-kills and teammate kills never count. Human kills add to `mastery[w].kills` (which StatTrak shows); bot and Bastion kills add to `mastery[w].botKills` at a quarter weight toward the mastery score and still award their reduced career XP. Wins count completed matches; individual Search and Destroy round wins do not count as match wins.

Existing XP, kills, matches, unlocks and equipment are preserved; a legacy `credits` field is dropped on read and previously purchased items stay owned. Historical PvP attribution and weapon mastery start at zero because earlier profiles did not record them. File-backed profiles migrate when read. PostgreSQL adds immutable migration 2 (`schema-cosmetics.sql`) after checking the existing migration checksum; mastery, PvP kills and wins persist through account adoption and restart.

Equipment is checked against the server's tree and owned inventory. Client-provided item URLs or arbitrary model IDs are never used. Live snapshots carry the authoritative loadout for each player; kill events carry the killer's loadout for the death signature. Cached loadouts refresh after admission, profile reads, rewards, equip and reset. The simulation does not query the database every tick. Revoked identities return to standard presentation.

## Rendering

Each skin is an individual module under `public/js/cosmetics/skins/`. `SkinLayer` clones changed materials and owns added details so equipping one player cannot recolor another. The browser's KESTREL, FANG and HYDRA are Blender glTF models whose materials are white over a scanned map, so their skins repaint by the exported `partMaterial` role (optionally swapping the scan) and keep the numeric palette keys only for the procedural fallback; heated barrels and heat indicators are never repainted. Added details are placed on the Blender faces, and `tools/cosmetics-runtime-test.mjs` checks that each stays within its part's glTF bounds, so re-fit a skin when its weapon model changes. Those details are fitted to the glTF faces only: if a model fails to load, the procedural stand-in keeps the repaint and gets no added geometry. Removing a skin restores original materials and releases its added GPU resources. Gun details remain attached to their existing magazine, bolt and rotor parents. Team-colored character cloth is retained. Hitboxes, handling, damage, muzzle markers and sight anchors are unchanged.

Blockworks is one parametric module (`skins/pickaxe-tiers.js`): each tier remaps the eight IRON PICK sprite roles (head outline/dark/mid/light/highlight, handle outline/dark/light) by their stable palette keys, touching only the `pickaxe_head` and `pickaxe_handle` groups. Deep Diamond adds a faint emissive on the bright pixels; Runebound adds a violet enchantment glint, an additive shader overlay on cloned sprite geometry that reads page time per draw, so third-person rigs animate it too. See [the Blockworks design note](design/cosmetics/pickaxe-tiers.md).

The local gun, third-person carried gun and killcam use the same skin modules. Character palettes also affect local gun gloves and the visible local body. Added character details participate in normal death fades. The inventory images are rendered from these actual models, not separate illustrations: `public/assets/cosmetics/*.webp` holds transparent renders of all eleven skins and of the five factory looks (rifle, revolver, minigun, knife, operator). After changing a skin, one of these weapon models or the operator, run `node tools/render-cosmetic-previews.mjs` (muted headless Chrome with a real GPU) and look at the result before committing. Re-running the tool without a model change writes identical files (RUNEBOUND's glint is held at one shader time). The WEAPONS bench shows these pictures on its skin cards, including locked ones; the standard card of a weapon without a render keeps the weapon icon. Short landscape screens use a lower picture, and where the panel beside the inspector is 400 px or narrower the weapon rail becomes a strip above the cards.

The ARMORY inspector uses one interactive 3D viewer for the whole dialog: weapon and character skins, attachments on the selected weapon, and the WEAPONS tab's bench. Drag sideways to rotate (vertical swipes scroll the page, `touch-action: pan-y`), scroll or pinch to zoom; zoom buttons and **RESET VIEW** sit under the inspector. With the canvas focused, arrow keys rotate and tilt, plus/minus zoom, and Home or R resets the camera. **SHOW STANDARD** compares the original model while preserving the angle and attachments. Locked skins can be inspected without granting or equipping them.

Model geometry, materials and attachments come from the gameplay builders. The viewer is created lazily, rebuilt only when the model or skin changes, renders only on interaction/resize, honours `prefers-reduced-motion`, and releases its WebGL context when the ARMORY closes. Before 3D loads the stage shows static art and "LOADING 3D PREVIEW"; without WebGL it keeps the art and says "3D preview unavailable on this device". Every other kind previews with `cosmeticArtwork`: a mini HUD for themes, atlas art or a typographic plate for callsigns, a live `.vb-reticle-preview` using the real reticle CSS, and a scoreboard row with a real `.vb-sb-nameplate`.

`npm run models:browser` checks actual models, mouse/touch/keyboard interaction, standard comparison, saved and draft attachments, locked preview without inventory writes, responsive framing, context restoration and close/reopen cleanup. References, prompts and browser captures are recorded in [the viewer design note](design/model-viewer/README.md).

`/cosmetic-preview.html` provides an inspection view, standard comparison, first-person weapon view, character rear view and PNG export, and exposes the `__cosmeticStudio.capture(id)` hook the preview render tool uses. This page only previews models; it cannot grant or equip inventory.

## Audio

Each kit contains `kill.ogg`, `death.ogg`, `victory.ogg` and `sources.json`. Original ElevenLabs requests, request IDs when provided, reported character costs, source/output hashes and mastering settings are retained in each manifest; generation scripts read the existing Keychain credential without storing it in the project.

The killer hears their short kill confirmation. The victim hears the killer's death sting, which stops on respawn. At a completed match, the winner's kit plays; team wins use the highest-kill human on the winning team, with player ID breaking a tie. Joining during a result screen does not replay the anthem. Late kill confirmations cannot interrupt victory music.

Cosmetic channels share the gameplay master bus and also have separate volume/mute controls (CUE VOLUME, under the ARMORY's SOUND KIT slot). Only one cosmetic cue plays at a time. Suspended or unloaded cues are skipped rather than queued, death/reset/disconnect clears voices, and hiding the page stops them. Locked kits can be auditioned from the inspector; changing selection or closing it stops that preview.

Audio is checked for codec, duration, peaks, clipping and provenance. Signal checks do not replace a listening review.

## Validation

- `npm run career:test`: legacy career behavior, new authority and persistence contracts, UI state and sound preview lifecycle, runtime material isolation and bounded audio.
- `node tools/cosmetics-career-test.mjs --postgres`: isolated real PostgreSQL migration and restart checks.
- `npm test`: repository regression suite.
- Browser verification: real model inspection and first-person views, locked/earned inventory, equip/reset, sound previews and responsive layout.

Completed checks and the limits of the browser/audio review are recorded in [the validation note](design/cosmetics/validation.md).
