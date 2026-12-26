// What a structure is for, in one line of the build bar: `does` says what happens, `good` what it is there for.
// No numbers here: price, health and limits stand on the slot and come from the catalog and the server.
const note = (does, ...good) => Object.freeze({ does, good: Object.freeze(good) });

export const BUILD_NOTES = Object.freeze({
  sandbags: note('Hip-high cover you can shoot over', 'COVER'),
  wall: note('Snaps into corners and holds turrets on top', 'COVER'),
  steelwall: note('Heavy armoured wall, merges corners and holds turrets', 'COVER'),
  gate: note('Opens for your side, stays shut when machines are near', 'COVER'),
  wire: note('Slows everything on foot. Heavies flatten it', 'SWARMS'),
  traps: note('Holds hulls and rams. Small ones walk through', 'HEAVIES'),
  mines: note('Go off under the first machine. You can walk over them', 'SWARMS'),
  mgturret: note('Shoots by itself, small ones first', 'SWARMS'),
  atturret: note('Slow, hard shots at weak points', 'HEAVIES', 'BOSSES'),
  ammo: note('Fills your belt and heals you beside it', 'YOU'),
  tesla: note('Lightning that jumps through a crowd and slows it', 'SWARMS'),
  flame: note('Sets everything close in front of it on fire', 'SWARMS'),
  mortar: note('Shells crowds far out. Needs open sky', 'SWARMS'),
  railgun: note('Charges, then one beam through all in line', 'HEAVIES', 'BOSSES'),
  springplate: note('Throws what steps on it the way it points: water, mines', 'SWARMS'),
  thresher: note('They walk into the gap and are eaten. A heavy jams it', 'SWARMS'),
  wreckarm: note('Drops its ball on a heavy or a crowd under the crane', 'HEAVIES', 'SWARMS'),
  trebuchet: note('Throws nearby scrap at the thickest crowd far out', 'SWARMS'),
});
