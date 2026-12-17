/**
 * War damage: Longwatch gets visibly rougher over a match, both where the Choir comes from and
 * in the players' own bases. One data file per sector, applied by
 * server/modes/conquest/invasion/wardamage.js, lit up on the client by public/js/invasion/fx/wardamage.js.
 *
 * A sector file default-exports
 *   { sector: 'dornfeld', line: 1,   // line 1..5, 0 = the Forge
 *     pieces: [{
 *       id: 'silo',                             // unique within the sector
 *       box: [x0, y0, z0, x1, y1, z1],          // inclusive world voxel bounds of the set piece
 *       anchor: [x, y, z],                      // where fire and smoke sit
 *       stages: [                               // applied in order, up to three: damaged, ruined, destroyed
 *         { at: { front: 1, damage: 600 }, fire: 1, ops: [['erode', 0.12], ['scorch', 0.3]] },
 *         { at: { front: 3, damage: 1800 }, fire: 2, ops: [['cut', [x0, y0, z0, x1, y1, z1]], ['rubble', x, z, 5, 2]] },
 *         { at: { lost: true, damage: 4000 }, fire: 3, ops: [['topple', 'west']] },
 *       ],
 *     }] }
 *
 * `at`: the stage fires as soon as ANY of its conditions holds.
 *   wave: n     global wave n has started
 *   front: n    n waves have started while this piece's line was the front line
 *               (a debug wave jump counts the skipped waves; for the Forge, `front` means `wave`)
 *   lost: true  this piece's line has been lost
 *   damage: n   n points of explosion damage have gone off inside the box (grenades, shells, support calls)
 * `ops`, in order:
 *   ['erode', fraction]                 remove that fraction of the exposed non-ground voxels in the box, top first
 *   ['scorch', fraction]                turn that fraction of the surface voxels burnt
 *   ['cut', [x0, y0, z0, x1, y1, z1]]   remove the structural voxels; whatever loses its support comes down
 *   ['cut', [...], 'rock']              the same, natural ground included (rockslides, a cliff rampart breach)
 *   ['topple', 'north'|'south'|'east'|'west']   bring the structure in the box down that way
 *   ['rubble', x, z, radius, height]    heap walkable rubble on the ground there
 *   ['crater', x, z, radius]            dig a shallow crater with a scorched rim (natural ground only)
 * Erode, scorch and topple read everything up to the map's terrain height as ground, roads and cliff
 * rock included. Rubble and crater look for their floor relative to box[1] and do nothing outside
 * that window, so keep box[1] near ground level.
 * `fire` 0..3 is how hard the piece burns after the stage.
 *
 * Replication: inv_fx ['war', `${sector}:${id}`, stage, fire, x, y, z] when a stage fires, and again
 * for every damaged piece every 5 s for late joiners. stage counts applied stages (1..3); x,y,z = anchor.
 */
import brueckenau from './brueckenau.js';
import dornfeld from './dornfeld.js';
import forge from './forge.js';
import kalkbruch from './kalkbruch.js';
import keep from './keep.js';
import staustufe from './staustufe.js';

/**
 * In these files the `front` numbers only give the order in which a line's set pieces break. This
 * spreads their stages evenly over `span` waves at the front, so no line is finished after five or
 * six waves and every wave fought there leaves it worse than the one before. Dornfeld and the Forge
 * are authored over all twelve waves already.
 */
function paced(sector, span = 12) {
  const rows = [];
  for (const piece of sector.pieces) {
    piece.stages.forEach((stage, i) => { if (Number.isFinite(stage.at?.front)) rows.push({ stage, i }); });
  }
  rows.sort((a, b) => a.stage.at.front - b.stage.at.front || a.i - b.i);
  const fronts = new Map(rows.map((row, k) => [row.stage, 1 + Math.floor(k * span / rows.length)]));
  return { ...sector, pieces: sector.pieces.map(piece => {
    let front = 0;
    return { ...piece, stages: piece.stages.map(stage => {
      if (!fronts.has(stage)) return stage;
      front = Math.max(fronts.get(stage), front + 1);
      return { ...stage, at: { ...stage.at, front } };
    }) };
  }) };
}

export const WAR_SECTORS = [dornfeld, paced(kalkbruch), paced(brueckenau), paced(staustufe), paced(keep), forge];
