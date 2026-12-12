# Infantry sounds

The bank contains dry mono cues at 48 kHz. The renderer supplies distance, panning, occlusion and room sound. `sources.json` records SHA-256, duration, decoded peak and RMS, first sample over 10% of peak, and time to 90% of energy.

## Source material

- The six conventional reports and KRABER combine original synthesis with short edits of [Gunshot Sounds](https://opengameart.org/content/gunshot-sounds) by Tabasco, CC0. The project's processed masters are in `tools/audio-sources/infantry/{lmg,shotgun,revolver,sniper}-fire.ogg`. The three automatic families share a recording layer and have different pressure, air, action and decay layers.
- The handling cues combine original contact, slide and vibration layers with cuts of [Gun reload sounds](https://opengameart.org/content/gun-reload-sounds) by SpringySpringo, CC0. The three masters are `{rifle,shotgun,revolver}-reload.ogg` in the same source directory. One cue corresponds to one animation event.
- LONGARC, LONGBOW, STINGER and ARCHER use edits of the project's existing ElevenLabs material plus original synthesis. See [the original generation records](../elevenlabs-sources.json). The LONGARC master is `tools/audio-sources/infantry/longarc-fire.ogg`. The other inputs are the active VOLTLANCE and HAVOC takes in `../lance/` and `../rocket/`.
- THUNDERBOLT and SUDSBLASTER use original synthesis throughout.
- The same generator builds the three FURNACE reports in [the minigun bank](../minigun/sources.json). Its [ElevenLabs masters](../../elevenlabs-minigun-sources.json) live under `tools/audio-sources/infantry/minigun/`. Each report adds independent air, metal contacts and a damped pressure tail. The recordings remain subject to the original service terms listed in [the audio credits](../../LICENSES.md).

## Rebuilding and checking

Run `python3 tools/generate-infantry-audio.py` from the repository root with NumPy, SciPy and ffmpeg with libopus installed. All inputs are local. The generator reads the encoded masters, mixes each take from a fixed seed, writes Ogg Opus and checks the decoded output.

Run `node tools/audio-infantry-test.mjs` to check the bank, timing, variant selection and loop disposal. Run `npm run audio:mix` to render the browser mix. The local `/audio-preview.html` page plays the cues through the live audio code.
