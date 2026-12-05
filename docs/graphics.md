# Graphics pipeline

How a frame of the voxel world is lit, shaded and finished, and which knobs
each graphics tier turns. Everything that changes a shader program key is
decided at map load and never mid-match (see "Program-key rules").

## Graphics tiers

`public/js/engine/graphics-quality.js` resolves the DISPLAY → GRAPHICS QUALITY
setting (`vb-graphics-quality`, default AUTO) into a profile before every map.
AUTO is LOW on touch or ≤4 GB devices, HIGH on ≥8 GB, otherwise MEDIUM. The
GPU's real capabilities clamp the tier (no MSAA without multisampled targets,
no HDR without renderable half floats, never MSAA on touch).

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
| Ambient particles | 250 | 600 | 1200 | 1500 |
| Dynamic sun shadows (avatars, props) | – | – | 2048 | 4096 |
| SSAO | – | – | – | on |

Always on: voxel light volume, per-map atmosphere and grade, contact blobs,
muzzle/tracer/explosion effects, backdrops, shader warm-up.

## Dynamic resolution

`engine/adaptive-resolution.js` lowers the tier's pixel ratio while frames miss
their budget (60 FPS, or the selected lower cap): 100 %, 85 %, 72 % or 60 % per
axis. It judges one second of frames at a time and drops the longest tenth, so
single hitches do not count. The browser gives no GPU time, so a step down is a
probe that stays only if frames get at least 8 % shorter or hit the budget; a
second step is tried before giving up, because display sync can hide the first.
A useless probe is undone and the next one waits 30 s, doubling up to 8 min.
Frames dominated by script time never trigger it. After 8 s on budget it tries
one step up again, waiting longer each time that fails.

A step resizes the canvas and the post chain before the frame draws; no shader
recompiles. Players can switch it off in the display settings (applies at
once), and the frame diagnostics there show the reduced percentage.

## Frame structure

1. **Scene pass** into the post target (`combat-post-process.js`). The scene
   never renders straight to the canvas: switching would change every
   material's output colour space and recompile the scene mid-fight.
2. **Post chain**: optional SSAO (ULTRA), eye adaptation (log-luminance mip
   average, brighten-only up to 1.75×), bloom (soft-knee bright pass above 1.0,
   dual-filter mips), then the composite: highlight roll-off (identity below
   0.76), FXAA or MSAA-resolved detail recovery, per-map grade, vignette,
   condition feedback (panic, pain, burning) and volumetric smoke.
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
  for glowstone and portals, perimeter facade skins and per-map tile remaps.
- **Grass tufts** (`grass-tufts.js`): ≤0.22 m crossed blades on exposed grass,
  merged per 64×64 region, lit by the voxel volume.
- **Streaming** (Frontier): a live boot meshes the 9 × 9 chunks around the
  spawn (`SPAWN_MESH_RADIUS` in `worldview.js`); the rest of the adaptive detail
  range streams in nearest first, three chunks a frame. The far terrain and the
  distant voxel shell are built in `ready()` after those chunks; their load-time
  scans read the raw voxel array, and the shell only sweeps the layers that hold
  drawn cells in each 16 m record.
- **Arena shell rim** (`shared/world/boundary-rim.js`): the perimeter shell
  stays solid to the ceiling for containment, but only its lower 6-12 m are
  drawn; the courses above are left out of the meshes and the light bake so the
  sky and backdrop show. Cosmetic impacts skip hidden cells and the Titanfall
  grapple refuses them. `boundary-dressing.js` puts coping on the rim, plus a
  chain-link security fence (not on LOW), a guard rail or Citadel capstones.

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
  block-exact shadows from roofs, walls and trees (75 % strength by default).
- **B/A block light and hue**: glowstone, lava, portals and map lamps.

Large worlds bake in a module worker (`voxel-light-worker.js`). When the store
exposes its raw voxels (`voxels` option) the worker also classifies the cells
from a copy of them, so the whole bake runs beside the spawn meshing; the
WorldView starts it in its constructor and `prewarmWorldView` starts the worker
before the map is decoded (a worker posted to from a long synchronous build only
starts once the main thread yields). Deltas that land during the bake replay
when it finishes.

Block deltas rebuild a ±16-voxel region and the affected sun columns, at most
every 120 ms. Terrain, tufts, props and characters sample the same volume
(`patchVoxelLitMaterial`, `character-light.js`); the viewmodel and own body use
a camera probe. `lightVolume.sample()` is the CPU trilinear lookup.

## Atmosphere per map

`map-atmosphere.js` holds each map's mood: sky and fog colours, hemisphere and
sun colours, `sunDir` (elevation ≥ ~45°), `sunDisc`, the post `grade`,
`light.minSky` and `envIntensity`. Fog takes 60 % of the panorama's horizon
tone and always saturates before the 400 m far plane (`fog-chunk.js`).
`environment-map.js` bakes a PMREM environment from the palette once per map
for PBR weapons and props. `map-backdrop.js` adds one merged silhouette mesh
beyond the arena walls; `map-ambience.js` one point-sprite draw of dust, embers,
pollen, mist or drizzle. On Frontier the ranges stand beyond the 800 m airspace
apron (`buildMapBackdrop(..., { airspace })`, coarser cells from the config's
`airspace` block) and `airspace-apron.js` draws the apron itself as one indexed
heightfield with the same baked light and aerial fog (Frontier's far plane is
2.8 km, see docs/conquest.md, Airspace).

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
  struck or blasted material's tint (after the map's tile remap) with one
  brightness per chip, pickaxe and collapse chips stay shaded little blocks.
  Sparks and glints are additive HDR streaks along their velocity in a second
  batch (the impact-cue program), widened with distance to about a pixel.
- Pressure wave (`explosion-fx.js`): a soft annulus with a low fading lip,
  sized in metres at every blast radius (never scaled into a slab); explosive
  waves are pale dust-white, energy waves keep their hue. Ground blasts that
  take a light also kick up low dust from their own pool in the sprite draw.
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
  avatars, vehicles and pickups; HIGH/ULTRA add a camera-following sun shadow
  map for dynamic casters only (`dynamic-shadows.js`).

## Program-key rules

- The point-light count is fixed (2 muzzle + 4 projectile lights).
- Shadows, environment map, fog, MSAA, HDR, bloom, SSAO, normal maps and every
  `onBeforeCompile` cache key are chosen at map load.
- `shader-warmup.js` compiles the scene, characters and every post pass with
  the real render targets bound before the match starts (1.5 s budget).
- Runtime effects change uniforms and instance attributes only.

## Checks

- `npm run graphics:test`: tier rules, post pass structure, lighting math.
- `node tools/atlastest.mjs`: client contracts including the mesher.
- `npm run maps:capture`: renders every map shot through the live post chain;
  `capture.html?quality=low|medium|high|ultra` selects a tier.
