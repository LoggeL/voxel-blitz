# Invasion sounds

The Iron Choir's weapons share the same metalwork as its bodies. A tube can speak as
a mortar, ring under a boot or buckle in a dying machine. The defenders have their
own vocabulary of latches, welds and hammers. The brass climbs a fourth on recapture
and steps down on retreat. The defenders answer the Choir with a real church bell
and low horns. The victory call leaves the fifth open.

## Loading and timing

[The bank](../../public/js/invasion/audio/bank.js) contains 287 mono 48 kHz Ogg Opus takes
in 181 groups. The audio occupies 5,665,338 bytes, or 5,857,241 with the source index and credits.
The 545.70 seconds of mono float PCM take 99.92 MiB at 48 kHz. The limits are
6,500,000 bytes for the directory and 100 MiB for that PCM. Only Invasion loads the bank.

On the first running context the mixer starts four workers using the game's
`LocalSampleBank`. The 180 base takes finish loading or failing before any of the 107 extra
takes are requested. Within each batch first takes precede alternates. Voices rotate
among decoded takes unless the score requires a particular key, rank or body.
A compound cue checks every part before it starts. If one is missing, the original
[synth recipe](../../public/js/invasion/audio/synth.js) or
[extra recipe](../../public/js/invasion/audio/extras/index.js) plays in full.
A missed shot is never replayed on decode. Leaving the mode releases the buffers
and cancels outstanding requests.

`ctx.sound(name, pos, options)` and direct recipe calls use the same voice limits, panner,
travel time, distance filters and master bus. Body class, gait, size, material and damage
stage select a take or change its pitch and level. The distant report has an extra 170 ms
of delay so a 300 m/s tracer can crack past the listener first. Warnings use the game
clock. Short warnings start partway into a take with a short fade so the last swell or
mechanical stop still lands on time. Radius also changes the shell whistle's level and
low-pass filter.

The pass over the listener has a cue point at 2.15 s in `bertha-pass`. The game times
the approach and departure separately. The drive in `bertha-lay` locks at 3 s in the
source, the ashes in `strider-pour` drop at 1.5 s and the last section in
`airship-crash` hits at 1.9 s. These three play the rest of the recording at its
original rate after the requested instant. The boiler and other countdowns finish
on the timer. The burst is a separate event.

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
node tools/invasion/client-test.mjs
for suite in tools/invasion/x-*-test.mjs; do node "$suite" || exit 1; done
```

A full build regenerates the audio, [credits](../../public/assets/audio/invasion/CREDITS.txt)
and [source index](../../public/assets/audio/invasion/sources.json). Use `--out DIR` to
compare a separate rebuild. Appending group names such as `snap-by whistle` renders only
those groups. The [base scores](../../tools/invasion/sounds/scores.py) and
[extra scores](../../tools/invasion/sounds/extras.py) specify cuts, envelopes,
instrument parts and levels. [Studio](../../tools/invasion/sounds/studio.py) checks source
hashes and licenses, models wind pressure and struck modes, then mixes the reflections.
[Foundry](../../tools/invasion/sounds/foundry.py) drives pipe and plate resonances with
the recorded impacts. A sampled bell supplies the uneven decay of the bronze. A brass
model changes the balance of the upper partials with wind pressure. Short reflections
and a later diffuse return are part of the files. The game positions the direct sound
and its tail together.

Each take has a deterministic seed. The build reuses the Titan DSP helpers for filtering,
rate conversion, loudness, limiting, circular overlap and encoding.

I listened to every decoded take, including repeated loop boundaries, and compared the
bank with the game's dry rifle, LMG, bullet flyby and body hit. The rifle measured -16.7 LUFS
and the LMG -17.7. The bolts sit at -18.66 to -18.14, with impacts around -24 and normal
footfalls around -25 before positional gain. For sounds shorter than 400 ms the meter
uses mean K-weighted power over the whole clip. I also listened to an 18-second battle
render and a second 18-second sequence of tower assembly, rifle fire and the boss entrance.
Both used the game's master compressor and safety curve in Chromium's `OfflineAudioContext`.

I rendered all 149 original extra recipes with gameplay arguments and listened to the
107 new decoded takes. A separate 19-second offline mix used the game's master bus
with the rifle, railway gun, shell pass, ground burst, falling earth and the Refectory's
steps, boiler and crockery. The rifle remains clear while the shot (-16.02 LUFS)
and high explosive (-15.36 LUFS) carry the low end. The whistle and rivets stay
audible over rifle fire. Full-match balance remains untested.

The highest decoded peak at 4x oversampling was -1.33 dBFS. The latest onset was 2.25 ms,
measured at 1% of each file's peak. One-shots fade to silence. Loops use a
480 ms equal-power overlap and a quiet zero crossing. All nine decoded joins have a
smaller sample step than their own 99th percentile. The source index records those
measurements alongside the SHA-256 of every take.

## Listening notes

Lengths are seconds per file at native rate. The numbers
are Freesound IDs across the listed takes, including the underlying recordings of
Conquest layers. The [license table](../../public/assets/audio/LICENSES.md#invasion-sound-bank)
maps them to authors and input files. The source index gives the exact subset per take.

### Weapons and impacts

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `shotFor('bolt')`<br>Acolyte bursts and light turrets | [shot-bolt-1.ogg](../../public/assets/audio/invasion/shot-bolt-1.ogg)<br>[shot-bolt-2.ogg](../../public/assets/audio/invasion/shot-bolt-2.ogg)<br>[shot-bolt-3.ogg](../../public/assets/audio/invasion/shot-bolt-3.ogg)<br>[shot-bolt-4.ogg](../../public/assets/audio/invasion/shot-bolt-4.ogg) | 0.710 | 122103, 144444, 159710, 162402, 163458, 187542, 318964, 433858, 450837, 680841, 737219, 755495, 854641, 855654 | I hear the bolt return on the first shot and a case land on the second. The third has the clearest metal ring. |
| `shotFor('shell')`<br>Heavy cannon | [shot-shell-1.ogg](../../public/assets/audio/invasion/shot-shell-1.ogg)<br>[shot-shell-2.ogg](../../public/assets/audio/invasion/shot-shell-2.ogg)<br>[shot-shell-3.ogg](../../public/assets/audio/invasion/shot-shell-3.ogg) | 1.920 | 127845, 164572, 189344, 210102, 386798, 406197, 473846, 668071, 710084, 737219, 852491, 854478 | The breech rattles in the first tail. The second shot rolls further and the third has a rough brass edge. |
| `shotFor('rocket')`<br>Choir rocket rack | [shot-rocket-1.ogg](../../public/assets/audio/invasion/shot-rocket-1.ogg)<br>[shot-rocket-2.ogg](../../public/assets/audio/invasion/shot-rocket-2.ogg) | 1.720 | 162242, 182794, 187542, 244926, 249298, 386798, 406197, 450837, 513351, 563765, 812592, 852491 | A tube kicks and the motor catches behind it. The second rack coughs twice. |
| `shotFor('arc')`<br>Moth discharge | [shot-arc-1.ogg](../../public/assets/audio/invasion/shot-arc-1.ogg)<br>[shot-arc-2.ogg](../../public/assets/audio/invasion/shot-arc-2.ogg)<br>[shot-arc-3.ogg](../../public/assets/audio/invasion/shot-arc-3.ogg) | 0.840 | 136542, 145506, 162402, 396240, 415962, 450837, 451044, 512471, 755495, 811077, 852491, 855654 | A hard current snap leaves a short bright ring. I can pick out the double arc on the third take more easily than the wings. |
| `shotFor('flame')`<br>Burner | [shot-flame-1.ogg](../../public/assets/audio/invasion/shot-flame-1.ogg)<br>[shot-flame-2.ogg](../../public/assets/audio/invasion/shot-flame-2.ogg) | 1.420 | 244926, 260555, 275441, 348767, 363093, 404999, 406197, 407323, 412558, 563765, 737219, 843249, 843250 | Fuel catches with a low gulp and a lively, wet crackle. The second burst spits twice. |
| `shotFor('mortar')`<br>Censer tube | [shot-mortar-1.ogg](../../public/assets/audio/invasion/shot-mortar-1.ogg)<br>[shot-mortar-2.ogg](../../public/assets/audio/invasion/shot-mortar-2.ogg) | 1.290 | 122103, 162402, 163458, 164572, 182792, 187542, 318964, 455816 | The first tube exhales after the hollow thump. On the second I hear the latch and brass bounce. |
| `shotFor('beam')`<br>Sustained weapon pulses | [shot-beam-1.ogg](../../public/assets/audio/invasion/shot-beam-1.ogg)<br>[shot-beam-2.ogg](../../public/assets/audio/invasion/shot-beam-2.ogg)<br>[shot-beam-3.ogg](../../public/assets/audio/invasion/shot-beam-3.ogg) | 0.990 | 145506, 162402, 163458, 415962, 450837, 455816, 755495, 785400, 812592, 852491 | The low pipe holds while the discharge tears around it. The middle take breaks into two pulses. |
| `shotFor('bell')`<br>Bell weapon | [shot-bell-1.ogg](../../public/assets/audio/invasion/shot-bell-1.ogg)<br>[shot-bell-2.ogg](../../public/assets/audio/invasion/shot-bell-2.ogg) | 1.470 | 159710, 164572, 233044, 406197 | A round crack under a clear bell. The minor third hangs over the second strike. |
| `shotFor('core')`<br>Exposed core firing | [shot-core-1.ogg](../../public/assets/audio/invasion/shot-core-1.ogg)<br>[shot-core-2.ogg](../../public/assets/audio/invasion/shot-core-2.ogg) | 1.490 | 127845, 145506, 162260, 415962, 516914, 799184, 852491, 854641, 855608 | A sharp report tears into a much lower vibrating note. Another flash cuts through the ringing in take two. |
| `lobLaunch`<br>Lobbed mortar shell | [lob-launch-1.ogg](../../public/assets/audio/invasion/lob-launch-1.ogg)<br>[lob-launch-2.ogg](../../public/assets/audio/invasion/lob-launch-2.ogg)<br>[lob-launch-3.ogg](../../public/assets/audio/invasion/lob-launch-3.ogg) | 1.050 | 159710, 233044, 244926, 348767, 406197, 450837, 547979, 710084 | I hear the tube first and the propellant chasing the shell. The rising tail stays behind the initial thump. |
| `missileLaunch`<br>Guided rocket leaving its rack | [missile-launch-1.ogg](../../public/assets/audio/invasion/missile-launch-1.ogg)<br>[missile-launch-2.ogg](../../public/assets/audio/invasion/missile-launch-2.ogg)<br>[missile-launch-3.ogg](../../public/assets/audio/invasion/missile-launch-3.ogg) | 2.060 | 108793, 182794, 260555, 275441, 406197, 407323, 450837, 513351, 515122, 680841, 725401, 737219, 812592 | The latches are distinct from the roar. Take two hangs on the rail for a moment and take three gets a second kick. |
| `impactTick`<br>Bolt striking ceramic | [impact-cold-1.ogg](../../public/assets/audio/invasion/impact-cold-1.ogg)<br>[impact-cold-2.ogg](../../public/assets/audio/invasion/impact-cold-2.ogg)<br>[impact-cold-3.ogg](../../public/assets/audio/invasion/impact-cold-3.ogg)<br>[impact-cold-4.ogg](../../public/assets/audio/invasion/impact-cold-4.ogg) | 0.440 | 144444, 148840, 182263, 275441, 371092, 386798, 406197, 407323, 489924, 567249, 567701, 737219, 843339 | The hollow ceramic tick survives the frame hit. A glance, a chip and a falling fastener give the tails different shapes. |
| `impactTick`<br>Arc or beam contact | [impact-hot-1.ogg](../../public/assets/audio/invasion/impact-hot-1.ogg)<br>[impact-hot-2.ogg](../../public/assets/audio/invasion/impact-hot-2.ogg)<br>[impact-hot-3.ogg](../../public/assets/audio/invasion/impact-hot-3.ogg) | 0.550 | 144444, 145506, 164572, 182263, 275441, 371092, 386798, 406197, 407323, 415962, 512471, 569609, 737219, 853286 | A short ringing plate hit stays audible under the sizzling discharge. The last take scatters little chips. |
| `boomLayer`<br>Weight underneath a standard explosion | [boom-1.ogg](../../public/assets/audio/invasion/boom-1.ogg)<br>[boom-2.ogg](../../public/assets/audio/invasion/boom-2.ogg)<br>[boom-3.ogg](../../public/assets/audio/invasion/boom-3.ogg) | 2.260 | 127845, 151076, 162260, 177556, 320788, 516914, 567249, 567945, 840628, 843339, 854478 | The first pressure wave carries well beneath gunfire. The other tails shed grit or roll back like thunder. |
| `boomLayer`<br>Bellringer detonation | [boom-bell-1.ogg](../../public/assets/audio/invasion/boom-bell-1.ogg)<br>[boom-bell-2.ogg](../../public/assets/audio/invasion/boom-bell-2.ogg) | 2.420 | 144444, 164572, 371092, 406197, 475780, 840628 | A bell sounds through the pressure wave. The little suspended pieces are easiest to hear in take one. |
| `boomLayer`<br>Electrical detonation | [boom-arc-1.ogg](../../public/assets/audio/invasion/boom-arc-1.ogg)<br>[boom-arc-2.ogg](../../public/assets/audio/invasion/boom-arc-2.ogg) | 1.310 | 127845, 145506, 163458, 336011, 371092, 415962, 613673, 853286 | The arc now sits on a concussive pop. The second breaks up into crackling fragments. |
| `boomLayer`<br>Orbital strike | [boom-lance-1.ogg](../../public/assets/audio/invasion/boom-lance-1.ogg) | 4.530 | 162260, 164572, 177556, 182263, 205126, 210102, 324370, 475780, 492177, 567251, 680841, 840628, 843339, 855608 | The air tears first, the ground answers a fraction later, and I hear isolated pieces falling through the long decay. |

### Stray fire, artillery and warnings

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `snapBy`<br>Near miss at the ear | [snap-by-1.ogg](../../public/assets/audio/invasion/snap-by-1.ogg)<br>[snap-by-2.ogg](../../public/assets/audio/invasion/snap-by-2.ogg)<br>[snap-by-3.ogg](../../public/assets/audio/invasion/snap-by-3.ogg)<br>[snap-by-4.ogg](../../public/assets/audio/invasion/snap-by-4.ogg) | 0.450 | 30932, 148840, 319229, 423301, 484036, 567251, 854186, 854641, 855654 | An ear-level crack with a short, pitched wake. The second passes fastest and the fourth has a second glance. |
| `farGun`<br>Distant source of the round | [far-gun-1.ogg](../../public/assets/audio/invasion/far-gun-1.ogg)<br>[far-gun-2.ogg](../../public/assets/audio/invasion/far-gun-2.ogg)<br>[far-gun-3.ogg](../../public/assets/audio/invasion/far-gun-3.ogg) | 1.550 | 127845, 184275, 567945, 710084, 723532, 854478, 855608 | The third shot is particularly muffled. The second leaves a distinct report on the far bank. |
| `flakBurst`<br>Airburst over the trench | [flak-burst-1.ogg](../../public/assets/audio/invasion/flak-burst-1.ogg)<br>[flak-burst-2.ogg](../../public/assets/audio/invasion/flak-burst-2.ogg)<br>[flak-burst-3.ogg](../../public/assets/audio/invasion/flak-burst-3.ogg)<br>[flak-burst-4.ogg](../../public/assets/audio/invasion/flak-burst-4.ogg) | 1.650 | 30932, 127845, 148827, 148840, 151076, 162260, 177556, 182263, 205126, 210102, 318964, 319229, 336011, 404999, 405504, 462363, 492177, 516914, 567249, 613673, 668071, 680841, 843247, 843339, 854478 | The crack opens into space overhead. I hear a zip, a spray of metal, a second burst or a bouncing fragment. |
| `battery`<br>Howitzer behind the Forge | [battery-1.ogg](../../public/assets/audio/invasion/battery-1.ogg)<br>[battery-2.ogg](../../public/assets/audio/invasion/battery-2.ogg)<br>[battery-3.ogg](../../public/assets/audio/invasion/battery-3.ogg) | 2.350 | 159710, 233044, 475780, 516914, 567945, 710084 | A short report rolls into deep thunder. The initial knock still comes through in a salvo. |
| `whistle`<br>Shell falling into a warning ring | [whistle-1.ogg](../../public/assets/audio/invasion/whistle-1.ogg)<br>[whistle-2.ogg](../../public/assets/audio/invasion/whistle-2.ogg)<br>[whistle-3.ogg](../../public/assets/audio/invasion/whistle-3.ogg) | 2.450 | 160469 | The falling note cuts through the wind and fattens at the end. Take two is the most urgent. |
| `charge`<br>Power gathering on a mark | [charge-1.ogg](../../public/assets/audio/invasion/charge-1.ogg)<br>[charge-2.ogg](../../public/assets/audio/invasion/charge-2.ogg) | 1.940 | 108793, 122103, 145506, 275441, 370344, 386798, 407323, 415962, 453462, 455816, 513351, 542582, 572294, 607310, 755495, 852491 | I hear the stops opening one at a time. A ratchet or an electrical snarl carries the last half-second. |
| `rumbleUp`<br>Weight shifting before a slam | [rumble-up-1.ogg](../../public/assets/audio/invasion/rumble-up-1.ogg)<br>[rumble-up-2.ogg](../../public/assets/audio/invasion/rumble-up-2.ogg) | 1.480 | 475780, 489442, 567701, 568787 | The air gets denser and the ground starts moving. More felt than heard under a rifle burst. |
| `bellTicks`<br>Bellringer arming | [bell-ticks-1.ogg](../../public/assets/audio/invasion/bell-ticks-1.ogg) | 1.620 | 108793, 122103, 275441, 386798, 407323, 489442, 513351, 568787, 852491 | A dark bronze toll thickens into a roll of iron catches. The last taps merge under pressure. |
| `stompBoom`<br>Damaging landing | [stomp-boom-1.ogg](../../public/assets/audio/invasion/stomp-boom-1.ogg)<br>[stomp-boom-2.ogg](../../public/assets/audio/invasion/stomp-boom-2.ogg)<br>[stomp-boom-3.ogg](../../public/assets/audio/invasion/stomp-boom-3.ogg) | 2.040 | 151076, 319222, 406197, 475780, 567249, 567251, 567701, 843339 | A heavy flat slap gives way to clods falling back. This has a rougher, earthier tail than the boss stride. |
| `outpostCharge`<br>Fabricator overload | [outpost-charge-1.ogg](../../public/assets/audio/invasion/outpost-charge-1.ogg) | 1.700 | 108793, 122103, 163458, 260555, 405504, 406197, 450837, 453462, 455816, 513351, 542582, 572294, 737219, 755495 | Cookoffs cut into the chord with progressively shorter gaps. The last valve lets go just before the collapse. |
| `outpostCollapse`<br>Kiln burst and falling pipework | [outpost-collapse-1.ogg](../../public/assets/audio/invasion/outpost-collapse-1.ogg) | 4.920 | 151076, 159710, 164572, 182263, 205126, 210102, 233044, 406197, 475780, 489442, 492177, 516914, 567945, 568787, 587443, 614062, 680841, 710084, 723532 | The sharp secondary blasts make it sound enormous. A bent pipe keeps ringing when the fire dies back. |
| `jetApproach`<br>Airstrike or napalm run | [jet-approach-1.ogg](../../public/assets/audio/invasion/jet-approach-1.ogg) | 3.370 | 205581, 324370, 413312, 542582, 572294, 851222 | The pass starts far back. The engines acquire a hard edge and the last rush lands right on the strike. |
| `chute`<br>Supply canopy | [chute-1.ogg](../../public/assets/audio/invasion/chute-1.ogg) | 2.840 | 407323, 451044, 616623, 620310, 811077 | The fabric snaps taut and tugs against the lines. I hear the weight best in the first half. |

### Bodies and movement

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `footstep`<br>Crawling feet | [step-mite-1.ogg](../../public/assets/audio/invasion/step-mite-1.ogg)<br>[step-mite-2.ogg](../../public/assets/audio/invasion/step-mite-2.ogg)<br>[step-mite-3.ogg](../../public/assets/audio/invasion/step-mite-3.ogg) | 0.320 | 108793, 144444, 251662, 319222, 319229, 386798, 489924, 567251, 567701 | The feet patter in pairs or threes. There is a little dirt under the fast ceramic ticks. |
| `footstep`<br>Soldier-sized machine | [step-walk-1.ogg](../../public/assets/audio/invasion/step-walk-1.ogg)<br>[step-walk-2.ogg](../../public/assets/audio/invasion/step-walk-2.ogg)<br>[step-walk-3.ogg](../../public/assets/audio/invasion/step-walk-3.ogg)<br>[step-walk-4.ogg](../../public/assets/audio/invasion/step-walk-4.ogg) | 0.550 | 108793, 144444, 251662, 275441, 319222, 319229, 370344, 386798, 406197, 407323, 451044, 455816, 489924, 567249, 567251, 567701, 680841, 737219, 843339 | I can separate the heel, the loose grit and the joint returning. The fourth stride has a heavier scuff. |
| `footstep`<br>Hound stride | [step-gallop-1.ogg](../../public/assets/audio/invasion/step-gallop-1.ogg)<br>[step-gallop-2.ogg](../../public/assets/audio/invasion/step-gallop-2.ogg)<br>[step-gallop-3.ogg](../../public/assets/audio/invasion/step-gallop-3.ogg) | 0.650 | 108793, 144444, 251662, 275441, 319222, 319229, 370344, 386798, 406197, 407323, 451044, 455816, 489924, 567249, 567251, 567701, 680841, 737219, 843339 | The Hound lands on two feet in quick succession. Shifting the stronger hit between front and back helps in a run. |
| `footstep`<br>Large walker | [step-heavy-1.ogg](../../public/assets/audio/invasion/step-heavy-1.ogg)<br>[step-heavy-2.ogg](../../public/assets/audio/invasion/step-heavy-2.ogg)<br>[step-heavy-3.ogg](../../public/assets/audio/invasion/step-heavy-3.ogg) | 0.780 | 122103, 319222, 319229, 386798, 406197, 492177, 567251, 755495, 813054 | The first hit is almost explosive. A second clamp and a breath make it read as a moving joint. |
| `footstep`<br>Cathedral stride | [step-boss-1.ogg](../../public/assets/audio/invasion/step-boss-1.ogg)<br>[step-boss-2.ogg](../../public/assets/audio/invasion/step-boss-2.ogg)<br>[step-boss-3.ogg](../../public/assets/audio/invasion/step-boss-3.ogg) | 2.290 | 164572, 182263, 205126, 210102, 406197, 475780, 492177, 567249, 567251, 680841, 813054, 843339 | The ground moves before the bell. The late ring and long exhale give the foot time to lift again. |
| `death`<br>Small frame breaking | [death-1.ogg](../../public/assets/audio/invasion/death-1.ogg)<br>[death-2.ogg](../../public/assets/audio/invasion/death-2.ogg)<br>[death-3.ogg](../../public/assets/audio/invasion/death-3.ogg) | 1.340 | 109359, 144444, 164572, 205126, 221528, 275441, 318964, 371092, 386798, 396240, 406197, 407323, 489924, 536777, 567249, 567251, 737219, 742356, 843339 | The casing cracks and the empty frame drops after it. I can still hear small fragments after the body stops. |
| `death`<br>Heavy frame breaking | [death-heavy-1.ogg](../../public/assets/audio/invasion/death-heavy-1.ogg)<br>[death-heavy-2.ogg](../../public/assets/audio/invasion/death-heavy-2.ogg) | 1.930 | 125401, 144444, 164572, 221528, 371092, 406197, 562198, 587443 | The motor buckles downwards and a heavier piece drops afterwards. I like the separation between the two hits. |
| `death`<br>Cathedral or Basilica wreck | [death-boss-1.ogg](../../public/assets/audio/invasion/death-boss-1.ogg) | 7.240 | 125401, 144444, 151076, 164572, 182263, 205126, 210102, 221528, 371092, 406197, 475780, 489442, 492177, 562198, 567945, 568787, 587443, 680841 | A sequence of failing supports and bells. The last metal pieces remain audible after the low note gives out. |
| `windup`<br>Joint winding back | [windup-1.ogg](../../public/assets/audio/invasion/windup-1.ogg)<br>[windup-2.ogg](../../public/assets/audio/invasion/windup-2.ogg) | 0.920 | 275441, 370344, 386798, 407323, 513351, 542582, 572294, 607310 | The first joint advances tooth by tooth. The other catches, levers back and locks. |
| `blade`<br>Scythe attack | [blade-1.ogg](../../public/assets/audio/invasion/blade-1.ogg)<br>[blade-2.ogg](../../public/assets/audio/invasion/blade-2.ogg) | 1.070 | 108793, 109485, 164572, 182263, 244926, 260555, 406197, 614062, 680841, 755495, 812592 | Air leads the strike. The slower sweep on take two ends in a lower, broader steel sound. |
| `bite`<br>Hound or mite jaws | [bite-1.ogg](../../public/assets/audio/invasion/bite-1.ogg)<br>[bite-2.ogg](../../public/assets/audio/invasion/bite-2.ogg)<br>[bite-3.ogg](../../public/assets/audio/invasion/bite-3.ogg) | 0.480 | 108793, 109359, 122103, 144444, 275441, 386798, 406197, 407323, 489924, 513351, 536777, 737219, 742356, 755495, 812592 | A hinge moves before the teeth meet. The second jaw hesitates and the third catches twice. |
| `drill`<br>Sexton under load | [drill-1.ogg](../../public/assets/audio/invasion/drill-1.ogg) | 2.260 | 108793, 251662, 275441, 406197, 407323, 542582, 567249, 567251, 572294, 607310, 611356, 737219, 843339 | The drive keeps pushing while the bit catches twice and comes back slower each time. |
| `ram`<br>Plowshare accelerating | [ram-1.ogg](../../public/assets/audio/invasion/ram-1.ogg) | 2.340 | 251662, 386798, 406197, 451044, 542582, 567249, 572294, 607310, 637161, 843339 | I hear the track speed change under the continuous low engine. Loose stone drags along the last stretch. |
| `jet`<br>Jump jets | [jet-1.ogg](../../public/assets/audio/invasion/jet-1.ogg)<br>[jet-2.ogg](../../public/assets/audio/invasion/jet-2.ogg) | 1.480 | 244926, 260555, 348767, 413312, 450837, 513351, 563765, 737219 | The light-off has a definite kick. A second ignition splits the other jump into two thrusts. |
| `scrape`<br>Claws climbing or a round grinding off armour | [scrape-1.ogg](../../public/assets/audio/invasion/scrape-1.ogg)<br>[scrape-2.ogg](../../public/assets/audio/invasion/scrape-2.ogg)<br>[scrape-3.ogg](../../public/assets/audio/invasion/scrape-3.ogg) | 0.870 | 164572, 489442, 489924, 513351, 568787, 607310, 680841, 755495, 812592 | The teeth catch, drag and skip across metal. I still hear separate gear teeth in the longest draw. |
| `groan`<br>Staggering heavy unit | [groan-1.ogg](../../public/assets/audio/invasion/groan-1.ogg)<br>[groan-2.ogg](../../public/assets/audio/invasion/groan-2.ogg) | 1.470 | 125401, 489442, 568787 | The flexing metal has a mournful vowel in it. The two pitches sag at slightly different rates. |
| `pipes`<br>Breath before the Organist or Cathedral salvo | [pipes-1.ogg](../../public/assets/audio/invasion/pipes-1.ogg) | 2.910 | 348767, 755495 | The valve clicks before the pipes open one by one. The close octaves beat pleasantly against each other. |
| `toll`<br>Single bell call | [toll-1.ogg](../../public/assets/audio/invasion/toll-1.ogg) | 2.860 | 164572, 406197 | Dark, clear strike. The upper partials vanish first and leave a low, wavering hum. |
| `hatch`<br>Hatch opening or unit deployment | [hatch-1.ogg](../../public/assets/audio/invasion/hatch-1.ogg)<br>[hatch-2.ogg](../../public/assets/audio/invasion/hatch-2.ogg) | 1.450 | 212941, 275441, 386798, 406197, 407323, 455816, 513351, 737219 | One hatch rattles open on its hinge. In the other, the hydraulic push ends in a firm two-part stop. |
| `partBreak`<br>Armour or joint shot off | [part-break-1.ogg](../../public/assets/audio/invasion/part-break-1.ogg)<br>[part-break-2.ogg](../../public/assets/audio/invasion/part-break-2.ogg)<br>[part-break-3.ogg](../../public/assets/audio/invasion/part-break-3.ogg) | 1.560 | 144444, 163458, 164572, 205126, 221528, 275441, 318964, 371092, 386798, 406197, 407323, 450837, 455816, 489442, 492177, 562198, 568787, 587443, 812592, 854641 | I hear the bolts shear before the piece falls. A pipe rolls, air escapes or a heavy panel bounces. |

### Assembly and walls

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `foundation`<br>Base set down | [foundation-1.ogg](../../public/assets/audio/invasion/foundation-1.ogg)<br>[foundation-2.ogg](../../public/assets/audio/invasion/foundation-2.ogg) | 0.620 | 164572, 386798, 406197, 567701 | Low, compact thud with grit around the edge. Stays out of the way of the next tool. |
| `weld`<br>Welding drone | [weld-1.ogg](../../public/assets/audio/invasion/weld-1.ogg)<br>[weld-2.ogg](../../public/assets/audio/invasion/weld-2.ogg)<br>[weld-3.ogg](../../public/assets/audio/invasion/weld-3.ogg) | 0.920 | 125401, 145506, 164572, 182263, 396240, 415962, 489924, 569609 | A bright contact spits across the low electrical buzz. The runs have two, one and three distinct passes. |
| `craneLand`<br>Gun head dropping onto its ring | [crane-land-1.ogg](../../public/assets/audio/invasion/crane-land-1.ogg)<br>[crane-land-2.ogg](../../public/assets/audio/invasion/crane-land-2.ogg) | 1.250 | 370344, 406197, 614062, 725401, 755495 | The plate rings on the big hit, then the bolts chatter home. The sequence reads clearly at normal size. |
| `servoRun`<br>Barrel extension | [servo-run-1.ogg](../../public/assets/audio/invasion/servo-run-1.ogg) | 0.720 | 122103, 212941, 275441, 407323, 418882, 513351, 542582, 572294, 607310 | A brief grind carries the sliding barrel into a solid stop. The last click is sharp even in the construction mix. |
| `gunBoot`<br>Gun powering up | [gun-boot-1.ogg](../../public/assets/audio/invasion/gun-boot-1.ogg) | 1.630 | 108793, 275441, 370344, 386798, 406197, 407323, 455816, 542582, 572294, 607310, 737219, 854481 | The gears change load under a breath of air. The breech comes home with a heavy double clunk. |
| `arcZap`<br>Coil energizing | [arc-zap-1.ogg](../../public/assets/audio/invasion/arc-zap-1.ogg)<br>[arc-zap-2.ogg](../../public/assets/audio/invasion/arc-zap-2.ogg) | 0.790 | 108793, 122103, 145506, 318964, 386798, 396240, 415962, 512471, 853286 | The first coil spits twice. The second holds a rough current until the contact opens with a snap. |
| `clampOn`<br>Field module attached | [clamp-on-1.ogg](../../public/assets/audio/invasion/clamp-on-1.ogg)<br>[clamp-on-2.ogg](../../public/assets/audio/invasion/clamp-on-2.ogg) | 0.590 | 122103, 370344, 386798, 492177, 725401, 755495 | A weighty clack, then smaller ratchet teeth. The ring dies out before the next action. |
| `wallCrack`<br>First masonry crack | [wall-crack-stone-1.ogg](../../public/assets/audio/invasion/wall-crack-stone-1.ogg)<br>[wall-crack-stone-2.ogg](../../public/assets/audio/invasion/wall-crack-stone-2.ogg) | 1.070 | 109359, 251662, 319222, 319229, 386798, 489924, 536777, 567249, 567251, 567701, 742356, 843339 | The fracture cuts through the lower stone noise. Take one sheds grit and take two spits out a sharper chip. |
| `wallCrack`<br>Masonry losing blocks | [wall-break-stone-1.ogg](../../public/assets/audio/invasion/wall-break-stone-1.ogg)<br>[wall-break-stone-2.ogg](../../public/assets/audio/invasion/wall-break-stone-2.ogg) | 1.840 | 109359, 251662, 319222, 319229, 386798, 406197, 489924, 536777, 567249, 567251, 567701, 637161, 742356, 843339 | The blocks fall in two or three distinct blows. The last scrape gives a sense of how far they moved. |
| `wallCrack`<br>First steel fracture | [wall-crack-steel-1.ogg](../../public/assets/audio/invasion/wall-crack-steel-1.ogg)<br>[wall-crack-steel-2.ogg](../../public/assets/audio/invasion/wall-crack-steel-2.ogg) | 1.240 | 182263, 210102, 275441, 406197, 407323, 489442, 513351, 547979, 562198, 568787, 812592 | A panel flexes behind the initial snap. One fastener knocks back, the other rings as it falls. |
| `wallCrack`<br>Steel panel tearing loose | [wall-break-steel-1.ogg](../../public/assets/audio/invasion/wall-break-steel-1.ogg)<br>[wall-break-steel-2.ogg](../../public/assets/audio/invasion/wall-break-steel-2.ogg) | 1.910 | 182263, 275441, 319229, 386798, 406197, 407323, 489442, 492177, 547979, 562198, 567249, 567251, 568787, 587443, 614062, 680841, 737219, 843339 | A harder shear releases the plate. The loose edge strikes twice and the second panel drags rubble with it. |
| `wallCollapse`<br>Masonry segment falling | [wall-collapse-stone-1.ogg](../../public/assets/audio/invasion/wall-collapse-stone-1.ogg)<br>[wall-collapse-stone-2.ogg](../../public/assets/audio/invasion/wall-collapse-stone-2.ogg) | 2.420 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 843339 | Crunches in several waves, then a soft dust wash and a last stone. The second take has the stronger initial crack. |
| `wallCollapse`<br>Steel segment falling | [wall-collapse-steel-1.ogg](../../public/assets/audio/invasion/wall-collapse-steel-1.ogg)<br>[wall-collapse-steel-2.ogg](../../public/assets/audio/invasion/wall-collapse-steel-2.ogg) | 3.030 | 164572, 177556, 182263, 205126, 210102, 275441, 319222, 319229, 386798, 406197, 407323, 489442, 492177, 567249, 567251, 568787, 587443, 607310, 614062, 680841, 737219, 799184, 843339 | I hear the supports fail before the lower edge strikes. The second panel takes longer to tip. |
| `wallMend`<br>Masonry repair | [wall-mend-stone-1.ogg](../../public/assets/audio/invasion/wall-mend-stone-1.ogg)<br>[wall-mend-stone-2.ogg](../../public/assets/audio/invasion/wall-mend-stone-2.ogg) | 1.110 | 251662, 386798, 406197, 567249, 567251, 567701, 843339 | A low block settles into grit and gets two taps or one last push. The loose mortar still sounds a little wet. |
| `wallMend`<br>Plate repair | [wall-mend-steel-1.ogg](../../public/assets/audio/invasion/wall-mend-steel-1.ogg)<br>[wall-mend-steel-2.ogg](../../public/assets/audio/invasion/wall-mend-steel-2.ogg) | 1.250 | 182263, 370344, 386798, 406197, 492177, 542582, 547979, 572294, 607310, 737219 | There is a clear difference between the two rivet blows and the ratchet pulling a clamp shut. |
| `crush`<br>Hedge underfoot | [crush-hedge-1.ogg](../../public/assets/audio/invasion/crush-hedge-1.ogg)<br>[crush-hedge-2.ogg](../../public/assets/audio/invasion/crush-hedge-2.ogg) | 0.580 | 109359, 584941, 669457, 742356 | Branches snap against a papery rush. The leaves are the weakest illusion here, especially in isolation. |
| `crush`<br>Fence or tree underfoot | [crush-wood-1.ogg](../../public/assets/audio/invasion/crush-wood-1.ogg)<br>[crush-wood-2.ogg](../../public/assets/audio/invasion/crush-wood-2.ogg) | 0.710 | 109359, 536777, 584941, 669457, 742356 | A short splintering double hit. The second take is particularly solid. |
| `crush`<br>Masonry underfoot | [crush-stone-1.ogg](../../public/assets/audio/invasion/crush-stone-1.ogg)<br>[crush-stone-2.ogg](../../public/assets/audio/invasion/crush-stone-2.ogg) | 1.220 | 275441, 319222, 319229, 386798, 407323, 489924, 567249, 567251, 567701, 637161, 843339 | A sharp edge breaks under a much lower footfall. The second boot slides on the loose pieces. |
| `buildingCollapse`<br>House or tower destroyed | [building-collapse-1.ogg](../../public/assets/audio/invasion/building-collapse-1.ogg)<br>[building-collapse-2.ogg](../../public/assets/audio/invasion/building-collapse-2.ogg) | 3.610 | 109359, 221528, 319222, 319229, 406197, 475780, 536777, 567249, 567251, 567701, 567945, 584941, 669457, 742356, 843339 | The glass breaks just ahead of a deep second fall. The last pieces scatter well beyond the main crash. |
| `warRumble`<br>Part of a floor or wall giving way | [war-cut-1.ogg](../../public/assets/audio/invasion/war-cut-1.ogg)<br>[war-cut-2.ogg](../../public/assets/audio/invasion/war-cut-2.ogg) | 1.890 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 584941, 669457, 843339 | Several fast cracks pile up and fall away. There is only a brief wash of dust. |
| `warRumble`<br>Full war damage collapse | [war-collapse-1.ogg](../../public/assets/audio/invasion/war-collapse-1.ogg)<br>[war-collapse-2.ogg](../../public/assets/audio/invasion/war-collapse-2.ogg) | 3.480 | 319222, 319229, 406197, 475780, 567249, 567251, 567701, 567945, 840628, 843339 | A deeper sustained roll follows the broken masonry. The late bits of debris help convey distance. |
| `warRumble`<br>Tower tipping over | [war-topple-1.ogg](../../public/assets/audio/invasion/war-topple-1.ogg) | 4.820 | 109359, 151076, 319222, 319229, 406197, 475780, 489442, 536777, 567249, 567251, 567701, 567945, 568787, 584941, 669457, 742356, 843339 | A long groan gives way to the first fracture and a separate, very low landing. The pause sells the height. |

### Signals and endings

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `siren`<br>Breach alarm | [siren-1.ogg](../../public/assets/audio/invasion/siren-1.ogg) | 4.390 | 386798, 453462, 455816, 667277 | The rotor coasts between two broad peaks, with a much lower rasp beneath the wail. The tail carries over the trench. |
| `klaxon`<br>Alarm on a second breach | [klaxon-1.ogg](../../public/assets/audio/invasion/klaxon-1.ogg) | 1.920 | 386798, 455816, 489442, 568787, 852491 | Two coarse, closely spaced horn calls come back from the slope. The second one holds a little longer. |
| `klaxon`<br>Contested command post alarm | [klaxon-low-1.ogg](../../public/assets/audio/invasion/klaxon-low-1.ogg) | 2.080 | 386798, 455816, 489442, 568787, 852491 | The slower, lower pair sounds weary but urgent. I can distinguish it from the faster warning in the opening beat. |
| `horn`<br>Assault begins | [horn-1.ogg](../../public/assets/audio/invasion/horn-1.ogg) | 2.930 | 489442, 568787 | The opening has a dissonant edge that resolves into a broad fifth. I hear the pipes open behind it. |
| `horn`<br>Heavy wave | [horn-heavy-1.ogg](../../public/assets/audio/invasion/horn-heavy-1.ogg) | 4.650 | 164572, 406197, 489442, 568787 | The bass arrives first. All three bell strikes are audible through the horn, especially the last. |
| `allClear`<br>Build window or core pickup | [all-clear-1.ogg](../../public/assets/audio/invasion/all-clear-1.ogg) | 3.240 | 109485, 406197, 455816, 852491 | Two bells ring clearly above a restrained, low reply. There is air around the last note. |
| `lineLost`<br>Retreat | [line-lost-1.ogg](../../public/assets/audio/invasion/line-lost-1.ogg) | 3.510 | 164572, 406197 | A falling three-note call over a door slam. The last note sags into a low bell. |
| `lineRetaken`<br>Recapture | [line-retaken-1.ogg](../../public/assets/audio/invasion/line-retaken-1.ogg) | 3.870 | 109485, 406197, 455816, 852491 | The horn climbs one fourth and stays there. The second bell carries the relief after the brass runs out of air. |
| `bossArrives`<br>Boss enters | [boss-arrives-1.ogg](../../public/assets/audio/invasion/boss-arrives-1.ogg) | 5.660 | 164572, 406197, 567945, 614062, 680841 | The first strike is cavernous. A strained choir swells behind the second impact, then a much higher bell cuts through. |
| `ending`<br>Victory | [ending-win-1.ogg](../../public/assets/audio/invasion/ending-win-1.ogg) | 7.100 | 109485, 406197, 455816, 852491 | A low bell opens a slow brass suspension. The upper note settles gently, leaving a lone distant toll. |
| `ending`<br>Defeat | [ending-loss-1.ogg](../../public/assets/audio/invasion/ending-loss-1.ogg) | 6.720 | 109485, 406197, 455816, 475780, 489442, 568787, 852491 | Three failing breaths step down into the lower bell. The last turn has more finality than a continuous drone. |

### Sustained voices

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `UnitSounds`<br>Moving joints | [loop-servo-1.ogg](../../public/assets/audio/invasion/loop-servo-1.ogg) | 4.347 | 108793, 212941, 275441, 370344, 386798, 451044, 453462, 455816, 513351, 542582, 572294, 607310, 755495 | The drive works against an uneven series of valve clicks. The short gap between strokes is quite exposed on its own. |
| `UnitSounds`<br>Moth and Candle wings | [loop-buzz-1.ogg](../../public/assets/audio/invasion/loop-buzz-1.ogg) | 3.545 | 125401, 455816, 607310, 616623, 667277, 811077 | Two wing rhythms drift past each other. The dry flutter now has moving air beneath it, though it can still sound motorised. |
| `UnitSounds`<br>Ark or pod engines | [loop-turbine-1.ogg](../../public/assets/audio/invasion/loop-turbine-1.ogg) | 4.985 | 125401, 162242, 205581, 542582, 572294 | A broad bass pulse holds the engine together while a hollow pipe comes and goes above it. |
| `UnitSounds`<br>Seraph rotors | [loop-rotor-1.ogg](../../public/assets/audio/invasion/loop-rotor-1.ogg) | 4.666 | 451044, 454092, 645371, 702748 | Each blade pushes a distinct pocket of air past the low pipe. The uneven engine bed keeps moving under it. |
| `UnitSounds`<br>Tracked armour | [loop-treads-1.ogg](../../public/assets/audio/invasion/loop-treads-1.ogg) | 4.488 | 108793, 122103, 251662, 319222, 319229, 370344, 386798, 451044, 513351, 542582, 567251, 572294, 607310, 680841, 755495 | The drivetrain stays low while the links catch unevenly and grind over stones. The individual catches remain clear at low level. |
| `FLIGHT`<br>Guided rocket in flight | [loop-flight-1.ogg](../../public/assets/audio/invasion/loop-flight-1.ogg) | 3.627 | 162242, 182794, 515122, 542582, 563765, 572294 | The motor has a steady, chesty roar with small bursts of burning fuel above it. The whistle no longer dominates. |
| `ChoirDrone`<br>Nearby enemy mass | [loop-choir-1.ogg](../../public/assets/audio/invasion/loop-choir-1.ogg) | 9.181 | 160469, 451044, 453462, 455816, 489442, 568787 | The chord breathes in sections, with metal and air moving between the voices. I hear the crowd without a fixed marching beat. |
| `ChoirDrone`<br>Cathedral proximity | [loop-pedal-1.ogg](../../public/assets/audio/invasion/loop-pedal-1.ogg) | 6.181 | 453462, 455816, 852491 | The low pipe slowly opens into a broader fifth. A distant bell shimmers above it without another attack at the join. |
| `WarSounds`<br>Burning structure | [loop-fire-1.ogg](../../public/assets/audio/invasion/loop-fire-1.ogg) | 8.412 | 109359, 244926, 260555, 363093, 489442, 508110, 536777, 563765, 568787, 742356 | Rolling flame pushes through the crackle and a beam strains in the middle. One large pop is still recognisable on repeat. |

## Extras

Touch devices load the base bank only and play the synthetic recipes below (`InvasionBank({ whole })`): decoded, the
extras' takes are another 35 MiB.

Of the 149 [recipes](../../public/js/invasion/audio/extras/index.js), 117 use recordings
and 32 stay procedural. Shared materials appear in several rows. Each duration in the
Seconds column gives the native length per take of that group, in group order. The tables for individual
extras give typical playing times. Rows marked Synth show a representative render
time including the Kit's release margin.

The airship uses three playable stops at 49, 130.81 and 329.63 Hz. Its score schedules
four 1.9-second bars per verse. A gas leak lowers all keys by up to 9 percent and
darkens the filter while the clock keeps running. The last pedal releases across
the join. Relic keys use 196 Hz times the supplied ratio. The sixth adds 196 and
294 Hz. The overkill bass walks 0, 0, 3, 0, 5 and 3 semitones above 130.81 Hz.
Each rank has a fixed take. These pitched parts skip random speed changes.

### Bertha

[Gameplay and timing](../invasion-extras/bertha.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `berthaReady`<br>Gun loaded | [bertha-ready-1.ogg](../../public/assets/audio/invasion/bertha-ready-1.ogg) | 3.04 | 386798, 406197, 455816, 492177, 737219 | The breech shuts before the two distant horn notes. The second runs out of breath. |
| `berthaOptics`<br>Optics | Synth | 0.81 | Procedural | The little glass tap leaves the open and close signals clear. |
| `berthaLay`<br>Laying the gun | [bertha-lay-1.ogg](../../public/assets/audio/invasion/bertha-lay-1.ogg) | 3.34 | 370344, 386798, 492177, 513351, 542582, 572294, 607310 | A loaded drive ticks over the teeth and locks at the requested time. |
| `berthaCount`<br>Firing countdown | Synth | 0.61 | Procedural | The higher last stroke cuts through the motor. |
| `berthaShot`<br>Railway gun | [bertha-shot-1.ogg](../../public/assets/audio/invasion/bertha-shot-1.ogg) | 4.93 | 127845, 177556, 275441, 386798, 407323, 492177, 567945, 854478, 854481, 855608 | A hard report, the carriage running back and four diminishing returns. The low roll carries between rifle shots. |
| `berthaPass`<br>Closest approach | [bertha-pass-1.ogg](../../public/assets/audio/invasion/bertha-pass-1.ogg) | 4.4 | 160469, 162260, 260555, 324370, 515122 | The pressure front passes under a falling whine. The short approach still has a distinct crossing. |
| `berthaImpact`<br>High explosive | [bertha-impact-1.ogg](../../public/assets/audio/invasion/bertha-impact-1.ogg) | 5.72 | 244926, 319222, 319229, 386798, 450837, 475780, 516914, 567249, 567251, 567701, 567945, 840628, 843339 | A bright split opens into a long rolling blast. Individual stones are audible after the first second. |
| `berthaBuried`<br>Buried shell | [bertha-buried-1.ogg](../../public/assets/audio/invasion/bertha-buried-1.ogg) | 4.43 | 177556, 319222, 319229, 386798, 567249, 567251, 567945, 637161, 843339 | A small entry hole, a short wait and a muffled lift. Gravel scrapes back into the hole. |
| `berthaBell`<br>Choirmaster's shell | [bertha-bell-1.ogg](../../public/assets/audio/invasion/bertha-bell-1.ogg) | 6.5 | 547979, 567945, 799184, 852491 | The first pressure wave gives way to beating bronze. The voices emerge well after the strike. |
| `berthaRing`<br>Ringing ears | Synth | 4.61 | Procedural | The thin tone is deliberately intrusive at close range. It tracks exposure continuously. |
| `berthaClods`<br>Falling earth | [bertha-clods-1.ogg](../../public/assets/audio/invasion/bertha-clods-1.ogg) | 2.6 | 251662, 319222, 319229, 386798, 567251, 567701 | The shower thins around three lower knocks. Some small grains still sound damp. |
| `berthaMove`<br>Gun changing position | [bertha-move-1.ogg](../../public/assets/audio/invasion/bertha-move-1.ogg) | 3 | 275441, 379914, 386798, 407323, 451044, 455816, 492177 | Slow pairs of wheels cross the joints under a pulsing steam release. |

### Calls

[Gameplay and timing](../invasion-extras/calls.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `callsBellFall`<br>Bell falling | [calls-bell-fall-1.ogg](../../public/assets/audio/invasion/calls-bell-fall-1.ogg) | 4 | 160469, 455816, 515122, 852491 | Wind rises around a low bell. The whistle descends right into the landing. |
| `callsToll`<br>Bell landing | [calls-toll-1.ogg](../../public/assets/audio/invasion/calls-toll-1.ogg) | 5.2 | 319229, 386798, 567249, 567251, 567701, 567945, 799184, 843339, 852491 | Ground and stone precede the low F. The casting keeps beating as the debris settles. |
| `callsRing`<br>Cracks spreading | [calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg)<br>[calls-crack-1.ogg](../../public/assets/audio/invasion/calls-crack-1.ogg) | 3.42<br>1.16 | 164572, 547979, 587443, 799184, 812592, 852491 | A bright split grows behind the steady 131 Hz ring. The damage stages are easiest to hear at the ends of the scale. |
| `callsBellBurst`<br>Bell breaking | [calls-bell-burst-1.ogg](../../public/assets/audio/invasion/calls-bell-burst-1.ogg) | 1.95 | 144444, 164572, 182263, 205126, 210102, 371092, 492177, 547979, 562198, 680841, 799184, 852491 | A low wrong note collapses into sheet metal, glass and tumbling pipe. |
| `callsRails`<br>Track deploying | [calls-rails-1.ogg](../../public/assets/audio/invasion/calls-rails-1.ogg) | 1.91 | 386798, 492177 | The accelerating knocks retain a short steel ring between sleepers. |
| `callsHorn`<br>Freight horn | [calls-horn-1.ogg](../../public/assets/audio/invasion/calls-horn-1.ogg) | 2.32 | 212941, 275441, 455816 | The second chord hangs over a bed of steam. It still has a brass section's attack. |
| `callsTrain`<br>Locomotive run | [calls-train-1.ogg](../../public/assets/audio/invasion/calls-train-1.ogg) | 5.1 | 379914, 386798, 451044, 455816, 492177 | The steam pulse sits above the motor and the paired wheel impacts stay distinct through the pass. |
| `callsSlap`<br>Vehicle hit by train | [calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg) | 0.54 | 109359, 182263, 275441, 386798, 407323, 536777, 742356 | A short body strike leaves a bent metal edge. Heavy targets ring lower. |
| `callsDerail`<br>Derailment | [calls-derail-1.ogg](../../public/assets/audio/invasion/calls-derail-1.ogg) | 2.39 | 164572, 182263, 205126, 210102, 251662, 275441, 386798, 406197, 407323, 489442, 492177, 536777, 547979, 568787, 587443, 614062, 680841, 737219 | The scrape yields to a succession of large bodies folding up on gravel. |
| `callsBonk`<br>Soldier hit by train | [calls-bonk-1.ogg](../../public/assets/audio/invasion/calls-bonk-1.ogg) | 0.97 | 109359, 164572, 210102, 260555, 275441, 407323, 742356 | A blunt hit and a bright helmet ring. The little brass bounce arrives late. |
| `callsPump`<br>Decoys inflating | [calls-pump-1.ogg](../../public/assets/audio/invasion/calls-pump-1.ogg) | 1.18 | 455816, 620310 | Short air pulses shake out the fabric before it holds tension. |
| `callsPoke`<br>Bullet hitting rubber | Synth | 0.16 | Procedural | The brief rubber chirp reads cleanly between multiple punctures. |
| `callsSqueal`<br>Punctured decoy | [calls-squeal-1.ogg](../../public/assets/audio/invasion/calls-squeal-1.ogg)<br>[calls-squeal-2.ogg](../../public/assets/audio/invasion/calls-squeal-2.ogg) | 2.35 | 212941, 275441, 455816, 620310 | The lips flutter under the escaping air. The tank takes just as long to empty at half the pitch. |
| `callsFuse`<br>Tank overpressure | Synth | 1.13 | Procedural | The squeezed reed tightens at the end of the timer. |
| `callsSag`<br>Decoys dismissed | Synth | 3.08 | Procedural | The slow sigh lets the whole formation go slack. |
| `callsHive`<br>Hive opening | [calls-hive-1.ogg](../../public/assets/audio/invasion/calls-hive-1.ogg) | 1.21 | 125401, 275441, 407323, 616623, 737219 | Two catches come free before the motors climb through the gap. |
| `callsBuzz`<br>Hornet pack | [calls-buzz-1.ogg](../../public/assets/audio/invasion/calls-buzz-1.ogg)<br>[calls-buzz-2.ogg](../../public/assets/audio/invasion/calls-buzz-2.ogg) | 1.16 | 125401, 165042, 616623 | One swarm holds its speed and the other surges. The buzz still leans mechanical. |
| `callsSting`<br>Hornet sting | Synth | 0.08 | Procedural | A short prick leaves space for the next one. |
| `callsHivePops`<br>Last hornets | [calls-hive-pops-1.ogg](../../public/assets/audio/invasion/calls-hive-pops-1.ogg) | 0.79 | 144444, 404999 | Uneven reports break up the buzz in a short chain. |

### Airship

[Gameplay and timing](../invasion-extras/airship.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `airshipVerse`<br>Three verses in D minor | [airship-pedal-1.ogg](../../public/assets/audio/invasion/airship-pedal-1.ogg)<br>[airship-manual-1.ogg](../../public/assets/audio/invasion/airship-manual-1.ogg)<br>[airship-solo-1.ogg](../../public/assets/audio/invasion/airship-solo-1.ogg) | 2.93<br>3.13<br>2.94 | 370344, 455816 | The tune now clears the pedal. With lost gas the chord gets darker and flatter without slowing the bars. |
| `airshipPostlude`<br>Departure in major | [airship-pedal-1.ogg](../../public/assets/audio/invasion/airship-pedal-1.ogg)<br>[airship-manual-1.ogg](../../public/assets/audio/invasion/airship-manual-1.ogg)<br>[airship-solo-1.ogg](../../public/assets/audio/invasion/airship-solo-1.ogg) | 2.93<br>3.13<br>2.94 | 370344, 455816 | The nimble tune stops on the wrong key. The pause before the correction makes it work. |
| `airshipDying`<br>Loss of wind | [airship-dying-1.ogg](../../public/assets/audio/invasion/airship-dying-1.ogg) | 10 | 109485, 455816, 489442, 547979, 568787, 840628 | Low metal twists through the descending cluster. The pipes fail at different times over ten seconds. |
| `airshipFall`<br>Falling rack bell | [airship-fall-1.ogg](../../public/assets/audio/invasion/airship-fall-1.ogg) | 2.5 | 160469, 455816, 515122, 852491 | A smaller, brighter fall than the support bell. Air in the mouth swells to the deadline. |
| `airshipDong`<br>Individual bell landing | [airship-dong-1.ogg](../../public/assets/audio/invasion/airship-dong-1.ogg) | 3.48 | 319222, 386798, 567251, 799184, 843339, 852491 | Stone breaks under the first stroke. The uneven ring follows the rack pitch. |
| `airshipInside`<br>Inside the casting | [airship-inside-1.ogg](../../public/assets/audio/invasion/airship-inside-1.ogg) | 5.24 | 614062, 852491 | The two near unisons beat heavily against the wall. A fine high thread follows. |
| `airshipPeal`<br>Rack released | [airship-dong-1.ogg](../../public/assets/audio/invasion/airship-dong-1.ogg) | 3.48 | 319222, 386798, 567251, 799184, 843339, 852491 | Alternating high and low strikes pile up behind the first heavy landing. |
| `airshipShutters`<br>Rack shutters | [contraptions-winch-1.ogg](../../public/assets/audio/invasion/contraptions-winch-1.ogg) | 1.5 | 275441, 370344, 386798, 407323, 489442, 513351, 542582, 568787, 572294, 607310 | The ratchet travels faster on the way down and ends on a solid stop. |
| `airshipMark`<br>Searchlight mark | Synth | 1.26 | Procedural | The high pair clears the organ and gives a distinct target cue. |
| `airshipWinch`<br>Suspended winch | [contraptions-winch-1.ogg](../../public/assets/audio/invasion/contraptions-winch-1.ogg) | 1.5 | 275441, 370344, 386798, 407323, 489442, 513351, 542582, 568787, 572294, 607310 | Each pull has weight. The low speed exposes the same pawl as the crane. |
| `airshipSnap`<br>Ropes parting | [bestiary-snap-1.ogg](../../public/assets/audio/invasion/bestiary-snap-1.ogg) | 0.9 | 182263, 450837, 492177 | Four pitched snaps run together into a brief cable twang. |
| `airshipLeak`<br>Leaking cell | Synth | 2.76 | Procedural | A faint whistle over steady air sits behind the music. |
| `airshipIgnite`<br>Cell ignition | [airship-ignite-1.ogg](../../public/assets/audio/invasion/airship-ignite-1.ogg) | 2.24 | 244926, 260555, 363093, 413312, 567945, 620310 | Fabric pulls in before the fuel lights. A broad roar leaves small sparks behind. |
| `airshipGroan`<br>Frame bending | [airship-groan-1.ogg](../../public/assets/audio/invasion/airship-groan-1.ogg) | 2.89 | 108793, 489442, 547979, 568787, 812592 | The first buckling sheet gives way to slower, lower complaints from the frame. |
| `airshipCrash`<br>Keel crash | [airship-crash-1.ogg](../../public/assets/audio/invasion/airship-crash-1.ogg) | 5.99 | 164572, 182263, 205126, 210102, 319222, 319229, 386798, 455816, 492177, 547979, 562198, 567249, 567251, 567945, 587443, 680841, 843339 | Six sections come down at different weights. Four dying keys leave one stubborn reed behind. |

### Strider

[Gameplay and timing](../invasion-extras/strider.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `strider_step`<br>Refectory footfall | [strider-step-1.ogg](../../public/assets/audio/invasion/strider-step-1.ogg)<br>[strider-step-2.ogg](../../public/assets/audio/invasion/strider-step-2.ogg)<br>[strider-step-3.ogg](../../public/assets/audio/invasion/strider-step-3.ogg) | 0.92 | 144444, 164572, 251662, 319222, 319229, 371092, 386798, 406197, 492177, 567251, 614062, 680841, 812592 | The ground moves before the pot rings. The three takes leave loose pans, a scrape or a second joint behind. |
| `strider_bell`<br>Dinner bell | [strider-bell-1.ogg](../../public/assets/audio/invasion/strider-bell-1.ogg) | 2.01 | 164572, 852491 | Three polite strokes overlap on G. The last has a little more force. |
| `strider_doors`<br>Ovens opening | [strider-doors-1.ogg](../../public/assets/audio/invasion/strider-doors-1.ogg) | 2.09 | 244926, 407323, 489442, 563765, 568787, 737219 | The latch and hinge lead a hot rush of air out of the ovens. |
| `strider_slam`<br>Ovens closing | [strider-slam-1.ogg](../../public/assets/audio/invasion/strider-slam-1.ogg) | 1.18 | 210102, 406197, 614062, 680841 | The second leaf closes a fraction late. Loose cookware answers inside. |
| `strider_kneel`<br>Leg collapse | [strider-kneel-1.ogg](../../public/assets/audio/invasion/strider-kneel-1.ogg) | 2.88 | 109359, 144444, 164572, 210102, 319229, 371092, 386798, 489442, 547979, 567249, 567251, 567945, 568787, 614062, 680841, 742356, 812592, 843339 | There is time to hear the frame folding between the broken beam and the crockery hitting the ground. |
| `strider_rise`<br>Standing up | [strider-rise-1.ogg](../../public/assets/audio/invasion/strider-rise-1.ogg) | 2.76 | 275441, 386798, 406197, 407323, 455816, 542582, 572294, 607310, 737219 | Four steam strokes have distinct mechanical stops under the hiss. |
| `strider_pour`<br>Ash grate | [strider-pour-1.ogg](../../public/assets/audio/invasion/strider-pour-1.ogg) | 2.59 | 244926, 251662, 455816, 513351, 563765 | The valve pulls air in. Fire and grit spill out right on the cue. |
| `strider_clink`<br>Grenade down the hatch | [strider-clink-1.ogg](../../public/assets/audio/invasion/strider-clink-1.ogg) | 1.08 | 680841 | Each bounce drops into a lower part of the pipe. The last one rattles. |
| `strider_valve`<br>Relief valve | [strider-valve-1.ogg](../../public/assets/audio/invasion/strider-valve-1.ogg) | 0.47 | 455816, 737219 | A quarter turn clicks before the short pressure release. |
| `strider_boil`<br>Boiler countdown | [strider-boil-1.ogg](../../public/assets/audio/invasion/strider-boil-1.ogg) | 5 | 108793, 370344, 455816, 513351, 755495, 812592, 840649 | Three separate whistles come under pressure. The accelerating rivets are audible even under rifle fire. |
| `strider_crockery`<br>Boiler burst | [strider-crockery-1.ogg](../../public/assets/audio/invasion/strider-crockery-1.ogg) | 4.22 | 144444, 164572, 210102, 371092, 455816, 516914, 562198, 567945, 680841, 812592 | The boiler splits at once. Pans and broken crockery keep arriving after the steam clears. |

### Contraptions

[Gameplay and timing](../invasion-extras/contraptions.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `contraptionsSpring`<br>Spring plate | [contraptions-spring-1.ogg](../../public/assets/audio/invasion/contraptions-spring-1.ogg) | 0.81 | 205126, 386798, 492177, 737219 | A heavy catch snaps free. The steel vibrates briefly without a long pitch slide. |
| `contraptionsJam`<br>Jammed plate | [contraptions-jam-1.ogg](../../public/assets/audio/invasion/contraptions-jam-1.ogg) | 0.7 | 275441, 386798, 407323, 489442, 536777, 568787 | A loaded hinge drags to a short dead stop. |
| `contraptionsRatchet`<br>Single ratchet tooth | Synth | 0.08 | Procedural | The dry click stays distinct in fast runs. |
| `contraptionsDrum`<br>Turning drum | [contraptions-drum-1.ogg](../../public/assets/audio/invasion/contraptions-drum-1.ogg) | 1.39 | 370344, 379914, 386798, 451044, 607310 | Regular chain knocks ride a lower, uneven motor pulse. |
| `contraptionsGrind`<br>Drum contact | [contraptions-grind-1.ogg](../../public/assets/audio/invasion/contraptions-grind-1.ogg)<br>[contraptions-grind-2.ogg](../../public/assets/audio/invasion/contraptions-grind-2.ogg) | 0.77 | 108793, 122103, 370344, 513351, 536777, 542582, 567701, 572294, 587443, 607310, 737219, 755495, 812592 | One bite splinters wood while the other chews scrap. More bodies lengthen the grind. |
| `contraptionsChoke`<br>Drum stalled | [contraptions-choke-1.ogg](../../public/assets/audio/invasion/contraptions-choke-1.ogg) | 1.62 | 379914, 406197, 451044, 455816, 562198, 607310, 737219, 840649 | A metal jam stops the drive. After the hiss the motor tries once more. |
| `contraptionsClear`<br>Restart | [contraptions-clear-1.ogg](../../public/assets/audio/invasion/contraptions-clear-1.ogg) | 1.23 | 370344, 379914, 386798, 451044, 455816, 607310 | The pawl catches faster and faster until the chain runs freely. |
| `contraptionsWinch`<br>Loaded winch | [contraptions-winch-1.ogg](../../public/assets/audio/invasion/contraptions-winch-1.ogg) | 1.5 | 275441, 370344, 386798, 407323, 489442, 513351, 542582, 568787, 572294, 607310 | The drive strains under the ratchet and seats just before release. |
| `contraptionsSwoosh`<br>Wrecking ball passing | [contraptions-swoosh-1.ogg](../../public/assets/audio/invasion/contraptions-swoosh-1.ogg) | 0.81 | 205126, 260555, 451044, 515122 | The rush has a low centre. Four small metal contacts follow the arc. |
| `contraptionsBallHit`<br>Wrecking ball impact | [contraptions-ball-hit-1.ogg](../../public/assets/audio/invasion/contraptions-ball-hit-1.ogg)<br>[contraptions-ball-hit-2.ogg](../../public/assets/audio/invasion/contraptions-ball-hit-2.ogg) | 1.22 | 164572, 182263, 205126, 386798, 406197, 492177, 547979, 614062, 680841 | Two body blows dent different panels. Large hits leave a slower steel resonance. |
| `contraptionsCreak`<br>Timber under load | [contraptions-creak-1.ogg](../../public/assets/audio/invasion/contraptions-creak-1.ogg) | 1.01 | 370344, 386798, 407323, 489442, 536777, 568787 | The strained hinge has a wooden knock beneath the ratchet. |
| `contraptionsTreb`<br>Trebuchet arm | [contraptions-treb-1.ogg](../../public/assets/audio/invasion/contraptions-treb-1.ogg) | 1.71 | 109359, 260555, 406197, 513351, 536777, 737219, 742356 | The release opens a gap for air before a timber stop and four fading catches. |
| `contraptionsPick`<br>Scrap pickup | [contraptions-grind-1.ogg](../../public/assets/audio/invasion/contraptions-grind-1.ogg)<br>[contraptions-grind-2.ogg](../../public/assets/audio/invasion/contraptions-grind-2.ogg)<br>[calls-crack-1.ogg](../../public/assets/audio/invasion/calls-crack-1.ogg) | 0.77<br>1.16 | 108793, 122103, 164572, 370344, 513351, 536777, 542582, 547979, 567701, 572294, 587443, 607310, 737219, 755495, 812592 | A rough drag gives way to a sheet rattling against the hook. |
| `contraptionsLand`<br>Payload landing | [contraptions-land-1.ogg](../../public/assets/audio/invasion/contraptions-land-1.ogg)<br>[contraptions-ball-hit-1.ogg](../../public/assets/audio/invasion/contraptions-ball-hit-1.ogg)<br>[contraptions-ball-hit-2.ogg](../../public/assets/audio/invasion/contraptions-ball-hit-2.ogg) | 1.1<br>1.22 | 164572, 182263, 205126, 251662, 319222, 386798, 406197, 492177, 547979, 567251, 567701, 614062, 680841, 843339 | Masonry scatters first. Scrap adds a lighter clang and a machine leaves a lower ring. |
| `contraptionsThud`<br>Machine falling backwards | [calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg) | 0.54 | 109359, 182263, 275441, 386798, 407323, 536777, 742356 | A low, short plated thump scales with the body. |
| `contraptionsSplash`<br>River impact | [contraptions-splash-1.ogg](../../public/assets/audio/invasion/contraptions-splash-1.ogg) | 0.91 | 415962, 520077, 854496 | A heavy splash closes over the electrical ticks. |
| `contraptionsTopple`<br>Crane tipping | [contraptions-topple-1.ogg](../../public/assets/audio/invasion/contraptions-topple-1.ogg) | 1.78 | 164572, 182263, 205126, 210102, 489442, 492177, 547979, 562198, 568787, 680841 | Fasteners scatter while the girder bends. The separate landing supplies the final hit. |

### Relics

[Gameplay and timing](../invasion-extras/relics.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `relicsTorn`<br>Relic torn free | [calls-crack-1.ogg](../../public/assets/audio/invasion/calls-crack-1.ogg)<br>[calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg) | 1.16<br>3.42 | 164572, 547979, 587443, 799184, 812592, 852491 | A short tear in sheet metal opens into the high bell. |
| `relicsLand`<br>Relic falling | [contraptions-land-1.ogg](../../public/assets/audio/invasion/contraptions-land-1.ogg) | 1.1 | 251662, 319222, 386798, 567251, 567701, 843339 | Filtered masonry gives the object a solid landing without a long ring. |
| `relicsTake`<br>Lifting a relic | [bestiary-knock-1.ogg](../../public/assets/audio/invasion/bestiary-knock-1.ogg)<br>[bestiary-knock-2.ogg](../../public/assets/audio/invasion/bestiary-knock-2.ogg)<br>[airship-manual-1.ogg](../../public/assets/audio/invasion/airship-manual-1.ogg)<br>[calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg) | 0.48<br>3.13<br>3.42 | 109359, 275441, 370344, 386798, 407323, 455816, 536777, 742356, 799184, 812592, 852491 | A hard grip and a swelling G lead into the pickup bell. |
| `relicsGone`<br>Relic gone | Synth | 0.85 | Procedural | The short downward signal clears the space quickly. |
| `relicsSpent`<br>Relic spent | [contraptions-grind-1.ogg](../../public/assets/audio/invasion/contraptions-grind-1.ogg)<br>[contraptions-grind-2.ogg](../../public/assets/audio/invasion/contraptions-grind-2.ogg)<br>[calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg) | 0.77<br>0.54 | 108793, 109359, 122103, 182263, 275441, 370344, 386798, 407323, 513351, 536777, 542582, 567701, 572294, 587443, 607310, 737219, 742356, 755495, 812592 | A slow grind dies against one last plated knock. |
| `relicsFar`<br>Distance cue | Synth | 1.55 | Procedural | The upper note moves clearly with distance. |
| `relicsSwing`<br>Hammer swing | [contraptions-swoosh-1.ogg](../../public/assets/audio/invasion/contraptions-swoosh-1.ogg) | 0.81 | 205126, 260555, 451044, 515122 | A compressed sweep brings a small chain sound across the stroke. |
| `relicsHeave`<br>Heavy windup | Synth | 0.49 | Procedural | The breath crests early enough to clear the strike. |
| `relicsStrike`<br>Hammer strike | [relics-strike-1.ogg](../../public/assets/audio/invasion/relics-strike-1.ogg)<br>[relics-strike-2.ogg](../../public/assets/audio/invasion/relics-strike-2.ogg) | 0.79 | 144444, 164572, 205126, 210102, 371092, 492177, 614062, 680841, 812592, 852491 | The bell is bright above two hard attacks. One throws chips and the other throws metal. |
| `relicsStrikeBig`<br>Heavy hammer strike | [relics-strike-big-1.ogg](../../public/assets/audio/invasion/relics-strike-big-1.ogg) | 1.77 | 144444, 164572, 371092, 547979, 812592, 852491 | The sharp edge cuts through before the lower bell takes over. |
| `relicsToll`<br>Hammer toll | [airship-dong-1.ogg](../../public/assets/audio/invasion/airship-dong-1.ogg)<br>[calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg) | 3.48<br>3.42 | 319222, 386798, 567251, 799184, 812592, 843339, 852491 | The 110 Hz bell has a second casting an octave up. The hum outlasts the ground strike. |
| `relicsClatter`<br>Thrown machine | [calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg)<br>[calls-crack-1.ogg](../../public/assets/audio/invasion/calls-crack-1.ogg) | 0.54<br>1.16 | 109359, 164572, 182263, 275441, 386798, 407323, 536777, 547979, 587443, 742356 | Hard throws have more body. A broken target leaves a second metallic scrape. |
| `relicsNote`<br>Organ keys | [relics-note-1.ogg](../../public/assets/audio/invasion/relics-note-1.ogg)<br>[airship-manual-1.ogg](../../public/assets/audio/invasion/airship-manual-1.ogg) | 0.68<br>3.13 | 370344, 455816, 737219 | Each key has a distinct valve attack. The sixth opens a longer fifth underneath. |
| `relicsVolley`<br>Organ volley | [contraptions-swoosh-1.ogg](../../public/assets/audio/invasion/contraptions-swoosh-1.ogg)<br>[relics-note-1.ogg](../../public/assets/audio/invasion/relics-note-1.ogg) | 0.81<br>0.68 | 205126, 260555, 451044, 455816, 515122, 737219 | A fast succession of valve notes runs through the air burst. |
| `relicsPop`<br>Tuned rocket hit | [relics-pop-1.ogg](../../public/assets/audio/invasion/relics-pop-1.ogg) | 1.03 | 450837, 852491 | The crack is brief enough to expose the pitched ring of each rocket. |
| `relicsChord`<br>All keys released | [relics-chord-1.ogg](../../public/assets/audio/invasion/relics-chord-1.ogg) | 2.26 | 455816, 737219, 852491 | The six pipes lock together. A lighter layer of bells remains when the valves close. |
| `relicsThrow`<br>Saw launch | [contraptions-swoosh-1.ogg](../../public/assets/audio/invasion/contraptions-swoosh-1.ogg)<br>[bestiary-snap-1.ogg](../../public/assets/audio/invasion/bestiary-snap-1.ogg) | 0.81<br>0.9 | 182263, 205126, 260555, 450837, 451044, 492177, 515122 | Cable tension breaks through the rush. Higher levels sharpen both layers. |
| `relicsPing`<br>Saw ricochet | [relics-ping-1.ogg](../../public/assets/audio/invasion/relics-ping-1.ogg) | 0.53 | 144444, 182263, 852491 | The leading nick reads as metal even before the pitch identifies the surface. |
| `relicsCatch`<br>Clean catch | Synth | 0.74 | Procedural | The fifth rises a step on each successful catch. |
| `relicsFumble`<br>Missed catch | [encore-clap-1.ogg](../../public/assets/audio/invasion/encore-clap-1.ogg)<br>[encore-clap-2.ogg](../../public/assets/audio/invasion/encore-clap-2.ogg)<br>[encore-clap-3.ogg](../../public/assets/audio/invasion/encore-clap-3.ogg) | 0.178 | 144444, 492177, 620310, 812592 | Three steel claps miss in quick succession. |
| `relicsGrind`<br>Saw grinding | [contraptions-grind-1.ogg](../../public/assets/audio/invasion/contraptions-grind-1.ogg)<br>[contraptions-grind-2.ogg](../../public/assets/audio/invasion/contraptions-grind-2.ogg) | 0.77 | 108793, 122103, 370344, 513351, 536777, 542582, 567701, 572294, 587443, 607310, 737219, 755495, 812592 | Short bites change texture across successive contacts. |
| `relicsSpin`<br>Saw in flight | Synth | 0.56 | Procedural | The glassy whistle is soft enough to repeat. |
| `relicsLob`<br>Pot throw | [contraptions-swoosh-1.ogg](../../public/assets/audio/invasion/contraptions-swoosh-1.ogg) | 0.81 | 205126, 260555, 451044, 515122 | A quick chain rush ends before the pull starts. |
| `relicsWell`<br>Gravity well | [relics-well-1.ogg](../../public/assets/audio/invasion/relics-well-1.ogg) | 2.7 | 492177, 515122, 852491 | The low bell gives the rising suction a centre. Loose steel chatters faster toward release. |
| `relicsCrush`<br>Well closing | [relics-crush-1.ogg](../../public/assets/audio/invasion/relics-crush-1.ogg) | 2.07 | 144444, 164572, 319229, 371092, 386798, 475780, 562198, 567249, 567251, 799184, 843339, 852491 | A crushing body hit traps the high fragments under a low ring. |

### Litany

[Gameplay and timing](../invasion-extras/litany.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `litanyCall`<br>Litany announced | [calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg)<br>[airship-manual-1.ogg](../../public/assets/audio/invasion/airship-manual-1.ogg) | 3.42<br>3.13 | 370344, 455816, 799184, 812592, 852491 | A metal stroke gives way to two short questions and a much longer final pipe. |
| `litanyOn`<br>Litany begins | Synth | 3.09 | Procedural | The chord builds slowly over the second drum beat. |
| `litanyDone`<br>Litany ends | Synth | 2.46 | Procedural | The falling chord releases into two small bells. |
| `litanySwing`<br>Bell swinging | [contraptions-creak-1.ogg](../../public/assets/audio/invasion/contraptions-creak-1.ogg) | 1.01 | 370344, 386798, 407323, 489442, 536777, 568787 | The yoke drags and knocks in time. The repeated hinge is easy to recognise. |
| `litanyToll`<br>Great bell | [calls-toll-1.ogg](../../public/assets/audio/invasion/calls-toll-1.ogg)<br>[calls-ring-1.ogg](../../public/assets/audio/invasion/calls-ring-1.ogg) | 5.2<br>3.42 | 319229, 386798, 567249, 567251, 567701, 567945, 799184, 812592, 843339, 852491 | The low F carries an answering C. The tail has a slow beat and a shorter decay. |
| `litanyFlare`<br>Signal flare | Synth | 3.93 | Procedural | The high whistle still has a playful edge. It marks the flare through the long hiss. |
| `litanyDeflate`<br>Helium escaping | [litany-deflate-1.ogg](../../public/assets/audio/invasion/litany-deflate-1.ogg) | 1.18 | 455816, 811077 | An uneven rising rasp rides a pocket of air. The valve is still conspicuously reedy. |
| `litanyPop`<br>Helium body popping | [litany-pop-1.ogg](../../public/assets/audio/invasion/litany-pop-1.ogg)<br>[litany-pop-2.ogg](../../public/assets/audio/invasion/litany-pop-2.ogg) | 0.26 | 404999, 620310 | The fabric snaps behind a short report that scales with body size. |
| `litanySqueak`<br>Small fighter's cry | Synth | 0.15 | Procedural | A quick, eager squeak stands clear of the footsteps. |
| `litanyStep`<br>Marching column | [litany-step-1.ogg](../../public/assets/audio/invasion/litany-step-1.ogg)<br>[litany-step-2.ogg](../../public/assets/audio/invasion/litany-step-2.ogg) | 0.36 | 251662, 319222, 319229, 386798, 513351, 567251, 737219 | Several feet scuff together. The alternating drum gives the march its pulse. |
| `litanyHalt`<br>Banner down | Synth | 1.26 | Procedural | The missed beat and the fading horn make the stumble legible. |
| `litanyBreak`<br>Rout | [litany-break-1.ogg](../../public/assets/audio/invasion/litany-break-1.ogg) | 1.39 | 108793, 122103, 251662, 319222, 319229, 370344, 455816, 513351, 567251, 737219, 755495, 812592 | The brass gives way to a fast scatter of feet and loose fittings. |
| `litanySlip`<br>Slipping on stone | [calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg) | 0.54 | 109359, 182263, 275441, 386798, 407323, 536777, 742356 | The weight lands with a low knock and a small metal aftershock. |
| `litanyFuse`<br>Near fuse | Synth | 0.68 | Procedural | Light crackling makes a clear close warning. |
| `litanyFloat`<br>Floating past | Synth | 1.80 | Procedural | A continuous glassy glide carries the motion. |
| `litanyGiant`<br>Giant clearing its throat | [airship-groan-1.ogg](../../public/assets/audio/invasion/airship-groan-1.ogg) | 2.89 | 108793, 489442, 547979, 568787, 812592 | The low frame creak has a throat-like catch before it trails off. |

### Bestiary

[Gameplay and timing](../invasion-extras/bestiary.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `bestiarySqueal`<br>Thief dodging | [bestiary-squeal-1.ogg](../../public/assets/audio/invasion/bestiary-squeal-1.ogg) | 0.57 | 108793, 125401, 318964, 455816 | A short overblown squeal breaks around a mechanical catch. The till rattles on the way down. |
| `bestiaryMute`<br>Thief silenced | Synth | 0.95 | Procedural | The exaggerated dying slide follows the pipe coming off. |
| `bestiaryRattle`<br>Loot in the belly | [bestiary-take-1.ogg](../../public/assets/audio/invasion/bestiary-take-1.ogg) | 0.29 | 205126, 210102 | A slightly slowed handful of brass pieces rattles between steps. |
| `bestiaryCoin`<br>Coin landing | Synth | 0.34 | Procedural | The bright pair stays easy to place as the value changes. |
| `bestiaryTake`<br>Coin collected | [bestiary-take-1.ogg](../../public/assets/audio/invasion/bestiary-take-1.ogg) | 0.29 | 205126, 210102 | Two high partials rise above the brass clicks. The pickup is short enough for a run of coins. |
| `bestiaryRob`<br>Theft | [bestiary-take-1.ogg](../../public/assets/audio/invasion/bestiary-take-1.ogg)<br>[bestiary-chomp-1.ogg](../../public/assets/audio/invasion/bestiary-chomp-1.ogg)<br>[bestiary-chomp-2.ogg](../../public/assets/audio/invasion/bestiary-chomp-2.ogg) | 0.29<br>0.27 | 109359, 205126, 210102, 275441, 370344, 386798, 407323, 536777, 742356 | Two scoops of coins end in a very definite lid closing. |
| `bestiaryAway`<br>Thief escaping | Synth | 1.15 | Procedural | The three smug notes make a recognisable exit. |
| `bestiaryBurst`<br>Thief bursting | [bestiary-burst-1.ogg](../../public/assets/audio/invasion/bestiary-burst-1.ogg) | 1.04 | 125401, 205126, 210102, 318964, 562198 | A shell breaks around a dying motor. Brass scatters out of it. |
| `bestiaryBowl`<br>Bead hitting a soldier | [bestiary-knock-1.ogg](../../public/assets/audio/invasion/bestiary-knock-1.ogg)<br>[bestiary-knock-2.ogg](../../public/assets/audio/invasion/bestiary-knock-2.ogg) | 0.48 | 109359, 275441, 386798, 407323, 536777, 742356 | The blunt contact has a short hard edge and clears quickly. |
| `bestiaryKnock`<br>Bead against a wall | [bestiary-knock-1.ogg](../../public/assets/audio/invasion/bestiary-knock-1.ogg)<br>[bestiary-knock-2.ogg](../../public/assets/audio/invasion/bestiary-knock-2.ogg) | 0.48 | 109359, 275441, 386798, 407323, 536777, 742356 | The two takes give the rebound weight. The softer one still sounds partly wooden. |
| `bestiaryCoil`<br>Cable tightening | [contraptions-creak-1.ogg](../../public/assets/audio/invasion/contraptions-creak-1.ogg) | 1.01 | 370344, 386798, 407323, 489442, 536777, 568787 | The slowed ratchet loads the cable in steps. The wood under it is quite audible. |
| `bestiarySnap`<br>Cable breaking | [bestiary-snap-1.ogg](../../public/assets/audio/invasion/bestiary-snap-1.ogg) | 0.9 | 182263, 450837, 492177 | A sharp break gives way to two low resonances in the wire. |
| `bestiaryBreath`<br>Sleeping mimic | Synth | 2.13 | Procedural | The soft double breath works as a close clue. |
| `bestiaryUnfold`<br>Mimic opening | [bestiary-unfold-1.ogg](../../public/assets/audio/invasion/bestiary-unfold-1.ogg) | 1 | 212941, 275441, 455816, 489442, 513351, 568787, 755495 | Two catches, a stiff hinge and the first sound from the throat arrive in sequence. |
| `bestiaryChomp`<br>Mimic bite | [bestiary-chomp-1.ogg](../../public/assets/audio/invasion/bestiary-chomp-1.ogg)<br>[bestiary-chomp-2.ogg](../../public/assets/audio/invasion/bestiary-chomp-2.ogg) | 0.27 | 109359, 275441, 370344, 386798, 407323, 536777, 742356 | The jaws close hard on splintering material. The second take has a heavier hinge. |
| `bestiaryYelp`<br>Mimic startled | Synth | 0.67 | Procedural | The nasal double yelp suits the interruption. |

### Overkill

[Gameplay and timing](../invasion-extras/overkill.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `overkillTrick`<br>Trick named | [overkill-trick-1.ogg](../../public/assets/audio/invasion/overkill-trick-1.ogg) | 0.39 | 386798, 455816, 620310 | The stamp holds the quick fourth together. At the top of the scale it is very short. |
| `overkillRank`<br>Rank gained | [overkill-rank-1.ogg](../../public/assets/audio/invasion/overkill-rank-1.ogg)<br>[overkill-rank-2.ogg](../../public/assets/audio/invasion/overkill-rank-2.ogg)<br>[overkill-rank-3.ogg](../../public/assets/audio/invasion/overkill-rank-3.ogg)<br>[overkill-rank-4.ogg](../../public/assets/audio/invasion/overkill-rank-4.ogg)<br>[overkill-rank-5.ogg](../../public/assets/audio/invasion/overkill-rank-5.ogg) | 0.68 | 386798, 455816, 620310 | The first single pipe grows to five distinct ranks with progressively fuller chords. |
| `overkillDrop`<br>Rank lost | Synth | 0.27 | Procedural | A short droop contrasts clearly with the rising ranks. |
| `overkillStops`<br>All stops out | [overkill-stops-1.ogg](../../public/assets/audio/invasion/overkill-stops-1.ogg) | 1.21 | 108793, 370344, 455816, 737219, 755495 | Four individual catches lead into a low C minor chord. |
| `overkillStopsEnd`<br>Stops closing | Synth | 0.59 | Procedural | The falling chord lets the pressure go cleanly. |
| `overkillPipe`<br>Bass line on shots | [overkill-pipe-1.ogg](../../public/assets/audio/invasion/overkill-pipe-1.ogg) | 0.17 | 370344, 455816 | A very short C pipe with a definite valve attack. The pitch pattern is easier to hear in a burst. |
| `overkillTutti`<br>Tutti | [overkill-tutti-1.ogg](../../public/assets/audio/invasion/overkill-tutti-1.ogg) | 1.58 | 386798, 455816, 620310, 852491 | A double thump opens onto C major with a high bell above it. |
| `overkillWave`<br>Trick of the wave | [encore-clap-1.ogg](../../public/assets/audio/invasion/encore-clap-1.ogg)<br>[encore-clap-2.ogg](../../public/assets/audio/invasion/encore-clap-2.ogg)<br>[encore-clap-3.ogg](../../public/assets/audio/invasion/encore-clap-3.ogg)<br>[relics-note-1.ogg](../../public/assets/audio/invasion/relics-note-1.ogg) | 0.178<br>0.68 | 144444, 455816, 492177, 620310, 737219, 812592 | A five-stroke roll gives way to a clean open fifth. |

### Encore

[Gameplay and timing](../invasion-extras/encore.md)

| Recipe and role | Takes | Seconds | Sources | Listening verdict |
| --- | --- | ---: | --- | --- |
| `encoreCards`<br>Cards dealt | [encore-cards-1.ogg](../../public/assets/audio/invasion/encore-cards-1.ogg) | 1.69 | 108793, 210102, 370344, 620310, 755495 | Three distinct paper-like slips land on tin. The small desk bell leaves a bright tail. |
| `encoreStamp`<br>Vote stamp | [calls-slap-1.ogg](../../public/assets/audio/invasion/calls-slap-1.ogg)<br>[calls-slap-2.ogg](../../public/assets/audio/invasion/calls-slap-2.ogg) | 0.54 | 109359, 182263, 275441, 386798, 407323, 536777, 742356 | The vote lands with a single muffled thud. |
| `encoreTick`<br>Vote timer | Synth | 0.08 | Procedural | The last tick lifts clear of the others. |
| `encoreDoctrine`<br>Doctrine posted | Synth | 1.37 | Procedural | The uneven typing rhythm separates neatly from the bell and stamp. |
| `encoreAsk`<br>Encore offered | [airship-solo-1.ogg](../../public/assets/audio/invasion/airship-solo-1.ogg) | 2.94 | 370344, 455816 | The organ opens out and then softens. The seventh still asks for another chord. |
| `encoreGo`<br>Encore accepted | [encore-go-1.ogg](../../public/assets/audio/invasion/encore-go-1.ogg) | 5.42 | 406197, 455816, 489442, 568787 | The intake leads to three increasingly full entries. The last chord has a heavy mechanical downbeat. |
| `encoreHome`<br>Going home | [encore-home-1.ogg](../../public/assets/audio/invasion/encore-home-1.ogg) | 4.36 | 379914, 451044, 513351, 840649 | Two tired honks, four attempts at ignition and an uneven idle make the departure audible. |
| `encoreApplause`<br>Iron Choir applause | [encore-clap-1.ogg](../../public/assets/audio/invasion/encore-clap-1.ogg)<br>[encore-clap-2.ogg](../../public/assets/audio/invasion/encore-clap-2.ogg)<br>[encore-clap-3.ogg](../../public/assets/audio/invasion/encore-clap-3.ogg) | 0.178 | 144444, 492177, 620310, 812592 | A metallic crowd swells and thins. The three late claps sell the ending better than the crowd on its own. |
| `encoreGlass`<br>Glass tower breaking | [encore-glass-1.ogg](../../public/assets/audio/invasion/encore-glass-1.ogg) | 1.41 | 144444, 164572, 221528, 371092 | A broad first crack breaks up into smaller, brighter falling fragments. |
| `encoreFuse`<br>Scorched Earth fuse | Synth | 4.05 | Procedural | The tightening pulse and final held note stay easy to follow. |
