# Conquest world markers: vehicle tags and phone-landscape edge rails

References (`gpt-image-2`, text-to-image, prompts alongside):

- `a-reference.jpg`, edge rails: off-screen flags docked on the true top and bottom edges, vehicle tags standing above the hull, only the nearest one named.
- `b-reference.jpg`, bearing strip: all off-screen flags in a compass strip under the ticket bar.
- `c-reference.jpg`, side pills: off-screen flags as stacked pills beside the button columns.

Chosen: A. It keeps the existing diamond markers and the weather and order tabs under the ticket bar,
and it leaves the sightline free. B adds a second permanent strip on a 390 px high screen, and C stacks
pills where the minimap and the touch buttons already are.

Differences from the reference: the distance stays below the diamond (a side-by-side label needs a
different footprint per rail), the left rail runs beside MAP / SPOT because the HUD fills the left
column, and the current objective keeps its full size instead of a glow ring.

Check: `node tools/conquest-hud-capture.mjs` (`public/conquest-hud-capture.html`).
