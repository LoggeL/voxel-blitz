# Material footsteps

Every boot plant uses the material under the supporting foot. The bank contains
three mixes per surface. A mix combines the heel, sole and trailing surface
noise into a single recording, so a busy scene still needs one voice per step.

## Recordings

The original ElevenLabs Sound Effects batch produced 36 candidates on
2026-09-16 for 240 credits. The 21 selected recordings each supply one contact.
The other 15 had issues including infrasonic drift, long scrapes, tonal sweeps
and poorly defined attacks. All layers in the mixes use the same selected
batch.

| Surface | Game materials | Final waveforms and spectrograms |
| --- | --- | --- |
| Stone | Concrete, stone, paving, tile, glass and other hard solids | [3 takes](stone-waveforms.png) |
| Wood | Boards, logs, wooden crates, furniture and siding | [3 takes](wood-waveforms.png) |
| Metal | Steel, rusty metal, vehicle panels, iron and metal blocks | [3 takes](metal-waveforms.png) |
| Grass | Grass, earth, leaves and clay | [3 takes](grass-waveforms.png) |
| Gravel | Gravel | [3 takes](gravel-waveforms.png) |
| Sand | Sand | [3 takes](sand-waveforms.png) |
| Cloth | Carpet-like wool, soft cloud blocks and barricades | [3 takes](cloth-waveforms.png) |

[Recipes](recipes.json) specify each cut and its selection reason. A layer
refers to the trimmed input named by its source stem. The other four values
set relative level, delay in milliseconds, playback rate and low-pass frequency
in hertz. Input filtering removes infrasonic drift below 85 Hz and limits high
frequencies to 8.5 kHz. The strongest 40 ms RMS window sets the level of each
layer. Coincident peaks are softened before setting the final material level.
The last 60 ms fade out.

The 21 mono Opus files total 63,359 bytes. At 48 kHz, each decoded contact is
300 ms long. The signal first crosses 2% of its peak between 0.1 and 3.9 ms.
The loudest 5 ms window starts between 5 and 25 ms. Peak amplitude stays below
0.488, and RMS over the final 20 ms stays below 0.00007.

The [source manifest](../../../public/assets/audio/elevenlabs-footstep-sources.json)
records prompts, API receipts, source and output hashes and decoded measurements.

## Playback

A local plant checks the posed boot, then the center and corners of the body
footprint at a ledge. Smooth terrain uses the supporting terrain voxel. A
carved stair or rubble block uses the material of the occupied subcell. Edits
take effect at the next contact. Unknown support falls back to stone.

The listener's own landing stays centered. Other players land at their world
position. Faster descents lower the pitch and add a heavier thud just after
the sole hits. In water, a fall triggers one splash. Wading follows grounded
foot plants, while swimming follows the body
stroke. Water contacts use procedural droplets and spray. Standing still,
floating at rest and touching lava do not play water steps.

Each avatar cycles through all available takes in shuffled order and avoids
consecutive repeats when multiple takes are loaded. Playback rate varies up to
2.5% and gain up to 4% in either direction. Local boots alternate gently left
and right. Remote steps retain world direction and distance attenuation and
fade out by 50 m. The generic slot and procedural contact cover missing banks.

## Validation and rebuild

Run `node tools/audio-foley-test.mjs`, `node tools/footstep-audio-test.mjs` and
`node tools/footstep-roster-test.mjs` for asset hashes, support material,
motion timing, take selection and routing. The local
`/audio-preview.html#footsteps` page plays isolated takes, walk and sprint
sequences and remote steps. The [archived browser measurements](browser-metrics.json)
describe the original September bank.

The offline rebuild needs Python with NumPy, SciPy and Matplotlib, ffmpeg and
the retained originals and API receipts in
`.artifacts/elevenlabs-footsteps-2026-09-16/`. Both commands work offline.

```sh
python3 tools/prepare-footstep-audio.py analyze
python3 tools/prepare-footstep-audio.py process
```
