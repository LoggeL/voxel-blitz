# Grenade and gadget inventory artwork

Every icon in `hud/*.png` (frag, limpet, pulse, molotov, smoke, atmine, beacon,
sensor) is a 256 by 256 three-quarter render of the model the game draws, made by
`npm run weapons:icons` (`tools/render-hud-icon.mjs`; `--weapon <id>` for one).
No external image source. `node tools/render-molotov-icon.mjs` is a shortcut for the
Molotov alone.

The older ImageGen illustrations (prompts in
[`hud/imagegen-prompts.json`](./hud/imagegen-prompts.json)) and the hand-drawn
`hud/*.svg` icons are no longer referenced.
