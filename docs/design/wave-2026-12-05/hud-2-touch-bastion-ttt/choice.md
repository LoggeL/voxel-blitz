# Touch Bastion and TTT around the health card

Generated with `gpt-image-2` (`codex_images.py`), prompts and references beside this note.

- **A, vitals column plus one instrument strip (chosen).** One line per value (label,
  segmented bar, number), the card ends level with the ammo and rank cards, and one full-width
  strip below holds the mode facts. It moves no existing control and keeps every label.
- **B, full-width vitals ribbon.** Pushes the ammo card, which is also the weapon button, down.
  A moved touch target was not worth it.
- **C, icon rail.** Saves the most room but replaces labels with icons that the game does not
  have yet, and runs a long column down the left side into the view.

Implemented differences from reference A: the HP label stays "HP", the TTT facts remain one
wrapped line (not chips), and the radar sits under the role card on the left instead of beside
the health card, where the 390 px screen has no room for it. Added in review: tablets keep the
role card under the health card, the optional network readout moves to the right edge in upright
TTT, short phones move the action prompts clear of HEAL and the radar, and the left-handed
landscape layout mirrors the role card.
