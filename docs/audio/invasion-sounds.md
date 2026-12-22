# Invasion sounds

The Iron Choir's weapons share the same metalwork as its bodies. A tube can speak as
a mortar, ring under a boot or buckle in a dying machine. The defenders have their
own vocabulary of latches, welds and hammers. A rising brass figure means a recapture.
A descending one means retreat.

## Loading and timing

[The bank](../../public/js/invasion/audio/bank.js) contains 180 mono 48 kHz Ogg Opus takes
in 92 groups. They occupy 2,819,219 bytes, or 2,914,876 with the source index and credits.
The decoded PCM takes about 50 MiB at 48 kHz. Only the Invasion client makes this bank.
On the first running context the mixer starts four load workers, each using the game's
`LocalSampleBank`. First takes go ahead of alternates. A voice chooses among ready takes,
avoiding an immediate repeat where possible. If none are ready, the original
[synth recipe](../../public/js/invasion/audio/synth.js) plays in full. A missed shot is never
replayed on decode. Leaving the mode releases the buffers and cancels outstanding requests.

`ctx.sound(name, pos, options)` and direct recipe calls use the same voice limits, panner,
travel time, distance filters and master bus. Body class, gait, size, material and damage
stage select a take or change its pitch and level. The distant report has an extra 170 ms
of delay so a 300 m/s tracer can crack past the listener first. Warnings use the game
clock. Short warnings start partway into a take with a short fade so the last swell or
mechanical stop still lands on time. Radius also changes the shell whistle's level and
low-pass filter.

The five engine loops follow the unit's speed and pitch profile. Rocket motors track the
projectile. Fires track the position and strength of the burning piece. The crowd drone
and the Cathedral's pedal have independent buffers so the low register follows boss
proximity. These voices can fade over from synthesis while already playing.

## Rebuild and checks

Use Python with NumPy and SciPy, plus ffmpeg with libopus. The local Titan source
collection defaults to `~/voxel-blitz-sfx-handoff/sfx-work-20261013/downloads`.
Set `TITAN_SFX_DL` to an existing copy if necessary. The scripts do no downloading or playback.

```sh
python3 -IB tools/invasion/sounds/build.py
node tools/invasion/audio-test.mjs
```

A full build regenerates the audio, [credits](../../public/assets/audio/invasion/CREDITS.txt)
and [source index](../../public/assets/audio/invasion/sources.json). Use `--out DIR` to
compare a separate rebuild. Appending group names such as `snap-by whistle` renders only
those groups. [Scores](../../tools/invasion/sounds/scores.py) specify the cuts, envelopes,
instrument parts and levels. [Studio](../../tools/invasion/sounds/studio.py) checks source
hashes and licenses, models wind pressure and struck modes, then mixes the reflections.
Each take has a deterministic seed. The build reuses the Titan DSP helpers for filtering,
rate conversion, loudness, limiting, circular overlap and encoding.

I listened to every decoded take, including repeated loop boundaries, and compared the
bank with the game's dry rifle, LMG, bullet flyby and body hit. The rifle measured -16.7 LUFS
and the LMG -17.7. The bolts sit at -19.4 to -18.0, with impacts around -24 and normal
footfalls around -25 before positional gain. For sounds shorter than 400 ms the meter
uses mean K-weighted power over the whole clip. I also listened to a 15-second battle
render and a second 15-second sequence of tower assembly, rifle fire and the boss entrance.
Both used the game's master compressor and safety curve in Chromium's `OfflineAudioContext`.

The highest decoded peak at 4x oversampling was -1.33 dBFS. The latest onset was 1.61 ms
or less, measured at 1% of each file's peak. One-shots fade to silence. Loops use a
480 ms equal-power overlap and a quiet zero crossing. All nine decoded joins have a
smaller sample step than their own 99th percentile. The source index records those
measurements alongside the SHA-256 of every take.

## Listening notes

Lengths are seconds per file at native rate. Every row includes original DSP. The numbers
are Freesound IDs across the listed takes, including the underlying recordings of
Conquest layers. The [license table](../../public/assets/audio/LICENSES.md#invasion-sound-bank)
maps them to authors and input files. The source index gives the exact subset per take.

### Weapons and impacts

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `shotFor('bolt')`<br>Acolyte bursts and light turrets | [shot-bolt-1.ogg](../../public/assets/audio/invasion/shot-bolt-1.ogg)<br>[shot-bolt-2.ogg](../../public/assets/audio/invasion/shot-bolt-2.ogg)<br>[shot-bolt-3.ogg](../../public/assets/audio/invasion/shot-bolt-3.ogg)<br>[shot-bolt-4.ogg](../../public/assets/audio/invasion/shot-bolt-4.ogg) | 0.360 | 122103, 159710, 233044, 370344, 710084, 723532, 755495 | Short, blunt report. The third take has a particularly clear little action click behind the shot. |
| `shotFor('shell')`<br>Heavy cannon | [shot-shell-1.ogg](../../public/assets/audio/invasion/shot-shell-1.ogg)<br>[shot-shell-2.ogg](../../public/assets/audio/invasion/shot-shell-2.ogg)<br>[shot-shell-3.ogg](../../public/assets/audio/invasion/shot-shell-3.ogg) | 1.160 | 122103, 151076, 159710, 233044, 370344, 710084, 755495 | The first pressure hit fills the low end. I can still hear the carriage strike as the echo fades. |
| `shotFor('rocket')`<br>Choir rocket rack | [shot-rocket-1.ogg](../../public/assets/audio/invasion/shot-rocket-1.ogg)<br>[shot-rocket-2.ogg](../../public/assets/audio/invasion/shot-rocket-2.ogg) | 0.950 | 244926, 348767, 450837 | The rack coughs and spits flame. The pipe comes through best on the second take. |
| `shotFor('arc')`<br>Moth discharge | [shot-arc-1.ogg](../../public/assets/audio/invasion/shot-arc-1.ogg)<br>[shot-arc-2.ogg](../../public/assets/audio/invasion/shot-arc-2.ogg)<br>[shot-arc-3.ogg](../../public/assets/audio/invasion/shot-arc-3.ogg) | 0.420 | 122103, 415962 | The broken edge sounds electrical even in quick succession. It has very little tail. |
| `shotFor('flame')`<br>Burner | [shot-flame-1.ogg](../../public/assets/audio/invasion/shot-flame-1.ogg)<br>[shot-flame-2.ogg](../../public/assets/audio/invasion/shot-flame-2.ogg) | 0.850 | 244926, 348767, 363093 | A wet ignition opens into a rippling roar. The second take has a rougher puff of air. |
| `shotFor('mortar')`<br>Censer tube | [shot-mortar-1.ogg](../../public/assets/audio/invasion/shot-mortar-1.ogg)<br>[shot-mortar-2.ogg](../../public/assets/audio/invasion/shot-mortar-2.ogg) | 0.610 | 159710, 233044, 406197, 450837, 547979 | A hollow thump with a low metal note inside it. Short enough to hear the next tube. |
| `shotFor('beam')`<br>Sustained weapon pulses | [shot-beam-1.ogg](../../public/assets/audio/invasion/shot-beam-1.ogg)<br>[shot-beam-2.ogg](../../public/assets/audio/invasion/shot-beam-2.ogg)<br>[shot-beam-3.ogg](../../public/assets/audio/invasion/shot-beam-3.ogg) | 0.390 | 125401, 415962 | A pinched, brassy growl. The clipped release keeps the pulse train intelligible. |
| `shotFor('bell')`<br>Bell weapon | [shot-bell-1.ogg](../../public/assets/audio/invasion/shot-bell-1.ogg)<br>[shot-bell-2.ogg](../../public/assets/audio/invasion/shot-bell-2.ogg) | 1.470 | 159710, 164572, 233044, 406197 | A round crack under a clear bell. The minor third hangs over the second strike. |
| `shotFor('core')`<br>Exposed core firing | [shot-core-1.ogg](../../public/assets/audio/invasion/shot-core-1.ogg)<br>[shot-core-2.ogg](../../public/assets/audio/invasion/shot-core-2.ogg) | 0.660 | 151076, 415962 | A low punch and a short spray of grit. More violent than the arc. |
| `lobLaunch`<br>Lobbed mortar shell | [lob-launch-1.ogg](../../public/assets/audio/invasion/lob-launch-1.ogg)<br>[lob-launch-2.ogg](../../public/assets/audio/invasion/lob-launch-2.ogg)<br>[lob-launch-3.ogg](../../public/assets/audio/invasion/lob-launch-3.ogg) | 1.050 | 159710, 233044, 244926, 348767, 406197, 450837, 547979, 710084 | I hear the tube first and the propellant chasing the shell. The rising tail stays behind the initial thump. |
| `missileLaunch`<br>Guided rocket leaving its rack | [missile-launch-1.ogg](../../public/assets/audio/invasion/missile-launch-1.ogg)<br>[missile-launch-2.ogg](../../public/assets/audio/invasion/missile-launch-2.ogg)<br>[missile-launch-3.ogg](../../public/assets/audio/invasion/missile-launch-3.ogg) | 1.320 | 125401, 159710, 162242, 233044, 244926, 348767, 450837, 710084 | Much more thrust after ignition than the rack shot. The middle of the motor rise is similar across takes. |
| `impactTick`<br>Bolt striking ceramic | [impact-cold-1.ogg](../../public/assets/audio/invasion/impact-cold-1.ogg)<br>[impact-cold-2.ogg](../../public/assets/audio/invasion/impact-cold-2.ogg)<br>[impact-cold-3.ogg](../../public/assets/audio/invasion/impact-cold-3.ogg)<br>[impact-cold-4.ogg](../../public/assets/audio/invasion/impact-cold-4.ogg) | 0.220 | 144444, 567701 | A dry snap with a few bright chips. The last take has the most hollow knock. |
| `impactTick`<br>Arc or beam contact | [impact-hot-1.ogg](../../public/assets/audio/invasion/impact-hot-1.ogg)<br>[impact-hot-2.ogg](../../public/assets/audio/invasion/impact-hot-2.ogg)<br>[impact-hot-3.ogg](../../public/assets/audio/invasion/impact-hot-3.ogg) | 0.340 | 144444, 348767, 415962, 567701 | A narrow spit of steam follows the contact. It reads through the beam itself. |
| `boomLayer`<br>Weight underneath a standard explosion | [boom-1.ogg](../../public/assets/audio/invasion/boom-1.ogg)<br>[boom-2.ogg](../../public/assets/audio/invasion/boom-2.ogg)<br>[boom-3.ogg](../../public/assets/audio/invasion/boom-3.ogg) | 1.910 | 475780, 840628 | A rolling low double hit. Leaves the initial crack to the existing explosion. |
| `boomLayer`<br>Bellringer detonation | [boom-bell-1.ogg](../../public/assets/audio/invasion/boom-bell-1.ogg)<br>[boom-bell-2.ogg](../../public/assets/audio/invasion/boom-bell-2.ogg) | 2.420 | 144444, 164572, 371092, 406197, 475780, 840628 | A bell sounds through the pressure wave. The little suspended pieces are easiest to hear in take one. |
| `boomLayer`<br>Electrical detonation | [boom-arc-1.ogg](../../public/assets/audio/invasion/boom-arc-1.ogg)<br>[boom-arc-2.ogg](../../public/assets/audio/invasion/boom-arc-2.ogg) | 0.790 | 396240, 415962 | A tearing buzz collapses into a dull rattle. The two takes are quite close. |
| `boomLayer`<br>Orbital strike | [boom-lance-1.ogg](../../public/assets/audio/invasion/boom-lance-1.ogg) | 3.340 | 205581, 415962, 475780, 840628 | A long rasp dives under the blast. The delayed bass hit makes the strike feel deep. |

### Stray fire, artillery and warnings

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `snapBy`<br>Near miss at the ear | [snap-by-1.ogg](../../public/assets/audio/invasion/snap-by-1.ogg)<br>[snap-by-2.ogg](../../public/assets/audio/invasion/snap-by-2.ogg)<br>[snap-by-3.ogg](../../public/assets/audio/invasion/snap-by-3.ogg)<br>[snap-by-4.ogg](../../public/assets/audio/invasion/snap-by-4.ogg) | 0.260 | 159710, 233044, 710084, 723532 | Very sudden double edge. The wake is brief enough to leave the existing bullet flyby audible. |
| `farGun`<br>Distant source of the round | [far-gun-1.ogg](../../public/assets/audio/invasion/far-gun-1.ogg)<br>[far-gun-2.ogg](../../public/assets/audio/invasion/far-gun-2.ogg)<br>[far-gun-3.ogg](../../public/assets/audio/invasion/far-gun-3.ogg) | 0.780 | 159710, 233044, 567945, 723532 | The gun answers with a round, filtered thump. Take two has a harder front. |
| `flakBurst`<br>Airburst over the trench | [flak-burst-1.ogg](../../public/assets/audio/invasion/flak-burst-1.ogg)<br>[flak-burst-2.ogg](../../public/assets/audio/invasion/flak-burst-2.ogg)<br>[flak-burst-3.ogg](../../public/assets/audio/invasion/flak-burst-3.ogg)<br>[flak-burst-4.ogg](../../public/assets/audio/invasion/flak-burst-4.ogg) | 1.030 | 30932, 159710, 164572, 182263, 205126, 210102, 233044, 336011, 492177, 613673, 680841, 710084, 723532 | Sharp bark with a low slap below it. A few fragments whistle away in different directions. |
| `battery`<br>Howitzer behind the Forge | [battery-1.ogg](../../public/assets/audio/invasion/battery-1.ogg)<br>[battery-2.ogg](../../public/assets/audio/invasion/battery-2.ogg)<br>[battery-3.ogg](../../public/assets/audio/invasion/battery-3.ogg) | 2.350 | 159710, 233044, 475780, 516914, 567945, 710084 | A short report rolls into deep thunder. The initial knock still comes through in a salvo. |
| `whistle`<br>Shell falling into a warning ring | [whistle-1.ogg](../../public/assets/audio/invasion/whistle-1.ogg)<br>[whistle-2.ogg](../../public/assets/audio/invasion/whistle-2.ogg)<br>[whistle-3.ogg](../../public/assets/audio/invasion/whistle-3.ogg) | 2.450 | 160469 | The falling note cuts through the wind and fattens at the end. Take two is the most urgent. |
| `charge`<br>Power gathering on a mark | [charge-1.ogg](../../public/assets/audio/invasion/charge-1.ogg)<br>[charge-2.ogg](../../public/assets/audio/invasion/charge-2.ogg) | 1.940 | 125401, 415962 | The motor and high voltage climb together. Very short warnings have less of the initial steel note. |
| `rumbleUp`<br>Weight shifting before a slam | [rumble-up-1.ogg](../../public/assets/audio/invasion/rumble-up-1.ogg)<br>[rumble-up-2.ogg](../../public/assets/audio/invasion/rumble-up-2.ogg) | 1.480 | 475780, 489442, 567701, 568787 | The air gets denser and the ground starts moving. More felt than heard under a rifle burst. |
| `bellTicks`<br>Bellringer arming | [bell-ticks-1.ogg](../../public/assets/audio/invasion/bell-ticks-1.ogg) | 1.620 | 122103, 164572, 370344, 406197, 725401, 755495 | A pair of uneven bell pitches accelerates into a single rattle. The last few strikes run together as intended. |
| `stompBoom`<br>Damaging landing | [stomp-boom-1.ogg](../../public/assets/audio/invasion/stomp-boom-1.ogg)<br>[stomp-boom-2.ogg](../../public/assets/audio/invasion/stomp-boom-2.ogg)<br>[stomp-boom-3.ogg](../../public/assets/audio/invasion/stomp-boom-3.ogg) | 2.040 | 151076, 319222, 406197, 475780, 567249, 567251, 567701, 843339 | A heavy flat slap gives way to clods falling back. This has a rougher, earthier tail than the boss stride. |
| `outpostCharge`<br>Fabricator overload | [outpost-charge-1.ogg](../../public/assets/audio/invasion/outpost-charge-1.ogg) | 1.700 | 125401, 159710, 233044, 415962, 475780, 710084, 723532 | Small internal explosions interrupt the motor. The last one almost disappears under the rise into the main blast. |
| `outpostCollapse`<br>Kiln burst and falling pipework | [outpost-collapse-1.ogg](../../public/assets/audio/invasion/outpost-collapse-1.ogg) | 4.920 | 151076, 159710, 164572, 182263, 205126, 210102, 233044, 406197, 475780, 489442, 492177, 516914, 567945, 568787, 587443, 614062, 680841, 710084, 723532 | The sharp secondary blasts make it sound enormous. A bent pipe keeps ringing when the fire dies back. |
| `jetApproach`<br>Airstrike or napalm run | [jet-approach-1.ogg](../../public/assets/audio/invasion/jet-approach-1.ogg) | 3.030 | 162242, 205581, 324370 | A distant, narrow whine turns into a broad ripping pass. The last part carries the most weight. |
| `chute`<br>Supply canopy | [chute-1.ogg](../../public/assets/audio/invasion/chute-1.ogg) | 2.530 | 620310, 811077 | A convincing snap as the canopy fills. The later flutter is soft and easy to mask in a firefight. |

### Bodies and movement

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `footstep`<br>Crawling feet | [step-mite-1.ogg](../../public/assets/audio/invasion/step-mite-1.ogg)<br>[step-mite-2.ogg](../../public/assets/audio/invasion/step-mite-2.ogg)<br>[step-mite-3.ogg](../../public/assets/audio/invasion/step-mite-3.ogg) | 0.150 | 144444, 205126 | Tiny paired catches. They merge into one sharp tick on the fastest take. |
| `footstep`<br>Soldier-sized machine | [step-walk-1.ogg](../../public/assets/audio/invasion/step-walk-1.ogg)<br>[step-walk-2.ogg](../../public/assets/audio/invasion/step-walk-2.ogg)<br>[step-walk-3.ogg](../../public/assets/audio/invasion/step-walk-3.ogg)<br>[step-walk-4.ogg](../../public/assets/audio/invasion/step-walk-4.ogg) | 0.310 | 122103, 319222, 319229, 386798, 567251, 725401, 755495 | A short boot thud gives way to a loose mechanical heel. Take three has the clearest knock. |
| `footstep`<br>Hound stride | [step-gallop-1.ogg](../../public/assets/audio/invasion/step-gallop-1.ogg)<br>[step-gallop-2.ogg](../../public/assets/audio/invasion/step-gallop-2.ogg)<br>[step-gallop-3.ogg](../../public/assets/audio/invasion/step-gallop-3.ogg) | 0.370 | 319222, 319229, 370344, 386798, 567251, 725401, 755495 | Two close hoof beats with an uneven metal catch. Distinct from a walking pair. |
| `footstep`<br>Large walker | [step-heavy-1.ogg](../../public/assets/audio/invasion/step-heavy-1.ogg)<br>[step-heavy-2.ogg](../../public/assets/audio/invasion/step-heavy-2.ogg)<br>[step-heavy-3.ogg](../../public/assets/audio/invasion/step-heavy-3.ogg) | 0.780 | 122103, 319222, 319229, 386798, 406197, 492177, 567251, 755495, 813054 | The first hit is almost explosive. A second clamp and a breath make it read as a moving joint. |
| `footstep`<br>Cathedral stride | [step-boss-1.ogg](../../public/assets/audio/invasion/step-boss-1.ogg)<br>[step-boss-2.ogg](../../public/assets/audio/invasion/step-boss-2.ogg)<br>[step-boss-3.ogg](../../public/assets/audio/invasion/step-boss-3.ogg) | 2.290 | 164572, 182263, 205126, 210102, 406197, 475780, 492177, 567249, 567251, 680841, 813054, 843339 | The ground moves before the bell. The late ring and long exhale give the foot time to lift again. |
| `death`<br>Small frame breaking | [death-1.ogg](../../public/assets/audio/invasion/death-1.ogg)<br>[death-2.ogg](../../public/assets/audio/invasion/death-2.ogg)<br>[death-3.ogg](../../public/assets/audio/invasion/death-3.ogg) | 0.860 | 125401, 144444, 164572, 221528, 371092, 386798, 562198 | Bright shards over a short dying motor. The motor still has a slightly comic inflection on the lightest bodies. |
| `death`<br>Heavy frame breaking | [death-heavy-1.ogg](../../public/assets/audio/invasion/death-heavy-1.ogg)<br>[death-heavy-2.ogg](../../public/assets/audio/invasion/death-heavy-2.ogg) | 1.930 | 125401, 144444, 164572, 221528, 371092, 406197, 562198, 587443 | The motor buckles downwards and a heavier piece drops afterwards. I like the separation between the two hits. |
| `death`<br>Cathedral or Basilica wreck | [death-boss-1.ogg](../../public/assets/audio/invasion/death-boss-1.ogg) | 7.240 | 125401, 144444, 151076, 164572, 182263, 205126, 210102, 221528, 371092, 406197, 475780, 489442, 492177, 562198, 567945, 568787, 587443, 680841 | A sequence of failing supports and bells. The last metal pieces remain audible after the low note gives out. |
| `windup`<br>Joint winding back | [windup-1.ogg](../../public/assets/audio/invasion/windup-1.ogg)<br>[windup-2.ogg](../../public/assets/audio/invasion/windup-2.ogg) | 0.610 | 122103, 125401, 370344, 611356, 725401 | A short geared inhale with a catch at the end. Take two strains a little higher. |
| `blade`<br>Scythe attack | [blade-1.ogg](../../public/assets/audio/invasion/blade-1.ogg)<br>[blade-2.ogg](../../public/assets/audio/invasion/blade-2.ogg) | 0.630 | 164572, 370344, 562198, 725401 | Air rushes ahead of a very distinct steel bite. The ring is bright enough for a close dodge. |
| `bite`<br>Hound or mite jaws | [bite-1.ogg](../../public/assets/audio/invasion/bite-1.ogg)<br>[bite-2.ogg](../../public/assets/audio/invasion/bite-2.ogg)<br>[bite-3.ogg](../../public/assets/audio/invasion/bite-3.ogg) | 0.230 | 109359, 144444, 370344, 725401, 742356, 755495 | A dry double crunch. Take three sounds more like a latch than teeth. |
| `drill`<br>Sexton under load | [drill-1.ogg](../../public/assets/audio/invasion/drill-1.ogg) | 1.320 | 125401, 567701, 611356, 755495 | The uneven chatter has a hard edge. The motor dominates for just long enough to make me want to move. |
| `ram`<br>Plowshare accelerating | [ram-1.ogg](../../public/assets/audio/invasion/ram-1.ogg) | 2.090 | 122103, 370344, 406197, 489442, 568787, 667277, 725401, 755495 | The tread rhythm gathers speed beneath a straining chord. It stops sharply enough to leave room for the wall hit. |
| `jet`<br>Jump jets | [jet-1.ogg](../../public/assets/audio/invasion/jet-1.ogg)<br>[jet-2.ogg](../../public/assets/audio/invasion/jet-2.ogg) | 1.150 | 205581, 348767, 413312 | A hard flare opens into a rising turbine. The short tail gives the jump a clear direction. |
| `scrape`<br>Claws climbing or a round grinding off armour | [scrape-1.ogg](../../public/assets/audio/invasion/scrape-1.ogg)<br>[scrape-2.ogg](../../public/assets/audio/invasion/scrape-2.ogg)<br>[scrape-3.ogg](../../public/assets/audio/invasion/scrape-3.ogg) | 0.580 | 144444, 164572, 371092, 489442, 568787, 587443, 680841, 725401 | Three rough strokes with a trace of ringing sheet. A sustained scrape would benefit from a longer real friction recording. |
| `groan`<br>Staggering heavy unit | [groan-1.ogg](../../public/assets/audio/invasion/groan-1.ogg)<br>[groan-2.ogg](../../public/assets/audio/invasion/groan-2.ogg) | 1.470 | 125401, 489442, 568787 | The flexing metal has a mournful vowel in it. The two pitches sag at slightly different rates. |
| `pipes`<br>Organist or Cathedral salvo | [pipes-1.ogg](../../public/assets/audio/invasion/pipes-1.ogg) | 2.910 | 348767, 755495 | The valve clicks before the pipes open one by one. The close octaves beat pleasantly against each other. |
| `toll`<br>Single bell call | [toll-1.ogg](../../public/assets/audio/invasion/toll-1.ogg) | 2.860 | 164572, 406197 | Dark, clear strike. The upper partials vanish first and leave a low, wavering hum. |
| `hatch`<br>Hatch opening or unit deployment | [hatch-1.ogg](../../public/assets/audio/invasion/hatch-1.ogg)<br>[hatch-2.ogg](../../public/assets/audio/invasion/hatch-2.ogg) | 0.860 | 122103, 348767, 406197, 725401 | A quick latch, a much larger panel and a short hiss. The impact is more prominent than the air. |
| `partBreak`<br>Armour or joint shot off | [part-break-1.ogg](../../public/assets/audio/invasion/part-break-1.ogg)<br>[part-break-2.ogg](../../public/assets/audio/invasion/part-break-2.ogg)<br>[part-break-3.ogg](../../public/assets/audio/invasion/part-break-3.ogg) | 1.240 | 122103, 144444, 164572, 371092, 562198, 587443 | A sharp fracture and a separate, tumbling metal piece. The last few chips are easy to pick out. |

### Assembly and walls

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `foundation`<br>Base set down | [foundation-1.ogg](../../public/assets/audio/invasion/foundation-1.ogg)<br>[foundation-2.ogg](../../public/assets/audio/invasion/foundation-2.ogg) | 0.620 | 164572, 386798, 406197, 567701 | Low, compact thud with grit around the edge. Stays out of the way of the next tool. |
| `weld`<br>Welding drone | [weld-1.ogg](../../public/assets/audio/invasion/weld-1.ogg)<br>[weld-2.ogg](../../public/assets/audio/invasion/weld-2.ogg)<br>[weld-3.ogg](../../public/assets/audio/invasion/weld-3.ogg) | 0.560 | 396240, 415962 | Spits and sputters against a much quieter electrical hum. The pauses keep repeated welds irregular. |
| `craneLand`<br>Gun head dropping onto its ring | [crane-land-1.ogg](../../public/assets/audio/invasion/crane-land-1.ogg)<br>[crane-land-2.ogg](../../public/assets/audio/invasion/crane-land-2.ogg) | 1.250 | 370344, 406197, 614062, 725401, 755495 | The plate rings on the big hit, then the bolts chatter home. The sequence reads clearly at normal size. |
| `servoRun`<br>Barrel extension | [servo-run-1.ogg](../../public/assets/audio/invasion/servo-run-1.ogg) | 0.570 | 122103, 125401, 611356, 725401 | A short motor turn with a hard stop. Very long stretches make it sound like a much heavier drive. |
| `gunBoot`<br>Gun powering up | [gun-boot-1.ogg](../../public/assets/audio/invasion/gun-boot-1.ogg) | 1.320 | 125401, 370344, 611356, 755495 | The two catches and the reversing motor sound like a self-test. The low final lock is satisfying. |
| `arcZap`<br>Coil energizing | [arc-zap-1.ogg](../../public/assets/audio/invasion/arc-zap-1.ogg)<br>[arc-zap-2.ogg](../../public/assets/audio/invasion/arc-zap-2.ogg) | 0.390 | 136542, 396240, 415962 | Short, ragged current with a second spit at the end. Less bass than an enemy arc. |
| `clampOn`<br>Field module attached | [clamp-on-1.ogg](../../public/assets/audio/invasion/clamp-on-1.ogg)<br>[clamp-on-2.ogg](../../public/assets/audio/invasion/clamp-on-2.ogg) | 0.590 | 122103, 370344, 386798, 492177, 725401, 755495 | A weighty clack, then smaller ratchet teeth. The ring dies out before the next action. |
| `wallCrack`<br>First masonry crack | [wall-crack-stone-1.ogg](../../public/assets/audio/invasion/wall-crack-stone-1.ogg)<br>[wall-crack-stone-2.ogg](../../public/assets/audio/invasion/wall-crack-stone-2.ogg) | 0.780 | 109359, 567249, 567251, 567701, 742356, 843339 | One sharp split with grains falling off it. Take two has the drier face. |
| `wallCrack`<br>Masonry losing blocks | [wall-break-stone-1.ogg](../../public/assets/audio/invasion/wall-break-stone-1.ogg)<br>[wall-break-stone-2.ogg](../../public/assets/audio/invasion/wall-break-stone-2.ogg) | 1.350 | 109359, 319222, 319229, 567249, 567251, 567701, 742356, 843339 | A second, lower knock makes the missing block audible. Loose gravel continues behind it. |
| `wallCrack`<br>First steel fracture | [wall-crack-steel-1.ogg](../../public/assets/audio/invasion/wall-crack-steel-1.ogg)<br>[wall-crack-steel-2.ogg](../../public/assets/audio/invasion/wall-crack-steel-2.ogg) | 0.930 | 182263, 205126, 210102, 489442, 492177, 562198, 568787, 680841 | A very abrupt sheet strike bends into a short groan. Still a little pitched on the first take. |
| `wallCrack`<br>Steel panel tearing loose | [wall-break-steel-1.ogg](../../public/assets/audio/invasion/wall-break-steel-1.ogg)<br>[wall-break-steel-2.ogg](../../public/assets/audio/invasion/wall-break-steel-2.ogg) | 1.460 | 164572, 182263, 205126, 210102, 489442, 492177, 562198, 568787, 587443, 680841 | A larger crash follows the strained sheet. The last few light impacts suggest torn fasteners. |
| `wallCollapse`<br>Masonry segment falling | [wall-collapse-stone-1.ogg](../../public/assets/audio/invasion/wall-collapse-stone-1.ogg)<br>[wall-collapse-stone-2.ogg](../../public/assets/audio/invasion/wall-collapse-stone-2.ogg) | 2.420 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 843339 | Crunches in several waves, then a soft dust wash and a last stone. The second take has the stronger initial crack. |
| `wallCollapse`<br>Steel segment falling | [wall-collapse-steel-1.ogg](../../public/assets/audio/invasion/wall-collapse-steel-1.ogg)<br>[wall-collapse-steel-2.ogg](../../public/assets/audio/invasion/wall-collapse-steel-2.ogg) | 2.610 | 164572, 182263, 205126, 210102, 406197, 475780, 489442, 492177, 567945, 568787, 587443, 614062, 680841 | A broad bending crash with a thin chain of clanks high above it. More prolonged than the fracture. |
| `wallMend`<br>Masonry repair | [wall-mend-stone-1.ogg](../../public/assets/audio/invasion/wall-mend-stone-1.ogg)<br>[wall-mend-stone-2.ogg](../../public/assets/audio/invasion/wall-mend-stone-2.ogg) | 0.690 | 386798, 567701 | Three blunt hammer taps. I can hear the change of contact on the last tap. |
| `wallMend`<br>Plate repair | [wall-mend-steel-1.ogg](../../public/assets/audio/invasion/wall-mend-steel-1.ogg)<br>[wall-mend-steel-2.ogg](../../public/assets/audio/invasion/wall-mend-steel-2.ogg) | 0.810 | 164572, 492177 | Three much brighter taps with a small steel ring connecting them. They cut through the welder. |
| `crush`<br>Hedge underfoot | [crush-hedge-1.ogg](../../public/assets/audio/invasion/crush-hedge-1.ogg)<br>[crush-hedge-2.ogg](../../public/assets/audio/invasion/crush-hedge-2.ogg) | 0.580 | 109359, 584941, 669457, 742356 | Branches snap against a papery rush. The leaves are the weakest illusion here, especially in isolation. |
| `crush`<br>Fence or tree underfoot | [crush-wood-1.ogg](../../public/assets/audio/invasion/crush-wood-1.ogg)<br>[crush-wood-2.ogg](../../public/assets/audio/invasion/crush-wood-2.ogg) | 0.710 | 109359, 536777, 584941, 669457, 742356 | A short splintering double hit. The second take is particularly solid. |
| `crush`<br>Masonry underfoot | [crush-stone-1.ogg](../../public/assets/audio/invasion/crush-stone-1.ogg)<br>[crush-stone-2.ogg](../../public/assets/audio/invasion/crush-stone-2.ogg) | 0.950 | 567249, 567251, 567701, 843339 | The first knock is heavy and the remaining pieces are small. It clears faster than a wall failure. |
| `buildingCollapse`<br>House or tower destroyed | [building-collapse-1.ogg](../../public/assets/audio/invasion/building-collapse-1.ogg)<br>[building-collapse-2.ogg](../../public/assets/audio/invasion/building-collapse-2.ogg) | 3.610 | 109359, 221528, 319222, 319229, 406197, 475780, 536777, 567249, 567251, 567701, 567945, 584941, 669457, 742356, 843339 | The glass breaks just ahead of a deep second fall. The last pieces scatter well beyond the main crash. |
| `warRumble`<br>Part of a floor or wall giving way | [war-cut-1.ogg](../../public/assets/audio/invasion/war-cut-1.ogg)<br>[war-cut-2.ogg](../../public/assets/audio/invasion/war-cut-2.ogg) | 1.890 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 584941, 669457, 843339 | Several fast cracks pile up and fall away. There is only a brief wash of dust. |
| `warRumble`<br>Full war damage collapse | [war-collapse-1.ogg](../../public/assets/audio/invasion/war-collapse-1.ogg)<br>[war-collapse-2.ogg](../../public/assets/audio/invasion/war-collapse-2.ogg) | 3.480 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 840628, 843339 | A deeper sustained roll follows the broken masonry. The late bits of debris help convey distance. |
| `warRumble`<br>Tower tipping over | [war-topple-1.ogg](../../public/assets/audio/invasion/war-topple-1.ogg) | 4.820 | 109359, 151076, 319222, 319229, 406197, 475780, 489442, 536777, 567249, 567251, 567701, 567945, 568787, 584941, 669457, 742356, 843339 | A long groan gives way to the first fracture and a separate, very low landing. The pause sells the height. |

### Signals and endings

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `siren`<br>Breach | [siren-1.ogg](../../public/assets/audio/invasion/siren-1.ogg) | 3.860 | 122103, 667277 | The two rotor rows waver past one another. The second rise is insistent without a piercing top. |
| `klaxon`<br>Second breach | [klaxon-1.ogg](../../public/assets/audio/invasion/klaxon-1.ogg) | 1.120 | 122103 | Two short, coarse blasts. The little mechanical onset helps the first one stand out. |
| `klaxon`<br>Contested command post | [klaxon-low-1.ogg](../../public/assets/audio/invasion/klaxon-low-1.ogg) | 1.210 | 122103 | The darker double call reads as a warning even with the pitch lowered. It leaves space for the siren. |
| `horn`<br>Assault begins | [horn-1.ogg](../../public/assets/audio/invasion/horn-1.ogg) | 2.930 | 489442, 568787 | The opening has a dissonant edge that resolves into a broad fifth. I hear the pipes open behind it. |
| `horn`<br>Heavy wave | [horn-heavy-1.ogg](../../public/assets/audio/invasion/horn-heavy-1.ogg) | 4.650 | 164572, 406197, 489442, 568787 | The bass arrives first. All three bell strikes are audible through the horn, especially the last. |
| `allClear`<br>Build window or core pickup | [all-clear-1.ogg](../../public/assets/audio/invasion/all-clear-1.ogg) | 1.710 | 164572 | Four quick bright notes with a soft tail. A lighter sound than the recapture call. |
| `lineLost`<br>Retreat | [line-lost-1.ogg](../../public/assets/audio/invasion/line-lost-1.ogg) | 3.510 | 164572, 406197 | A falling three-note call over a door slam. The last note sags into a low bell. |
| `lineRetaken`<br>Recapture | [line-retaken-1.ogg](../../public/assets/audio/invasion/line-retaken-1.ogg) | 2.460 | 492177 | The first ascending steps are easy to follow. The final higher strike puts a clear end on the call. |
| `bossArrives`<br>Boss enters | [boss-arrives-1.ogg](../../public/assets/audio/invasion/boss-arrives-1.ogg) | 5.660 | 164572, 406197, 567945, 614062, 680841 | The first strike is cavernous. A strained choir swells behind the second impact, then a much higher bell cuts through. |
| `ending`<br>Victory | [ending-win-1.ogg](../../public/assets/audio/invasion/ending-win-1.ogg) | 5.160 | 164572, 406197 | The rising brass opens into a sustained major chord. The last bell and the voices fade together. |
| `ending`<br>Defeat | [ending-loss-1.ogg](../../public/assets/audio/invasion/ending-loss-1.ogg) | 5.710 | 164572, 406197, 475780, 489442, 568787 | The toll is low and slow. The whole chord sinks in pitch as if the bellows are running out of air. |

### Sustained voices

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `UnitSounds`<br>Moving joints | [loop-servo-1.ogg](../../public/assets/audio/invasion/loop-servo-1.ogg) | 2.766 | 125401, 611356, 725401 | A low motor with regularly opening vents. The little mechanical pulses are audible but softer than the steps. |
| `UnitSounds`<br>Moth and Candle wings | [loop-buzz-1.ogg](../../public/assets/audio/invasion/loop-buzz-1.ogg) | 2.733 | 667277 | The flutter has a rattling, insect-like edge. The pitch wanders just enough to hear motion. |
| `UnitSounds`<br>Ark or pod engines | [loop-turbine-1.ogg](../../public/assets/audio/invasion/loop-turbine-1.ogg) | 3.652 | 162242, 205581, 667277 | A broad steady hiss with a lower pressure note underneath. No obvious restart. |
| `UnitSounds`<br>Seraph rotors | [loop-rotor-1.ogg](../../public/assets/audio/invasion/loop-rotor-1.ogg) | 3.648 | 205581, 645371 | Distinct chopping over a steady engine. The cyclic pulse continues cleanly across the join. |
| `UnitSounds`<br>Tracked armour | [loop-treads-1.ogg](../../public/assets/audio/invasion/loop-treads-1.ogg) | 3.450 | 122103, 370344, 475780, 492177, 667277, 725401, 755495 | Individual links now knock in sequence over the engine. A little unevenness makes it feel like a heavy track under tension. |
| `FLIGHT`<br>Guided rocket in flight | [loop-flight-1.ogg](../../public/assets/audio/invasion/loop-flight-1.ogg) | 2.492 | 125401, 162242, 348767 | A strained whistle under a rough stream of gas. The motor swell is audible on longer flights. |
| `ChoirDrone`<br>Nearby enemy mass | [loop-choir-1.ogg](../../public/assets/audio/invasion/loop-choir-1.ogg) | 7.744 | 160469 | The vowels open gradually over the low pipes. I can hear the chord breathing without an obvious reset. |
| `ChoirDrone`<br>Cathedral proximity | [loop-pedal-1.ogg](../../public/assets/audio/invasion/loop-pedal-1.ogg) | 2.996 | 475780 | A deep, slow beat under the choir. Its upper harmonics carry the note when the fundamental is hard to hear. |
| `WarSounds`<br>Burning structure | [loop-fire-1.ogg](../../public/assets/audio/invasion/loop-fire-1.ogg) | 5.072 | 348767, 363093 | A continuous low rush with very distinct irregular pops. The largest pop is recognizable on repeated passes. |
