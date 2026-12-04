# KRABER, CR-6 LONGBOW and AT-12 ARCHER models

The three guns were flat-coloured boxes and cylinders beside the baked-atlas weapons.
They now ship as baked-atlas Blender assets on the same pipeline as the SP-2 DOPPLER:
`tools/blender/titan-weapons/` (`rebuild.sh`), runtime files
`public/assets/blender/{kraber,chargerifle,archer}{,-world}.gltf` and
`public/assets/blender/textures/<id>/`. The previous primitives remain as the fallback
when assets are missing (Node tests).

## References and choice

- Charge Rifle: [chargerifle-reference.jpg](chargerifle-reference.jpg), prompt
  [chargerifle.prompt.txt](chargerifle.prompt.txt). Variant A was chosen: its slotted
  handguard and plain deck keep the sight line and the ammo counter seat clear; variant B
  adds red framing above the bank that would crowd both.
- Archer: no new sheet. It follows the already approved
  [docs/design/archer/concept-a.png](../../archer/concept-a.png) and reuses its two paint
  scans (olive, tan) as base colour.
- Kraber: no sheet. It keeps the layout of the previous in-game model (thumbhole chassis,
  slotted fore-end, folded bipod, two-chamber brake, high scope) with real hard-surface
  detail.

The image service refused the new Kraber and Archer sheet prompts with
`moderation_blocked`; they were not retried.

## Unchanged anchors

Muzzle positions, sight heights, ammo counter seats, hand grips, the Kraber bolt cycle,
the Archer lid/missile reload and the six charging cells keep their previous coordinates.
One seat did change: the Archer's StatTrak plate was buried inside the launch tube (before
and after the new mesh) and now sits on the tube skin (`PLATE_SEATS` in `stattrak-module.js`).

## Budgets

| Gun | Full triangles / draws | Third person (`-world`) |
| --- | --- | --- |
| Kraber | 48.9 k / 7 | 13.6 k / 7 |
| CR-6 | 39.3 k / 6 plus runtime glow | 12.2 k / 6 plus runtime glow |
| Archer | 22.8 k / 10 | 6.2 k / 10 |

Atlases are 2048 px albedo and normal with a 1024 px ORM map. The six assets add about
7.5 MB to the boot download (mostly geometry). HUD icons are rendered from the new meshes
(`tools/render-hud-icon.mjs`).

## Verification

`node tools/archer-texture-test.mjs` checks all three authored assets in a muted browser
(full and reduced mesh, anchors, shared maps, charge staging, the reload missile).

Frame time on an Apple M5 Pro (1440x900, old and new meshes interleaved in one context,
medians): first-person gun 0.57-0.70 ms before and 0.53-0.63 ms after; eight third-person
copies 2.1-3.6 ms before and 1.4-2.0 ms after (more triangles, far fewer draw calls).
