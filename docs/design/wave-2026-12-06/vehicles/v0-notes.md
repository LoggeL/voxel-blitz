# V0: references and capture rig (less-blocky vehicles, 2026-12-06)

Plan: `_meta/veh-study/plan.md` (package V0). Pilots chosen by the owner: jeep (with AT jeep) and tank.

## References (gpt-image-2, 1536x1024 high; prompts next to each image)

| file | types | use |
|---|---|---|
| `v0-light-vehicles-reference.jpg` | jeep, jeep_at | pilot P-JEEP |
| `v0-armour-reference.jpg` | tank, aa, artillery | pilot P-TANK; R-AA, R-ART |
| `v0-air-reference.jpg` | helicopter, transport, plane | R-HELI, R-PLANE |
| `v0-small-reference.jpg` | boat, mortar, fpv | R-SMALL |
| `vmesh-vehicles-reference.jpg` | jeep, helicopter | reused from the VMESH study, unchanged (different style: smooth low-poly hulls, the plan rejected that route; use it only for the round parts) |

Style rule in every prompt: 0.2 m voxel hull and voxel camo stay, real round wheels, barrels, rotors and antennas.
One sheet per group, no alternatives: the references are style targets, not specs. Where they differ from the
game, the game wins:
- Sizes, seats, mounts, muzzles and hitboxes come from `shared/vehicle-defs.js`, never from the pictures.
- Team areas stay as today's models have them (the jeep hood keeps its white roundel; the pictures sometimes
  show a plain blue hood or add blue panels the models do not have: the mortar tube band, the FPV top plate,
  the crate lid). No new team colour areas, no round part over a recognition plate (gate V2).
- The pictures show extra props the models do not have (seats with cushions, wipers, tow shackles, a ramp
  with steps, door guns inside open doors). Only take what section 6 of the plan lists per type.
- The AA picture shows the radar dish and round gun housings the plan asks for; the armour picture shows the
  tank gun with sleeve, fume extractor and muzzle brake, round road wheels and a toothed sprocket.

## Capture rig

`public/js/capture/vehicle-capture.js` (page `vehicle-capture.html`) merges the options of the three study
lanes and adds the gate shots; the classic shots of `tools/conquest-vehicle-capture.mjs` are unchanged.
New query options: `vehgeo` (read by `geometry-profile.js`), `tier`/`touch` (the tier's geometry row from
`graphics-quality.js`), `skin=0|1`, `skinMode`/`skinClamp`/`skinSigma` (`skin.js` `setSkinOverride`),
`angle=range&dist=30|60|150`, `angle=ortho-top|ortho-side|ortho-front` (framed from the defs, guns centred,
rotors parked, no FX), `mask=hull`, `angle=orbit&dist=` with `window.__vehicleOrbit(i, n)`, `angle=bench`
with `window.__vehicleBench(n)` (alias `__vmixBench`), `state=destroy&t=0.3[&blast=0][&prewarm=1]`,
`field=0`, `label=0`, `shadow=0`, `env=1`. Published markers: `captureBuildMs`, `captureDestroyMs`,
`captureFragments`, `capturePrewarm`, `captureGeoKey`, `captureGeoHash` (vertex hash of the intact hull,
crew excluded), `capturePerf` (every `performance.measure`), `hueBoxes`.

`tools/vehicle-study-capture.mjs` drives it on the real GPU (Metal), headless and muted, one browser per size,
with presets `v1`, `ortho`, `destroy`, `seats`, `orbit`, `--root <tree>` (renders another tree, e.g. `veh-base`,
through this tree's page), `--q vehgeo=0`, auto tier (phone sizes: LOW + touch emulation) and `--sheet`.

Before captures (base tree, `veh-base`): `_meta/shots/veh-v0/before-*` (V1 all 11 types at 1440x900,
1280x720, 844x390, 390x844; destroy, seats and orthographic views at 1440x900; 60-frame orbits at 30, 60 and
150 m for jeep, jeep_at, tank and helicopter).
