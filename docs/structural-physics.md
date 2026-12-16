# Structural physics

Every mode and map runs structural integrity on the authoritative server:
when blocks lose their support, they warn (`creak`), break loose and fall as
rigid chunks (`collapse`), crush whatever is under them, and leave rubble
where they land (`collapseLand`). This document is the contract between the
server (`server/sim/structure.js`, `server/sim/structure-field.js`,
`server/sim/structure-fracture.js`) and clients that present it. Shared rules
and the motion model live in `shared/structure.js`. Material tuning lives in
`shared/world/blocks.js`.

## Support rules

* **Anchors.** Natural ground never needs support and fully supports what
  rests on it. Ground is a material (`STRUCTURE_GROUND`: bedrock, grass,
  dirt, stone, sand, rock, sandstone, the Minecraft island and Nether
  materials, Bikini Bottom sand and reef rock, and the Frontier meadow, field,
  mud, gravel and needle ground) *and* a place: only ground material that forms the map's
  natural ground mass is an anchor (see *Natural ground* below). The same
  materials used to build (a stone wall, a sandbag line, a dirt bunker, the
  Minecraft B5 lighthouse lantern, the Citadel bell tower's stone cornices)
  are **demoted** to structural masonry. Load-time pins (below) are anchors
  too.
* **Structural blocks** are every other solid block. Their support `s` is in
  `1..254` (`STRUCTURE_RULES.supportMax`); `0` means unsupported.
  * Straight up from a supported block: no loss (`s(above) = s(below)`).
  * Sideways, or hanging under a supported block: lose
    `STRUCTURE_SIDE_COST[type]` of the block being supported. A material's
    **span** is how many such steps it reaches from the last supported
    block.
* Passable blocks (air, water, lava, portals, Minecraft ghost blocks) neither
  need nor give support.

| Class (`STRUCTURE_CLASS`) | Examples | Span | Density | Load | Rubble |
|---|---|---|---|---|---|
| `glass` | GLASS, MC_GLASS | 0 (rests only on the block below) | 0.3 | 2 | no |
| `foliage` | leaves, pine leaves, kelp, cactus, clouds | 4 | 0.1 | 1 | no |
| `wood` | WOOD, PLANK, crates, logs, timber, slides, wool | 4 | 0.5 | 40 | yes |
| `thin` | siding, ACCENT | 3 | 0.4 | 25 | yes |
| `masonry` (default) | BRICK, PALE, plaster, roof tiles, cobble, coral, BARRICADE | 6 | 1 | 80 | yes |
| `heavy` | CONCRETE, METAL, RUST, ASPHALT, steel, pool panels, vehicle props | 10 | 1.5 | 200 | yes |

*Load* (`STRUCTURE_LOAD`) is the mass one block carries as the last layer
under a structure (see *Load* below).

Steps are counted per block face (Manhattan): a 5x5 plank roof on four
corner posts stands (the centre is 4 steps from a post); a 7x7 one loses its
middle. A concrete deck reaches 10 blocks from a pier, so a 24-block bridge
needs its middle pier. The field is the unique fixpoint
`s(b) = max(0, max over neighbours n of s(n) - cost(n -> b))`; up edges cost
0, all others > 0, so there are no zero-cost cycles.

### Natural ground

`server/sim/structure-ground.js` labels every map template once, inside the
template field build (`SupportField.buildSteps`, same voxel scan). A ground
cell is natural when

1. a horizontal 5x5 square of ground cells at its height covers it (a 2D
   morphological opening per layer, `GROUND_RULES.plate`): terrain is wide at
   every height, a hill's cross-section is a blob, so slopes survive, while
   walls, piers, columns and lanterns are thinner than 5 blocks and drop out;
2. and its 6-connected component among the cells kept by (1) touches the
   bottom layers (`y <= 1`) or holds at least 2048 cells
   (`GROUND_RULES.minComponent`): stone floors and roofs held up by demoted
   walls and small detached solids drop out, floating islands (Minecraft
   B5's island over the Nether) stay.

Bedrock is never demoted (it cannot be destroyed). Every other ground cell
is demoted and behaves as masonry (span 6, density 1): it needs support,
gets pinned at load if it has none, creaks and falls. The demoted set is a
sparse bitmap over the field's 8^3 chunks (64 bytes per chunk that holds a
demoted cell), shared read-only by every room on the map; all kind checks go
through `SupportField.kindOf(type, x, y, z)` / `kindAt(x, y, z)`.

* **Per cell, per template.** Demotion is a property of the template cell:
  a ground block placed later on a demoted cell is building material, one
  placed anywhere else is ground (an anchor), as before. Falling ground
  material leaves no rubble (`STRUCTURE_RUBBLE` is 0 for ground ids): a
  landed stone would be an anchor wherever it came to rest. A room whose
  world no longer matches its template when the field is built (a bulk
  rewrite) labels its current voxels instead.
* **Thin natural edges** (cliff lips, ridge and dune crests, island
  undersides, 1-block map-edge cliffs) are thinner than the plate and are
  demoted too. They rest on the ground below them, so this changes nothing
  until they are undermined: then they fall like rock would. Demoted cells
  without support at load are pinned (49 on Minecraft B5, 7 on Citadel, 2 on
  Bikini Bottom, none elsewhere).
* **Known limits.** Ground material at least 5x5 thick and joined to the
  terrain stays ground: Dust II's one-block raised rock floor (339 cells),
  a two-block rock patch on Bikini Bottom (140), Causeway's out-of-bounds stone fill,
  Frontier site floors one block above the heightfield (1149 cells, no
  mounds over 3 blocks). No map has a building with walls that thick.

Per map (template): demoted ground cells, pins and the pins that are props
(below).

| Map | demoted | pins (props) | | Map | demoted | pins (props) |
|---|---|---|---|---|---|---|
| foundry | 3761 | 19 (11) | | killhouse | 3074 | 25 (25) |
| depot | 178 | 6 (6) | | harbor | 64 | 598 (598) |
| citadel | 3915 | 34 (24) | | canyon | 20794 | 234 (232) |
| solstice | 11111 | 644 (644) | | minecraft_b5 | 12535 | 236 (89) |
| caldera | 6297 | 44 (44) | | waterworld | 0 | 2270 (2270) |
| nuketown | 243 | 110 (110) | | causeway | 2131 | 4 (4) |
| dust2 | 3887 | 177 (177) | | bikini_bottom | 8433 | 197 (192) |
| reactor | 439 | 18 (18) | | frontier | 14743 | 1213 (1193) |

The old fragile rule stays: shooting a block also shatters the GLASS/LEAVES
stacked directly above it at once (`destroyBlock`), with the usual per-block
`block` events.

## Map stability at load (pins)

Each map template computes its field once per process (cached per template,
`SupportField.forWorld`). Any structural block left at `0` is **pinned**: it
becomes an anchor, chosen lowest block first, preferring blocks touching
supported ones, so the fewest pins hold the authored shape (Waterworld
platforms, Bikini Bottom props, Minecraft B5 clouds, cantilevered roofs).
Pins never change voxels: map fingerprints and V3 frames are untouched, and
`tools/structure-maps-test.mjs` asserts zero collapse events at load on every
map. A pinned block is still an ordinary destructible block; when it is
destroyed, what only it held creaks and falls, so damage next to authored
floating geometry behaves like damage anywhere else.

**Props.** A pin on a structure that stood on the ground at load (its solid
blocks, linked by faces or edges, reach natural ground) is a *prop*: it holds
the authored shape (a plank floor wider than its span, a lantern roof) only
while that structure still reaches the ground. Once the support pass after
removals has settled, the server searches from every removed block's
supported neighbours (faces and edges, downward first) through supported
blocks for natural ground or a non-prop pin; a structure that no longer
reaches either loses its props (they count as removed, credited to the
removal that cut it off) and falls like any cut-off structure. Doomed blocks
do not count as a connection, and their own fall runs the check again for
what they held. A search gives up after 65536 blocks (the structure then
counts as grounded). Pins of floating authored geometry (Minecraft B5's
clouds, which never touched the ground) stay anchors for good. Without props,
the Minecraft B5 lighthouse kept 475 of its 922 blocks floating after its
tower was shot through (20 pins on its floors and lantern).

The per-map pin counts are in the table above.

## Load

Support alone is connectivity: one column left under a tower holds all of
it. So once support has settled after removals, the server also weighs what
the cut layers carry (`StructureSystem.checkLoads`, `STRUCTURE_RULES.load`):

* **Which structures.** For each layer `y` cut in the pass (lowest first),
  the cut's cross-section is the cut cells, the live structural blocks of
  layer `y` joined to them (8-connected in the layer) and the cells of the
  map template's structure already lost there, at most 2048 cells
  (`planeCells`). Only a cross-section that has lost at least 20 %
  (`minCutShare`) is weighed, so earlier holes count even when the structure
  settles between cuts. For a room tracked since the pristine template the
  server counts structural removals by layer. Once the scan has accounted
  for all current cuts, it can stop if even that upper bound on earlier
  losses would leave the missing share below the threshold. A reset on a
  damaged map uses the full search.
* **What gets weighed.** The structure is the live structural
  blocks above `y` (6-connected) reached from above the cut; it is skipped
  when it reaches natural ground, a non-prop pin or ground in layer `y`, or
  has under 24 or over 6000 blocks (`minCells`, `maxCells`; larger buildings
  are left to the support rules). A pass weighs at most 6 structures
  (`maxChecks`) and visits at most 6000 blocks doing so.
* **The test.** Its *bearing* blocks are the live blocks of layer `y` under
  its bottom cells. It fails when its mass (sum of densities) exceeds their
  summed `STRUCTURE_LOAD` (crushed), or when its centre of mass is less than
  `tipMargin` (0.25 blocks) inside the convex hull of their footprints
  (tipping). A structure that already fails with this pass's cut cells (and
  those joined to them in the layer) counted as bearing is an authored
  overhang and is left alone.
* **The fall.** A failed structure is doomed like an unsupported cluster
  (one `creak`, credited to the cut), but falls whatever its support then:
  its bearing blocks crumble in place (`crumble`) and the rest falls as
  chunks. A tipping structure's chunks drift (`toppleDrift`, 0.9 m/s) and
  lean (`toppleSpin`, 0.9 rad/s about the cross axis) toward its centre of
  mass; a crushed one falls straight.
* **Numbers.** The Minecraft B5 lighthouse (wool ring, ~570 mass above its
  base) stands with a hole through 40 % of its ring at y 51-52 and comes
  down once just under half of the ring is gone, whether in one blast or
  block by block. Cost (`structure:bench`): p95 0.2 ms per tick on Foundry
  and 0.14 ms on Frontier under 2 rockets and 12 block breaks per second,
  spikes up to 3 ms.

## Server algorithm

* **Storage.** One byte per structural voxel in 8^3 chunks, allocated only
  where structural blocks exist (`255` marks a pin). Rooms fork the template
  field copy-on-write: an untouched room owns no chunks. Template fields:
  0.1-1.1 MB per small map, 3.9 MB for Frontier (shared by all its rooms);
  a Frontier room after a minute of heavy combat owned 1.5 MB.
* **Every mutation** reaches the system through the world's block listener
  (`world.onBlockChange`, `shared/world/state.js`): explosions, rockets, tank
  shells, bullets, mining, vehicle ramming, Bastion building and NPC breaching,
  TTT traps and restores, training gates, rubble. No call site has to opt in.
* In Conquest, a direct tank AP or HE hit breaks the one `METAL` cell the
  server traced through the voxel shape. It counts against the blast's block
  budget. Splash leaves steel intact. A closer player or vehicle intercepts
  the hit even if the same simulation step also reaches a beam.
* **Additions** raise support at once (max-relaxation over a bucket queue).
* **Removals** queue a pass that runs under `tickBudget` (1500 cell visits per
  tick) and resumes next tick: invalidate every block whose support was
  derived from a removed one (transitively), re-seed them from intact
  neighbours, refill, then cluster the blocks still at 0. Clustering is
  budgeted too. The incremental result equals a rebuild from scratch (the
  test suite checks this after every scenario and fuzz round).
* **Warning.** Each unsupported 6-connected cluster gets its own `creak`.
  The server announces up to `maxCreaksPerTick` (16) clusters listing up to
  `maxCreakCellsPerTick` (1024) cells per tick. Each gets the full
  `creakMs` (450 ms) from its announcement. A pillar placed in time can
  save a cluster. A replacement at the same coordinate cannot inherit the
  old cell's warning.
* **Release.** The server removes up to `maxRemovalsPerTick` (512) cells
  per tick as ordinary block deltas. A large unsupported cluster releases
  in complete vertical runs so the upper floors stay with their own bases.
  At release the server checks which cells still share faces. A cut made
  during the warning can leave two pieces with independent pivots.
* **Fracture.** The server measures the clearance beneath each vertical run
  and grows connected panels starting with the shortest drops. A panel
  can span one step in the surface below. A larger difference splits the
  fall. Runs with zero clearance crumble in place. For example, three
  cells of a roof can land on a ledge after one metre while the other five
  continue seven metres to the floor. A panel's width limit is twice the
  rounded mean material span plus one, clamped to 5 through 13 cells.
  A ten-cell plank beam over a flat floor splits into two equal halves.
  An identical concrete beam falls whole.
* **Limits.** Each chunk holds at most `maxChunkCells` (384) cells.
  Scripted falls and overloaded towers without a hinge split large
  releases along an 8³ grid and subdivide oversized bins. The default `maxChunksPerCluster` (12) covers every tick of one
  release. The room allows `maxActiveChunks` (32) in flight. Larger pieces
  in each batch take priority and excess pieces crumble in place.
* **Free fall.** Each detached panel without a hinge drops by its smallest clearance in whole cells.
  Small panels (up to 64 cells) can drift at 0.2 to 0.9 m/s away from the
  lost support. If an obstacle blocks that path, the panel drops the full
  distance straight down. Spin is visual only. The chunk serial and
  origin seed the motion so equal games give equal events.
* **Tipping in Conquest.** A connected upright section can rotate around
  its lowest supported edge after a cut. The mass distribution and the lost
  support determine the direction. A fixed tie break resolves symmetry.
  `STRUCTURE_RULES.tip` limits height, aspect ratio, gap, cell count and
  contacts. The room sweeps up to 1,408 rotating cells at once. Larger
  releases use the existing fracture rules. Scripted map events retain
  their authored motion.
  `server/sim/structure-tip.js` checks the rotating cells against current
  terrain at intervals of at most 0.32 m at the tip. A breakable contact
  takes damage based on speed at that radius. A surviving obstacle stops
  the section. Tall stacks split into height bands around one hinge.
  The upper band can continue to the street after the lower one hits
  the plinth. The server deposits rubble under the rotated footprint.
* **Crush damage.** Every tick the server sweeps the cells of each falling
  chunk against body and hull boxes. Panels from one natural collapse
  share a hit list, so a body on a seam takes a single hit. This includes
  all bands of a tipping tower. Scripted and other overloaded falls
  track hits per chunk. Damage is
  `min(250, 2.2 * sqrt(mass) * max(0, speed - 2))` with mass equal to the
  sum of block densities. A contact at landing deals at least
  `30 * sqrt(mass)` to anyone buried under the chunk. Hulls take three
  times that as `collision` damage. Damage only applies during the `live`
  phase and skips spawn-protected bodies.
* **Kill credit.** The cause is the combatant id of whoever destroyed the
  support (`destroyBlockDirect(..., cause)`, `damageBlock(..., cause)`:
  bullets, rockets and grenades via their owner, the pickaxe user, the ram
  driver, Bastion NPCs). Every removal carries its own attribution (cause,
  origin cell, scripted or not) through the support pass: the blocks it
  invalidates inherit it, and a cluster is credited to its first-invalidated
  block's removal (if that was a scripted edit, to the first other removal
  among its blocks). Removals by different players, or a world event, in the
  same tick or the same multi-tick pass never borrow each other's credit.
  The credit stays on the server (the wire names nobody). A kill goes through
  `engine.killPlayer` with weapon `collapse`; an unknown cause (or one that
  has left) is a world death (killer `''`). A chunk whose cause the mode does
  not allow to damage a body (a team-mate without friendly fire) passes
  through it without damage, like that player's shots would, and a hull the
  hull model refuses for the cause (own team) takes nothing either; there is
  no world-damage fallback. A suicide by your own collapse hurts and scores
  as one.
* **Landing.** The chunk damages the structural blocks it lands on
  (`6 * speed * min(4, sqrt(mass))` each, attributed to its cause), so a
  falling slab can break a plank floor and the floor collapses in turn.
  Each eligible bottom cell has a 40% chance of leaving rubble, up to 24
  piles per chunk. Debris settles up to six cells farther and needs an air
  cell above a solid surface with at least half its top face intact. This
  leaves water, portals and passable scenery in place. The server skips
  piles that would touch a body (0.25 m clearance), a hull or a structure
  objective. Each pile arrives as a normal block delta including its shape.
* **Chain reactions** fall out of the same rules: impacts break blocks,
  rubble on a doomed block is itself unsupported, and every removal (any
  path) runs the same pass.

## Scripted geometry

Mode scripts that move authored geometry (the Killhouse training course
gates, through the mode context's `blocks.set`) run inside
`engine.structure.authored(fn)`: a cluster those edits would leave
unsupported (the lintel over an opened gate) is pinned where it stands
instead of collapsing. Only clusters whose every block lost its support to
scripted edits are pinned: a player's demolition in the same tick still
falls. TTT traps are not scripted geometry in this sense: their collapse
trap and explosions bring structures down like any blast.

The opposite case is a scripted demolition: `structure.bringDown(keys,
{ cause, origin, chunkCap })` dooms the listed blocks whatever their
support. They creak once and fall `creakMs` later as chunks (at most
`chunkCap`, by default `maxChunksPerCluster`; the rest crumble), with rubble
and damage credited to `cause` like any cut. It returns the creak id, or
null while the system is inactive. The Conquest Iron Bridge collapse uses it
for its span (docs/conquest.md "Iron Bridge collapse", 16 chunks).

## Fine damage and shaped cells

Cells may carry a shape (docs/voxel-shapes.md). Support, mass, load and
falling stay **cell level**: a thin post carries like a full block.

* Rubble on a fine-damage map is a low pile (`rubbleShape`, at most 0.5 m)
  published as a shape; none is left on a cell with less than half of its top
  face (a rail, a curb), where it would hang in the air. Crush damage from a
  landing chunk has no line of travel and carves from the top.

Every shipped map enables `voxelShapes.damage` and `preserveCellBalance`.
The server applies the following rules in `server/sim/voxel-damage.js`.

* Each cell keeps its material's full `BLOCK_HP` and `MINING_HITS`, even when
  the map author gave it a thin shape. Each 1/16 of HP lost cuts up to one
  sub-voxel along the incoming path, starting at the point of contact. Once a
  plain block has lost 40% of its HP, subsequent cuts widen around the hit.
  At 95% damage a block can have lost 45 of its 64 sub-voxels. Previous
  cuts count toward that volume. The server keeps the remnant connected
  when the direct path leaves enough connected material. Authored thin
  parts keep narrow openings.
* A framed window tracks pane and frame HP separately, including windows
  whose coarse id is GLASS. Shattering the pane leaves the frame with its
  accumulated damage. Mining the pane takes one swing.
* Each mining swing widens a cavity around the contact. The remaining
  material stays within reach of the same aim until the last swing.
* Partial hits leave at least a quarter of the original material and retain
  the supporting material until the cell breaks. A pane may shatter entirely.
* A blast first applies normal whole-cell destruction. Its fringe then chips
  up to 48 surviving cells in sight. The same power curve reaches sub-voxels
  at half their resistance, with glass first and then the nearest material.
* A partial cut travels in a shape delta and clears the visual erosion row.
  Blocks too lightly damaged to cut and protected full blocks retain their
  normal erosion feedback.

`server/sim/damage-surfaces.js` protects fixed gameplay surfaces from partial
cuts. These include spawn floors, ladder supports, trap controls and volumes,
Bastion barricades and gates, battlefield ground, roads, bridge decks,
vehicle pads and flood zones. Whole-block rules still apply. New cuts and
landed rubble stop when a room reaches 32,768 shaped cells, including the
map's own shapes. This keeps the map-frame table within its 16-bit limit.

Custom maps can omit `voxelShapes.damage` for coarse damage. The shape test
fixture enables fine damage without `preserveCellBalance`, so HP scales with
authored fill (minimum 25%), a swing takes a half-cell cube and a cell
collapses below one quarter of its original fill.

Projectiles and ground fire meet a shaped cell only where its sub-voxels are
(any block still counts as solid for them, fluids included), so shots,
grenades and sight lines use real holes. A thrown grenade whose release point
would lie behind a thin part is released in front of it. Bots do not hop where
they can simply step up (`canStepTo`).

Cells supporting a mounted mine or bubble stay intact until the mount goes
away or the whole cell breaks. The QUARRY traces the remaining solid shape.
A successful pull removes the damaged cell or just the pane of a framed window.

## Round resets

Conquest and Bastion rematches and every TTT round (as Garry's Mod TTT cleans
the map each round) call `engine.restoreWorld()`: every changed voxel goes
back to the template as ordinary block deltas in that tick's snapshot (so
clients need nothing special), and `structure.reset()` returns to the
template field with nothing creaking or falling. TTT restores after its
traps reverted their own fills, at the switch from `post` to the next
round's `prep`.

## Placement

Bastion building (the only player construction) runs the shared
`canPlaceStructure` predicate. It accepts an optional `supported(cells)`
callback; the server passes `engine.structure.canSupport(cells, BARRICADE)`
and refuses unsupported block placements with reason `unsupported` (after
`floor`, before `occupied`). The client ghost cannot see support, so the
server also emits a mode event to the room:

```json
{ "t": "ev", "kind": "bastion_build_refused", "at": 1791488077942, "id": "p1",
  "reason": "unsupported", "x": 60, "y": 15, "z": 60, "type": "wall" }
```

`id` is the builder, `type` the requested structure kind; show
`BUILD_REASON_TEXT.unsupported` (`'NO STRUCTURAL SUPPORT'`,
`public/js/player/build-controller.js`) to that player.
Today's Bastion build zones only allow placement on the ground floor, so this
refusal is a safety net.

## Disabling

On by default in every mode. Off with `new GameEngine({ structural: false })`,
a mode policy whose `rules.structural === false`, or `VOXEL_STRUCTURAL=0` in
the server environment. Engines whose world is not a state-API world
(ad-hoc test stubs) stay inert.

## Wire format

All four are `tick.events` entries (`t: 'ev'`). `at` is the server clock (ms)
of the tick that carries the event, equal to that snapshot's `now`. Blocks are
`o` (integer origin, the minimum corner of the listed cells) plus `b`, a flat
integer list of `[dx, dy, dz, type]` per block relative to `o` (decode with
`structureEventCells(event)`); `n` is the total block count (`b` is capped at
`eventCells`, 1024 blocks). Keys per kind are pinned in
`tools/lib/protocol-contract.mjs` (`STRUCTURE_EVENT_KEYS`).

### `creak` — support lost, the fall follows

```json
{ "t": "ev", "kind": "creak", "id": "k3", "at": 1791488077492, "fall": 450,
  "n": 3, "o": [31, 15, 40], "b": [0,0,0,7, 1,0,0,7, 2,0,0,7] }
```

`id` names the cluster (`k…`), `fall` is the ms until it drops. Present a
shake, dust trickle and creak sound on the listed blocks. Blocks that regain
support stay, so stop at `at + fall` whether or not a `collapse` follows.

### `collapse` — a rigid chunk falls

```json
{ "t": "ev", "kind": "collapse", "id": "c7", "k": "k3", "at": 1791488077942,
  "n": 3, "o": [31, 15, 40], "b": [0,0,0,7, 1,0,0,7, 2,0,0,7],
  "p": [32.5, 15.5, 40.5], "v": [0, 0, 0], "w": [0.12, 0, -0.31],
  "g": 24, "land": 289 }
```

* `k` identifies the creak cluster. Several chunks can share it, each
  with its own `id`, flight time and `collapseLand`. To protect the traitor's
  identity in TTT, only the mode's own `hit` and `kill` rules reveal who
  brought the structure down.
* The same tick's `tick.blocks` already set these cells to air (no per-block
  `block` events are sent for collapses, so no per-block debris either).
* Free motion, `t` ms after `at`, clamped to `land`:
  `d(t) = v t + (0, -g t^2 / 2, 0)` (seconds inside), and a rotation of
  `|w| t` radians about the unit axis `w / |w|` through the pivot `p`. A
  block centre `c` is drawn at `p + d(t) + R(t) (c - p)`. Use
  `collapsePoint(event, point, tMs)`, `collapseOffset` and
  `collapseRotation` from `shared/structure.js`. Rotation is visual; the
  server collides the unrotated blocks.
* A Conquest tip adds `hinge: [x, y, z, drop, turnMs?]`. The first three
  values mark the pivot edge. The pivot drops by at most `drop` blocks.
  The axis of `w` gives the direction. With `u = t / (turnMs ?? land)`,
  the angle in radians is `π/2 × u × (0.18 + 0.82 × u)`. A shorter
  `turnMs` lets the tip swing past horizontal over a lower surface.
  Server and renderer use `collapseMatrix` for the same pose.
* The server sends `collapseLand` with the rubble deltas. When a tip hits
  something early, the optional `stop` is the elapsed time in milliseconds
  to sample on the original curve. Keep the original `land` for the curve.

### `collapseLand` — impact

```json
{ "t": "ev", "kind": "collapseLand", "id": "c7", "at": 1791488078231,
  "x": 32.5, "y": 11.5, "z": 40.5, "n": 3, "r": 1, "speed": 9.8 }
```

Impact point (the pivot at landing), the chunk's block count, rubble blocks
left (they arrive as `tick.blocks` in the same snapshot) and impact speed in
m/s: drive the dust burst, debris amount, impact sound and camera shake.

### `crumble` — blocks removed without falling

```json
{ "t": "ev", "kind": "crumble", "id": "k3", "at": 1791488077942,
  "n": 900, "o": [60, 11, 60], "b": [ ... ] }
```

Cluster blocks past the chunk caps, or with nowhere to fall. They were
removed by `tick.blocks`; burst them in place (dust, a few debris pieces).

### Damage and kills

Crushes are ordinary `hit` events (`attacker` the credited id or `''`) and
`kill` events with `w: "collapse"` (the kill-feed icon/label key,
`COLLAPSE_WEAPON`).

### Late joiners and reconnects

Map frames and patches contain the current voxels and shaped rubble.
Conquest also sends active `collapse` events once in `welcome.falling`.
At the end of boot, `StructureFx.resumeFalls` combines these with buffered
events by ID and presents only sections still moving on the server clock.
Other modes receive the edited terrain and subsequent landing deltas.

## Client presentation

`public/js/fx/structure-fx.js` (`StructureFx`) presents the four events in every
mode; `main.js` owns one per match, the killcam one per replay.

In Conquest, the client loads Rapier after entering play. Nearby losses
spawn a bounded set of short-lived convex fragments. The fragment colliders
track local changes to the terrain, including shaped openings. These pieces
are visual only. If the physics module cannot load, ordinary chips still
play. Support, collisions with players and vehicles, and solid rubble stay
on the server.

### Timing: deltas arrive before their events

`tick.blocks` apply the moment a snapshot arrives; its events are drained one
presentation delay later (30-180 ms, `NetClient.interpolate`). Events therefore
never write terrain: the `block` event only plays debris and sound, because by
then a newer delta (rubble in the broken cell) may own it. A collapse whose
blocks simply vanished on arrival would leave a gap until the chunk is drawn.
So the Game hands every snapshot to `StructureFx.receive(snapshot)` *before*
`applySnapshotBlocks` (`main.js` `handleTick`: live phase, not during a
replay), and the fx animates on the presented server clock
(`NetClient.presentedServerTime(now)`, the clock events are drained on):

* **Proxies.** Cells a structure event will move are hidden from the terrain
  mesher (`ChunkStore.hideCells`, reference counted: the mesher draws them as
  air) and drawn by proxy meshes built with the terrain mesher itself
  (`ChunkStore.meshCells` with the live store as neighbourhood, so faces, AO,
  macro tone and edge lips match the chunk exactly). Proxies are world-aligned
  8^3 sections (each inside one 16 x 16 terrain column, the grid the server
  splits big clusters on); a section becomes visible in the frame its terrain
  column was rebuilt without those cells (`rec.serial`, checked after
  `WorldView.update` drained the rebuild budget). Until then the old terrain
  mesh still draws them: no gap, no double.
* **`creak`** (on arrival): its cells go under a proxy. On the presented
  clock, from `at` to `at + fall`, the proxy shakes (0.8 to 3 cm, rising),
  grit (`grit` particles) trickles from the cluster's underside, faster toward
  the fall, and `sfx.structureCreak` plays at the cluster centre.
* **`collapse`** (on arrival): the chunk mesh is built from `b` with
  `meshCells` and only the chunk's own blocks as neighbours (internal faces
  culled; 384 blocks mesh in about 0.6 ms in Node on an M-series Mac) and kept
  hidden; its cells are claimed from the creak proxy, or covered by a new
  proxy when no creak was seen (late join). At `at` on the presented clock the
  chunk takes its cells from the proxies in the same frame and is posed every
  frame with `collapseMatrix` (an allocation-free 3x4 form of
  `collapsePoint`, `shared/structure.js`) as its matrix. It shares the terrain
  materials, which sample the voxel light at the moved position (`modelMatrix`
  in the terrain vertex shader, identity for terrain chunks). Medium tier and
  up leave a dust trail. At `at + land` it breaks into block-coloured chips
  (`ImpactFX`).
* **`collapseLand`** (on arrival): rubble deltas of the same snapshot inside
  the chunk's landing box are hidden until the chunk lands, so rubble never
  appears under a chunk still in the air; the landed chunk stays until the
  terrain rebuilt with the rubble. On the presented clock at `at`: a dust ring
  rolling out over the footprint plus a slower billow, debris bits, camera
  shake (trauma up to 0.7, falling off over 10 + 4 sqrt(n) m, capped at 70 m)
  and `sfx.structureImpact` (debris takes of the chunk's material, a
  procedural slam scaled by `n` and `speed`, a far rumble for big chunks).
* **`crumble`** (on arrival): cells are claimed like a collapse; at `at` the
  proxies let go and the blocks burst into chips, dust and grit with
  `sfx.structureCrumble`.
* **Saved blocks.** Creak cells nobody claimed by `at + fall + 200 ms` (and
  once snapshots up to then have arrived) go back to the terrain; the proxy
  stays until that rebuild. Any other delta into a proxy cell (a rocket during
  the creak) drops it from the proxy at once.

### Replays, kill feed, Bastion

* The killcam history keeps the four kinds (`killcam-history.js`). A replay
  runs its own `StructureFx` without proxies (`masking: false`): the replay
  terrain and the events advance together, so chunks appear in the frame their
  blocks leave, with dust from a small replay particle field. The live fx
  clears (every cell back to the terrain) when a replay starts.
* Crush kills (`w: "collapse"`) read COLLAPSE in the kill feed with a falling
  blocks glyph (`KILL_KEY_ICONS.collapse`), in the death recap, on the deploy
  card and on the killcam banner.
* `bastion_build_refused` for the local builder shows
  `BUILD_REASON_TEXT.unsupported` in the build prompt for 2.2 s
  (`BuildController.refused`), or as a Bastion banner when build mode is
  closed.

### Meshing budget

Proxy sections and chunk meshes are built within `STRUCTURE_FX.meshBudgetMs`
(3 ms) per frame, receipts included, oldest first (chunks before sections).
A creak section past the budget stays *pending*: it owns its cells but has
not hidden them, so the terrain keeps drawing them until a later frame
meshes the section and hides them (then the usual swap on rebuild). Nothing
that the store loses waits: a cover proxy is meshed on receipt, a pending
section whose cells a collapse or crumble claims is meshed when that
snapshot arrives, and a chunk whose mesh is still queued at its start is
built then. If a section is not shown yet when a chunk or crumble takes its
cells (its terrain column has not rebuilt since, a starved rebuild budget),
that column is rebuilt at once, so a block is never drawn twice or missing.
180 creaks over 36 columns: 6 ms to receive with the budget (20 of 180
sections meshed, the rest over the next frames) instead of 27 ms meshing
everything at once (Node, M-series Mac).

### Graphics tiers and budgets

| | LOW | MEDIUM | HIGH | ULTRA |
|---|---|---|---|---|
| Live chunk meshes (more burst in place) | 6 | 12 | 24 | 32 |
| Particle share (grit, dust, chips) | 35 % | 65 % | 100 % | 100 % |
| Falling dust trails | – | on | on | on |

Proxies and chunks share the terrain materials (no new shader program). Dust
uses the match's `ParticleField` (now created in every mode: the tier's
capacity in Conquest, at most 2048 slots elsewhere), chips the `ImpactFX`
pool. Geometries are disposed when a section or chunk goes; the per-frame
update allocates nothing in steady state (index loops, a preallocated matrix
and position and emit-parameter scratch). Sound: `docs/audio/conquest-sfx.md`
("Structural collapses"); outside Conquest `sfx.loadStructureBank` decodes the
nine licensed takes it uses.

### Captures

`node tools/structure-capture.mjs` (muted CDP, `public/structure-capture.html`)
replays a scripted collapse on Canyon through the live pieces: a roof whose
pillars were shot away, a wooden platform on a broken post and a crumbling
lintel. The frames are in `docs/design/structure/captures/`.

## Performance

`npm run structure:bench -- --map foundry,frontier,redrock` simulates
60 seconds of combat per map at two area impacts and twelve block breaks
per second. The table shows local structural simulation time per tick on
an M5 Pro with Node 24.18.0. Percentiles are medians of three consecutive
runs. Maxima are the slowest individual ticks across those runs and vary
with host load.

| Map | p50 / p95 / p99 (µs) | Max (µs) | Support visits p95 / max | Falling chunks |
|---|---|---|---|---|
| Foundry | 0 / 124 / 499 | 1820 | 73 / 798 | 63 |
| Frontier | 12 / 189 / 999 | 4734 | 70 / 1343 | 383 |
| Redrock | 4 / 132 / 575 | 2605 | 69 / 1013 | 203 |

In a separate comparison on the same inputs, all 4,332 load checks agreed
with a full cross-section search. The early exit reduced the number of
cells visited from 1,053,872 to 489,658. A 9×9×20 concrete tower whose base
is removed in one tick releases all 1,539 remaining cells in four batches.
Seven chunks each drop one block, with no overflow into `crumble`.

A template field builds once per process in 2 to 60 ms per small map and
about 150 to 160 ms for Frontier (about 400 to 500 ms on the production
host). The natural-ground
labeling adds about 10-20 ms to Frontier's build (it reuses the build's voxel
scan and works on 32-cell words; 3-10 ms per small map) and the prop
classification a few ms; the scan now yields every 256 rows, so the longest
build step is about 5 ms on Frontier. The prop check after removals costs
about 0.05 ms per call (max 0.9 ms, Waterworld, 30 s of 4 rockets/s plus 20
block breaks/s); 30 s `structure:bench` runs with it measured structure time
per tick p95 42 / max 419 us on Foundry and p95 70 / max 582 us on Frontier. Built at a room's creation,
it stalled every running room's ticks, so the server prepares them ahead
(`server/index.js`, `server/sim/structure.js`): Frontier's in its boot
preparation before listening (the field takes 150-190 ms there under load;
`listening` came after 1.36-1.37 s instead of 1.25-1.31 s with
`VOXEL_STRUCTURAL=0`, niced, on a Mac), the other maps' (2-50 ms each) after
listening, smallest first, in slices (`warmStructureTemplates`;
`VOXEL_STRUCTURE_WARM=0` skips it). The field build is a resumable generator
(`SupportField.buildSteps`, yielding about every 4096 cell visits); each
slice advances it for at most 2 ms and runs right after a room tick
completed (`afterRoomTick` in `server/game.js`: setImmediate after the ticks
due in that event-loop turn, one slice per gap), or at once while no room
ticks. Rooms keep running during it, and a room created on a map whose build
is half done finishes that build itself. The first room on a warmed map
forks a ready field (0.1 ms, 4 ms Frontier). Measured with three 60 Hz rooms
running (`.conquest-work/wip/collapse-fix/f6-tick-intervals.mjs`): the
sliced warm-up (154 ms of work in 79 slices over about 1 s, longest slice
4.9 ms) left the tick interval at p99 18.0 / max 18.4 ms (17.5-17.8 ms
without warm-up), where building each map whole in one macrotask stretched
an interval to 57 ms (Waterworld, 46 ms).

## Tests

* `tools/multiplayer-fracture-test.mjs` checks the Juniper Post sign through
  the lobby with two observers, a mid-fall join and a post-impact join.
* `tools/rigid-fragments-test.mjs` checks glass and frame separation, support
  removal, frame rates, capacity and cleanup.

* `tools/structure-test.mjs`: material spans, roof and pillars, bridge pier,
  chain reaction through a plank floor, budget spreading and chunk caps,
  determinism, a randomized fuzz against rebuilds, crush damage with kill
  credit, environmental crush and rubble clearance, explosion attribution and
  hull damage, glass sills, placement refusal, the disabled flag, late-join
  map frames, the bot terrain journal, the wire contract (no attacker in any
  structure event), per-removal credit in one tick and across a multi-tick
  pass, scripted edits next to a demolition, no friendly crush (bodies and
  hulls, no world fallback, suicides stay), the per-tick creak caps, ground
  material as building material (a stone tower and a sand wall fall, a hill,
  a floating island and bedrock stay ground, a small floating stone block is
  pinned for good, no ground rubble, later placements) and props (a deck
  whose middle is pinned falls whole once its posts are cut). The collapse
  cases cover a stepped landing, cuts and replacement during a warning,
  material-dependent splitting, complete tower columns across ticks, one
  hit at a seam, drift beside a ledge, liquid and portal preservation,
  thin surfaces, the shape budget and the room's active chunk limit. A
  slab cut in stages checks that a shortened load search still reaches
  the 20% threshold and agrees with a full scan after reset.
* `tools/voxel-damage-test.mjs`: fine damage on the shaped fixture (carves,
  holes, glass, collapse, blast fringe, restore), hazards and mines on detail
  cells, rubble, bot hop probe, and a map without shapes staying as before.
* `tools/voxel-damage-live-test.mjs` checks real cover and ray holes on every
  shipped map, fixed-aim mining counts, separate pane and frame damage,
  protected surfaces, blast limits and Conquest, Bastion and TTT resets.
* `tools/ttt-traps-test.mjs`: a TTT round's craters are restored at the next
  round's start and reach clients as block deltas.
* `tools/structure-maps-test.mjs`: every map loads with zero collapses,
  unchanged fingerprints and bounded memory; damage around pins settles and
  matches a rebuild. Per map, the two largest ground-material structures
  away from the map edge lose the lowest block of every column and exactly
  the blocks fall that would fall if they were brick. The Minecraft B5
  lighthouse (tower cut two blocks above its floor) and the Citadel bell
  tower (cut below its lower cornice) come down completely.
* `tools/structure-client-test.mjs`: the client presentation on a real
  `ChunkStore`: every block drawn exactly once (terrain, proxy or chunk) at
  every step from creak to rubble, per-column swaps, saved creaks, cover
  proxies, crumbles, rubble held until the landing, geometry disposal, tier
  caps, replays, kill feed, the Bastion refusal, the wiring, the meshing
  budget (36 creaks meshed one per frame, a collapse claiming pending
  sections, chunks built at their start, exactly once in every frame) and
  the server's sliced template warm-up (resumable from a room creation,
  equal to a one-shot build, `afterRoomTick`).
* All three run in `npm run blocks:test` (`npm run structure:test`).
