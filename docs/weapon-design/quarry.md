# QV-6 QUARRY

The QUARRY turns a piece of cover into the next shot. On Depot, pull a plank
out of a loading ramp and look through the gap. Turn toward the warehouse and
let go. The gap stays open and the same plank flies through the window.

## Controls

Select the QUARRY in the weapon wheel. On a keyboard, hold the wheel key
(default `K`), point to the QUARRY and release. On touch, use the weapon icon.

- Tap fire for a straight pressure ring. It dissipates after 35.2 m.
- Hold fire for 0.4 seconds over a destructible surface within 18 m. The
  jaws draw in one block. If the crosshair starts in the sky, keep holding
  and move it onto cover. The material name confirms the catch.
- Keep holding to turn. On touch, drag the finger on FIRE. The 10, 20 and
  30 m marks show the drop for the material in the jaws.
- Release to throw. Without a block the QUARRY sends a pressure ring. The
  hold ends automatically five seconds after pressing fire.

Each pack has six cells and the standard loadout has four spares. A ring
spends a cell when fired. A captured block spends one as it leaves the map,
so you can still throw it with a dark pack. Switching weapons or opening the
wheel discards the block. The gap and the spent cell remain. Press `R` to
swap packs, or fire the last shot to start an automatic swap.

## Material and impact

The block keeps the original map tile. A pane comes out of its frame, leaving
the frame standing. Dense cover takes a steeper arc. The figures below use
the base game settings and an unarmored target.

| Payload | Initial speed | Body damage | Typical source |
| --- | ---: | ---: | --- |
| Pressure | 64 m/s | 35.2 | Tap or release without a block |
| Glass | 52 m/s | 75.2 | Window, skylight |
| Wood | 43 m/s | 68.8 | Crate, plank, timber |
| Earth | 38 m/s | 65.6 | Dirt, sand, clay |
| Stone | 35 m/s | 83.2 | Brick, concrete, paving |
| Metal | 30 m/s | 92.8 | Steel panel, vehicle scenery |

A block and a ring together beat 100 HP at any material weight. Pressure
rings take three body hits on their own. A direct block through the head
gets a 1.35× multiplier. Glancing hits and pressure rings use body damage.
Both stop at the first contact. The impact has no splash radius.

A wall, another player, a vehicle or equipment in the way blocks extraction.
The server checks the first visible surface, including holes in partly broken
cells. Protected cells, explosives, barricades, passable scenery and bedrock
stay put. A brick pulled out of a load-bearing wall can start a collapse.

## Modes and state

- Search and Destroy sells the QUARRY for 3,500 credits. A surviving player
  carries their remaining cells into the next round.
- In Conquest the Grenadier can select the QUARRY. Only a block directly
  contacting a bridge or depot support counts as an impact on that support.
- Chaos Lab increases extraction reach to 27 m, then multiplies the push by
  1.5 and finally increases block launch speed by 25%.
- QUARRY has its own mastery track. See [progression](../progression.md)
  for retired weapons and saved attachments.

The server resolves extraction and records `quarryBlock` in the player
snapshot for late joiners. A grab event drives the short lift animation.
Once launched, the shot carries the block id and upgrade level independently
of any weapon change. The client and server share the material profiles,
gravity step and swept terrain contacts in
[`shared/quarry-rules.js`](../../shared/quarry-rules.js).

See the [model, concept studies and export notes](../design/blender/quarry/README.md).
The [audio preview](/audio-preview.html#quarry) cycles through the material
sounds, pack swap and mechanical clicks on a running game server.

## Verification

Run `npm run quarry:test` for the mechanical, bot, mode, network state,
animation and effects tests. Run `npm run quarry:browser` with Chromium
available for the studio views and an isolated Fun match at desktop and
phone sizes. The live test uses the wheel, grabs two materials, turns,
checks the flight against the server events and exercises both reload paths.
