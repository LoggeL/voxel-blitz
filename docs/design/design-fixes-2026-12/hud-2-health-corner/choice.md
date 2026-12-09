# Bottom-left vitals corner

Chosen: **A, unified field plate** (`a-field-plate-reference.jpg`), generated with gpt-image-2.

- A keeps one column of equal-width plates and the existing chamfered dark panel family, so
  the economy rows and the health card read as one instrument.
- B (stencil minimal) loses contrast on bright sand and sky and needs a very large numeral.
- C (ruggedized readout) adds screws, wear and glow that compete with the playfield.

Implementation (`public/style.css`, desktop only, scaled to a 244 px column):

- `#vitals-dock` is one flex column: credits, bomb carrier, buy prompt, health card.
- Health card: cross, numeral and ten-cell bar in one band colour (green above 60 HP,
  amber 30 to 60, red below 30); armour, pain and panic on one line each; medkit footer
  with a key cap.
- Deliberate differences from the reference: smaller overall, square cells, no metal
  frame around each row, hazard stripe on the bomb carrier tag.

Touch keeps its compact stacked cards and Conquest keeps its own cards; both dissolve the
dock with `display: contents` and only the touch card picks up the band colours.

Follow-up pass: Bastion's idle build-budget row is a plate that keeps all three counts on
one line, and the touch bomb carrier tag is solid amber so it reads against bright sky.
The TTT traitor-shop chip was verified with the traitor role (it stacks above the card).
