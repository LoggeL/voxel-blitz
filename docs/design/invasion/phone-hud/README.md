# Phone HUD of Invasion

Four layouts, all with every panel on screen at once: `landscape-a`, `landscape-b`, `portrait-a`, `portrait-b` (prompts beside the pictures). Before, the radio card lay on the health bar, the boss bar on the ammo card and the hotbar, and the contact card on both.

Chosen: **landscape-a** and **portrait-a**. The strip and the boss take one line each at the top, health and ammo stay free, and one message at a time stands in a fixed place.

What differs from the pictures, on purpose:

- The thumb buttons stay where they are in every other mode.
- Sideways the hotbar runs in one row under the strip. The column at the right edge of the picture does not fit between the ammo card and JUMP.
- READY and the pointers (fall back, last enemies, retake) use the free corner beside the pause button.

Code: `public/styles/invasion-phone.css`; the radio finds its place in `public/js/invasion/radio/card.js`, the relic card in `extras/relics/card.js`, the style badge in `extras/overkill/meter.js`.

In the game: `result-landscape.jpg`, `result-portrait.jpg`.
