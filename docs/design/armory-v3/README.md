# Armory and selection wheel

The pictures in the comparison table are captures of the game in Chromium.
The Career captures use a new guest profile. The wheel captures use a local
match with a controlled inventory. The original ImageGen sketches are linked
separately below.

| View | Career | Selection wheel |
| --- | --- | --- |
| Desktop | [1440 × 900](implemented-desktop.webp) | [Desktop](../selector-v3/implemented-desktop.webp) |
| Portrait | [390 × 844](implemented-phone.webp) | [Phone](../selector-v3/implemented-phone.webp) |
| Landscape | [844 × 390](implemented-landscape.webp) | [Landscape](../selector-v3/implemented-landscape.webp) |

## Finding a reward

The bottom [desktop study](alternatives.png) keeps your level, the preview
and the unlock condition visible together. The central column has enough room
to rotate the model while the next few rewards stay in view. The side list in
the middle study left less room for long names and prerequisites.
[Desktop prompt](alternatives.prompt.txt)

The centre [phone study](mobile.png) puts level progress first. The horizontal
row in the first study lets you browse one-handed without pushing the action
below a long list. At very short heights the whole page can also scroll.
[Phone prompt](mobile.prompt.txt)

Only the empty [showroom](../../../public/assets/ui/armory/showroom.webp)
comes from the [background prompt](stage.prompt.txt). The stage holds one
viewer shared with Loadout, Weapons, Unlocks and Mastery. A
[callsign](implemented-callsign.webp) shows the current player and level.
[Sets](implemented-sets.webp) count what the player owns. A
[blocked reward](implemented-prerequisite.webp) links to the item it needs.

Several items can share a level. The rail shows each one and takes every
level, XP value and ownership state from the career data. Tracking a reward
updates the menu on this device. Hovering over a card leaves its NEW flag
intact. Switching accounts hides the old controls while the profile loads.

## Choosing an item during a match

The top [wheel study](../selector-v3/alternatives.png) separates each group
with a gap and keeps the individual choices in a tray. The glowing sector
shows the current choice. The equipped marker stays on the item in use
until selection completes. The display adapts to inventory, mode, assigned
keys and the device that opened it. In a short landscape window, the tray
moves beside the wheel to leave the radial targets large enough to hit.
[Wheel prompt](../selector-v3/alternatives.prompt.txt)

## Checks

Run `npm run armory:browser` to exercise a saved career, tracking, grants,
navigation, orientation changes and equipment. `npm run wheel:browser` needs
a desktop Chromium browser for pointer lock. It also exercises emulated
touch and gamepad input. Both browser tests mute output.
