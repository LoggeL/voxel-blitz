# Invasion: Multi-Boss Health Bar HUD

When multiple bosses or battleships are active simultaneously (Wave 9 REQUIEM + airship/strider, Wave 12 CATHEDRAL + REQUIEM battleship squadron, or Encore boss waves), the single swapping boss bar flickered between bosses every 5 seconds and hid critical status windows (such as REQUIEM opening its Eye or CATHEDRAL kneeling).

## Design Alternatives (ImageGen)

Generated with Gemini ImageGen (`gemini-3-pro-image-preview`), prompts saved beside each image:

- **Desktop Alternative A** (`alt-a-stacked-slim.jpg`): Frameless stacked slim segmented bars directly under the wave strip (`NAME` — 8-segment bar — tactical status word + timer underline, plus subtle gun/part pips). Zero boxes, full status legibility, identical left-aligned bar geometry so relative HP is readable at a glance.
- **Desktop Alternative B** (`alt-b-side-by-side.jpg`): Single horizontal row of side-by-side boss columns. Ultra-low vertical height, though tight horizontal budget forces shorter status text.
- **Desktop Alternative C** (`alt-c-tiered-primary.jpg`): Full-width primary boss bar over a split pair of wing bars. Good hierarchy, but assumes one primary + two secondary bosses and visually shifts when boss counts change.
- **Mobile Portrait A** (`mobile-portrait-a.jpg`): Compact side-by-side boss columns directly beneath the top wave strip, leaving clean vertical separation above HP/Ammo, minimap, and support icons.
- **Mobile Landscape A** (`mobile-landscape-a.jpg`): Compact side-by-side boss rail directly beneath the wave strip and cleanly above the single-row landscape support hotbar.

## Chosen Design

- **Desktop**: **Alternative A (Stacked Slim Rails)** for 1–3 simultaneous bosses (switching cleanly to a compact 2-column grid only if 4+ bosses are active simultaneously). Preserves the quiet-HUD rule (no boxes, text on dark shadow directly over the world), keeps single-boss waves visually identical to `quiet-a`, and preserves full tactical callouts (`EYE OPEN · SHOOT INTO IT`, `BLIND · NOTHING FIRES`, `HEART ARMORED`) with deterministic non-flickering ordering by server unit ID.
- **Mobile (Portrait & Landscape)**: **Mobile A (Side-by-Side Compact Rail)** when 2+ bosses are active, keeping total height within the narrow top band so HP, Ammo, minimap, and the landscape hotbar never overlap.

## Authoritative Data Contract

- Server emits `match.conquest.invasion.bosses` (ordered array of every active boss/flagship/airship/miniboss, sorted deterministically by unit number `id`), alongside legacy `match.conquest.invasion.boss` for backward compatibility.
- Client renders directly from `bossesModel(state)` with DOM rows keyed by authoritative boss `id` (no swapping/flickering).

## Live Browser Verification

Captured via `tools/invasion/capture-game.mjs` against real Wave 12 (`CATHEDRAL` + twin `REQUIEM I` / `REQUIEM II` battleships firing block-cutting eye lasers):

- `result-desktop.jpg` (`1440×900`): Frameless stacked slim rails matching `alt-a-stacked-slim.jpg`, deterministic ordering, per-ship gun pips, amber open-eye countdowns, zero overlap with wave strip or center sightline.
- `result-portrait.jpg` (`390×844`, touch): Side-by-side 3-boss compact top band matching `mobile-portrait-a.jpg`, clear of pause button, HP, ammo, minimap, and support icons.
- `result-landscape.jpg` (`844×390`, touch): Centered 3-boss compact band matching `mobile-landscape-a.jpg`, clean 15 px clearance above the landscape support hotbar.
