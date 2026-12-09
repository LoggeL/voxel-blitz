# Building study: cameras, before frames and ImageGen references (2026-12-06)

Package V0 of `_meta/bldg-study/plan.md`. Nothing here changes the game; it is the rig every later package compares against.

## Capture rig

`tools/pieces-capture.mjs` drives the map capture page (`capture.html`) in a muted, headless Chromium on the real GPU
(`tools/lib/cdp-session.mjs`, one browser per matrix entry, one page load per camera, about 5 s per frame). Always run it through
the slot lock, one job per map and matrix entry:

    node _meta/gpu-run.mjs -- bash -c 'cd <worktree> && node tools/pieces-capture.mjs --list'
    node _meta/gpu-run.mjs -- bash -c 'cd <worktree> && node tools/pieces-capture.mjs --out <dir> --label after --sites village,mine --set all --pieces 1 --compare-dir <beforeDir> --stats'

- Cameras: `--sites <id|all|frontier|redrock|pilots>` with `--set heads|study|all`, or `--shots map/id,...` (aliases such as `frontier/church`,
  `frontier/roofs`, `redrock/headframe` are listed by `--list`). The catalog lives in `shared/map-capture-shots.js` (`BLDG_CAPTURE_SITES`).
- Matrix (V0): HIGH 1440x900 and 1280x720; LOW 844x390 and 390x844 with touch emulation. Files are
  `<label>-<map>-<camera>-<quality>-<WxH>.png`, plus `<label>-report.json` (ms, bytes, page errors) and, with `--stats`, `<label>-stats.json`.
- `--compare-dir` / `--diff a.png b.png` give mean |delta|, the share of pixels off by more than 24 and a `before | after | difference x4`
  sheet. The rig is deterministic: the same tree renders pixel-identical frames (checked against the study lane's `today-*` frames,
  mean 0.000), so "pieces off equals base" can be tested as `IDENTICAL`.
- Before frames of the base tree (`bldg-base` plus these cameras) are in `_meta/shots/bldg-pieces/before/` (not in the repo).

## Cameras

Eye height 1.6 m over the planned ground, two cameras per site at about 40 m and 90 m from the main structure (ids end in `-40m` / `-90m`;
Frontier and Redrock "places" have one pair per place). Placed with a line-of-sight probe through the generated blocks, then looked at; the
sun (west-south-west) stands behind or beside the camera wherever the terrain allowed. The study lanes' cameras are ported under their lane ids
(`mesh-well`, `mesh-spire`, `mesh-roofs`, `mesh-bridge`, `fine-church`, `dress-roofs`, `dress-farm-wall`, `mesh-headframe`, `mesh-conveyor`,
`mesh-mill`, `dress-yard`) so the study sheets stay comparable.

| camera | package | camera x, z | to subject | shows |
|---|---|---|---|---|
| frontier/village-40m | S-FB | 245, 504 | 42 m | church tower and spire, nave roof, flag B, houses |
| frontier/village-90m | S-FB | 199, 467 | 90 m | village from the south-west: roofs, spire |
| redrock/mine-40m | S-RB | 245, 517 | 40 m | headframe, mill roof, conveyor |
| redrock/mine-90m | S-RB | 170, 600 | 89 m | whole mine yard |
| frontier/bridge-40m | S-FC | 400, 423 | 42 m | bowstring arch in profile, toll house |
| frontier/bridge-90m | S-FC | 406, 470 | 89 m | arch, water tower, ruins |
| frontier/works-40m | S-FE | 470, 556 | 39 m | cooling tower, hall and chimneys behind |
| frontier/works-90m | S-FE | 462, 503 | 90 m | hall roof, chimneys, cooling tower |
| redrock/dam-40m | S-RC | 372, 424 | 42 m | dam face, spillway, intake towers, gantry |
| redrock/dam-90m | S-RC | 368, 474 | 91 m | dam from the canyon floor, control house |
| redrock/railhead-40m | S-RE | 504, 534 | 40 m | water tower, station, engine shed roof |
| redrock/railhead-90m | S-RE | 442, 511 | 90 m | tower, shed, heaps |
| frontier/farm-40m | S-FA | 244, 249 | 40 m | barn gable roofs, silo, windmill |
| frontier/farm-90m | S-FA | 183, 302 | 90 m | barns, house roofs, windmill |
| redrock/radar-40m | S-RD | 526, 256 | 40 m | radome, dish tower |
| redrock/radar-90m | S-RD | 491, 314 | 90 m | ops block, radome, dish tower |
| redrock/oasis-40m | S-RA | 254, 292 | 40 m | mission and bell tower roof |
| redrock/oasis-90m | S-RA | 236, 340 | 90 m | windpump, mission, palms |
| frontier/bunkers-40m | S-FD | 483, 258 | 40 m | observation tower, pillbox |
| frontier/bunkers-90m | S-FD | 513, 322 | 90 m | tower on the ridge |
| frontier/halt-40m | S-FP | 237, 353 | 40 m | station roof, grain elevator |
| frontier/halt-90m | S-FP | 220, 408 | 90 m | Kestrel Halt from the south-west |
| frontier/depot-40m | S-FP | 520, 462 | 38 m | fuel tanks, canopy, sign pylon |
| frontier/depot-90m | S-FP | 457, 502 | 86 m | depot from the south-west |
| frontier/signal-rock-40m | S-FP | 431, 174 | 40 m | lattice mast, sheds |
| frontier/signal-rock-90m | S-FP | 454, 78 | 90 m | mast from the north |
| frontier/quarry-40m | S-FP | 246, 616 | 40 m | crusher, conveyor, benches |
| frontier/quarry-90m | S-FP | 345, 640 | 78 m | crusher and benches (village behind) |
| redrock/well-40m | S-RP | 166, 403 | 40 m | windmill, stock tank, tanks |
| redrock/well-90m | S-RP | 116, 394 | 90 m | Coyote Well from the HQ road (west) |
| redrock/post-40m | S-RP | 543, 375 | 40 m | sign pylon, store, canopy |
| redrock/post-90m | S-RP | 494, 468 | 90 m | Juniper Post from the south-west |
| redrock/butte-40m | S-RP | 421, 509 | 40 m | radio mast on the butte |
| redrock/butte-90m | S-RP | 350, 515 | 90 m | mast from the south-west |

`quarry-90m` stands 78 m away: at 90 m every open approach is walled by a quarry bench or the Ashgrove forest. All 34 cameras are tested
(`tools/conquest-render-test.mjs`): 1.6 m eye, distance band, open air and dry ground under the camera.

## References (ImageGen, gpt-image-2)

For the sites that have no concept in `_meta/conquest-grid/concepts/` (St. Aldric, Kessler Works hall, the dam and the mine already have one):
`<name>.prompt.txt` and `<name>-reference.jpg`, one image each, the first generation of every prompt was kept. The prompts reuse the
concept style rule (1 m cubes, 25 cm sub-voxels, crisp pixel textures) and describe the 40 m camera of the site in words:

| reference | like camera | what to read from it |
|---|---|---|
| `iron-bridge` | `bridge-40m` | slim arch and hangers with open gaps, round tank and conical roof of the water tower |
| `kessler-cooling-tower` | `works-40m` | hyperbolic tower profile with throat and flared rim, corrugated hall roof with monitor, tapering chimneys |
| `sulphur-railhead` | `railhead-40m` | water tower frame and round banded tank, corrugated shed roof planes |
| `mesa-radar` | `radar-40m` | round radome on a drum, lattice dish tower, half-barrel quonset huts |
| `kestrel-farm` | `farm-40m` | corrugated and tile roof planes with eave and ridge, round silo with bands, windmill sails |

They are mood and silhouette targets, not specs: the pictures are smoother than the plan delivers (round radome without visible steps, fully
detailed hangers), and their layouts only loosely follow the real site. The endpoint returns 1672x941 for the requested 1536x1024.
`references-vs-before.jpg` puts each reference next to today's 40 m frame.
