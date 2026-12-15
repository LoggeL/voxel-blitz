# Rocket truck launcher view

See the [cluster timing challenge](cluster/README.md) for the reload meter,
zoom view and split effects.

The [concept sheet](hud-alternatives.png) compares three layouts. The built-in
ImageGen tool used [this prompt](prompt.txt) and two screenshots from the
original game, the F2 view and the battlefield map.

The launcher uses A for the normal view and C when you open the map. A keeps
the horizon clear while the camera shows the truck responding to each shot.
The extra panel in B covered distant objectives. C gives a bigger surface for
choosing a point and lets squad leaders switch back to orders.

## What changed in the game

- [Original view](captures/before.jpg) and [launcher in use](captures/launcher.jpg) at 1440 × 810. The flight counter and countdown sit on opposite sides of the truck icon. Each cyan dot moves from its own launch point towards its predicted landing ring. The ring flashes amber when the server reports an impact.
- [Battlefield map](captures/map.jpg) at 1440 × 810. The range rings and HQ areas follow the current truck and map. Picking a point changes aim only. Squad orders have a separate mode.
- [Landscape](captures/landscape.jpg) at 844 × 390 and [portrait](captures/portrait.jpg) at 390 × 844. MODE and SNAP use the two buttons that would otherwise be idle in this seat. The portrait reticle sits above the sight. The short landscape readout gives the map and controls separate space.

The screenshots come from a local Frontier match in a muted Chromium browser,
with touch emulation for the phone layouts. The fixture placed the truck on the
road near the west base. The client then boarded, switched seats, picked a point,
changed modes and fired through the ordinary input handlers. The concept sheet
contains illustrative values. The game uses the server's charge counts, shot
events and shared rules. The timer estimates the next arrival.
