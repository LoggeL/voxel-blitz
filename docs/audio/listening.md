# Listening to VOXEL BLITZ

Start the game with `npm start` and open `/audio-preview.html` on the same
server. Set a comfortable volume once and leave it there through the pass.
Use stereo headphones for direction, then repeat on a small speaker to check
that a cue is still recognizable when the low end drops out.

## What to listen for

1. Open **Existing weapon library**. The player under a waveform plays the
   shipped recording. The buttons run the game mix. Compare single shots,
   short bursts and handling contacts on the same card. The rifle, SMG and
   LMG rotate through three takes. The second DOPPLER recording belongs to
   its final single round. The QUARRY card has a separate six-shot sequence
   and individual materials.
2. Walk, sprint, stop, jump and land across a change of surface. The foot
   in contact determines the sound. Check a shallow pool, submerge, then
   surface. The world should darken under water while UI sounds stay clear.
3. Compare a source behind a wall, through a doorway and through a new hole.
   Turn in place and change camera during a replay. Check the direction of
   a moving source again as a passenger. The listener follows the camera.
4. Play a crowded match. Listen for a clear local action amid distant shots,
   short impacts and falling debris. A collapse should leave room for nearby
   footsteps. Compare a body hit with the same hit followed by a kill cue.
5. In Search and Destroy, compare the planted device ticks with the light
   and listen for a clean stop after defusal. In Conquest, try entering and
   leaving a vehicle, then end the match. Engines and map ambience should
   stop as the menu music returns.

## Reproducing a problem

Record the mode, map, position, camera, source and whether the sound occurs
on the first play or after repetition. If the isolated recording is clean,
check the triggering event, layer levels, playback rate and room sends.
For a recording of the output, tap `sfx.objectiveAudio().engine.masterOutput`
after the limiter and final peak protection. Disconnect just the recording
destination when done. Browser automation mutes the speakers.

| Command | What it checks |
| --- | --- |
| `npm run audio:test` | Event routing, samples, fallbacks, spatial sound and teardown |
| `npm run audio:audit` | File coverage, onsets, peaks and spectra. Open `.artifacts/audio-audit/current/index.html` for the individual takes. |
| `npm run audio:mix` | Offline Chromium renders through the game graph, including rapid fire, simultaneous events and voice limits |
| `npm run stress-acoustics:browser` | Live server, moving parts, reload contacts and four recordings in `.artifacts/stress-acoustics/` |

The room comparison isolates the source by disconnecting map ambience in
the test page. Otherwise opening the roof also raises the wind level.
It measures the first 200 ms and the return from 320 to 620 ms relative to
the sound onset. Use a regular match to judge the combination with ambience.

The menu can decode the built-in bank before a gesture. At match start the
game retries missing entries once, retaining successful takes. Mode-specific
banks and streamed ambience load separately. Check a cold start as well as a
rematch when changing file paths or loading behavior.
