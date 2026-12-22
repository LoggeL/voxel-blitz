# Invasion sounds

The Iron Choir's weapons share the same metalwork as its bodies. A tube can speak as
a mortar, ring under a boot or buckle in a dying machine. The defenders have their
own vocabulary of latches, welds and hammers. The brass climbs a fourth on recapture
and steps down on retreat. The defenders answer the Choir with a real church bell
and low horns. The victory call leaves the fifth open.

## Loading and timing

[The bank](../../public/js/invasion/audio/bank.js) contains 180 mono 48 kHz Ogg Opus takes
in 92 groups. They occupy 3,454,736 bytes, or 3,607,221 with the source index and credits.
The 339.21 seconds of decoded mono float PCM take 62.11 MiB at 48 kHz. The limits are
4,000,000 bytes for the directory and 65 MiB for that PCM. Only Invasion loads the bank.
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

The highest decoded peak at 4x oversampling was -1.33 dBFS. The latest onset was 1.375 ms,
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
