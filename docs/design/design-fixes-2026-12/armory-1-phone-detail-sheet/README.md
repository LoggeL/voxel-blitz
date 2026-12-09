# ARMORY phone detail sheet (design fix armory-1)

Chosen: **A (inspection header)**. Sticky thumbnail + kicker + name + CLOSE, a lit stage with a contact
shadow, 3D controls under the stage, details, action pinned to the bottom.

- B needs a hangar backdrop the game does not have.
- C's field-case chrome does not match the rest of the ARMORY and desktop.

Differences from the reference: no grab handle (there is no drag-to-close gesture), the stage is 236px
(196px for flat artwork), and the status line stays under the pinned action.

Root cause of the squashed text: the open sheet was a height-capped flex column whose `overflow: hidden`
rows could shrink to nothing. Rows are now `flex: none` and the sheet scrolls.

Review pass:

- The page behind the open sheet is dimmed, so cut-off rows above it do not read as sheet text.
- At 380px and below the closed bar tightens, so a long name beside EQUIP is not cut.
- Phone landscape keeps the side inspector, with a shorter stage so name and unlock state show without
  scrolling, a one-line rotate hint and an uncut nameplate badge.
