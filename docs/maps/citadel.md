# Citadel: outer ward

The ring between the three strongholds and the curtain wall, where the team
spawns stand, is a garrison bailey (`shared/world/ward-citadel.js`). Courtyard,
keep and compound paving, sites, spawn anchors, power-up pads and route lengths
are unchanged.

- **Ground**: turf verges, worn earth, straw and a gravel patrol track replace
  the bare paving. Floor cells only. The four block types (`BAILEY_*`, ids
  112-115) behave exactly like `CONCRETE` for damage, mining, grenades and
  structure; they only look, sound and grow tufts like the natural ground they
  show.
- **Cover**: supply wagons, sutler stalls, stacked stores and crates, firewood,
  broken garden walls, wells, three trees and lean-tos along the curtain.
- **Curtain**: heraldic hangings are set into the inner face; the shell behind
  them stays whole.

## Placement rules

- Spawn anchors and power-up pads keep two clear cells around them, and no
  candidate that `SpawnSelector.expand` derives from them may stand on a prop.
- Away from the spawns, walls run along the walks, never across them, so every
  walk stays a through route.
- The columns x = 10..11 stay clear between the two spawn lines
  (`tools/mode-lobby-smoke.mjs` stages its S&D duel there).

`node tools/citadel-ward-test.mjs` checks open and connected spawn anchors, the
spawn candidates, the share of open floor without cover and the bot routes.

## Battlements

The two bridges between the keep towers carry their merlons along the bridge.
Before 2026-12-05 they ran across it, as rows of floating blocks over the
courtyard.

## Bot navigation

Citadel declares `navigation: { mode: 'surface', cell: 2, maxStep: 1 }`
(`shared/world/metadata.js`), so bots route on the 2.5D surface graph of
`server/bot-surface-nav.js` in every mode, up to Site B on the raised compound.
Cells under 4 m get stricter rules there (layer height taken at the cell centre,
jump headroom, no snapping into slivers); Frontier and Redrock keep cell 4 and
their old behaviour.

Twelve seeded 90-second runs with 11 bots (2026-12-05), straight-line steering
before the ward and surface graph with it:

| | TDM before | TDM now | FFA before | FFA now |
|---|---|---|---|---|
| blocked bot ticks | 14.4 % | 2.9 % | 17.4 % | 2.7 % |
| stalls over 2 s per run | 17.1 | 0.3 | 22.2 | 0.3 |
| kills per run | 12.7 | 24.0 | 40.2 | 48.9 |

The graph is built on first use (about 20 ms on an M-series Mac), not during
boot warm-up. One nook behind a one-voxel keep doorway (57, 63) can still hold
a bot for a few seconds.
