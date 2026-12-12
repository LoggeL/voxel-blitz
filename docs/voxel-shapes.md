# Shaped cells (dynamic grid)

The 1 m voxel grid stays the coarse level. A cell MAY carry a **shape**: a fine
grid of `res^3` sub-voxels (`SHAPE_RES = 4`, 0.25 m; 2 and 8 are accepted by the
code, nothing is authored at 8 yet). Only shaped cells cost memory. A world
without shapes takes the old code paths and keeps its old bytes.

Frontier's village and Redrock's mine start with [authored shapes](#authoring-conquest-maps).
Every shipped map also enables [fine damage](structural-physics.md#fine-damage-and-shaped-cells).
The server cuts holes where a hit lands, tracks their shape through subsequent
hits and restores the original geometry when the mode resets the map.

## Rules

1. `getBlock` stays the coarse truth. A shaped cell has a block id other than
   AIR that the shape holds (`shapeHasMaterial`). The default is the primary
   material (most frequent non-glass id; the glass id if there is only glass);
   an author may keep another one, such as GLASS for a framed window. Code that
   only asks `getBlock` sees a full solid block.
2. `setBlock` always yields a full cell: it drops any shape, also when the id
   stays the same.
3. Shapes are immutable and interned. A full single-material shape is a plain
   block, an empty one is AIR. Sub-voxel materials are solid block ids only.
4. Walking: wherever shapes exist, a grounded, not jumping body walks up ledges
   of at most `MOVEMENT_RULES.stepHeight` (0.5 m) and down them without falling.
   This also means that from a 0.5 m surface a full 1 m block is a step. Vaults
   settle onto the real surface. Server and prediction share this code; the
   client camera eases the step (presentation only). A held jump key switches
   the steps off even when prone drops the jump itself. A partial position
   correction that would leave the predicted body inside a shaped cell takes the
   authoritative height, then the authoritative position (`unembed`).
5. A point near a hit face is not "inside" just because its cell is solid. Use
   `pointSolid` / `shapeTopAt`, or refuse shaped cells. `y + 1` is not the
   surface of a shaped cell.

## API

`shared/world/voxel-shapes.js` (a Shape is `{ res, cells, count, fill,
material, code }`, sub-voxel index `x + res * (y + res * z)`):

| Group | Functions |
| --- | --- |
| Build | `createShape(res, cells)`, `shapeFromBoxes(boxes, res)`, `fullShape`, `fullShapeCells`, `rotateShapeY(shape, quarterTurns)` (2 = 180 degrees), `carveShape(shape, remove)`, `rubbleShape(material, seed)` |
| Wire | `encodeShape` / `decodeShape` (base64), `shapeBytes` / `shapeFromBytes` |
| Geometry (cell-local 0..1) | `boxHitsShape`, `raycastShape`, `shapeTopAt`, `shapeLightClass`, `uniformMaterial` |
| Index | `shapeHasMaterial(shape, id)`, `createShapeColumns(dimensions)`, `SHAPE_COLUMN` (16) |
| Getters | `solidFrom(getBlock, isSolid)`, `withShapes(predicate, source)`, `pointSolid(solidAt, x, y, z)`, `usesShapes(solidAt)`, `isGlassMaterial`, `isShapeMaterial` |

**Support travels with the getter.** A solidity or block function that is passed
around alone carries `.shapeAt(x, y, z)` (integer cell, callable without `this`)
and `.hasShapes()`. A closure without them sees full cells: safe, never a crash,
but holes and thin parts are then solid for that caller. A wrapper whose
solidity can come from something else (the Bastion gate) answers `null` there.
When you wrap a predicate, keep your own base rule and add the shapes with
`withShapes`; do not swap it for another predicate.

World states (`shared/world/state.js`): `shapeAt`,
`setShape(x, y, z, shape, { id })` (false when the shape does not hold `id`),
`setCell(x, y, z, v, shape | code | null)` (a shape that does not hold `v` is
ignored), `shapesIn(cx, cz, visit)` (every shaped cell of a 16x16 column),
`templateShape`, `restoreCell`, `hasShapes`, `shapeCount`, `shapeEntries()`,
`shapeMap`, `fineDamage` (`meta.voxelShapes.damage`). `getBlock.shapeAt`,
`.hasShapes` and `.shapesIn` are set, also on the `worlddata.js` singleton and
the killcam terrain (`ChunkStore` takes `{ shapeAt, shapesIn }`).
A shape change bumps `mutationCount` and `navigationRevision`; `onBlockChange`
fires only when the coarse id changes. `shared/worlddata.js` exports the
singleton's `shapeAt`, `setShape`, `setCell`.

`raycastVoxels` on a shaped hit also returns `sub`, `mat` (the struck
material) and `exit`.

Server (`GameEngine`): publish a shape edit with `world.setShape(...)` followed
by `pushShapeDelta(x, y, z)`, which keeps the cell's accumulated damage (it is
forgotten only when the cell became AIR). `pushBlockDelta` stays the full
replacement. `blockGlass` holds damage to glass sub-voxels in mixed cells.

## Who reads shapes

| Reader | Behaviour on shaped cells |
| --- | --- |
| Infantry, bullets, projectiles, sight, spawn rays, bots' perception and cover | fine shape |
| Vehicle and titan hulls, bot surface graph, radar, far terrain, large-map light | whole cell (as without shapes) |
| Bodies pushed by or leaving a hull, titan dismount, grunt and spawn footing | fine surface |
| Pilot wallrun and grapple | fine matter; the run itself stays on the cell face |
| AT mines, spawn beacons, claymores | refused on a shaped cell |
| Supply crates, sensors, parachutes | real surface (crates refused when a part reaches into them) |
| Mortars | only where the floor under the baseplate reaches the full block height |
| Crates, beacons, mortars, flag caches | lost or silent when the part they stand on is gone |
| Cameras (vehicle, killcam seat) | boom looks past shapes filled less than 0.35 |

Whole cells still show visual erosion while damage is below the first cut
or the surface is protected. The first shape delta clears that overlay.
A damaged shaped cell is drawn eroded (render only) when fine damage is off.

Still whole-cell, presentation or caller-owned: spectator camera, titan ability
rays and placement, titan mounts point probe, bot recon and FPV sight.

## Storage and wire (`shared/world/serialize.js`)

Shape section, little endian: `u16 tableCount; tableCount x (u16 length,
shapeBytes); u32 recordCount; recordCount x (u32 cell index, u16 table index)`,
records ascending by cell index. `shapeBytes` = `res u8, runCount u16, (length
u8, material u8)*`.

- Full world: V1/V2 without shapes (unchanged bytes), else V4 = `'VB', 4,
  VOXEL_SHAPE_VERSION, 0, u32 baseLength, V1|V2 bytes, shape section`.
- Map frame: still V3. Kind bit `0x80` appends a shape section with the live
  shape of every patched cell; patched cells drop the template's shape.
- Live delta row: `{ i, v, s? }`, `s` only when the cell is shaped after the
  change. A missing, malformed or foreign `s` means a full cell.

Version gate: `frontier` and `redrock` are played in Conquest and Titanfall,
and both refuse older client code (`CONQUEST_CONTRACT_VERSION` 11,
`TITANFALL_CONTRACT_VERSION` 2; close code 4010).

## Authoring (Conquest maps)

`frontier` and `redrock` are carved by a pass over the finished voxels
(`shared/world/shape-pass.js`). After `reopenReserved`, each generator
(`shared/world/{frontier,redrock}-sites/generate.js`) calls one module per site
from `shapes/` beside it, in this order: Frontier `farm`, `village`, `bridge`,
`bunkers`, `works`, `places`; Redrock `oasis`, `mine`, `dam`, `radar`,
`railhead`, `places`. A bare generator call (a world without `setShape`) stays
unshaped. Generator code must not import `worlddata.js` or `templates.js`
(import cycle).

A site module:

```js
export const ENABLED = true;   // false: the site stays as generated
export const BOX = Object.freeze({ x0, y0, z0, x1, y1, z1 }); // inclusive; it writes only here
export function shapeSite(pass, kit) {}  // kit: the generator's site kit (features, terrain)
```

With every site off (or empty) the map is byte for byte the unshaped one.

The pass has `get(x, y, z)`, `solid(x, y, z)`, `put(x, y, z, shape)` (true when
written), `count`, `distinct` and `refused`; for debugging also `reasons` and
`refusal(x, y, z, shape)`. Brushes (`shared/world/shape-brushes.js`) use only
`get`, `solid` and `put`, and are deterministic (position hash, no rng).

**Replace only.** `put` keeps the cell's block id, so nothing is added or
emptied: the coarse voxels, and with them hulls, bot graph, flood plans and
event filters, are unchanged, and a shaped map serializes as V4 around exactly
the old V2 bytes. A full shape of the id gives the plain block back.

`put` refuses:

- outside the map or `y < 1`, an empty shape, a cell that is air, fluid or not
  solid, a shape without the cell's block id;
- landscape: ground, rock, mud, gravel, foliage and tree materials anywhere;
  `STONE`, `DUST_SANDSTONE`, `DUST_FLOOR`, `FIELD_WHEAT`, `SCORCHED_EARTH`,
  `MC_COBBLE`, `MC_MOSSY` at or below the column's terrain top; `CONCRETE`,
  `ASPHALT`, `PALE`, `PLANK`, `COBBLE_WALL` as that top voxel itself; palm
  trunks; sandstone that is rock (touching `DUST_ROCK`, boulder tumbles, Arch
  Rock, the Signal Butte knoll). Built things of these kinds stay full too
  (pillbox earth covers, tailings, sleeper ballast);
- roads and fords up to their surface; bridge decks (the top two voxels of
  every bridge column, which includes the dam crest road);
- spawn floors, flag and cache homes, vehicle pads and moorings, the two HQ
  plateaus whole, ladder volumes with their supports, radar mount voxels,
  Redrock's radar head column (x 564, z 249), the Iron Bridge's bottom chord
  and the sluice gate leaves;
- a cell with a fluid face neighbour;
- cells a map event can put under water, up to the level it reaches: Redrock
  canyon box `y <= 23`, basin `y <= 26`, breach gap `y <= 23`; Frontier sluice
  ponds and bore reaches `y <= 22`. The dam-break wave's front near the dam
  foot briefly stands higher than the settled canyon level (up to about 28 m),
  so shapes just above `y 23` there are overrun for a moment.

The map tests check the authored budgets in `SHAPE_CAPS`. One site may hold
5,500 cells, Frontier 17,500 and Redrock 8,500, with up to 600 distinct
shapes per map. The runtime budget for new damage and rubble is separate.

## Testing

`tools/lib/shape-fixture.mjs` builds a flat world with a curb, a stair, a 1 m
block, a thin wall with a peep hole, a framed window and a fence;
`node tools/voxel-shapes-test.mjs` covers the core contract.

`node tools/voxel-damage-live-test.mjs` exercises real cover on all shipped
maps, including windows, protected cells, blast damage, mining and room resets.
`node tools/voxel-shapes-mesh-test.mjs` checks that the first cut on Foundry
opens the right face and restoring the map brings back the original mesh.

`node tools/conquest-shapes-test.mjs [--map frontier|redrock] [--site name]`
checks the shaped Conquest maps: the coarse V2 pins, every shaped cell against
the rules and its site's `BOX`, the budgets, walks through every enterable
doorway and up every entrance flight (no fewer succeed than unshaped), a body
dropped on every standable shaped top (it gets away again wherever it would
from the full block) and an unchanged bot graph. `tools/atlastest.mjs` pins the
V2 base inside a V4 template. `node tools/shape-brushes-test.mjs` covers the
brushes. `tools/conquest-shapes-stats.mjs` (cells, triangles, mesh time, client
bytes) and `tools/conquest-shapes-bench.mjs` (tick, memory, payload) measure a
map (`--root`) against a clean base checkout (`--base`).
