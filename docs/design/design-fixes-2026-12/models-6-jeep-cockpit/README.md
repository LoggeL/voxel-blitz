# Jeep first-person interior

Reference sheet: `jeep-cockpit-reference.jpg` (gpt-image-2, prompt in
`jeep-cockpit.prompt.txt`). Panels top to bottom: A flat steel Willys dash,
B moulded Humvee dash, C exposed tube buggy.

Chosen: **A**. It matches the jeep's flat olive voxel hull, keeps the lowest
dash (most road), and builds from boxes, tubes and a torus.

Built in `public/js/vehicles/jeep-cockpit.js` (first person only; exterior
views keep the voxel model): split windscreen with a slim header, wipers, wing
mirror, camouflage bonnet with a team stripe, riveted dash with a binnacle
(speedometer, hull gauge, low-hull lamp), switches, radio, grab handle, and a
three-spoke wheel under the crew model's hands at a quarter to three, so the
instruments read between them. Interior paint is faded and shaded toward the
floor so a low sun does not turn it lemon-green.

The seat eyes are unchanged: the interior is composed around them. Moving the
eye back would put it inside the pintle gun shield, which starts at z 0.15.

Differences from the reference: the lower rim and most of the hub fall below
the screen edge at 75 degrees vertical FOV; the mirror shows a painted road,
tinted by the weather haze, not a live reflection; the sleeves are the crew
member's own.

## Live drive (2026-12-05)

Driven in local Frontier Conquest matches at 1440x900, 1280x720, 844x390 and
390x844 (all four seats; AT jeep at 1280x720). Fixed afterwards:

- EXIT button covered the speedometer on touch (`conquest-cards.css`).
- Looking around showed the saturated recognition colour on the inside of the
  doors and rear quarters: painted liners with map pockets.
- Voxel seat backs: canvas covers.
- Voxel gun shield, swivel ring and TOW block within arm's length: detailed
  first-person versions that follow the mount.
- Bonnet bleached grey by the character rim: the overlay is flagged
  `characterNear`.
- Cockpit shader linked on first seating: now part of the load-time warm-up.
- Rear-left and gunner seats looking back saw mostly the saturated rear-quarter
  recognition panel, the bare voxel bench and a 0.2 m antenna post an arm's
  length from the head: camouflage over the quarters, a canvas bench and thin
  whip antennas (the voxel posts now fold away with the roll cage).
- Portrait SEAT button covered the hull gauge: gauge left of the speedometer,
  warning lamp right.
