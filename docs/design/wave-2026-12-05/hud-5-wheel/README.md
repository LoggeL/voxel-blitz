# Weapon wheel redesign (hud-5)

Problem: the full wheel put 16 or more weapons on one ring. Cards overlapped,
neighbouring icons hid the ammo, inventory modes listed locked weapons, and ammo
wrapped on phones.

Three ImageGen alternatives (gpt-image-2; prompts next to each image):

- **A, category ring** (`a-category-ring`): one donut with at most eight
  segments and a tray for the other weapons of the pointed category.
- **B, polar grid** (`b-polar-grid`): two concentric rings with every weapon.
- **C, armory board** (`c-armory-board`): a rectangular grid of cards.

## Choice: A

- It keeps the radial flick and cuts the ring to at most eight targets.
- Icons and ammo get a whole segment, and the hub repeats them large.
- It is the same donut as the Conquest kit wheel, so both share one component.
- B's cells get too small on phones and need rotated text. C reads very well
  but gives up the flick gesture.

Where the implementation differs from the image:

- Icons are the game's own weapon art, not the generated guns.
- Key badges show the real slot bindings and are hidden on touch.
- The tray sits above or below the ring when there is no room beside it
  (portrait screens, top and bottom segments). Where the margin is slim the
  cards stack art above figures, so they stay clear of the ring and the notch.
- Rosters of up to eight weapons get one segment per weapon and no tray.
