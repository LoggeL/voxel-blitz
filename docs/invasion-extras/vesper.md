# VESPER | Fixed-wing raider

The first scheduled attack is on wave 7. The standard plans for 8 and 11 can buy VESPER again. Two may be active at once. Each makes at most two passes. A human pilot who flies a FALKE within 310 m of the working Forge airstrip before wave 7 can also trigger a single early interception. This sortie hunts the pilot and has no attack run against the fortifications. The interceptor carries `UNIT_FLAG.markA` so its interception banner leaves the first strafing warning available to ground crews.

## Fighting the jet

* Watch the nine marks on the ground. Their positions stay fixed. Move sideways before the first shot, 2.35 seconds after the warning. A new wall can stop a round if it actually crosses the line of fire.
* Shoot an orange turbine to break off an attack. Take both before it escapes to bring it down. A lethal hit to the body also works. The last ring warns of the falling wreck.
* A raider close enough to the runway can return with one engine out. The crew needs 4.8 seconds on the pad to replace it. The hull keeps its damage, the same id and the same kill credit. Only one repair and one final run are possible.
* ECHO-9 gives the next attack a target. If you have a FALKE, you can also pull the second run off the line by offering the jet an air target. Flares break pursuit.
* Place DECOY REGIMENT among the advancing machines near the active post. The inflatables must be up before the jet picks its line. Once the marks appear, placing another decoy will not move them. The burst can hurt the Choir.

## Integration

See [Sorties](sortie.md) for pilot controls, ground crews, salvage and mission rules in multiplayer.

The server owns the target, warning, damage, parts and exit. The new unit is appended at index 35. The Conquest contract is 20. Build and roll out the client and server together. Standard releases should keep Invasion debug off.

## Local checks

With the project dependencies installed, run the following in the project root.

```sh
node tools/invasion/falke-test.mjs
node tools/invasion/sortie-test.mjs
node tools/invasion/units/vesper-test.mjs
node tools/invasion/client-test.mjs --only vesper
node tools/invasion/director-test.mjs
node tools/invasion/multiplayer-test.mjs
node tools/build-client.mjs --no-precompress
```

The VESPER test includes actual Longwatch terrain, all five fronts and all three air entries. The multiplayer suite exercises the shared mode and protocol. To inspect the wave in a muted local client with the built assets, use the existing capture tool.

```sh
node tools/invasion/capture-game.mjs --dist --bots 0 \
  --step '{"god":true}' --step '{"tp":[796,162]}' --step '{"debug":"wave:7"}' \
  --step '{"waitFor":"st.wave===7 && inv.units.some(u=>u.type===\u0027vesper\u0027 && u.state===2)","timeout":42}' \
  --step '{"face":{"unit":"vesper"}}' --step '{"shot":"approach"}' \
  --step '{"wait":1.8}' --step '{"face":{"unit":"vesper"}}' --step '{"shot":"burst"}'
```

The capture uses invulnerability for the camera player. The server tests use normal damage for the cover and dodge cases.
