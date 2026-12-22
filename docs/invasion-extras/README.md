# Invasion extras: contract for the people building them

The owner's words: make Invasion "even more extreme, funnier and cooler", with content on top of what is there. Artillery is
fair and panic is fine as they are, so leave those numbers alone. Ten extras are built at the same time, each in its own
worktree and branch. Read first: `docs/pve-invasion.md` (the game, German), `docs/pve-invasion-contract.md` (units, `api`,
structures, events, client modules), `server/modes/conquest/invasion/extras/index.js` (your hooks) and the header of
`public/js/invasion/index.js` (client `ctx`).

## Taste
- The joke is that everyone plays it straight. The Iron Choir is a church of organ machines that believes in what it does;
  the soldiers are dry and tired. Spectacle, slapstick physics and deadpan radio lines, no memes, no pop culture, no real
  religion, nation or person. UI and radio are English, short, upper case where the HUD is.
- Every extra must change what people do in the fight for a while. Rejected before: hold-E busywork, stat bombs (more health,
  more damage), events nobody has to react to, blocks popping in and out, blocky looks. Machines are modular: parts come off
  and that has consequences.
- Big things announce themselves (sound, light, a radio line), can be read at 100 m, have a counter, and end with a bang.
- Bevelled, curved, layered shapes in the Choir's bone ceramic, gunmetal, brass and amber, or the soldiers' olive steel.

## Your files
| Path | |
| --- | --- |
| `server/modes/conquest/invasion/extras/<id>/` | server module, hooks in `../index.js` |
| `shared/invasion/extras/<id>.js` | numbers and names both sides read |
| `public/js/invasion/extras/<id>/` | client module |
| `public/js/invasion/audio/extras/<id>.js` | your sounds: synth recipes, names prefixed with the id |
| `public/styles/invasion-x-<id>.css` | your styles, linked by your module as `radio/card.js` does |
| `tools/invasion/x-<id>-test.mjs` | one compact test |
| `docs/invasion-extras/<id>.md` | your doc page, German: what it does, numbers, counterplay, debug commands, table of sounds (name, role, length, mood), open points |

New Choir units, structures, support calls and wave-plan rows go where their kind lives (`shared/invasion/units/`, `build.js`,
`rules.js`, `behaviors/`, `models/`, `kinds/`, `support/calls/`), appended at the end of the list. Other shared files: only
small additive edits, listed in your report. If you need a hook the frame lacks, add it to `extras/index.js` in the same style.
Radio: add lines and a trigger in `radio/lines.js` / `radio/triggers.js` (gender-neutral, tired, funny).

Effects on the wire: `policy.fx.push(['x_<id>_<what>', ...numbers])`, rounded to two decimals, few of them. State that late
joiners need goes into `snapshot()`, as small as possible. Contract version 17 already covers all of this: do not bump it.

## Rules of the game
- The server decides everything that matters; the client only presents. HUD values come from the state.
- Seeded randomness (`mulberry32`, `policy.units.rand`), engine time (`policy.now`), never `Math.random` or `Date` on the server.
- Every extra scales with the number of players and works solo, with bots only, and for late joiners. Nothing survives `reset()`.
- During the finale (`policy.finale`) nothing new starts. One big spectacle at a time: ask `policy.extras.get('<other>')` only
  if you really need to, and expect null.
- XP and career: no new farmable sources. Supply you hand out must be worth less than what earned it.
- Budget: your server tick averages under 0.15 ms with 120 units and never scans all units x all soldiers every tick; no new
  point lights after the start; pools instead of allocations per frame; at most ~12 draw calls while idle, none if absent.
- Controller and touch reach every new action (see how `build/index.js` and `support/index.js` do it).

## HUD places (reference: `docs/design/invasion/quiet-hud/`)

- No boxes, and nothing permanent beyond this list: `overkill` letter and bar at the right edge, `bertha` a line that fills
  above the hotbar (words when she is ready), `relics` in the place of the weapon card while one is carried, `litany`
  under the strip between the waves, `encore` cards under the strip while the team votes.
- Anything in words is a callout: `ctx.announce({ key, title, detail, tone, ms, priority, target })`. There is one line of
  text for callouts and radio together, so use it only for what the radio does not say; add the pair to `SAME` in
  `public/js/invasion/voice.js` when both must exist.

## Working rules
- Stay in your worktree. Commit to your own branch as you go (`git add <paths>`, never `-A`: `node_modules` is a symlink);
  end commit messages with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Never push, stash, rebase or touch other worktrees.
- `docs/design` is left out of the checkout on purpose; the two reference pictures are under
  `/Users/logge/Documents/Projects/voxel-blitz-inv5/main/docs/design/invasion/`.
- The Mac has crashed from parallel work. Run your own test and the few existing ones that touch your files, at most three
  at a time; never `npm test`, never the whole invasion suite, no soaks.
- Look at your work in the real game: `node tools/invasion/capture-game.mjs` (muted, headless; options at the top of the file),
  always with `INVASION_CAPTURE_LOCK` set as your task says, `--timeout 100`, about five runs in all, screenshots tiled into
  one sheet before you look. Never play audio, never open any other browser. Kill what you start, by its pid.
- Finish with: branch committed, test green, `node --check` on every file you touched, and a report of at most 25 lines:
  what is in, numbers, shared files touched, what you saw in the captures, what is open.
