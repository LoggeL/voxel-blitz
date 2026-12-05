# Conquest loadout cards: companion elements

The weapon card, grenade tile and health row themselves already carry the Conquest style
(`docs/design/conquest/hud/`). What was still in the old style around them: the weapon gauge
(`#charge-meter`), the bandage progress, the RIPTIDE disc pips, the pain / panic rows and, on phones,
the heal tick that covered the bandage count.

References (`gpt-image-2`, text-to-image, prompts alongside), each sheet with alternatives A, B, C:

- `companions-desktop-reference.jpg`: A docked strips, B card-edge gauges, C arc around the crosshair.
- `companions-phone-reference.jpg`: A docked under the cards, B inside the cards, C bottom-centre bar.

Chosen: A on both. The cards keep their size and values, and every companion sits against the card
it belongs to. B takes the health bar away while bandaging and crowds the weapon card; C puts bars
where the capture ring, the score messages and the thumbs are.

Differences from the reference: one gauge shows at a time (the held weapon's), labelled with its own
text instead of an icon; a landscape phone has one slot under the weapon card, so the bandage takes the
gauge's place while it runs (stacked, the two reached the grenade button); below 373 px of height the
strips tighten and the bandage hint goes; the cosmetic rank badge steps out while the bandage runs on
touch; the phone health card drops the pain / panic numbers; the disc return chip is hidden on touch,
which has no disc recall.

Check: `node tools/conquest-hud-cards-test.mjs`; states are rendered on
`public/conquest-hud-capture.html`.
