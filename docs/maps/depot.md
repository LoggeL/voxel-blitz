# Depot 07

A compact walled rail goods yard, 128 x 96 m, exactly point-symmetric about the
centre. FFA, TTT, 1v1, Chaos Lab, Team Deathmatch and Gun Game; no bomb sites.
Art direction: `docs/design/wave-2026-12-05/maps-depot/`.

## Layout (west half; the east half is its 180-degree twin)

- Centre: the signal box (solid brick base, gallery, glazed cabin, clock and
  radio mast), the landmark visible from every spawn row.
- Two three-wide freight tracks with a level crossing on the connector road:
  a yellow diesel shunter, a tank wagon, a boxcar and a loaded flatcar.
- Haul road (west-east) with a brick gatehouse in front of the team spawns and a
  flatbed of rail stock.
- North-west: brick goods shed with two yard doors and drive-in ends, a walk-up
  freight truck, a station office with three doors, water tower, diesel tank.
- South-west: container yard under a yellow gantry crane, forklift, grain silo.
- Freight stacks and hazard barriers give chest-high or waist-high cover within
  5 m of every spawn. No two spawns see each other at eye height.
- Readability: brick buildings and the yard wall carry a two-course whitewashed
  dado (`DEPOT_DADO`, `WHITE_PLASTER`), and the depot palette in
  `public/js/engine/map-atmosphere.js` keeps an open fill light, so players of
  both teams stand out in the shade and on LOW.

## Code

- `shared/world/setpiece-depot.js`: `DEPOT_LAYOUT` and every set piece, authored
  for the west half through `mirroredBox`.
- `shared/world/flatmap-depot.js`: yard floor, roads and ballast.
- `public/js/engine/depot-details.js`: finer-than-block detail (rails, sleepers,
  ballast stones, road paint, container ribs and posts, crate frames, wagon and
  truck wheels, buffers, window sills, railings, ladders, braces, crane cables,
  lamps, forklift tines). Instanced, no collision. Which parts exist comes from
  the pristine template; each stands on one voxel and shows only while that
  voxel holds its pristine block (damage hides it, a round restore brings it
  back, also for late joiners). Decorative ladders start 3 m up: Depot has no
  climbable ladder. LOW keeps track, paint, wheels, signal box, crane and lamps.

## Validation

- `node tools/depot-map-test.mjs`: spawn cover and sightlines, detail follows
  voxel destruction and restoration.
- `node tools/bot-navigation-test.mjs`: container approaches, all spawn routes,
  live FFA and TDM without stalls.
- `node tools/atlastest.mjs`: symmetry and the template fingerprint.
