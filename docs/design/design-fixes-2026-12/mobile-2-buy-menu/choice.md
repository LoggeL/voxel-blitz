# Touch S&D armory (mobile-2-buy-menu)

Chosen: A's compact horizontal rows (render left, name and price right) with B's top bar
(title, centred countdown with draining bar, credits, large close button).

- Rows are short enough that all 17 weapons fit one phone screen (4 columns landscape,
  2 portrait). B's tall tiles show only eight and need scrolling inside a 10 s buy window.
- Dropped from the references: category tabs (an extra tap), DMG/RPM/RNG bars (no such
  values exist in the rules), emblem and backdrop art.
- The whole row is the buy button; its label carries price and state from the same
  authoritative credits/owned/phase fields as before. Countdown is `phaseEndsAt - serverNow`.
- Desktop keeps its card layout and only gains the countdown.

Second pass, from screenshots:
- Weapon art was small and murky: now wider (45% on narrow landscape), brighter, with a key
  light and contact shadow behind it, starting below the name line. Unaffordable rows keep
  readable, desaturated art.
- Desktop: the added countdown made every header label wrap. The S&D dialog only exists during
  prep, so its "PREP (BUY OPEN)" status badge is now hidden and the header is one line again.
