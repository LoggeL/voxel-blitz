# hud-4: desktop Search & Destroy armory

Before: 17 text-only cards in three columns, nine visible at 1280x720, glyph
abbreviations, a 10 s buy window.

Alternatives (gpt-image-2, `*.prompt.txt`):

- A `class-columns`: five role columns. Rejected: it reorders the weapons, so the
  digit shortcuts jump across the screen.
- B `grid-inspector`: 6 x 3 tiles in digit order plus an inspector. **Chosen.**
- C `ledger-rows`: two columns of rows. Rejected: still reads as a text list.

Deviations from the B reference:

- Weapon art is the shipped HUD renders, brightened per weapon, not new art.
- The reference's accuracy / range / control bars and inspector buy button are
  left out: there are no such values in the rules, and a button beside a
  hover-driven inspector cannot be reached without changing what it shows. The
  tile is the buy button; the inspector says what a click or digit will do.
- Falloff, reload time and close-range hits to kill come from the shared rules.
- The 17th tile ends a uniform grid; the last row is not stretched.

Touch layout (mobile-2) and the Chaos Lab are unchanged. The prep duration
stays `MODE_RULES.snd.prepMs` (10 s).
