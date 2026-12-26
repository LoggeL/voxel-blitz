# Invasion: Strategic Top-Down Build View HUD

Design alternatives for the build-phase Strategic Top-Down Build View requested so players can press the build button (`B` / `N` / `BUILD` slot) during the build phase to smoothly enter an overhead angled tactical camera for easier fortification, faster terrain leveling ("begradigen"), and quick defense placement.

Three ImageGen alternatives were generated anchored on `docs/design/invasion/explain/result-build.jpg` and evaluated against `docs/design/invasion/quiet-hud/README.md` and desktop + mobile usability:

- **`strategic-a-reference.jpg`** — *Minimal Tactical Command Overlay*: clean top pill and amber ground leveling grid, but merges `FLATTEN` into the numbered structure slots (disrupting `1..0` muscle memory) and lacks touch/trackpad camera controls.
- **`strategic-b-reference.jpg`** — *Architect Blueprint Grid + Quick Tools Rail*: strong blueprint grid visual, but relocates wave/timer/READY to the top-right (conflicting with the existing top-center `.inv-hud` strip) and adds heavier top-left chrome.
- **`strategic-c-reference.jpg` (CHOSEN)** — *Unified Floating Command Bar + Mobile-Friendly Action Pills*:
  - Preserves the native Invasion top-center wave/lines/timer/READY strip and adds a slim `[ TOP-DOWN | FIRST-PERSON ]` segmented perspective switch + `EXIT` control directly beneath it.
  - Places compact camera & terrain-leveling controls (`+`, `−`, `⟲`, `⟳`, `⌖`, and prominent `LEVEL [F]` pill) in a slim right-edge floating rail that keeps the center battlefield open and adapts cleanly to both desktop and mobile touchscreens.
  - Keeps the existing bottom Invasion build bar (authoritative `SUPPLY`, 1-line structure explanation, unchanged `1..0` / `Shift+1..8` structure slots, and `REBUILD ALL` order) while adding a crisp strategic status/verdict pill and glowing ground voxel grid preview (borrowed from Options A & C) when the `LEVEL` brush is active.

## Verification Captures

Captured against the live authoritative server via `tools/invasion/capture-game.mjs` / `tools/invasion/strategic-build-browser-test.mjs` at:
- Desktop (`1440 × 900`): `result-desktop-build.png`, `result-desktop-level.png`
- Mobile portrait (`390 × 844`, touch): `result-mobile-portrait.png`
- Mobile landscape (`844 × 390`, touch): `result-mobile-landscape.png`
