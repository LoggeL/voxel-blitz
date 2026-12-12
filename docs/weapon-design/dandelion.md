# SP-9 DANDELION

> Retired design. The current roster includes the [QV-6 QUARRY](quarry.md) in its place.

Cluster-seed grenade launcher (durable weapon id `mgl`, slot 14). A stubby
fat-barrel launcher whose side tube cradles four violet-cored seed pods. Each
shot lobs one pod on a gravity arc at 34 m/s (gravity 9 m/s²). While unarmed
the pod banks harmlessly off solid faces — up to two pre-arm bounces at 55%
restitution — so you can deliberately bank it around corners and over cover
without risking a wasted detonation. After a 150 ms arm time (or at the
1.4 s fuse), the first solid, hull or body contact bursts the pod: an
armed-contact burst also deals a 38-damage payload in 2.1 m (a fuse burst
does not), and either way it throws a ring of five seedlets around its
flight direction on one shared salvo, staggered by 45 ms — leaving with
18% of the pod's velocity plus a 3.2 m/s ring spread. Each seedlet arms
after 120 ms, then explodes on contact or at its 480 ms fuse.

The skill is placement: burst the pod over or just short of cover so the
seedlets rain onto the ground and bodies behind it, or bank the unarmed pod
off a wall so it bursts in a room you cannot see into. A direct pod hit on a
body bursts at the body: the contact payload lands there even though the
seedlets fan forward past it, so a direct hit still stings — but bursting
short and letting the seedlets come down on the target pays far more.

| Stat | Value |
| --- | ---: |
| Fire rate | 130 rpm (semi) |
| Loaded | 4 pods in the side tube (no chambered round; visible pods = magazine) |
| Reserve | 3 spare tubes (16 pods per life) |
| Tactical swap | 2.1 s, back to 4 |
| Empty swap | 2.6 s, back to 4 |
| Seedlets per burst | 5 (55 damage, 3.1 m radius each) |
| Seedlet fuse / arm | 480 ms (+45 ms stagger) / 120 ms |
| Seedlet flight | 18% of carrier velocity + 3.2 m/s ring spread |
| Burst payload (armed contact only) | 38 damage, 2.1 m radius |
| Seedlet terrain | 1.6 m radius, 150 power, up to 10 blocks |
| Self damage | 35% of seedlet damage |

One seedlet at point blank deals 55 raw damage (44 after the global 0.8
multiplier), so a single seedlet never kills. An armed-contact burst adds
its 38-damage payload on top — payload plus a centred seedlet is 93 raw
(74.4 scaled), still not a one-shot on its own. In the stationary sim
three connecting pods kill at 10–20 m: the payload dominates direct hits
(30.4 scaled per pod) and the seedlets, popping within ~2 m of the burst
point, add the margin. Seedlet terrain power (150, falling off with distance) chips soft
cover — wood, planks, siding — out to about 1.4 m, and breaches stone or
concrete only within roughly 0.9 m / 0.6 m of the burst centre, so the
DANDELION pressures positions and denies ground rather than opening walls
the way rockets do.

## Tube reload

There is no chambered round: the four pods in the side tube are the whole
magazine, and the visible pods always equal the magazine count. Every swap
drops the tube at once and seats a fresh one — a tactical swap from a
partial tube just runs the shorter 2.1 s stroke; an empty tube takes the
2.6 s reload. Both deliver exactly four pods. Life total is 4 + 3 × 4 = 16
pods. `tools/dandelion-ammo-test.mjs` pins the reload rule, the spare-pod
upgrade and that life total.

Chaos Lab upgrades: **Extra seed** (one extra, sixth seedlet per burst),
**Wide burst** (seedlets +15% damage and +0.3 m radius), **Spare chamber**
(one extra pod per tube, five total).

## Counters

- **Bank the pod.** The two pre-arm bounces are free reconnaissance and
  repositioning: throw low against a wall or floor so the pod skips around
  the corner and bursts inside, where the defender cannot return fire
  through the same arc.
- **Burst over cover.** Lob the pod so it bursts just above or behind a
  wall, sandbags or a ridge. The carrier pops harmlessly; the seedlets
  drop on the far side and deny the ground behind the cover, which is
  exactly where a camper has to stand.
- **Seedlet area denial.** Seedlets that come to rest unarmed sit inert
  until they arm, then go off on their fuses — a burst over a doorway,
  a capture point or a resupply lane keeps the area punished for a second
  after the pod itself is gone. Respect your own seedlets: they keep the
  usual 35% self-damage.
