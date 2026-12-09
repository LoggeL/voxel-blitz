# Conquest phone layout: deploy screen and vote bar (2026-12-05)

Three ImageGen alternatives (gpt-image-2, prompts beside the images):

- **A, everything in view** (chosen): no list inside the page, three tiles per row, all 12 hulls visible, the
  picked hull's seats in one full-width bar, DEPLOY pinned; vote bar = tally and meter left, CONTINUE right.
- B, tabs: hides base/squad behind tabs and keeps a long vehicle list.
- C, swipe strips: hides most hulls behind horizontal paging.

Implemented differences from A: the picked vehicle's seat bar stands under the whole vehicle grid (so tiles never
move when picking), and the tiles keep the game's own line icons and "N FREE SEATS" text from the authoritative
spawn options. Landscape keeps the existing two columns; there the seat bar sticks to the foot of the spawn column.

Review pass: the portrait map keeps 220 px (below that `big-map.js` drops the flag names), landscape phones narrower
than 700 px use two tiles a row, and a freshly picked tile is scrolled clear of the stuck seat bar.
