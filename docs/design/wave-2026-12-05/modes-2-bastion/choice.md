# Bastion enemies: chosen design (modes-2)

References: `vehicles-reference.jpg`, `infantry-reference.jpg` (gpt-image-2,
prompts next to them). Taken as direction, not as a pixel target.

- Buggy: ochre open frame, tube cage, four knobby wheels, spiked ram, roof
  gun, exposed engine and red fuel cells at the rear (rear damage bonus).
- APC: grey-green 4x4, sloped glacis, armoured fenders, twin-tube turret,
  amber beacon, glowing red rear hatch (rear damage bonus).
- Walker: violet quadruped, red sensor slit, two gun pods, back mortar,
  orange rear core (rear damage bonus), piston legs with wide pads.
- Infantry: plates hug the shared body zones; each tier has its own head
  shape and back silhouette (visor/pack, tanks/apron, ammo box/belt,
  crest/chains, collar/power unit).

Rejected from the sheets: the open rear ramp (the APC drops its runners
without a ramp animation) and chains hanging free of the torso (they would
leave the hit volume).

Built procedurally (chamfered parts and curved plates, baked vertex wear); no
new asset files.

After the browser comparison: paint chips sit only on narrow edge rims (full
sub-blocks read as camouflage), and damaged infantry plates darken instead of
using the vehicle scorch shader, whose blotches charred whole plates.

Review pass: the first infantry build stacked flat boxes round the operator and
they hovered visibly off the helmet, back and limbs. The plates are now curved
shells fitted to the operator's measured surface, which also answers the
owner's wish for less blocky shapes; the reference's stacked-block look was
deliberately not copied.
