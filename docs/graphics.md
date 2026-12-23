# Graphics pipeline

How a frame of the voxel world is lit, shaded and finished, and which knobs
each graphics tier turns. Everything that changes a shader program key is
decided at map load and never mid-match (see "Program-key rules").

## Graphics tiers

`public/js/engine/graphics-quality.js` resolves the DISPLAY → GRAPHICS QUALITY
setting (`vb-graphics-quality`, default AUTO) into a profile before every map.
An explicit choice always wins. AUTO (`engine/gpu-class.js`) estimates what a
full fight costs on this machine: the GPU's name (`WEBGL_debug_renderer_info`)
gives a rough speed, the window and pixel ratio the number of pixels, and the
best tier under 14 ms of GPU time is taken. Four CPU cores or fewer cap it at
MEDIUM, two at LOW, touch and ≤4 GB at LOW; a GPU nobody knows gets MEDIUM.
Every match of a minute or more then corrects the guess, per GPU, in
`vb-graphics-history`: mostly over budget, AUTO starts one tier lower next
time; matches that ran without cutting back anything bring it up again.
A browser that draws without a GPU (SwiftShader, Microsoft Basic Render) gets
MINIMUM and a warning in the menu, the settings and the frame meter. The
GPU's real capabilities clamp the tier (no MSAA without multisampled targets,
no HDR without renderable half floats, never MSAA on touch).

MINIMUM reports `tier: 'low'` and differs in `name`: everything that keys its
detail by tier treats it as LOW. On top it draws at 72 % resolution without
FXAA, leaves the strata and far-step terms out of the terrain shader
(`plainTerrain`), uses no anisotropic filtering and starts at load level 2.

| Knob | LOW | MEDIUM | HIGH | ULTRA |
|---|---|---|---|---|
| Render scale cap | 1.0 | 1.0 | 1.35 | 2.0 |
| Anti-aliasing | FXAA | MSAA 2× | MSAA 4× | MSAA 4× |
| Scene target | sRGB8 | RGBA16F | RGBA16F | RGBA16F |
| Bloom mips / eye adaptation | – | 3 / on | 5 / on | 5 / on |
| Image-based light (PMREM) | – | on | on | on |
| Anisotropy | 4 | 4 | 8 | 16 |
| Edge lip / pixel normal maps | – / – | on / – | on / on | on / on |
| 64 px detail materials | – | – | on | on |
| Grass tufts | – | 45 % | full | full |
| Sky: cirrus and cloud self-shadow | – | on | on | on |
| Airspace apron: surface detail / pines | – / – | on / – | on / on | on / on |
| Organic ground (shapes, borders, debris) | – | – | on, not on touch | on, not on touch |
| Organic ring on streamed maps (chunks) | – | – | 2 | 4 |
| Foliage on Frontier/Redrock, tuft radius (chunks), not on touch | – | 3 | 5 | 8 |
| Ambient particles | 250 | 600 | 1200 | 1500 |
| Sun shadow map (terrain, scenery, bodies) | – | – | 2048 | 4096 |
| SSAO | – | – | on | on |
| Lowest load level | 1 | 0 | 0 | 0 |

Always on: voxel light volume, per-map atmosphere and grade, contact blobs,
muzzle/tracer/explosion effects, backdrops, shader warm-up.

## Dynamic resolution

`engine/adaptive-resolution.js` lowers the tier's pixel ratio while frames miss
their budget (60 FPS, or the selected lower cap): 100 %, 85 %, 72 % or 60 % per
axis. It judges one second of frames at a time and drops the longest tenth, so
single hitches do not count. Where the browser tells the GPU's time
(`gpu-timer.js`, Chrome and Edge) a step down needs a busy GPU and a step up
room for the extra pixels; elsewhere a step down is a
probe that stays only if frames get at least 8 % shorter or hit the budget; a
second step is tried before giving up, because display sync can hide the first.
A useless probe is undone and the next one waits 30 s, doubling up to 8 min.
Frames dominated by script time never trigger it. After 8 s on budget it tries
one step up again, waiting longer each time that fails.

A step resizes the canvas and the post chain before the frame draws; no shader
recompiles. Players can switch it off in the display settings (applies at
once), and the frame diagnostics there show the reduced percentage.

## Load level

`engine/load-governor.js` sets `load.level` 0..3 (`load-level.js`) from the
frame and script time against the budget. Up after 2 s of slow frames (two
levels at once at twice the budget), down after 10 s on budget with room to
spare; every step down that has to be taken back doubles that wait, up to
160 s. While the GPU is the limit and the resolution can still drop, the level
stays at 1. PERFORMANCE MODE in the display settings overrides it: OFF holds
level 0, MAX level 3. `game.loadGovernor.snapshot` reports
`{ level, mode, frameMs, scriptMs, gpuMs, limit: 'cpu'|'gpu'|'none' }`.

The level moves mid-match, so it only steers counts, distances and rates, never
a program key, and never anything that hurts, warns or can be shot. In the
renderer:

| Level | Sun shadow map redraw | Avatar shadows | SSAO | Ambient particles |
|---|---|---|---|---|
| 0 | 15 ms; 30 ms while the viewer stands | 24 m | on | 100 % |
| 1 | 30 ms | 24 m | on | 100 % |
| 2 | 60 ms | 18 m | faded out | 60 % |
| 3 | 110 ms | 12 m | off | 35 % |

Between redraws the shadow map keeps its matrix too, so a still object's shadow
is exact and only a moving one's lags.

## Frame structure

1. **Scene pass** into the post target (`combat-post-process.js`). The scene
   never renders straight to the canvas: switching would change every
   material's output colour space and recompile the scene mid-fight.
2. **Post chain**: SSAO (HIGH/ULTRA; half resolution, at most 600 rows, 10
   samples; occlusion under 8 % is ignored so open ground and operators keep
   their value, creases and contacts darken by up to 82 %; the composite reads
   it once per pixel and fades it by the scene alpha: water writes no depth,
   so it leaves its transmittance there (`writeTransmittanceAlpha`) and
   submerged corners never print dark bars onto the surface), eye adaptation
   (log-luminance mip average, brighten-only up to 1.75×), bloom (soft-knee bright pass above 1.0,
   dual-filter mips), then the composite: highlight roll-off (identity below
   0.76), FXAA or MSAA-resolved detail recovery, per-map grade (its contrast
   curve fades out towards black and white, so it never clips either end),
   vignette, condition feedback (panic, pain, burning) and volumetric smoke.
3. The canvas pixel ratio equals the target ratio, so the browser does the
   only resample.

`?shader=off` keeps the target but turns grading, bloom and adaptation off.
Any post shader failure falls back to direct rendering for good
(`shader-warmup.js` `ShaderErrorMonitor` also catches silent GLSL link errors).

## Terrain

- **Textures** (`atlas.js`): procedural 16 px painters built on tile-wrapped
  value noise, uploaded as a `DataArrayTexture` (one layer per tile) so mips
  never bleed between tiles. LOW/MEDIUM draw these 16 px layers; the 2D sheet
  remains for fluids, debris and props.
- **Detail materials** (HIGH/ULTRA, `terrain-detail.js`): every 16 px tile is
  upsampled to 64 px at load (about 0.15 to 0.2 s on an M-series Mac) and painted per
  material class. The tile stays the identity: upsampling never blends across
  joints, seams, bolts or large colour steps (`atlas.js` `tileStructure` marks
  the structure next to the painters), cutout coverage is copied exactly and
  each layer ends on the tile's mean colour, so debris and the far shell match.
  Tiles without a material class (Minecraft, pool, Bikini Bottom, Ashfall rock)
  stay plain pixel art and keep the relief of their 16 px normals.
  A second array holds the normal, a per-block panel tone flag and sun gloss.
  The shader adds macro variation and a finer edge lip, both from the position
  the block was meshed at, so a falling structure chunk keeps its look. Keep
  grain restrained: lone bright flecks, regular dot grids, deep round clods and
  long fibres read as speckle, bubble wrap, sponge or wood and shimmer in motion.
- **Mesher** (`chunks.js`): face-local UVs through a per-block hashed rotation
  (tops) or mirror (sides), 11-voxel macro tone, wall-base grime and ceiling
  soot, vertex AO, convex-edge mask (a one-texel highlight lip), emissive flag
  for glowstone and portals (a partial value backlights the undersides of
  Harbor's roof lights), perimeter facade skins and per-map tile remaps.
- **Organic ground** (`organic-shapes.js`, `organicShapes` flag: HIGH/ULTRA on
  pointer devices): render only; collision, hits, damage, building, bots and
  the wire stay at one block, and no drawn point leaves the voxel surface by
  more than 0.125 block (Euclidean, corners included).
  - Shapes: turf, soil, sand, gravel, per-map rock and foliage get rounded
    edges, small slopes and rough rock on a quarter-block grid. An offset is a
    pure function of the surface point and the cells around it, so faces and
    chunks stay closed without stitching.
  - Crisp: manufactured blocks, damaged cells, fluids, glass, the boundary
    shell and rock used as masonry (touching a built block, in no solid 2x2
    footprint, or inside the Canyon aqueduct footprint) keep exact faces and
    pin the points they touch.
    Built blocks get a rounded arris by shading only (`TERRAIN_ARRIS`).
  - Borders: on natural ground only, the stronger material creeps raggedly up
    to ~0.2 block onto its neighbour (`TERRAIN_SPILL`). One material creeps
    per face, and an edge neighbour outranks a corner one. Paving, floors,
    walls and other built blocks never give or receive; Citadel's bailey turf,
    straw, earth and gravel count as natural ground.
  - Debris: pebbles, foot rubble, hanging grass and leaf cards, only on natural
    cells, in separate meshes hidden beyond 46 m. Leaf cards only grow into
    open air; Frontier and Redrock use the foliage tufts instead. Falling
    structure pieces are plain voxels.
  - Budget: streamed maps shape the chunks around the camera (`organicRadius`:
    HIGH 2, ULTRA 4), debris included. Chunks left behind stay shaped (only
    their debris goes, one chunk further out), so a crossing remeshes about 10
    chunks on HIGH. A flying viewer (no block within 24 m below) leaves the
    ring where it is. Edit remeshes get 5 ms a frame (at least one chunk, less
    under load); the ring takes one chunk a frame, nearest first, and only when
    nothing else was rebuilt in that frame.
  - The first edit of a chunk shows at once; further ones gather for 60 ms near
    the view and 200 ms beyond it, longer with `load.level`.
- **Smooth ground** (`ground-surface.js`, Frontier and Redrock, every tier):
  walkable ground is drawn as one surface mesh per chunk with warped material
  borders; organic rounding stays off the top voxel it covers. See
  docs/smooth-ground.md, Drawing.
- **Grass tufts** (`grass-tufts.js`): ≤0.22 m crossed blades on exposed grass,
  merged per 64×64 region, lit by the voxel volume.
- **Foliage** (`foliage.js`, Frontier and Redrock; see "Foliage" below):
  rounded crowns, leaf tufts and chamfered trunks.
- **Streaming** (Frontier): a live boot meshes the 9 × 9 chunks around the
  spawn (`SPAWN_MESH_RADIUS` in `worldview.js`); the rest of the adaptive detail
  range streams in nearest first, three chunks a frame. The far terrain and the
  distant voxel shell are built in `ready()` after those chunks; their load-time
  scans read the raw voxel array, and the shell only sweeps the layers that hold
  drawn cells in each 16 m record. The shell is drawn in 128 m squares and the
  far ground in 256 m squares, so what is behind the camera costs nothing.
  Chunks three and more away that stay quiet for half a second are merged into
  4 × 4 squares (`chunk-regions.js`) and split again by an edit or an approach.
  From load level 2 the detail range ends two chunks earlier.
- **Arena shell rim** (`shared/world/boundary-rim.js`): the perimeter shell
  stays solid to the ceiling for containment, but only its lower 6-12 m are
  drawn; the courses above are left out of the meshes and the light bake so the
  sky and backdrop show. Cosmetic impacts skip hidden cells and the Titanfall
  grapple refuses them. `boundary-dressing.js` puts coping on the rim, plus a
  chain-link security fence (not on LOW), a guard rail or Citadel capstones.

## Foliage

Less cubic trees, bushes, palms and cacti, render only: collision, damage,
bullets and bot sight keep whole voxels. LOW and touch stay cubic.

- Chunk meshing shades leaf faces with normals of the whole leaf mass, a
  matching continuous shade and a little mottling; no face is moved or dropped.
- A side layer adds one four-triangle leaf tuft per leaf face into air, per
  16 m chunk within `foliageRadius`, rebuilt when the chunk remeshes (budget
  1.2 ms a frame). Never on an underside, never below its cell; cracked cells
  have none. Reach past the cell: 8 cm sideways / 7 cm up where the cell top is
  within 2.6 m of the ground, 17 / 14 cm (20 cm out) above that.
- Sight: a tuft fragment follows its view ray to its own leaf face and drops
  out where that texture has a hole, so players still see through crowns as
  before. Only the fringe past the cube outline covers anything new.
- Trunks and cacti: edges free in air on both sides are cut 13 cm and shaded
  round, with caps where the cell above or below stays square. Log walls,
  beams, posts under roofs and cracked cells stay exact.
- The tuft material's program is linked at load by an empty warm-up mesh.

## Shaped cells

Cells with a shape (`docs/voxel-shapes.md`) are drawn from their sub-voxels;
a world without shapes takes the whole-block paths and builds the same bytes.

- **Geometry** (`shape-mesh.js`, `chunks.js`): greedy-merged rectangles per
  face plane and material, cached per shape. Faces on the cell boundary are
  culled against the neighbour at the finer resolution of the two (see-through
  rules per sub-voxel material); whole blocks beside a shaped cell are culled,
  shaded and lipped the same way, across chunk seams. A whole face with no
  shape in reach is emitted by the unchanged `emitFace`.
- **Textures**: every rectangle takes the matching sub-rectangle of the block's
  tile with the block's rotation or mirror, so surfaces run on across a
  subdivided block. Turf cut sideways or downwards inside a cell shows soil; a
  cut facing up (a notched step) stays turf.
- **Organic ground** (High/Ultra): every cell within one cell of a shaped one
  (Chebyshev distance 1) is pinned flat, so no gap opens between displaced
  ground and a shape. Natural blocks there keep creeping material and get no
  ruled edge lip.
- **AO and edges**: corner, grime and lip samples read sub-voxels, so a railing
  darkens like a railing, not like a block.
- **Steps from far off** (every tier): once a 0.25 m step covers only a few
  pixels, lit treads and dark risers alias into moire. `shapePitch` marks the
  treads and downhill risers of stair cells (roofs, flights, buttress slopes)
  in the high bits of `terrainAux.x`; the opaque terrain shader
  (`TERRAIN_PITCH`) blends them between 4 and 2 pixels per step towards one
  shade, the visible-area average of both (normal, face shade, corner shade,
  light sample, edge lip). The step size in pixels comes from the view rays, so
  resolution and zoom count, not a fixed distance. Shading only: geometry,
  triangles and hits are unchanged.
  Check the far colour as the eye sums it (linear light), not as a mean of
  encoded pixels; `PITCH_TOE` gives back what the tone mapper's toe would take
  from dark roofs (Redrock's corrugated mill).
- **Light** (`voxel-light-worker.js`): arena maps classify a shaped cell with
  `shapeLightClass`: walls (also thin ones) block light and take the light of
  the side their air leans to; curbs, stairs, windows and fences let it through.
  Large-world classification from raw voxels ignores shapes.
- **Damage**: the authoritative cells are the damage picture; shaped cells get
  no render-only erosion. A `blockDamage` event adds a few chips in the struck
  material's colour from the emptied pockets, a broken pane a shard burst.
- **Elsewhere**: tracers, predicted projectiles, flames, gore, brass, particles,
  scorch marks (level tops only), contact shadows, structure proxies and the
  killcam read the same shapes. No grass tufts on a shaped cell. Ragdolls stay
  at cell level.
- **Cost** (prototype with a shaped Nuketown that did not ship, Apple M5 Pro,
  1440x900 HIGH): about 124k terrain triangles instead of 91k, full mesh
  build about 1.6x, frame time +0.1 to +0.2 ms; no new shader programs.

## Voxel light volume

`voxel-light.js` bakes one RGBA8 cell per voxel at load:

- **R sky light**: Minecraft-style flood, so roofs, tunnels and rooms darken.
  Enclosed space swaps most of the directional sky/ground hemisphere for a
  neutral bounce with a per-face cue (floors 4.2, walls 0.83, ceilings 0.62
  times the hemisphere mean); a fifth of the hemisphere always stays. Tiers
  without eye adaptation (LDR) get a static stand-in: the shader reads the
  sky level at the camera and lifts indirect light for the whole view by up
  to `LDR_VIEW_EXPOSURE` (+90 %) when the camera is deep inside, so the
  occlusion contrast within the frame is kept.
- **G sun visibility**: one sweep along sheared sun columns gives
  cell-sized shadows from roofs, walls and trees; the shader steepens the
  trilinear edge. `light.shadow` sets their strength (88 % by default). With a
  sun shadow map (HIGH/ULTRA, below) the map alone decides inside its box and
  the baked value takes over again at the rim and beyond (`voxelSunCover`,
  uniform `voxelSunMap`).
- **B/A block light and hue**: glowstone, lava, portals and map lamps.

Large worlds bake in a module worker (`voxel-light-worker.js`). When the store
exposes its raw voxels (`voxels` option) the worker also classifies the cells
from a copy of them, so the whole bake runs beside the spawn meshing; the
WorldView starts it in its constructor and `prewarmWorldView` starts the worker
before the map is decoded (a worker posted to from a long synchronous build only
starts once the main thread yields). Deltas that land during the bake replay
when it finishes.

The worker keeps the light levels after the bake. Block deltas go to it as
patches (a ±16-voxel region and the affected sun columns, at most every 120 ms,
one in flight), and only the changed boxes come back and are uploaded; without
the worker the same code patches on the main thread. Terrain, tufts, props and characters sample the same volume
(`patchVoxelLitMaterial`, `character-light.js`); the viewmodel and own body use
a camera probe. `lightVolume.sample()` is the CPU trilinear lookup.

## Atmosphere per map

`map-atmosphere.js` holds each map's mood: sky and fog colours, hemisphere and
sun colours, `sunDir`, `sunDisc`, the sky (`cloudLayer`, `cirrus`), the post `grade`, `light.minSky`,
`light.shadow` and `envIntensity`. The daylight balance is a strong warm sun
over a cool sky fill with a warm ground bounce. On an open floor the sunlit to
shaded ratio is about 2.5-3 on the arenas (dusk 3, overcast and underwater
about 1.5), while the shade itself stays near the level it had before the
retune: the contrast comes from a brighter sun, not from darker shade. Keep it
that way when retuning (compare the dark percentiles of captures and the
avatar-to-surround contrast). Fog always saturates before the 400 m far
plane (`fog-chunk.js`).

The dome (`sky.js`) is the last of the opaque draws, at the far plane, so terrain
in front of it costs no sky shading; stars follow it. It is painted from one 512 px tileable noise sheet
(`sky-noise.js`): gradient with zenith deepening, sun disc and corona, cirrus,
cumulus on a curved shell (self-shadowed toward the sun, aerial perspective
toward the horizon) and the overcast deck. The fine cumulus octaves only round
and fray a mass's rim, far banks read blurred mips, and a cloud core keeps a
share of the lit colour (a belly in the bare shade tone read as a hole torn
through the cloud under a dark zenith); billows shade the lumps strongly at the
rim and softly in the core. Its lowest degrees take the live fog
colour, so terrain melts into it. Minecraft and Bikini Bottom keep blocky puffs
(`clouds: true`). Low skips cirrus and self-shadow (3 texture reads, as many as
the retired image panoramas). Under an overcast deck the haze band climbs
higher, so fogged ridges never stand paler than the sky. The same sheet gives
water its wind waves, cloud reflections and sun glitter (a soft sheen, plus
small flecks from Medium up), and the unlit backdrop landforms their surface
patches and strata.
`environment-map.js` bakes a PMREM environment from the palette once per map
for PBR weapons and props. `map-backdrop.js` adds one merged mesh beyond the
arena walls: landforms are a smooth heightfield (craggy crests, slope-lit
vertex colour, strata, woods, snow, soft lava flows), industry and cities stay
boxes, and Minecraft and Bikini Bottom keep voxel columns (`blocky`). The
smooth ridges need 3-10x fewer vertices than the columns did.
`map-ambience.js` adds one point-sprite draw of dust, embers,
pollen, mist or drizzle. On Frontier the ranges stand beyond the 800 m airspace
apron (`buildMapBackdrop(..., { airspace })`, coarser cells from the config's
`airspace` block) and `airspace-apron.js` draws the apron itself as one indexed
heightfield with the same baked light and aerial fog (Frontier's far plane is
2.8 km, see docs/conquest.md, Airspace). Its vertex colours carry only the
light: the ground is picked per pixel from a one-texel-per-cell kind map with a
noise-warped lookup. From Medium up the shader paints tree crowns, strip fields,
tufts, rock beds, sand ripples and close-range clumps from the shared noise
sheet (its own copy, anisotropy 2 on Medium and 4 on High/Ultra; Low reads one
clump octave). Steep faces switch to broken rock over a narrow, stone-edged
step. High/Ultra also stand about 8500 instanced pines (24 triangles each, one
draw per map side) on the forest cells within 220 m of the map: small crowns
sunk into the canopy surface, because they are drawn only and no tip may stand
more than 3 m (`APRON_TREE_TIP`) over the canopy aircraft collide with. The
apron and pines skip the backdrop's three surface-noise reads. Measured at
1080p on an M5 Pro, views over the apron cost 0.4-0.7 ms more on High, 0.1-0.4
ms on Medium and under 0.1 ms on Low than the old vertex-coloured apron; views
from inside the map are unchanged.

Conquest dynamic weather (`conquest-weather-view.js`, docs/conquest.md,
Weather) blends Frontier's four mood presets (`golden`, `overcast`, `mist`,
`storm`) at runtime from the server's `match.conquest.wx`, uniforms only: sky
dome colours, haze, glow, cloud layer, deck and sun disc (`sky.js`
`update.uniforms`), fog colour and the render-distance fog density (main.js ×
`fogScale`), hemisphere and sun light, `environmentIntensity`, the voxel
light's `minSky` and shadow strength, the post grade (exposure, saturation,
contrast, tints), the water palette (4 Hz) and the backdrop's air fog. The
baked pieces stay at the load mood: the voxel sun direction, the backdrop's
vertex colours and the environment map. Rain is a second `map-ambience.js`
field (`rain` streaks, its count from the tier's ambient particle budget, so
LOW draws the fewest), faded indoors by the voxel sky light and slanted by the
wind. Wet ground is the shared `TERRAIN_WET` uniform in the chunk shader
(open non-glass faces darken, up faces most, with a grazing sky sheen; covered
cells stay dry), with the far terrain dimmed to match.
A lightning strike flashes hemisphere, deck and exposure for 0.6 s and draws
one additive bolt ribbon (`weather-bolt`, fog off). `ambience-rain` and
`weather-bolt` are in the shader warm-up, so a storm compiles nothing
mid-match. Captures: `render-map-scenes.mjs --weather storm [--flash]`.

## Effects

- Muzzle flashes: procedural pixel-art atlas, HDR cores that bloom.
- Tracers: camera-facing gaussian ribbons with a bright head; remote tracers
  stay pinned to the shooter's muzzle.
- Debris and sparks (`weapons/impacts.js`): one Lambert batch lit like the
  world (voxel light volume, sun, blast lights) with a per-instance self-light
  share (blood and foam keep most of theirs); irregular fragments in the
  struck or blasted material's tint (after the map's tile remap and, on
  Harbor, its place skin) with one brightness per chip, pickaxe and collapse
  chips stay shaded little blocks. Sparks and glints are additive HDR streaks
  along their velocity in a second batch (the impact-cue program), widened with
  distance to about a pixel.
- Pressure wave (`explosion-fx.js`): a soft annulus with a low fading lip,
  sized in metres at every blast radius (never scaled into a slab); explosive
  waves are pale dust-white, energy waves keep their hue. Ground blasts that
  take a light also kick up low dust from their own pool in the sprite draw.
- Dust front (`explosion-fx.js`, one extra instanced draw): the flat ring reads
  as a hairline from eye height, so grounded explosive blasts also raise a
  billowing band, about 0.7-1.4 m high, that rides the ring's radius, hangs for
  1.4 ring lives and fades seen from above or close up. Each of its 16 sectors
  stops at a wall or at the edge of a roof or platform. Air bursts and energy
  blasts raise none. The client digs a blast's crater before its effects spawn
  (blocks and events share a snapshot), so front and ring take their height from
  the ground around the hole, not from the cell under the blast, and the front
  runs across the crater.
- Explosions (`explosion-fx.js`, `scorch-decals.js`): blasts take the
  highest-priority slot in the fixed four projectile point lights, instanced
  fireball and lingering smoke sprites, ground scorch that fades over ~20 s.
- Structural collapses (`fx/structure-fx.js`, `docs/structural-physics.md`):
  proxies and falling chunks are meshed by the terrain mesher and share the
  terrain materials (the terrain vertex shader takes `modelMatrix` into the
  voxel-light position, identity for chunks); live chunk meshes are capped per
  tier (6 / 12 / 24 / 32), LOW draws 35 % of the grit, dust and chips and no
  falling dust trails.
- Floods (`fx/flood-surface.js`, the Redrock Dam breach in `docs/conquest.md`):
  one transparent grid mesh over a flood field's columns, heights and foam
  written from the field on the CPU each frame. The chunk water material
  always carries the flood clip uniforms (`setFloodClip`, off by default), so
  a running flood only changes uniforms: voxel water over the draining basin
  above the field's level is discarded, never remeshed.
- Contact shadows (`contact-shadows.js`): one instanced draw of soft blobs under
  avatars, vehicles and pickups (95 % strength next to the shadow map, 100 %
  without it). Avatars within 26 m also get a tight patch under each boot
  (`FOOT_CONTACT`) that fades as the boot lifts, on every tier.
- Sun shadow map (`dynamic-shadows.js`, HIGH/ULTRA): one camera-following ortho
  box (36 m half extent). Opaque and leaf chunk meshes, map details, ladders,
  avatars, vehicles, structures and dropped items cast; glass and fluids do
  not, nor do Harbor's roof lights (meshed into the `sheet` bucket: the opaque
  material without casting, matching the bake that lets the sun through).
  Scenery beyond the walls (backdrops, Bikini Bottom's skyline, kelp, boats
  and fish) is marked `userData.noShadow`. Leaf blocks cast solid (no
  alpha test in the depth pass). Its strength follows `light.shadow`, also
  during Conquest weather. Faces turned away from the sun skip the lookup.
  Cost rules: level ground chunks do not cast (the pass draws back faces, so
  they throw nothing), and leaf chunks carry their own depth material. three
  copies every caster's `alphaTest` into its shared one, so mixing alpha-tested
  and solid casters would re-resolve the depth program at almost every draw.

## Program-key rules

- The point-light count is fixed (2 muzzle + 4 projectile lights). Most are off
  most of the time: `light-loop.js` patches three's loop to skip a light that is
  black or out of reach, which adds exactly nothing.
- Shadows, environment map, fog, MSAA, HDR, bloom, SSAO, normal maps and every
  `onBeforeCompile` cache key are chosen at map load.
- `shader-warmup.js` compiles the scene, characters and every post pass with
  the real render targets bound before the match starts (1.5 s budget).
- Runtime effects change uniforms and instance attributes only.

## Checks

- `npm run graphics:test`: tier rules, AUTO and the load governor, post pass
  structure, lighting math.
- `node tools/atlastest.mjs`: client contracts including the mesher.
- `node tools/organic-shapes-test.mjs` (part of `graphics:test`): organic
  ground stays closed, within 0.125 block and in step with edits; built blocks
  stay exact; off on LOW, MEDIUM and touch.
- `node tools/foliage-test.mjs` (part of `graphics:test`): tuft reach limits,
  no tuft below its cell or under it, trunk selection and closed notches.
- `npm run maps:capture`: renders every map shot through the live post chain;
  `?trees=0` keeps cubic plants for comparisons.
  `capture.html?quality=low|medium|high|ultra` selects a tier.
