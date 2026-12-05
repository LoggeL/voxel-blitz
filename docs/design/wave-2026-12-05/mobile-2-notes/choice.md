# mobile-2: touch Search & Destroy armory

Before: 17 rows with picture, name and price; one tap bought immediately and no
row showed class or damage.

Alternatives (gpt-image-2, `*.prompt.txt`):

- A `inspector-confirm`: rows plus a persistent inspector with a confirm button.
  **Chosen:** same grammar as the desktop armory (grid plus inspector), and rows
  never move while choosing.
- B `inline-confirm`: the tapped row grows into a confirm strip. Rejected: the
  rows below it jump under the thumb during a 10 s window.
- C `bottom-sheet`: full-width list with a sheet on selection. Rejected: rows
  become very small and the sheet covers a third of them.

Deviations from the A reference:

- Rows keep digit order left to right, like the desktop tiles, not column by column.
- The confirm button is armed by a row tap and spent by one order. It is inert
  after opening and after every purchase, so neither a stray tap nor a late second
  tap buys a full magazine again (a repeat purchase is charged in full). For 900 ms
  it reads `ORDER SENT`.
- Rows narrower than 165 px drop their picture so class, damage and price fit.
- Weapon art is the shipped HUD renders.

Chaos Lab, TTT and Bastion shops are unchanged.
