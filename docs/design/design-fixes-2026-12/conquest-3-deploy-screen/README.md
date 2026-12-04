# Conquest deploy screen: every spawn in view

Chosen: variant A of `deploy-grouped-reference.jpg` (map left, grouped list right, classes below).
Variant B (full-height map) leaves too little width for the five class cards at 1280x720.

Implemented: BASE & FLAGS / SQUAD / VEHICLES sections of compact tiles in as many columns as fit, a larger
map, smaller hull badges on the deploy map. Seat chips sit under their tile (labels such as TAKE DRIVER do
not fit beside the name). Phones scroll the list inside its own box.

Second pass (screenshot check against the reference): tiles keep their own height and the columns are wide
enough (188 px) for one line of seat chips; the backdrop is denser so the match HUD no longer reads through
the list; the VEHICLES tab's hull cards tighten below 960 px height so DEPLOY stays on screen; phone landscape
gives the spawn column the wider half, with base, flags and squad three a row.
