# Audio asset sources

The weapon and handling `.ogg` samples were trimmed, filtered, normalized,
downmixed to mono, and encoded as Opus for VOXEL BLITZ. Fire samples are aligned
to their initial report transients so their onset matches recoil and muzzle
flash. Procedural audio remains the fallback whenever a browser cannot fetch or decode a sample. The menu loop is encoded as stereo Opus.

## Weapon reports

- Source: **Gunshot Sounds** by Tabasco
- Original files: `cz.wav`, `mosin.wav`, `shotty.wav`, `sks.wav`
- License: Creative Commons Zero (CC0)
- Source page: https://opengameart.org/content/gunshot-sounds
- Edits of these recordings supply the six conventional reports and KRABER.
  The processed masters are preserved under `tools/audio-sources/infantry/`.

## Weapon handling

- Source: **Gun reload sounds** by SpringySpringo
- Original files: `gunreload1.wav`, `assaultriflereload1.wav`, `shotguncock.wav`
- License: Creative Commons Zero (CC0)
- Source page: https://opengameart.org/content/gun-reload-sounds
- Used for selected magazine/bolt/pump reload layers.

Attribution is not required by CC0, but the source record is kept here so the
origin and license of every bundled recording remain auditable.

## Infantry and handling variations

The [infantry bank](weapons/infantry/README.md) lists the inputs and rights
for each family. `tools/generate-infantry-audio.py` combines the CC0 material
above, original synthesis and existing licensed effects. Each report, contact
and cycling sound has its own entry in [the manifest](weapons/infantry/sources.json).
LONGARC, LONGBOW, STINGER and ARCHER use the ElevenLabs source selections
documented below. THUNDERBOLT and SUDSBLASTER use original synthesis.
The license of each underlying recording continues to apply to its edits.

## Menu music

- Track: **Foundry Assault** (`music/menu-foundry-assault.ogg`).
- Generated from an original project prompt with Google Lyria 3.5 in Google AI Studio on
  2026-09-08 (Europe/Berlin), then prepared as the menu and lobby loop.
- This generated recording is separate from the CC0 assets above. Google
  account/service terms govern its use; no CC0 license is asserted.
- `music/menu-foundry-assault.prompt.txt` preserves the exact generation prompt.
  `music/menu-foundry-assault.sources.json` records original and shipped hashes,
  the source location, processing commands and decoded measurements.
- 57.600 seconds decoded, stereo 48 kHz Opus at 160 kbit/s VBR. The generated
  ending taper and silence are removed, and an 80 ms circular overlap connects
  the final phrase to the opening. Linear normalization gives -17.00 LUFS and
  -4.03 dBTP. The main menu's music switch saves its state locally.

### Legacy procedural menu music

- Track: **Foundry Aftermath** (`music/menu-industrial.ogg`)
- Original procedural composition for this project; no external samples.
- Source: `tools/generate-menu-music.mjs` (deterministic synthesis).
- 120 BPM, 32 bars, 64 seconds, stereo Opus at 128 kbit/s.
- Regenerate from the repository root with `node tools/generate-menu-music.mjs` (requires ffmpeg with libopus).
- Retained with its deterministic generator as the earlier menu track.

## Generated grenades, handling and continuous weapons

- Source: ElevenLabs Sound Effects, generated in the user's account on 2026-09-07.
- Used for frag, limpet, pulse and rocket explosions, grenade pin and throw cues,
  pickaxe swing and flamethrower loop. The original minigun and pickaxe recordings
  are superseded by the variants below.
- The four explosion groups were generated in the browser. The other five groups
  were generated through the ElevenLabs API; their original MP3 responses and
  receipts are retained locally in `.artifacts/elevenlabs-effects-2026-09-07/api-source/`.
- These generated recordings are separate from the CC0 assets above; no CC0
  license is asserted for them. Account/service terms govern their use.
- `elevenlabs-effects-sources.json` records selected candidate filenames, original
  and output SHA-256 hashes, trims, filters, fades, normalization and final decoded
  measurements. Each effect was selected from four generated candidates.
- Rebuild with `python tools/prepare-elevenlabs-effects.py process` using ffmpeg,
  NumPy, SciPy, Matplotlib and the local raw WAVs and `recipes.json` in
  `.artifacts/elevenlabs-effects-2026-09-07/`. The `analyze` command regenerates
  candidate waveform and spectrogram sheets there.
- Shipped files are mono 48 kHz Opus at 96 kbit/s. One-shots have trimmed onsets
  and faded tails. The flamethrower uses a 200 ms equal-power overlap; the decoded
  Opus loop boundary is measured and plotted during preparation.
- The historical minigun recipe now writes to `legacy-output` in its artifact
  directory. The API MP3s were decoded to WAV for analysis;
  this does not recover an uncompressed original from the lossy source.
- Historical Kenney CC0 grenade provenance remains in `grenades/sources.json`,
  explicitly marked as replaced. `tools/prepare-grenade-audio.py` rebuilds that
  historical recipe only into `.artifacts/grenade-audio-source/legacy-output/`.

## Heavy rotary minigun reports

- Source: ElevenLabs Sound Effects API, generated in the user's account on 2026-09-08.
- The three selected masters are in `tools/audio-sources/infantry/minigun/`.
  See [original generation records](elevenlabs-minigun-sources.json) for the
  prompts, source hashes and processing. The original API responses are in
  `.artifacts/elevenlabs-minigun-2026-09-08/`.
- `tools/prepare-minigun-audio.py` prepares the masters.
  `tools/generate-infantry-audio.py` adds mechanical contacts and air, then
  writes three 225 ms game takes. See [final measurements](weapons/minigun/sources.json).
  Each contains 90% of its energy within the 50 ms interval between reports.
- The generating ElevenLabs account terms apply to these recordings and edits.

## Hit confirmations and body impacts

- Source: ElevenLabs Sound Effects API, generated in the user's account on 2026-09-08.
- Eight candidates produced separate body/head hit confirmations, body/head kill
  confirmations and a muted flesh impact. The 139-144 ms kill cues remain active;
  the hit and flesh cues are superseded by the physical foley below. Their old
  rebuild recipes now write into the local artifact directory's `legacy-output`.
- Account/service terms govern these generated assets; no CC0 license is asserted.
- `elevenlabs-hit-sources.json` records selected sources, API prompts, original and
  decoded hashes, processing recipes and actual decoded Opus measurements.
- Rebuild with `python tools/prepare-hit-audio.py`; add `--analyze` for candidate
  waveform and spectrum sheets. Local API responses, WAVs and receipts remain in
  `.artifacts/elevenlabs-hit-audio-2026-09-08/`.

## Generated energy weapons and rocket launch

- Source: ElevenLabs Sound Effects, generated in the user's account on 2026-09-06.
- LONGARC: railgun variant #4. VOLTLANCE: electric lance variant #3.
  Rocket launch: shoulder-fired rocket variant #4.
- These generated recordings are separate from the CC0 assets above; no CC0
  license is asserted for them. Account/service terms govern their use.
- `weapons/elevenlabs-sources.json` records original filenames, SHA-256 hashes,
  trims, mono conversion, filters, fades and normalization. The LONGARC master
  goes to `tools/audio-sources/infantry/longarc-fire.ogg` before the infantry mix.
- Rebuild: `python3 tools/prepare-elevenlabs-audio.py <downloaded-wav-directory>`.
- Original WAVs and the twelve-variant analysis are retained locally in
  `.artifacts/elevenlabs-audio/`. The shipped files are mono 48 kHz Opus, 96 kbit/s.
- LONGARC and VOLTLANCE sample gain follows charge; procedural reports remain
  a quiet layer and the fallback if sample loading fails.

## QV-6 QUARRY

The twelve clips in `weapons/quarry/` use original synthesis for this game.
They contain no recordings or third-party samples. The two pressure reports
and three cartridge contacts play with the rig. The grab and five material
fractures share positional outputs with procedural layers. The rotor follows
the local charge and held block using WebAudio.

Run `python3 tools/generate-quarry-audio.py` with NumPy, SciPy and ffmpeg
to rebuild the 48 kHz mono Ogg Opus clips. The generator writes hashes and
decoded peak, RMS and duration to `weapons/quarry/sources.json`.

## SP-2 DOPPLER

The original synthesis in `tools/generate-doppler-audio.py` produces a 526 ms
doublet and a 472 ms single with a short air tail. The doublet's two transients
are 33 ms apart. See [the recipe and output hashes](weapons/doppler/sources.json).

## GV-4 RIPTIDE throw

- Source: original procedural synthesis for this project (numpy/scipy, fixed seed);
  no recordings, sample libraries or generated-audio services are involved.
- `weapons/glaive/fire.ogg` combines a 370 to 650 Hz bearing tone with
  pulsed air at 21 to 38 Hz and a short steel scrape. The throw lasts 620 ms.
- `weapons/glaive/sources.json` records the layer recipe, seed, normalization,
  output SHA-256 and decoded measurements. Rebuild with
  `python3 tools/generate-glaive-audio.py`.
- Mono 48 kHz Opus at 96 kbit/s. `npm run audio:audit` checks the decoded take.
- The in-flight whirr, return, catch, embed, pickup and fabricate cues are
  procedural WebAudio graphs in `public/js/audio/`, not samples.

## Pickaxe swing and mining contacts

- Source: ten ElevenLabs API candidates generated on 2026-09-08 (60 credits).
- Two air swings and two stone contact recordings replace the previous swing and
  synthetic mining chirps. Contact files include original damped resonance synthesis
  for low-mid weight. Material filtering and debris are applied by the game.
- `elevenlabs-pickaxe-sources.json` contains source hashes, prompts, selection,
  processing and final measurements. Rebuild with `python tools/prepare-pickaxe-audio.py`
  using retained sources in `.artifacts/elevenlabs-pickaxe-2026-09-08/`.
- Mono 48 kHz Opus at 96 kbit/s. Account/service terms govern generated recordings;
  no CC0 license is asserted. Historical swing rebuilding writes to `legacy-output`.

## IRON PICK dig and attack sets

- Sources: 13 new ElevenLabs API candidates generated on 2026-09-22 (65 credits;
  the key then reached its quota), plus unused takes from this project's own
  2026-09-08, 2026-09-09 and 2026-09-16 generations. Seeded numpy synthesis adds
  iron/glass ring partials, body thumps, cloth puffs and the crit sparkle.
- Original foley in the style of block-game dig and attack sounds; no Mojang or
  other game recordings were used or imitated file-for-file.
- `weapons/knife/dig-<material>-<n>.ogg` (stone, wood, gravel, grass, sand,
  cloth, glass, metal), `dig-glass-break-<n>.ogg` and
  `attack-<strong|crit|knockback|backstab|armor>-<n>.ogg`.
- `elevenlabs-pickaxe-dig-sources.json` records every layer, prompt, receipt,
  source/output hash and decoded measurement. Rebuild with
  `.artifacts/audio-analysis-venv/bin/python tools/prepare-pickaxe-dig-audio.py process`
  from retained sources; recipes in `docs/audio/pickaxe-dig/recipes.json`.
- Mono 48 kHz Opus at 96 kbit/s. Account/service terms govern generated recordings;
  no CC0 license is asserted.

## Physical hit foley

- Source: six original ElevenLabs API candidates generated on 2026-09-08 (30 credits).
- Body/head confirmations and incoming flesh impact use new physical foley. These
  are original generated sounds, not copied Counter-Strike or other game recordings.
- `elevenlabs-tactical-hit-sources.json` records sources, prompts, processing,
  hashes and decoded measurements. Rebuild with `python tools/prepare-tactical-hit-audio.py`
  using retained sources in `.artifacts/elevenlabs-hits-2026-09-08/`.
- Mono 48 kHz Opus at 96 kbit/s. Account/service terms govern their use;
  no CC0 license is asserted. Existing kill confirmations remain active.

## Movement and vocal effort

ElevenLabs Sound Effects generated the sources with `eleven_text_to_sound_v2`
on 2026-09-09 for the vocals and 2026-09-16 for the footsteps. The generating
account's terms apply. The 21 boot sounds mix sole, heel and surface contacts
from the same session. Nine short vocal edits combine the primary effort
with an airy release from the recorded takes. The game also uses them for
death reactions. Water movement uses local synthesis.

- [Footstep sources, mix decisions and hashes](elevenlabs-footstep-sources.json)
  accompany `tools/prepare-footstep-audio.py`.
- [Vocal sources, edits and hashes](elevenlabs-pain-sources.json)
  accompany `tools/prepare-pain-audio.py`.

## Close bullet flyby

- Source: ["Bullet passbys.wav"](https://freesound.org/people/Audionautics/sounds/134024/) by
  Audionautics, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). Attribution:
  "Bullet passbys.wav" by Audionautics, CC BY 3.0; cut, filtered, level-adjusted and encoded as Opus.
- The uploader made the whizzes from pitched and time-shifted layers of their own car pass-bys.
  The Freesound HQ preview (Ogg Vorbis) was used, because the original download needs a login.
- Three single whizzes: `combat/bullet-whiz.ogg` (7.12–7.37 s), `combat/bullet-whiz-2.ogg`
  (11.59–11.84 s) and `combat/bullet-whiz-3.ogg` (12.62–12.89 s). Mono 48 kHz Opus at 96 kbit/s,
  high-pass 120 Hz, the loudest 50 ms set near -20 dBFS RMS like the clips they replace,
  2 ms fade-in and 40 ms fade-out.
- `bullet-flyby-sources.json` records the source, its sha256, the cuts, gains and output hashes.
  Rebuild with `python3 -I tools/prepare-bullet-flyby.py` from the retained preview in
  `.conquest-work/wip/sfx/downloads/fs-134024/`.
- **Replaced on 2026-10-08:** the previous excerpts of
  `https://www.youtube.com/watch?v=8hVB1kChbvA` ("Free SFX") were under the standard YouTube
  license (yt-dlp license field `NA`), with only a "royalty-free" note in the description. They
  and their build script were removed.

## Announcer voices (Gemini TTS)

- Folders: `announcer/titanfall/` (13 Titanfall calls) and `announcer/objective/` (18 Conquest calls).
- AI-generated speech: Google Gemini TTS (`gemini-3.8-flash-tts`) with the prebuilt voices Charon
  (Titanfall cockpit intercom) and Alnilam (Conquest radio operator), generated on 2026-10-16 through
  the Gemini API by `tools/synthesize-announcer-gemini.mjs`. Every line is original project wording from
  `shared/announcer.js`; no game, film or voice-actor recordings were used or imitated.
- Processing: silence trim, pack filter (intercom band and chirp, or field-radio band and seeded squelch),
  loudness gain to -13 LUFS, -1.9 dBFS limiter, mono 16-bit 24 kHz WAV.
- `sources.json` in each folder records per clip: text, model, voice, style prompt, seed, raw and shipped
  sha256, the filter chain, measured loudness and the Gemini audio-judge verdict (`gemini-3.8-flash`).
- Google account and API terms govern the generated audio; no CC0 or CC license is asserted.
  Voice choice and judging: `docs/audio/announcer.md`.
- `announcer/quake/` is different: unchanged classic "Quake Sounds" recordings, see
  `docs/audio/quake-announcer.md`.

## Conquest sound banks

- Folders: `conquest/vehicles/` (84 files), `conquest/explosions/` (68) and
  `conquest/atmosphere/` (35). They are loaded only for a Conquest match, except the nine
  structural-collapse takes below.
- Structural collapses (every mode, `STRUCTURE_SAMPLE_MANIFEST` in
  `public/js/audio/conquest-bank.js`) reuse `conquest/atmosphere/industrial-creak-clank.ogg`
  (Freesound 489442 "Creaking Metal.wav", Soapuel, CC0 1.0) and
  `conquest/explosions/debris-{stone,wood,metal,glass}-{1,2}.ogg` (credited per file in
  `docs/audio/conquest-sfx.md`). No new recordings were added for them.
- Sources, by license:
  - CC0 1.0 and CC BY 3.0/4.0 recordings from Freesound (the HQ previews; original
    downloads need a login).
  - U.S. federal government works from official U.S. Navy, Marines and Army YouTube
    channels. Their YouTube license field reads "Creative Commons Attribution license
    (reuse allowed)", checked per video with yt-dlp.
  - Original synthesis made by the build scripts.
- No ElevenLabs credits were used, and no game or film recordings were used.
- Build scripts: `tools/conquest-sfx/` (recipes, encoding, `sources.json` and credit generation).
- Layers from the Freesound user *craigsmith* were removed because the origin of that
  library is doubtful.
- Also removed on 2026-10-08 after a license audit: Freesound 855244 ("Distant Gunfire 3",
  an excerpt of NATO b-roll that NATO licenses only under its own terms) from both battle beds,
  and Freesound 611449 ("M61A2 Minigun", labelled CC0 while the uploader's profile restricts it
  to non-commercial use) from `vehicles/jet-cannon-burst.ogg`, which is now cut from a U.S. Navy
  Phalanx CIWS video (M61A1 20 mm, YouTube CC BY).
- Each folder's `sources.json` records, for every file:
  - source URL, title, author and license, and the retrieval date;
  - the sha256 of the downloaded source;
  - in/out cut seconds and the processing chain;
  - the output sha256 and decoded measurements (duration, LUFS, peak, loop seams).
- `docs/audio/conquest-sfx.md` has the full table, the in-game wiring and the mix notes.
- Mono 48 kHz Opus at 96 kbit/s; the stereo ambience beds at 128 kbit/s (libopus, bitexact).

<!-- titan-sfx:licenses:begin -->
## Titan weapon sound bank

- Folder: `titan/` (58 files in `splitter/`, `t203/`, `railgun/`, `leadwall/`, `predator/`, `common/`). Loaded only by
  the Titanfall client (`TITAN_SAMPLE_MANIFEST` in `public/js/audio/titan-bank.js`), never at boot.
- Sources: individually checked CC0 1.0 and CC BY 4.0 recordings from Freesound (HQ previews) or OpenGameArt,
  plus original synthesis by the build script. No BBC, game or film recordings. The inherited YouTube take
  was replaced because its licence could not be reverified without signing in.
- `titan/sources.json` records per file: source URL, title, author, license, retrieval date, the sha256 of the
  downloaded source, the in/out cut, the processing chain, the output sha256 and decoded measurements.
- Build scripts: `tools/titan-sfx/`. Details and the per-file table: `docs/audio/titan-sfx.md`.

Credits for every source, including CC0 (also served at `/assets/audio/titan/CREDITS.txt`):

- "50 cal shot.wav" by ajhartman42295 (https://freesound.org/people/ajhartman42295/sounds/668071/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-1.ogg, railgun/fire-3.ogg, railgun/impact-2.ogg.
- "Mossberg 500A - 1 shot and pump" by AnthonyChan0 (https://freesound.org/people/AnthonyChan0/sounds/159710/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-3.ogg.
- "Big robot footstep 003" by AudioPapkin (https://freesound.org/people/AudioPapkin/sounds/813054/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/doom-confirm-1.ogg, common/kill-confirm-1.ogg, railgun/impact-2.ogg.
- "bullet ricochet.wav" by aust_paul (https://freesound.org/people/aust_paul/sounds/30932/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/ricochet-1.ogg, leadwall/ricochet-2.ogg, leadwall/ricochet-3.ogg.
- "Railgun_ChargeLoop" by BaggoNotes (https://freesound.org/people/BaggoNotes/sounds/785400/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/hold-1.ogg.
- "shell load.ogg" by CeebFrack (https://freesound.org/people/CeebFrack/sounds/108793/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/reload-1.ogg, splitter/reload-1.ogg, t203/mech-2.ogg.
- "Chain Gun Wind Down v2.flac" by CGEffex (https://freesound.org/people/CGEffex/sounds/94101/), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/spin-down-1.ogg.
- ".30 Shell Bouncing" by Danwardvs (https://freesound.org/people/Danwardvs/sounds/205126/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/casings-3.ogg.
- "Metal pipe on concrete.wav" by deleted_user_2104797 (https://freesound.org/people/deleted_user_2104797/sounds/164572/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/casings-2.ogg, predator/casings-3.ogg.
- "Metal Sheet Hit" by dmitryleeo (https://freesound.org/people/dmitryleeo/sounds/492177/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-1.ogg, leadwall/impact-1.ogg, leadwall/impact-2.ogg, leadwall/pump-1.ogg, leadwall/ricochet-1.ogg, splitter/impact-2.ogg, splitter/reload-1.ogg, t203/fire-2.ogg.
- "Tesla Tower Zap - Electric Zap Short - Game SFX" by el_boss (https://freesound.org/people/el_boss/sounds/853286/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-3.ogg, splitter/impact-2.ogg.
- "MetalImpactAgainstRock07" by falcospizaetus (https://freesound.org/people/falcospizaetus/sounds/489924/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/hit-confirm-2.ogg, leadwall/impact-3.ogg.
- "high-voltage-discharge-2.wav" by follytowers (https://freesound.org/people/follytowers/sounds/415962/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-1.ogg, leadwall/fire-3.ogg, railgun/fire-1.ogg, railgun/fire-2.ogg, railgun/fire-3.ogg, splitter/impact-1.ogg, splitter/impact-2.ogg, splitter/impact-3.ogg.
- "road flare ignite burns.wav" by frankelmedico (https://freesound.org/people/frankelmedico/sounds/348767/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/burn-1.ogg, t203/fire-1.ogg, t203/fire-2.ogg, t203/fire-3.ogg, t203/impact-1.ogg, t203/impact-3.ogg.
- "Tank fire Mixed.wav" by GaryQ (https://freesound.org/people/GaryQ/sounds/127845/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-1.ogg, leadwall/fire-2.ogg.
- "Shooting a Shotgun - SM57 - With Tail" by Geoff-Bremner-Audio (https://freesound.org/people/Geoff-Bremner-Audio/sounds/724945/), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-1.ogg, leadwall/tail-1.ogg.
- "Brass bullet shell casing drop onto concrete, multiple takes" by GrayJoy (https://freesound.org/people/GrayJoy/sounds/210102/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/casings-2.ogg.
- "snd_metal_smash.wav" by gristi (https://freesound.org/people/gristi/sounds/562198/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/doom-confirm-1.ogg, leadwall/ricochet-1.ogg, leadwall/ricochet-2.ogg, leadwall/ricochet-3.ogg, railgun/impact-2.ogg.
- "JacobsLadderSingle2.flac" by Halleck (https://freesound.org/people/Halleck/sounds/19487/), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-1.ogg, railgun/fire-3.ogg, railgun/impact-2.ogg.
- "Sci-Fi Charge Up.wav" by Hemplock (https://freesound.org/people/Hemplock/sounds/558679/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/reload-1.ogg.
- "fire-whoosh.wav" by hnhnh (https://freesound.org/people/hnhnh/sounds/244926/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-1.ogg, t203/fire-3.ogg.
- "massive explosion" by Hugofski (https://freesound.org/people/Hugofski/sounds/177556/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-3.ogg, t203/impact-1.ogg, t203/impact-2.ogg, t203/impact-3.ogg.
- "Thunder, Very Close, No Rain, C.wav" by InspectorJ (https://freesound.org/people/InspectorJ/sounds/321654/), CC BY 4.0, https://creativecommons.org/licenses/by/4.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-3.ogg, railgun/tail-2.ogg.
- "Electric Motor Whir.aif" by jasonLON (https://freesound.org/people/jasonLON/sounds/125401/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/pump-1.ogg, leadwall/pump-2.ogg, leadwall/reload-1.ogg, predator/reload-1.ogg, predator/spin-1.ogg, predator/spin-down-1.ogg, predator/spin-up-1.ogg, railgun/charge-1.ogg, t203/mech-1.ogg.
- "sizzle" by jbdelgado (https://freesound.org/people/jbdelgado/sounds/569609/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/burn-1.ogg, t203/impact-2.ogg.
- "ELECTRIC_ZAP_001.wav" by JoelAudio (https://freesound.org/people/JoelAudio/sounds/136542/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-2.ogg.
- "Explosion, Medium Blast" by Kinoton (https://freesound.org/people/Kinoton/sounds/516914/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/impact-1.ogg.
- "Explosion004.wav" by klangfabrik (https://freesound.org/people/klangfabrik/sounds/220062/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/impact-3.ogg.
- "UTS-15 Shotgun with pump action 4takes.wav" by klangfabrik (https://freesound.org/people/klangfabrik/sounds/233044/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-1.ogg, leadwall/fire-2.ogg.
- "fireworks firecrackers close nice fizzle and pops various right side onmic.flac" by kyles (https://freesound.org/people/kyles/sounds/404999/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/burn-1.ogg, t203/fire-1.ogg, t203/fire-2.ogg, t203/fire-3.ogg, t203/impact-1.ogg, t203/impact-2.ogg, t203/impact-3.ogg.
- "door metal big heavy close kinda slam thud echo offmic.wav" by kyles (https://freesound.org/people/kyles/sounds/406197/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/kill-confirm-1.ogg, leadwall/pump-1.ogg, predator/reload-1.ogg, splitter/reload-1.ogg, t203/mech-1.ogg.
- "flare fire real dull crack slap.wav" by kyles (https://freesound.org/people/kyles/sounds/450837/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/impact-1.ogg, t203/impact-2.ogg, t203/impact-3.ogg.
- "Grenade Launcher" by LeMudCrab (https://freesound.org/people/LeMudCrab/sounds/163458/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-2.ogg.
- "Shotgun Shot 01.wav" by LilMati (https://freesound.org/people/LilMati/sounds/405504/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-2.ogg.
- "Shotgun Shot 02.wav" by LilMati (https://freesound.org/people/LilMati/sounds/408099/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/tail-2.ogg.
- "Rifle Gun Shot 01.wav" by LilMati (https://freesound.org/people/LilMati/sounds/433858/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-2.ogg.
- "Shotgun Shot 03.wav" by LilMati (https://freesound.org/people/LilMati/sounds/473846/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-3.ogg.
- "Rifle Gun Shot 02.wav" by LilMati (https://freesound.org/people/LilMati/sounds/484036/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-3.ogg.
- "Closeup Thunder Strike 01" by loganzsound (https://freesound.org/people/loganzsound/sounds/840628/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/tail-1.ogg, railgun/fire-1.ogg.
- "gongcrash 1 short" by Logicogonist (https://freesound.org/people/Logicogonist/sounds/799184/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/doom-confirm-1.ogg, common/kill-confirm-1.ogg, railgun/ready-1.ogg.
- "Basic Fire Whoosh 2" by LookIMadeAThing (https://freesound.org/people/LookIMadeAThing/sounds/260555/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/burn-1.ogg, t203/fire-2.ogg, t203/impact-1.ogg, t203/impact-2.ogg, t203/impact-3.ogg, t203/tail-1.ogg.
- "Laser Charge Up (Stronger)" by magnuswaker (https://freesound.org/people/magnuswaker/sounds/592573/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/charge-1.ogg.
- "Heavy Metal Impact" by magnuswaker (https://freesound.org/people/magnuswaker/sounds/614062/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/doom-confirm-1.ogg, common/kill-confirm-1.ogg, leadwall/fire-2.ogg, leadwall/pump-2.ogg, leadwall/reload-1.ogg, leadwall/ricochet-3.ogg, predator/impact-2.ogg, predator/spin-down-1.ogg, predator/spin-up-1.ogg, railgun/fire-1.ogg, railgun/fire-2.ogg, railgun/fire-3.ogg, splitter/impact-1.ogg, splitter/split-1.ogg, splitter/split-2.ogg, t203/fire-1.ogg, t203/mech-2.ogg.
- "Foley bullet hit metal 02.wav" by martian (https://freesound.org/people/martian/sounds/182263/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/hit-confirm-3.ogg, splitter/impact-2.ogg.
- "Electric zap.wav" by michael_grinnell (https://freesound.org/people/michael_grinnell/sounds/512471/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-1.ogg, splitter/fire-4.ogg, splitter/split-1.ogg, splitter/split-2.ogg.
- "bullet impacts" by pushkin (https://freesound.org/people/pushkin/sounds/144444/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/impact-1.ogg, leadwall/impact-2.ogg, predator/impact-2.ogg.
- "Railgun - Extremely LOUD Cannon" by qubodup (https://freesound.org/people/qubodup/sounds/162260/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-1.ogg, railgun/fire-2.ogg.
- "M203 Grenade Launcher 1.flac" by qubodup (https://freesound.org/people/qubodup/sounds/162402/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-1.ogg.
- "Explosive 1 v1 [DOD 130303].flac" by qubodup (https://freesound.org/people/qubodup/sounds/182432/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/impact-2.ogg.
- "Mk 19 Auto Grenade Launcher.flac" by qubodup (https://freesound.org/people/qubodup/sounds/182792/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-3.ogg.
- "M-327 Mortar Shots.flac" by qubodup (https://freesound.org/people/qubodup/sounds/187542/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-2.ogg, t203/fire-3.ogg, t203/tail-1.ogg.
- "Clang" by qubodup (https://freesound.org/people/qubodup/sounds/812592/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/fire-3.ogg, railgun/ready-1.ogg.
- "Autocannon Three Shot Burst" by qubodup (https://freesound.org/people/qubodup/sounds/854186/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/fire-3.ogg, predator/tail-1.ogg, predator/tail-2.ogg.
- "120mm Mortar Shell Shot 2" by qubodup (https://freesound.org/people/qubodup/sounds/854478/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/fire-1.ogg, t203/tail-1.ogg.
- "Sniper Shot in Field 3 (M2010 Enhanced Sniper Rifle ESR)" by qubodup (https://freesound.org/people/qubodup/sounds/855608/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-2.ogg, splitter/fire-1.ogg, splitter/fire-4.ogg, splitter/split-1.ogg, splitter/split-2.ogg.
- "Shotgun rack and shell drop" by rammbostein (https://freesound.org/people/rammbostein/sounds/436074/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/mech-1.ogg.
- "metal_collision.wav" by RichieMcMullen (https://freesound.org/people/RichieMcMullen/sounds/386798/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: common/hit-confirm-1.ogg, leadwall/impact-3.ogg, leadwall/reload-1.ogg, leadwall/ricochet-2.ogg, predator/impact-2.ogg, predator/reload-1.ogg, predator/spin-1.ogg, predator/spin-down-1.ogg, predator/spin-up-1.ogg, splitter/impact-3.ogg.
- "Tesla ascending-m.wav" by Rmutt (https://freesound.org/people/Rmutt/sounds/145506/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/charge-1.ogg, railgun/hold-1.ogg.
- "Laser Impact" by SeanSecret (https://freesound.org/people/SeanSecret/sounds/440668/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/impact-2.ogg, splitter/impact-1.ogg, splitter/impact-2.ogg, splitter/impact-3.ogg.
- "A ruger 10/22LR rifle being shot further away w/ forest reverb" by serøutōnin--deprivəd (https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/723532/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/tail-1.ogg.
- "Inserting a rocket into an RPG-7 rocket launcher; full sequence" by serøutōnin--deprivəd (https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/725401/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: predator/reload-1.ogg, splitter/reload-1.ogg, t203/mech-2.ogg.
- "12 Gauge Shotgun Chamber Round Slowly.mp3" by shelbyshark (https://freesound.org/people/shelbyshark/sounds/513351/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/reload-1.ogg.
- "08 - Weaponry - Ultra-Heavy Cannon A" by Snoops_Audio1 (https://freesound.org/people/Snoops_Audio1/sounds/807664/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-3.ogg.
- "laser-charge.wav" by StavSounds (https://freesound.org/people/StavSounds/sounds/701702/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/charge-1.ogg.
- "Plasma Rifle Gun Shots - Various" by synthy95 (https://freesound.org/people/synthy95/sounds/331240/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/fire-1.ogg, splitter/fire-2.ogg, splitter/fire-3.ogg, splitter/fire-4.ogg, splitter/split-1.ogg, splitter/split-2.ogg, splitter/tail-1.ogg.
- "Doomsday Laser Cannon Sound Effect (short)" by TAD (https://opengameart.org/content/doomsday-laser-cannon-sound-effect), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/fire-1.ogg, railgun/fire-2.ogg, railgun/fire-3.ogg, railgun/tail-2.ogg.
- "Fire Crackle and Flames 001" by TheWoodlandNomad (https://freesound.org/people/TheWoodlandNomad/sounds/363093/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/burn-1.ogg, t203/impact-1.ogg, t203/impact-2.ogg, t203/impact-3.ogg.
- "Remington 870 12 gauge shotgun pump racking cha chock" by TotallyPhilip (https://freesound.org/people/TotallyPhilip/sounds/755495/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/pump-1.ogg.
- "sheet metal sound four: Bang.wav" by trijohnstone (https://freesound.org/people/trijohnstone/sounds/547979/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/fire-3.ogg, leadwall/pump-2.ogg, t203/fire-3.ogg.
- "200817 Thunder, pretty close crack 4pm.flac" by TRP (https://freesound.org/people/TRP/sounds/567945/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/tail-2.ogg, railgun/fire-2.ogg, railgun/tail-2.ogg, splitter/tail-1.ogg.
- "VisceralBulletImpacts.wav" by u1769092 (https://freesound.org/people/u1769092/sounds/423301/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: splitter/impact-3.ogg.
- "M406 HE shell explosion on gravel" by vabadus (https://freesound.org/people/vabadus/sounds/151076/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: t203/impact-3.ogg.
- "Welding_Electric Sparks.wav" by weaveofkev (https://freesound.org/people/weaveofkev/sounds/396240/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: railgun/tail-2.ogg, splitter/impact-1.ogg, splitter/impact-3.ogg.
- "Pump Action Shotgun Cycle" by Zott820 (https://freesound.org/people/Zott820/sounds/370344/), CC0 1.0, https://creativecommons.org/publicdomain/zero/1.0/. Cut, filtered, pitched, level-normalized and/or layered and encoded as Opus. Used in: leadwall/pump-2.ogg.
<!-- titan-sfx:licenses:end -->

## Invasion sound bank

The 287 mono Opus files in `invasion/` combine original synthesis with recordings
dedicated to the public domain under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/).
The builders in `tools/invasion/sounds/` cut, filter, pitch, layer and mix the recordings.
They use the recorded church bell alongside modelled bells, brass, voices, pressure waves
and outdoor reflections.

Numbers identify Freesound previews in the local Titan source collection. Paths identify
processed game recordings under `conquest/` with the `.ogg` suffix omitted. The corresponding
Conquest `sources.json` files document the original cuts. [Invasion provenance](invasion/sources.json)
maps each take to the inputs and their hashes. [Plain text credits](invasion/CREDITS.txt) ship with the bank.

| CC0 recording | Author | Input keys |
| --- | --- | --- |
| [Parachute Opening 2 Options](https://freesound.org/people/2create/sounds/620310/) | 2create | `vehicles/parachute-open-1`, `vehicles/parachute-open-2` |
| [Start-up Sound - U.S. Army M1A1 Tank - Gas Turbine Engine.mp3](https://freesound.org/people/adr1911/sounds/542582/) | adr1911 | `vehicles/tank-engine-rev` |
| [fire ambience, flames, crackles, pops, burning](https://freesound.org/people/ahriik/sounds/508110/) | ahriik | `atmosphere/wreck-fire-crackle` |
| [50 cal shot.wav](https://freesound.org/people/ajhartman42295/sounds/668071/) | ajhartman42295 | `668071` |
| [Fan Start and Stop](https://freesound.org/people/alegemaate/sounds/667277/) | alegemaate | `667277` |
| [4WD Engine & Rev.wav](https://freesound.org/people/Alex_hears_things/sounds/379914/) | Alex_hears_things | `vehicles/jeep-engine-drive` |
| [Mossberg 500A - 1 shot and pump](https://freesound.org/people/AnthonyChan0/sounds/159710/) | AnthonyChan0 | `159710` |
| [Browning M2 chamber](https://freesound.org/people/areniporgen/sounds/737219/) | areniporgen | `vehicles/breech-heavy-2`, `vehicles/feed-tray-clack` |
| [Big robot footstep 003](https://freesound.org/people/AudioPapkin/sounds/813054/) | AudioPapkin | `813054` |
| [bullet ricochet.wav](https://freesound.org/people/aust_paul/sounds/30932/) | aust_paul | `30932` |
| [Railgun_ChargeLoop](https://freesound.org/people/BaggoNotes/sounds/785400/) | BaggoNotes | `785400` |
| [Wind-Gusts-late-autumn.wav](https://freesound.org/people/BudJillett/sounds/109485/) | BudJillett | `atmosphere/wind-gust-swell`, `atmosphere/wind-valley-gusty` |
| [.22 ricochet.mp3](https://freesound.org/people/cedarstudios/sounds/148827/) | cedarstudios | `explosions/ricochet-1` |
| [ricochet.mp3](https://freesound.org/people/cedarstudios/sounds/148840/) | cedarstudios | `148840` |
| [shell load.ogg](https://freesound.org/people/CeebFrack/sounds/108793/) | CeebFrack | `108793` |
| [Solo Skydive Interior Plane and Freefall](https://freesound.org/people/DangerLaef/sounds/811077/) | DangerLaef | `vehicles/parachute-descent` |
| [.30 Shell Bouncing](https://freesound.org/people/Danwardvs/sounds/205126/) | Danwardvs | `205126` |
| [Metal pipe on concrete.wav](https://freesound.org/people/deleted_user_2104797/sounds/164572/) | deleted_user_2104797 | `164572` |
| [Metal Sheet Hit](https://freesound.org/people/dmitryleeo/sounds/492177/) | dmitryleeo | `492177` |
| [Smash.ogg](https://freesound.org/people/egomassive/sounds/536777/) | egomassive | `explosions/debris-wood-2` |
| [Tesla Tower Zap - Electric Zap Short - Game SFX](https://freesound.org/people/el_boss/sounds/853286/) | el_boss | `853286` |
| [SFX_wood_cracking.wav](https://freesound.org/people/EricsSoundschmiede/sounds/669457/) | EricsSoundschmiede | `explosions/bullet-wood-1`, `explosions/bullet-wood-2` |
| [MetalImpactAgainstRock07](https://freesound.org/people/falcospizaetus/sounds/489924/) | falcospizaetus | `489924` |
| [Big dynamite explosion in an open mine (Chile)](https://freesound.org/people/felix.blume/sounds/475780/) | felix.blume | `475780` |
| [Rifle gunshot, one shot](https://freesound.org/people/felix.blume/sounds/710084/) | felix.blume | `710084` |
| [Wind blowing in an antenna on the High Atlas mountain (Morocco).](https://freesound.org/people/felix.blume/sounds/160469/) | felix.blume | `atmosphere/wind-ridge-whistle` |
| [Fire Auto - car on fire](https://freesound.org/people/florianreichelt/sounds/563765/) | florianreichelt | `vehicles/vehicle-burning-1`, `vehicles/vehicle-burning-2` |
| [high-voltage-discharge-2.wav](https://freesound.org/people/follytowers/sounds/415962/) | follytowers | `415962` |
| [road flare ignite burns.wav](https://freesound.org/people/frankelmedico/sounds/348767/) | frankelmedico | `348767` |
| [Metal pipe drop](https://freesound.org/people/gamer500/sounds/680841/) | gamer500 | `680841` |
| [Tank fire Mixed.wav](https://freesound.org/people/GaryQ/sounds/127845/) | GaryQ | `127845` |
| [Brass bullet shell casing drop onto concrete, multiple takes](https://freesound.org/people/GrayJoy/sounds/210102/) | GrayJoy | `210102` |
| [dshk_01.wav](https://freesound.org/people/greatmganga/sounds/122103/) | greatmganga | `122103` |
| [Combust.wav](https://freesound.org/people/GrimGrum/sounds/412558/) | GrimGrum | `explosions/cookoff-3` |
| [snd_metal_smash.wav](https://freesound.org/people/gristi/sounds/562198/) | gristi | `562198` |
| [Bouncing Shell Casings (Various Sizes)](https://freesound.org/people/GryffDavid/sounds/318964/) | GryffDavid | `318964` |
| [fire-whoosh.wav](https://freesound.org/people/hnhnh/sounds/244926/) | hnhnh | `244926`, `explosions/cookoff-2` |
| [massive explosion](https://freesound.org/people/Hugofski/sounds/177556/) | Hugofski | `177556` |
| [Futuristic Drill Machine](https://freesound.org/people/IENBA/sounds/611356/) | IENBA | `611356` |
| [Bricks/Stones/Rocks/Gravel Falling](https://freesound.org/people/iwanPlays/sounds/567249/) | iwanPlays | `explosions/debris-stone-2` |
| [Stones Falling](https://freesound.org/people/iwanPlays/sounds/567251/) | iwanPlays | `explosions/bullet-dirt-1`, `explosions/bullet-dirt-2`, `explosions/bullet-dirt-3`, `explosions/bullet-dirt-4`, `explosions/debris-stone-1` |
| [Electric Motor Whir.aif](https://freesound.org/people/jasonLON/sounds/125401/) | jasonLON | `125401` |
| [sizzle](https://freesound.org/people/jbdelgado/sounds/569609/) | jbdelgado | `569609` |
| [Jet fighter flyby over Bardenas Reales Spain](https://freesound.org/people/JoanCalsina/sounds/851222/) | JoanCalsina | `vehicles/jet-flyby-3` |
| [ELECTRIC_ZAP_001.wav](https://freesound.org/people/JoelAudio/sounds/136542/) | JoelAudio | `136542` |
| [EXPLODE_FIRECRACKER.wav](https://freesound.org/people/keng-wai-chane-chick-te/sounds/462363/) | keng-wai-chane-chick-te | `explosions/autocannon-impact-3` |
| [Tank Reload](https://freesound.org/people/KieranKeegan/sounds/418882/) | KieranKeegan | `vehicles/tank-turret-stop` |
| [Explosion, Medium Blast](https://freesound.org/people/Kinoton/sounds/516914/) | Kinoton | `516914` |
| [F15 Eagle flyover.wav](https://freesound.org/people/klangfabrik/sounds/324370/) | klangfabrik | `vehicles/jet-flyby-2` |
| [rpg launcher  three shots.wav](https://freesound.org/people/klangfabrik/sounds/249298/) | klangfabrik | `vehicles/rocket-pod-1`, `vehicles/rocket-pod-3` |
| [UTS-15 Shotgun with pump action 4takes.wav](https://freesound.org/people/klangfabrik/sounds/233044/) | klangfabrik | `233044` |
| [distant explosions](https://freesound.org/people/Kostrava/sounds/320788/) | Kostrava | `explosions/distant-boom-1` |
| [auto car or van stop brake skid gravel short.flac](https://freesound.org/people/kyles/sounds/637161/) | kyles | `vehicles/jeep-skid-gravel` |
| [auto truck jeep onboard driving rough terrain dirt rock various speeds slow to stop and pull up MS.wav](https://freesound.org/people/kyles/sounds/451044/) | kyles | `vehicles/jeep-suspension-rattle` |
| [door metal big heavy close kinda slam thud echo offmic.wav](https://freesound.org/people/kyles/sounds/406197/) | kyles | `406197`, `vehicles/breech-heavy-2` |
| [fireworks firecrackers close nice fizzle and pops various right side onmic.flac](https://freesound.org/people/kyles/sounds/404999/) | kyles | `404999`, `explosions/cookoff-2`, `explosions/cookoff-3` |
| [flare fire real dull crack slap.wav](https://freesound.org/people/kyles/sounds/450837/) | kyles | `450837` |
| [industrial steam pipes hiss hum.flac](https://freesound.org/people/kyles/sounds/453462/) | kyles | `atmosphere/industrial-drone` |
| [metal heavy dungeon prison door unlatch open close thud rattle and hatch open close slide squeak various ext perspective on offmic +bg hostel kitchen sounds2.wav](https://freesound.org/people/kyles/sounds/407323/) | kyles | `vehicles/breech-heavy-1`, `vehicles/hatch-tank-close`, `vehicles/hatch-tank-open` |
| [mountain wind heavy strong gusts Swiss Alps.flac](https://freesound.org/people/kyles/sounds/454092/) | kyles | `atmosphere/wind-valley-bed` |
| [noisy industrial factory ambience2 with releases.flac](https://freesound.org/people/kyles/sounds/455816/) | kyles | `atmosphere/industrial-drone`, `atmosphere/industrial-steam-release` |
| [Grenade Launcher](https://freesound.org/people/LeMudCrab/sounds/163458/) | LeMudCrab | `163458` |
| [Rifle Gun Shot 01.wav](https://freesound.org/people/LilMati/sounds/433858/) | LilMati | `433858` |
| [Rifle Gun Shot 02.wav](https://freesound.org/people/LilMati/sounds/484036/) | LilMati | `484036` |
| [Rocket Thrust 02](https://freesound.org/people/LilMati/sounds/515122/) | LilMati | `vehicles/aa-missile-flight` |
| [Shotgun Shot 01.wav](https://freesound.org/people/LilMati/sounds/405504/) | LilMati | `405504` |
| [Shotgun Shot 03.wav](https://freesound.org/people/LilMati/sounds/473846/) | LilMati | `473846` |
| [Closeup Thunder Strike 01](https://freesound.org/people/loganzsound/sounds/840628/) | loganzsound | `840628` |
| [Concrete Breaks Several Denoised](https://freesound.org/people/loganzsound/sounds/843339/) | loganzsound | `explosions/debris-stone-1`, `explosions/debris-stone-2` |
| [gongcrash 1 short](https://freesound.org/people/Logicogonist/sounds/799184/) | Logicogonist | `799184` |
| [Basic Fire Whoosh 2](https://freesound.org/people/LookIMadeAThing/sounds/260555/) | LookIMadeAThing | `260555` |
| [Rotating tank turret planetary electric motor](https://freesound.org/people/lorefold/sounds/607310/) | lorefold | `vehicles/tank-turret-stop`, `vehicles/tank-turret-traverse` |
| [Heavy Metal Impact](https://freesound.org/people/magnuswaker/sounds/614062/) | magnuswaker | `614062` |
| [Foley bullet hit metal 02.wav](https://freesound.org/people/martian/sounds/182263/) | martian | `182263`, `explosions/bullet-metal-1`, `explosions/bullet-metal-2`, `explosions/bullet-metal-3` |
| [glass break 3.wav](https://freesound.org/people/mccormick_iain/sounds/371092/) | mccormick_iain | `explosions/debris-glass-2` |
| [Electric zap.wav](https://freesound.org/people/michael_grinnell/sounds/512471/) | michael_grinnell | `512471` |
| [djeep_idle.wav](https://freesound.org/people/Mihacappy/sounds/840649/) | Mihacappy | `vehicles/jeep-engine-idle` |
| [tank_engine.wav](https://freesound.org/people/monosfera/sounds/572294/) | monosfera | `vehicles/tank-engine-rev` |
| [Flowing Water - River Wid](https://freesound.org/people/naturenotesuk/sounds/520077/) | naturenotesuk | `atmosphere/river-ford-rapids` |
| [SingleKnock_Wood](https://freesound.org/people/NoisyRedFox/sounds/742356/) | NoisyRedFox | `explosions/bullet-wood-1`, `explosions/bullet-wood-3`, `explosions/debris-wood-1` |
| [Foley_Rocks_Stones_Impacts_Mono.wav](https://freesound.org/people/Nox_Sound/sounds/567701/) | Nox_Sound | `explosions/bullet-stone-1`, `explosions/bullet-stone-2`, `explosions/bullet-stone-3` |
| [hydraulics.wav](https://freesound.org/people/nuckan/sounds/212941/) | nuckan | `vehicles/hatch-canopy-close` |
| [Tires on Gravel Road 2](https://freesound.org/people/OBXJohn/sounds/251662/) | OBXJohn | `vehicles/jeep-tyres-gravel` |
| [20220801 - Two Apache helicopters passing - Waalre NL  - Field-recording](https://freesound.org/people/peter1955/sounds/645371/) | peter1955 | `vehicles/heli-rotor-ext` |
| [bullet impacts](https://freesound.org/people/pushkin/sounds/144444/) | pushkin | `144444` |
| [120mm Mortar Shell Shot 2](https://freesound.org/people/qubodup/sounds/854478/) | qubodup | `854478` |
| [Autocannon Three Shot Burst](https://freesound.org/people/qubodup/sounds/854186/) | qubodup | `854186` |
| [Clang](https://freesound.org/people/qubodup/sounds/812592/) | qubodup | `812592` |
| [Distant Tank Shots.flac](https://freesound.org/people/qubodup/sounds/184275/) | qubodup | `vehicles/tank-cannon-distant` |
| [Explosion 1 (Burning Car rec by Ñado)](https://freesound.org/people/qubodup/sounds/843247/) | qubodup | `explosions/autocannon-impact-3` |
| [Explosion 3 (Burning Car rec by Ñado)](https://freesound.org/people/qubodup/sounds/843249/) | qubodup | `explosions/cookoff-3` |
| [Explosion 4 (Burning Car rec by Ñado)](https://freesound.org/people/qubodup/sounds/843250/) | qubodup | `explosions/cookoff-2` |
| [Jet Turbine Noise.flac](https://freesound.org/people/qubodup/sounds/205581/) | qubodup | `vehicles/jet-engine-ext` |
| [M-327 Mortar Shots.flac](https://freesound.org/people/qubodup/sounds/187542/) | qubodup | `187542` |
| [M203 Grenade Launcher 1.flac](https://freesound.org/people/qubodup/sounds/162402/) | qubodup | `162402` |
| [M240 Machine Gun Single Shot](https://freesound.org/people/qubodup/sounds/854641/) | qubodup | `854641` |
| [Mk 19 Auto Grenade Launcher.flac](https://freesound.org/people/qubodup/sounds/182792/) | qubodup | `vehicles/smoke-launcher-1`, `vehicles/smoke-launcher-2` |
| [Mortar Shell Loading Slide 3](https://freesound.org/people/qubodup/sounds/854481/) | qubodup | `vehicles/breech-heavy-1` |
| [Railgun - Extremely LOUD Cannon](https://freesound.org/people/qubodup/sounds/162260/) | qubodup | `162260` |
| [Rocket Launch.flac](https://freesound.org/people/qubodup/sounds/182794/) | qubodup | `vehicles/aa-missile-launch-1`, `vehicles/aa-missile-launch-2` |
| [Sniper Shot in Field 3 (M2010 Enhanced Sniper Rifle ESR)](https://freesound.org/people/qubodup/sounds/855608/) | qubodup | `855608` |
| [Tanks Shooting.flac](https://freesound.org/people/qubodup/sounds/189344/) | qubodup | `vehicles/tank-cannon-near-1`, `vehicles/tank-cannon-near-2`, `vehicles/tank-cannon-near-3` |
| [metal_collision.wav](https://freesound.org/people/RichieMcMullen/sounds/386798/) | RichieMcMullen | `386798` |
| [Tesla ascending-m.wav](https://freesound.org/people/Rmutt/sounds/145506/) | Rmutt | `145506` |
| [Minigun Burst Audio](https://freesound.org/people/rob762x51/sounds/165042/) | rob762x51 | `vehicles/door-minigun-loop` |
| [Sharp Explosion 4 (of 5)](https://freesound.org/people/Rudmer_Rotteveel/sounds/336011/) | Rudmer_Rotteveel | `explosions/rocket-airburst-2` |
| [20260420_23h30 Church bell half hour mark](https://freesound.org/people/Sadiquecat/sounds/852491/) | Sadiquecat | `atmosphere/church-bell-toll` |
| [Scrap metal dropping / crashing](https://freesound.org/people/SamsterBirdies/sounds/587443/) | SamsterBirdies | `explosions/debris-metal-2` |
| [Helicopter interior recording](https://freesound.org/people/Sanderboah/sounds/702748/) | Sanderboah | `vehicles/heli-cockpit` |
| [Heavy steal door closing and locking.WAV](https://freesound.org/people/Sandermotions/sounds/275441/) | Sandermotions | `vehicles/breech-heavy-1`, `vehicles/hatch-canopy-close`, `vehicles/hatch-tank-close` |
| [A ruger 10/22LR rifle being shot further away w/ forest reverb](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/723532/) | serøutōnin--deprivəd | `723532` |
| [An automatic rifle being shot once // punchy sounding](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/855654/) | serøutōnin--deprivəd | `855654` |
| [Inserting a rocket into an RPG-7 rocket launcher; full sequence](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/725401/) | serøutōnin--deprivəd | `725401` |
| [Water being splashed // A pebble being thrown into a stagnant rain water stream, almost cartoonish sounding // 3 takes](https://freesound.org/people/ser%C3%B8ut%C5%8Dnin--depriv%C9%99d/sounds/854496/) | serøutōnin--deprivəd | `explosions/bullet-water-1`, `explosions/bullet-water-3` |
| [12 Gauge Shotgun Chamber Round Slowly.mp3](https://freesound.org/people/shelbyshark/sounds/513351/) | shelbyshark | `513351` |
| [Creaking Metal.wav](https://freesound.org/people/Soapuel/sounds/489442/) | Soapuel | `atmosphere/industrial-creak-clank` |
| [wood breaking.aiff](https://freesound.org/people/SoundCollectah/sounds/109359/) | SoundCollectah | `explosions/bullet-wood-3`, `explosions/debris-wood-1` |
| [Eurofighter afterburner woomph](https://freesound.org/people/surrey_film/sounds/162242/) | surrey_film | `vehicles/jet-afterburner-loop` |
| [Fire Crackle and Flames 001](https://freesound.org/people/TheWoodlandNomad/sounds/363093/) | TheWoodlandNomad | `363093`, `atmosphere/wreck-fire-crackle` |
| [Afterburner](https://freesound.org/people/TiesWijnen/sounds/413312/) | TiesWijnen | `vehicles/jet-afterburner-lightoff` |
| [Two metallic clangs](https://freesound.org/people/tomwilkinson/sounds/568787/) | tomwilkinson | `atmosphere/industrial-creak-clank` |
| [Remington 870 12 gauge shotgun pump racking cha chock](https://freesound.org/people/TotallyPhilip/sounds/755495/) | TotallyPhilip | `755495` |
| [sheet metal sound four: Bang.wav](https://freesound.org/people/trijohnstone/sounds/547979/) | trijohnstone | `547979` |
| [121003 Pigeon flock fly away, wing flaps, Toronto.wav](https://freesound.org/people/TRP/sounds/616623/) | TRP | `atmosphere/birds-scatter` |
| [200817 Thunder, pretty close crack 4pm.flac](https://freesound.org/people/TRP/sounds/567945/) | TRP | `567945` |
| [VisceralBulletImpacts.wav](https://freesound.org/people/u1769092/sounds/423301/) | u1769092 | `423301` |
| [Glass Break](https://freesound.org/people/unfa/sounds/221528/) | unfa | `explosions/debris-glass-1` |
| [Three Outdoor Clean Explosions (Fireworks on New Year's Eve 2021)](https://freesound.org/people/unfa/sounds/613673/) | unfa | `explosions/rocket-airburst-1`, `explosions/rocket-airburst-2` |
| [M406 HE shell explosion on gravel](https://freesound.org/people/vabadus/sounds/151076/) | vabadus | `151076` |
| [Knock_wood](https://freesound.org/people/Weak_Hero/sounds/584941/) | Weak_Hero | `explosions/bullet-wood-2` |
| [Welding_Electric Sparks.wav](https://freesound.org/people/weaveofkev/sounds/396240/) | weaveofkev | `396240` |
| [Single Rock hit dirt 2.wav](https://freesound.org/people/worthahep88/sounds/319229/) | worthahep88 | `explosions/autocannon-impact-3`, `explosions/bullet-dirt-3`, `explosions/bullet-dirt-4` |
| [Single Rock hit Dirt.wav](https://freesound.org/people/worthahep88/sounds/319222/) | worthahep88 | `explosions/bullet-dirt-1`, `explosions/bullet-dirt-2` |
| [Pump Action Shotgun Cycle](https://freesound.org/people/Zott820/sounds/370344/) | Zott820 | `370344` |

## CC BY credits

These recordings are used under Creative Commons Attribution licenses. Changes were made:
cut, filtered, level-normalized, looped and/or layered, and encoded as Opus. The same list
is served at `/assets/audio/conquest/CREDITS.txt`.

- "Incoming Artillery.wav" by bendodge (https://freesound.org/people/bendodge/sounds/170991/), CC BY 3.0 — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/shell-incoming-he.ogg.
- "Distant_gunfire_01.wav" by CGEffex (https://freesound.org/people/CGEffex/sounds/158979/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: atmosphere/battle-bed-high.ogg, atmosphere/battle-bed-low.ogg.
- "Distant WW2 Gunfire Kent.wav" by Cheeseheadburger (https://freesound.org/people/Cheeseheadburger/sounds/170478/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: atmosphere/battle-bed-high.ogg, atmosphere/battle-bed-low.ogg.
- "WAR-TANK, LEOPARD-ENGINE STAND BY-Leopard 2A4 48000 cc diesel engine close by-0003.wav" by JoniHeinonen (https://freesound.org/people/JoniHeinonen/sounds/161897/), CC BY 3.0 — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/tank-engine-idle.ogg.
- "Distant explosion.wav" by juskiddink (https://freesound.org/people/juskiddink/sounds/108640/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/distant-boom-2.ogg.
- "Apache AH-64 close 1223 PM 240501_0707" by klankbeeld (https://freesound.org/people/klankbeeld/sounds/734126/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/heli-rotor-distant.ogg.
- "FlareGun_SizzleLoop01.wav" by marb7e (https://freesound.org/people/marb7e/sounds/674378/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/cookoff-1.ogg, vehicles/flares-salvo-1.ogg, vehicles/flares-salvo-2.ogg.
- "Demolition Range" by Marines (https://www.youtube.com/watch?v=gGsJk41G5_A), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/frag-3.ogg, explosions/limpet-1.ogg.
- "Post Blast" by Marines (https://www.youtube.com/watch?v=nMwFtsxM__Q), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/rocket-2.ogg.
- "Car driving through a ford.Wav" by NeilSeggar (https://freesound.org/people/NeilSeggar/sounds/335622/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/vehicle-wade-loop.ogg.
- "Salute_Cannons.MP3" by nofeedbak (https://freesound.org/people/nofeedbak/sounds/95129/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: atmosphere/artillery-distant-1.ogg, atmosphere/artillery-distant-2.ogg, atmosphere/artillery-distant-3.ogg, atmosphere/artillery-distant-4.ogg, atmosphere/artillery-distant-5.ogg, atmosphere/battle-bed-high.ogg, atmosphere/battle-bed-low.ogg.
- "UH-1 "Huey" Iroquois Helicopter" by OroborosNZ (https://freesound.org/people/OroborosNZ/sounds/157722/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/rotor-spool-up.ogg, vehicles/transport-rotor-ext.ogg.
- "DISTANT EXPLOSION 01.wav" by sandyrb (https://freesound.org/people/sandyrb/sounds/86291/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/distant-boom-4.ogg.
- "car going through ford 1.mp3" by soundmary (https://freesound.org/people/soundmary/sounds/194967/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/vehicle-wade-splash.ogg.
- "Live Claymore" by The U.S. Army (https://www.youtube.com/watch?v=KJiqP8hurLU), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/tank-he-3.ogg.
- "Eurofighter Typhoon Flyby 005 – Close Proximity" by TimoSchmied (https://freesound.org/people/TimoSchmied/sounds/640505/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/jet-flyby-1.ogg.
- "U.S. Marines fire High Mobility Artillery Rocket System (HIMARS) During RIMPAC" by U.S. Navy (https://www.youtube.com/watch?v=BUsdGZmJmTA), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/arty-cluster-launch.ogg, vehicles/arty-rocket-launch-1.ogg, vehicles/arty-rocket-launch-2.ogg, vehicles/arty-rocket-launch-3.ogg.
- "CIWS Shoot Aboard GHWB" by U.S. Navy (https://www.youtube.com/watch?v=mlB5YtGP5LA), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/jet-cannon-burst.ogg.
- "MK 38 25mm gun live fire exercise" by U.S. Navy (https://www.youtube.com/watch?v=hWjXYw9eHRM), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/chin-cannon-1.ogg, vehicles/chin-cannon-2.ogg, vehicles/chin-cannon-3.ogg.
- "GAU-17 "Vulcan" Minigun Training From USS USS John P. Murtha" by U.S. Navy (https://www.youtube.com/watch?v=6tnUDX0WT8Q), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/transport-cabin.ogg.
- "What a sea mine explosion looks like" by U.S. Navy (https://www.youtube.com/watch?v=27Ia83p6rA4), CC BY 3.0 (YouTube Creative Commons Attribution license) (U.S. federal government work, public domain in the U.S.; YouTube license field CC BY) — https://creativecommons.org/licenses/by/3.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: explosions/explosion-water-1.ogg.
- "Panssarivaunut maastossa / Tanks on terrain, tracks creaking" by YleArkisto (https://freesound.org/people/YleArkisto/sounds/386661/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/tank-tracks-pivot.ogg.
- "Panssarivaunu ohi / Tank passing by and reversing back on sand, tracks creaking" by YleArkisto (https://freesound.org/people/YleArkisto/sounds/386590/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/tank-tracks.ogg.
- "Helikopteri, lento, laskeutuminen, sisä / Helicopter, flying, starting to land, landing, engine shuts down slowly, rotor blade spins, interior, AB 412 Agusta, a 1986 model" by YleArkisto (https://freesound.org/people/YleArkisto/sounds/324971/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/rotor-spool-down.ogg.
- "Pakettiauto, auton ovi, liukuovi / Sliding door of a van, car, open and close, exterior, Toyota Hiace, a 1990 model" by YleArkisto (https://freesound.org/people/YleArkisto/sounds/332853/), CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/. Cut, filtered, level-normalized, looped or layered and encoded as Opus. Used in: vehicles/hatch-heli-door.ogg.
