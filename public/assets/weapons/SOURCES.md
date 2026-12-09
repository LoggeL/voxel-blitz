# Weapon model references

## Item icons

Every weapon slot icon in `hud/` (including the Conquest deployables `mortar.png`,
`fpv.png`, `ammocrate.png` and `medcrate.png`) and every throwable and gadget icon
in `../grenades/hud/` (`*.png`) is rendered from the live game model by
`npm run weapons:icons` (`tools/render-hud-icon.mjs`, muted headless browser): one
studio with a warm key, cool rim, softbox environment and a light silhouette edge
for the dark HUD panels. Re-render after any model change (`--weapon <id>` for one
item). Guns are side profiles with the muzzle to the right; throwables, gadgets and
deployables are three-quarter views, the deployables in the WEST olive scheme. The
IRON PICK keeps flat pixel colour. The art is already lit for dark panels: a CSS
`brightness()` on it stays at about 1.25 or less, more clips the highlights flat.
Shop, wheel and armory read `--vb-art-light` (default 1.2; 1.0 or 1.05 for the pale
bodies) and `--vb-weapon-art-scale` (at most 1.08, or tiles cut the long guns), both
next to `.vb-weapon-art` in `public/style.css`.

The ImageGen illustrations used before (`hud/*-illustrated.png`, 2026-09-08, prompts
in [`hud/heavy-imagegen-prompts.json`](./hud/heavy-imagegen-prompts.json); the
deployable art of 2026-10-20, prompts under `docs/design/conquest/*/icons/`) showed
other objects than the models and are no longer used.

## Model changes

Model changes should preserve the recognizable side-profile proportions,
materials, furniture, sights, feeding system, and muzzle treatment. The same
geometry is rendered in first-person and on remote avatars, so it must also remain
fully visible in the deterministic weapon and avatar capture matrices.

Weapon audio sources are recorded in
[`../audio/LICENSES.md`](../audio/LICENSES.md); the GV-4 RIPTIDE (`glaive`) throw
report is original procedural synthesis (`tools/generate-glaive-audio.py`).

Runtime contracts take precedence over ornamental detail: the muzzle tip,
grip and sight axes, animated bolt/pump/trigger groups, and reload handles must
continue to use the anchors documented in `public/js/guns/models/common.js`.
