# Sorties on The Long Watch

On the Invasion deploy screen, choose FALKE 1 or FALKE 2 under Vehicles. Both aircraft are available to human pilots at Longwatch Keep during the first build phase. The centre of the runway lies north of the Forge. FALKE 1 points down the easier interception lane.

## Flight

| Default control | What happens |
| --- | --- |
| W or Space | Leave the pad. The jet clears the launch lane automatically. |
| Mouse, A and D | Aim or bank into a coordinated turn. Release to roll out. |
| S with A or D | Trade speed for a smaller turn radius. |
| Shift | Afterburner. Release before a tight turn. |
| V | Switch camera. |
| 1, 2 and 3 | Nose cannon, two air-to-air missiles and two free-fall bombs. |
| Fire | Hold for a gun burst or a seeker lock. Drop a bomb when the impact marker reaches the target. |
| X | Flares break pursuit and interrupt the airstrip's flak. |
| 9 near the Keep, or hold S and brake | Return to your pad to refill missiles and speed up bomb reloads. |

Each bomb reloads 10 seconds after you drop it, even if you switch weapons. When both are gone, the bomb sight counts down to the next one and keeps the bearing to your ground target. Select AA with no missiles left to get directions back to the Keep.

The pilot sees the bearing to an air contact, the front or the airstrip. A squad focus mark takes priority when the selected weapon can attack that target. The FORGE arrow during the opening build and with AA selected shows how close to fly to trigger a VESPER. The server reports the active alarm radius in `air[10]`, or zero once spent. The arrow shows horizontal distance. It cannot grant a lock. Existing Conquest jets use their own flight model.

For an immediate dogfight, take off in FALKE 1, head east and select 2. A pilot entering the 310 m alert area before wave 7 draws one interceptor per match if the station and flak are intact. The pilot can also lead a [VESPER](vesper.md) away from a later ground attack. If the team blows up the Forge station the next scheduled wave is protected. An early raid suppresses VESPER through wave 7. A station in the build phase does not hold a wave open.

## Ground crews

9 uses the displayed tool or vehicle action. 0 rotates the list. The corresponding touch buttons are the tool name and NEXT. In a FALKE, tap UP to launch, then choose GUN, AA or BOMB on the vehicle card. The slots follow the player's key bindings and yield to building, menus and incapacitation.

* ECHO-9 paints a moving machine or a point on the ground for up to 30 seconds. Set it before a VESPER marks the road. Once the nine impact points are visible they stay fixed.
* ANKER links a machine to a second anchor. Stretch the tether with a moving vehicle. A very heavy ram can break a light anchor.
* FUGE takes two hits on the same plate to expose the seam. It also opens a thin wall between the two bolts.
* KORKEN plugs an open barrel on a STILT, TEMPLAR, CARILLON or ORGANIST. The next shot backfires. Fire it at a gap to set a breakable patch instead.
* ELSTER takes a salvaged gun on its roof. Break both STILT knees and finish the core with the gun intact. Choose WINCH with the jeep nearby or MOUNT by a suitable wall within 55 m. The jeep stops to let a lone driver fire. A gunner takes priority. A wall gun fires automatically. A STILT gun has 36 rounds and a railgun has eight. One standard recovery per wave.
* BIBER arrives in wave 2. Stop by a gap to lay the deck. Both sides can cross. A defender can also pull the pin on foot unless a MASON is holding it.
* KEILER arrives in wave 3. Extend the shield to cover a retreat at walking speed, or stop to plant it as a barricade. The sides and rear stay exposed.

## What to watch for

* GARGOYLE jams the most valuable available turret or wedges a gate open. Shoot its left claw to release the structure. A moving turret can throw it off.
* MATINS drops a skipping bell. Break its suspension, dig a trench or shoot the fuse. A recovered bell gives the trebuchet a heavy shot.
* At Brückenau the LAST LOAD jeep tows a railgun. Save it on the west bank or detach it to regain speed. A PALLBEARER can collect an abandoned railgun on a subsequent push. Break both gold clamps to take it back.
* Collect the optics from a VESPER crash and aim the single-use mirror at an AEGIS pylon from the build zone. The cyan line previews the reflected segment of REQUIEM's laser.

## Integration and checks

Conquest contract 20 appends unit ids 35 through 40. The feature registers as `sortie` in the server and client extras. The server owns targeting, damage, world edits, ammo, cooldowns and progression. `invasion.x.sortie` includes the station in `air`, structures in `gear`, operator timers and marks in `field`, drops and mounted guns in `loot` and the trailer and mirror in `story`. Null entries represent inactive groups. Positions are metres. Expiries are server milliseconds.

Use the existing buy channel with `inv:x:sortie:<verb>` and no other arguments. Accepted verbs are `echo`, `anker`, `fuge`, `korken`, `winch`, `wall`, `bridge`, `lever`, `shield`, `plate`, `detach` and `mirror`. The client checks the operator id on `x_sortie_ack`. Landing uses the existing flight controls. Deploying a pilot uses the existing `vehicle:falke-1` or `vehicle:falke-2` spawn value.

```sh
node tools/invasion/falke-test.mjs
node tools/invasion/sortie-test.mjs
node tools/invasion/units/vesper-test.mjs
node tools/invasion/vehicles-test.mjs
node tools/invasion/client-test.mjs
node tools/invasion/multiplayer-test.mjs
node tools/build-client.mjs --no-precompress
```
