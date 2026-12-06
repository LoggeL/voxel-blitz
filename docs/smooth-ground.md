# Smooth ground

Walkable ground on Frontier and Redrock (Conquest and Titanfall) as a smooth
surface instead of 1 m steps. Module: `shared/world/ground-field.js`.

## Rule

The surface is additive: solid = voxel OR (`h + 1 <= y < S(x, z)`). `h` is the
column's template top terrain voxel and `h + 1 <= S <= h + 2`. Voxels, map
hashes, navigation and destruction are unchanged.

`S` comes from one corner lattice of `(sx + 1) x (sz + 1)` heights in 1/256 m.
A column is two triangles split along `fx + fz = 1`.

## Derivation

Integer only, from the template voxels and the pure terrain builder, once per
template on the server (shared by all rooms) and on the client at map load
(about 150-200 ms). It is point symmetric: two-buffer sweeps and a step rule
that is applied per pass.

- Not smooth: outside `GROUND_REGIONS`, water, cliff, bridge, carved columns
  (quarry, mine, trenches), shaped top cells, and the higher column of a dry
  step of 2 m or more.
- Low canopy (two free cells, a solid third one) and crawl gaps (one free cell
  under a prop or bush, on dry, uncarved, unbridged ground): that column and the
  columns one higher within 2 cells stay block steps, so no ramp reaches in and
  a standing body, bot or crawler is never blocked there.
- Resting objects (a solid cell right on the block top: wall, bush, trunk, prop,
  parapet): the corners of that column stay at the block top, and the columns one
  higher among its eight neighbours stay voxel. So the ground neither buries the
  object nor creeps up its sides; the price is block steps of 1 m beside some
  objects on slopes (jumped, hulls climb them).
- Corners pinned to the block top: within 2 cells of built things, 1 cell of
  carved columns and water, on columns under plants or overhangs, on the map
  rim and on a region rim.
- Corner start: average standing height. Then 64 sweeps of the neighbour
  average, clamped to `[max h + 1, min h + 2]`.
- Headroom: a column beside an overhead block lowers its corners so that a
  prone (0.75 m) or standing (1.9 m) body that fitted on blocks still fits
  there, as far as the lower clamp bound allows (a few spots stay too tight).

`GROUND_REGIONS` is a list of inclusive cell rectangles per map; the default is
the whole of `frontier` and `redrock` and nothing elsewhere.

## At run time

A column counts as smooth only while its top voxel is solid and unshaped, so a
block delta removes the surface and a restore (rematch) brings it back.

Getters carry the field like the shaped cells: `.groundField()` returns a
`GroundField` or null on `world.getBlock`, the client's `getBlock`, the
server's `solidAt` and simulation contexts, and replay terrain getters.
`solidFrom` / `withShapes` pass it on.

| Query | Result |
| --- | --- |
| `surfaceY(x, z)` | `S`, or null |
| `normalAt(x, z)` | upward unit normal, or null |
| `groundY(x, z, y)` | a standing height raised onto the surface |
| `inGround(x, y, z)` | inside the added wedge |
| `boxHits(...)`, `footprintY(...)` | box against the wedge; test voxels first |
| `raycast(...)` | surface only; take the nearer of this and `raycastVoxels` |
| `solidPoint(solidAt, x, y, z)` | voxels, shaped cells and wedge |

Server cost rests on three caches of lattice-only values (the template never
changes at run time; whether a column is still smooth is always read live):

- `GroundField.peaks`, each column's highest corner. Nearly every column a ray
  crosses lies below the ray; `raycastVoxels` rejects it from this array alone.
- Per hull footprint and tilt, what the floor and the surface do in each cell
  (`tiltedFloor`, `floorCell` in `vehicle-ground.js`).
- Per aircraft hull box, `surfaceOver` of its undersides per column.

## Movement, rays and point tests

Server and client prediction run the same shared code, so no protocol change.

- Box test (`boxCollides`, `solidBelow`): voxels, shaped cells, then the wedge
  under the footprint. A body rests on the highest point under its box.
- Walking (`slidePlayerAxis`): a horizontal step lifts onto the surface up to
  `|step| * 1.05 + 0.12` m, so slopes need no jump and do not slow anyone down.
  A grounded body going downhill snaps down up to 0.51 m (`settleStepDown`).
  Feet left under the surface are pushed up; without room for that they keep
  their height, never sink further and may still walk out. No step camera
  smoothing on the slope itself.
- Ledges: on smooth maps a grounded walker also steps up ledges of up to 0.5 m
  (`MOVEMENT_RULES.stepHeight`), as where a ramp ends beside a block. The step is
  judged from where the body rests against the face, so prediction and authority
  agree on a ledge just over or under the limit. The camera eases over the step,
  never lower than 0.25 m above the feet.
- Underwater steps (`swimStepAhead`): a swimmer pushing into a step with water on
  it, up to 1.2 m over the feet (`SWIM_RULES.ledge`), rides up onto it at 2.4 m/s
  (`ledgeRise`) without jumping; not while crouching or on a ladder, dry banks are
  unchanged. Without it a 1 m step in a ford was a knife edge for prediction.
- Vault: a slope is not a ledge. A voxel ledge within reach stays vaultable
  even when the ground on it adds up to 1 m.
- Rays (`raycastVoxels`): a smooth hit names the top voxel of its column (damage
  and material as before), carries a fractional slope normal, `ground: true` and
  `exit`. A voxel face wins a tie.
- Point tests (`solidPoint`), grenades, casings, drops and gadgets include the
  wedge. AT mines and beacons lie on slopes up to 45 degrees (`ny >= 0.7`);
  claymores cannot be placed on a ground flank.
- Cameras: `clearCameraGround` keeps spectator and vehicle cameras 0.25 m above
  the surface.
- Squad and beacon spawn cells are probed at the ground height beside the anchor.

Checked by `tools/smooth-movement-test.mjs`.

A map frame change or a change of the derivation changes the field hash pinned
in `tools/ground-field-test.mjs`.

## Vehicles, aircraft and titans

Hull rules: `server/sim/vehicle-ground.js` (`SMOOTH_HULL_RULES`). Off smooth
columns hulls behave as before.

- Wheeled and tracked hulls rest as a box tilted with their pitch and roll:
  terrain under the surface is not tested, the surface may dig in 3 cm. The
  ram takes the same tilted box. On
  smooth ground tilt is limited to 0.75 rad instead of 0.45
  (`GROUND_ATTITUDE_RULES.smoothAngle`, server and client).
- Aircraft rest on the undersides of their hull boxes (2 cm). A parked one
  leans with the slope, up to 0.3 rad at 0.8 rad/s; wrecks lean too.
- On smooth ground: contacts with a slope of at least 0.45 bear (plain-block
  contacts 1 m more, for a bank climbed out of a ford), and a standing hull may
  be moved up 0.35 m by turning or tilting.
- A ground hull on smooth ground, or within its half length + 6 m of it, is not
  tipped down by lower voxel cells (a ford's deep cells are bridged, also at
  full speed), and smooth ground rising up to 0.5 m beyond an end already lifts
  that end.
- Spawns, bot landing points and exit spots are tilted with the slope and lifted
  onto the surface (up to 1.25 m). `vehicles.ground()` still returns voxel tops.
- Titans stand on the highest surface under their oriented footprint. The step
  limit reads block tops, not the surface over them (a crater rimmed by smooth
  ground stays as walkable as on blocks; the rise there can reach about 2 m).
  A climb is refused only if both the block slope and the surface slope are too
  steep; a walking titan follows ground falling away by up to 0.3 m.
- Vehicle, turret and titan weapon rays and explosion line of sight see the
  surface. Boats and jet gear clearance use voxels only.
- The wedge takes headroom under overhead structures.
- Resting hulls must stop being simulated: a placement within 1 um of the current
  height keeps it exactly (surface heights wobble in the last bits and would
  defeat the rest memo), and an aircraft wreck already lying along its slope is
  not lifted again.

Checked by `tools/smooth-vehicle-test.mjs`.

## Placement and bots

`restOnGround(source, x, y, z, halfW)` raises a body placed on a block face onto
the highest surface under its footprint; `liftToGround` does the same for a
point.

- On the surface: the extra spawn ring, Titanfall's edge spawns, grunts and
  dropped batteries, revived bodies and ammo pouches, Support mortars (they keep
  the block face as `supportY` for the support check), bridgehead and other
  event task points, event strike and marker heights. Authored spawns, flags,
  flag caches, pads and event sites already lie on pinned or clear ground.
- AT mines (players and bots) need a slope of at most about 45 degrees.
- The surface graph stays on block faces: `faceY` reads a height up on smooth
  ground as the face under it.
- On the 4 m grids (Frontier, Redrock) the graph refuses a 2-block vault or drop
  under a lintel. The gap predates smooth ground; a gate at Frontier 274/326
  trapped a bot there in the seeded Titanfall run.
- Bots walk slopes without jumping (`canStepTo`), a stitch aims at slopes up to
  45 degrees, cover, overwatch and armour spots stand on the surface, and all
  bot sight rays see it.

Checked by `tools/smooth-placement-test.mjs`.

## Drawing

Render only (`public/js/engine/ground-surface.js`, driven by the chunk mesher).
Geometry is the same on every tier; only the shading differs.

- One `ground` mesh per chunk: one vertex per lattice corner (20 bytes), the
  collision diagonal, a relief normal, one byte each of contact/curvature shade
  and block damage. Voxel faces under it are not meshed; walls below a
  neighbouring column's top stay, so cavities under the surface are closed.
- Drawn merged: the chunk keeps its `ground` mesh as its record (hidden), and
  the surfaces of 4 x 4 chunks (`GROUND_REGION`) are one draw in the
  `ground-regions` group beside the chunk group. A changed region is rebuilt
  once, when the next render updates the scene's matrices (before culling and
  the shadow pass). Per-chunk draws had made the draw calls 30-40 % more than
  on blocks, which cost CPU time in live matches; merged, there are fewer than
  before smooth ground, for about 6-9 % more triangles (coarser culling). A
  region casts a shadow if any of its chunks would.
- Skirts (ordinary terrain quads) close edges where the surface rises above the
  block top beside an open voxel column. Walls under turf show soil.
- Materials come from an RGBA8 texture with one texel per column (tile, flags,
  corner height), updated per rebuilt chunk. The fragment shader warps the lookup
  with noise: ragged soft borders between natural materials, crisp ones between
  paving. LOW takes one jittered sample.
- Organic rounding (HIGH/ULTRA) pins only the top voxel of a smooth column and
  the cells the surface climbs into; walls, rubble and bushes stay rounded.
- Grass tufts, contact shadows, scorch decals (draped in the vertex shader from
  the column texture), impact chips, track marks and flag rings sit on the
  surface. Far terrain samples the field; the distant shell drops only voxels
  under both the field and the far mesh.
- Program key `terrain|ground|<defines>`, in the map warm-up.

Checked by `tools/ground-surface-test.mjs`.
