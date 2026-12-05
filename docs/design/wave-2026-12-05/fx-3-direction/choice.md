# fx-3: damage direction

Chosen: **A, arc blades** (`a-arc-blades-reference.jpg`).

- A reads any angle exactly: the blade sits on a ring and turns freely, so
  "behind left" cannot be mistaken for "left".
- It is thin and stays outside the aiming area; several sources share one ring.
- It needs no screen-edge space, which the health panel, ammo panel and the
  touch controls already use.

Not chosen: B pins chevrons to the screen border, where "behind left" ends up on
the left edge and collides with HUD and touch buttons. C matches the voxel look
but its stepped pointers give a coarser angle and more visual noise.

Taken from A: crescent with an outward tip, bright red with a hot inner line and
a dark rim, deeper red toward both edges (radial shading across the blade),
thicker for heavier hits, fading with age. Added in the implementation: a
steel-blue blade for hits armour absorbed. The implemented blades stay somewhat
bolder than the mock-up so they read on a phone.

The mock-ups are generated art, not game screenshots.
