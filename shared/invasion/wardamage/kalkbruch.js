// Staged war damage for kalkbruch, the quarry base of line 2. Schema: ./index.js
//
// Coordinates follow shared/world/longwatch/sectors/kalkbruch.js: floor 31, office
// bench 41, north bench 36, crusher bench 37, silo bench 43. Boxes of pieces that
// erode or topple start above the terrain, because the pale limestone is not
// STRUCTURE_GROUND and would come down with the building. Anchors sit low, so the
// smoke stays on the stump after the last stage.
//
// Line-front waves tell the story: 1 the first shells on the lookouts and the plant,
// 2 roofs off and belts snapping, 3 rockslides and the first landmarks down, 4 the
// crusher and the crane. Losing the line brings the rest down; the wave numbers are
// the shelling that reaches the quarry even while line 1 still holds.

const at = (front, wave, damage, lost = false) => (lost ? { front, wave, damage, lost } : { front, wave, damage });

export default {
  sector: 'kalkbruch',
  line: 2,
  pieces: [
    // --- north: office bench -------------------------------------------------------
    {
      // Jib, hook, cab and counterweight of the tower crane. The outer jib lands on the office.
      id: 'crane-jib',
      box: [586, 42, 46, 627, 82, 56],
      anchor: [593, 43, 51],
      stages: [
        { at: at(2, 5, 500), fire: 1, ops: [['scorch', 0.2], ['cut', [620, 61, 49, 624, 72, 53]]] },
        { at: at(3, 7, 1500, true), fire: 2, ops: [['cut', [606, 72, 48, 611, 82, 54]], ['scorch', 0.35], ['crater', 618, 60, 3]] },
        { at: at(4, 9, 3000), fire: 2, ops: [['cut', [586, 67, 48, 596, 82, 54]], ['cut', [601, 68, 52, 605, 72, 54]], ['rubble', 591, 51, 3, 2]] },
      ],
    },
    {
      // The big one: the mast goes over east, across the site office.
      id: 'crane-mast',
      box: [597, 42, 49, 602, 82, 53],
      anchor: [599, 44, 51],
      stages: [
        { at: at(3, 7, 900), fire: 1, ops: [['scorch', 0.3], ['crater', 594, 58, 2.5]] },
        { at: at(4, 9, 2200, true), fire: 2, ops: [['scorch', 0.55], ['cut', [598, 76, 50, 600, 82, 52]], ['crater', 608, 60, 3.5], ['rubble', 596, 55, 3, 2]] },
        { at: at(5, 11, 4200, true), fire: 3, ops: [['topple', 'east'], ['rubble', 606, 51, 4, 2], ['crater', 612, 57, 4]] },
      ],
    },
    {
      id: 'office',
      box: [619, 42, 45, 632, 51, 55],
      anchor: [625, 44, 50],
      stages: [
        { at: at(2, 5, 500), fire: 1, ops: [['erode', 0.14], ['scorch', 0.3]] },
        { at: at(3, 8, 1500, true), fire: 3, ops: [['cut', [619, 46, 45, 632, 51, 55]], ['cut', [627, 43, 52, 632, 45, 55]], ['scorch', 0.55], ['rubble', 627, 56, 3, 2]] },
        { at: at(4, 10, 3000, true), fire: 2, ops: [['cut', [619, 43, 45, 632, 51, 55]], ['rubble', 625, 50, 5, 2], ['crater', 634, 58, 3]] },
      ],
    },
    {
      id: 'workers-shed',
      box: [605, 48, 23, 619, 57, 32],
      anchor: [612, 49, 27],
      stages: [
        { at: at(2, 6, 400), fire: 2, ops: [['erode', 0.18], ['scorch', 0.45]] },
        { at: at(3, 8, 1200, true), fire: 3, ops: [['cut', [605, 52, 23, 619, 57, 32]], ['erode', 0.25], ['scorch', 0.7]] },
        { at: at(4, 10, 2400, true), fire: 2, ops: [['cut', [605, 49, 23, 619, 57, 32]], ['rubble', 612, 27, 4, 2]] },
      ],
    },
    {
      // Rockslide off the north bench: the firing wall goes first, then the lip, then the face.
      id: 'slide-north',
      box: [606, 31, 94, 634, 39, 114],
      anchor: [620, 34, 108],
      stages: [
        { at: at(1, 4, 600), fire: 1, ops: [['cut', [616, 36, 100, 624, 38, 106], 'rock'], ['rubble', 620, 108, 3, 2], ['crater', 628, 112, 2.5], ['scorch', 0.12]] },
        {
          at: at(3, 7, 1600, true), fire: 1,
          ops: [['cut', [612, 36, 98, 628, 38, 106], 'rock'], ['cut', [614, 34, 101, 626, 35, 106], 'rock'], ['rubble', 620, 109, 5, 3], ['scorch', 0.18]],
        },
        {
          at: at(4, 10, 3200, true), fire: 1,
          ops: [['cut', [608, 36, 95, 632, 38, 106], 'rock'], ['cut', [610, 34, 98, 630, 35, 106], 'rock'], ['cut', [613, 32, 101, 627, 33, 106], 'rock'], ['rubble', 619, 111, 7, 3], ['rubble', 629, 107, 3, 2], ['scorch', 0.25]],
        },
      ],
    },

    // --- south: crusher bench and silos --------------------------------------------
    {
      // Crusher house with its rust superstructure and the chimney standing on the roof.
      id: 'crusher',
      box: [596, 38, 229, 615, 59, 246],
      anchor: [605, 41, 238],
      stages: [
        { at: at(1, 4, 700), fire: 1, ops: [['erode', 0.1], ['scorch', 0.28], ['crater', 596, 228, 2.5]] },
        { at: at(3, 7, 2000, true), fire: 3, ops: [['cut', [596, 46, 229, 615, 59, 246]], ['cut', [600, 39, 229, 608, 45, 233]], ['scorch', 0.55], ['rubble', 604, 229, 3, 2]] },
        { at: at(4, 10, 4200, true), fire: 3, ops: [['cut', [596, 40, 229, 615, 59, 246]], ['erode', 0.35], ['rubble', 605, 238, 7, 3], ['rubble', 600, 243, 4, 2]] },
      ],
    },
    {
      // Falls west, onto what is left of the crusher.
      id: 'screening-tower',
      box: [618, 38, 231, 627, 60, 240],
      anchor: [622, 40, 235],
      stages: [
        { at: at(2, 5, 500), fire: 1, ops: [['erode', 0.12], ['scorch', 0.3]] },
        { at: at(3, 8, 1500, true), fire: 2, ops: [['cut', [618, 55, 231, 627, 60, 240]], ['cut', [618, 49, 231, 622, 54, 234]], ['scorch', 0.5]] },
        { at: at(4, 10, 2900, true), fire: 3, ops: [['topple', 'west'], ['rubble', 615, 236, 4, 2], ['crater', 626, 229, 3]] },
      ],
    },
    {
      // Feed hopper and the lower belt up to the crusher.
      id: 'belt-feed',
      box: [581, 32, 207, 591, 44, 219],
      anchor: [585, 34, 213],
      stages: [
        { at: at(1, 4, 400), fire: 1, ops: [['erode', 0.1], ['scorch', 0.4], ['crater', 590, 207, 2.5]] },
        { at: at(2, 6, 1200, true), fire: 2, ops: [['cut', [587, 37, 217, 597, 48, 225]], ['rubble', 593, 219, 3, 2]] },
        { at: at(3, 9, 2400, true), fire: 3, ops: [['cut', [580, 33, 206, 591, 47, 221]], ['cut', [587, 38, 217, 601, 50, 230]], ['rubble', 585, 213, 4, 2], ['scorch', 0.6]] },
      ],
    },
    {
      // Upper belts: crusher to screening tower, screening tower to the silos.
      id: 'belt-silos',
      box: [613, 44, 237, 628, 61, 257],
      anchor: [622, 40, 247],
      stages: [
        { at: at(2, 5, 400), fire: 1, ops: [['erode', 0.09], ['scorch', 0.3]] },
        { at: at(2, 7, 1300, true), fire: 2, ops: [['cut', [614, 49, 246, 628, 61, 251]], ['scorch', 0.45], ['rubble', 620, 248, 3, 2]] },
        { at: at(4, 10, 2500, true), fire: 2, ops: [['cut', [613, 44, 237, 628, 61, 257]], ['rubble', 622, 243, 4, 2]] },
      ],
    },
    {
      // Two silos; they end up lying across the bench edge to the north.
      id: 'silos-west',
      box: [605, 44, 258, 623, 61, 266],
      anchor: [614, 45, 262],
      stages: [
        { at: at(2, 6, 600), fire: 1, ops: [['erode', 0.08], ['scorch', 0.35], ['crater', 603, 255, 2.5]] },
        { at: at(3, 8, 1800, true), fire: 3, ops: [['cut', [605, 56, 258, 623, 61, 266]], ['cut', [606, 46, 258, 612, 51, 260]], ['cut', [618, 49, 258, 622, 55, 261]], ['scorch', 0.55]] },
        { at: at(4, 11, 3500, true), fire: 3, ops: [['topple', 'north'], ['rubble', 610, 256, 4, 2], ['rubble', 619, 257, 4, 2]] },
      ],
    },
    {
      id: 'silo-east',
      box: [625, 44, 258, 633, 61, 266],
      anchor: [629, 45, 262],
      stages: [
        { at: at(3, 7, 500), fire: 1, ops: [['scorch', 0.3], ['crater', 636, 256, 3]] },
        { at: at(4, 9, 1500, true), fire: 2, ops: [['cut', [625, 52, 258, 633, 61, 266]], ['cut', [628, 45, 258, 631, 51, 260]], ['scorch', 0.55]] },
        { at: at(5, 12, 3000, true), fire: 2, ops: [['cut', [625, 46, 257, 633, 61, 267]], ['rubble', 629, 262, 4, 2]] },
      ],
    },
    {
      // Rockslide off the crusher bench, down toward the pit.
      id: 'slide-south',
      box: [594, 31, 216, 616, 39, 232],
      anchor: [605, 34, 220],
      stages: [
        { at: at(2, 4, 600), fire: 1, ops: [['cut', [603, 36, 222, 611, 38, 227], 'rock'], ['rubble', 606, 220, 2.5, 2], ['scorch', 0.12]] },
        {
          at: at(3, 8, 1600, true), fire: 1,
          ops: [['cut', [600, 36, 222, 613, 38, 229], 'rock'], ['cut', [602, 34, 221, 611, 35, 226], 'rock'], ['rubble', 606, 219, 3.5, 3], ['scorch', 0.2]],
        },
        {
          at: at(4, 11, 3200), fire: 1,
          ops: [['cut', [596, 36, 221, 615, 38, 230], 'rock'], ['cut', [599, 34, 220, 613, 35, 228], 'rock'], ['cut', [602, 32, 219, 611, 33, 225], 'rock'], ['rubble', 603, 219, 4, 3], ['rubble', 596, 221, 3, 2]],
        },
      ],
    },

    // --- east: the ridge -----------------------------------------------------------
    {
      id: 'watchtower-north',
      box: [684, 43, 86, 693, 54, 95],
      anchor: [689, 44, 90],
      stages: [
        { at: at(1, 3, 300), fire: 2, ops: [['erode', 0.2], ['scorch', 0.4]] },
        { at: at(2, 6, 900, true), fire: 3, ops: [['cut', [684, 51, 86, 693, 54, 95]], ['scorch', 0.65], ['crater', 692, 100, 2.5]] },
        { at: at(3, 9, 2000, true), fire: 2, ops: [['topple', 'south'], ['rubble', 689, 97, 3, 1]] },
      ],
    },
    {
      id: 'watchtower-south',
      box: [684, 43, 272, 693, 54, 281],
      anchor: [689, 44, 276],
      stages: [
        { at: at(2, 4, 300), fire: 2, ops: [['erode', 0.2], ['scorch', 0.4]] },
        { at: at(3, 7, 900, true), fire: 3, ops: [['cut', [684, 51, 272, 693, 54, 281]], ['scorch', 0.65], ['crater', 691, 265, 2.5]] },
        { at: at(4, 10, 2000, true), fire: 2, ops: [['topple', 'north'], ['rubble', 689, 268, 3, 1]] },
      ],
    },
    {
      // Firing position on the Altar: dugout, lamp, antenna mast.
      id: 'altar-post',
      box: [683, 46, 141, 696, 57, 194],
      anchor: [689, 47, 163],
      stages: [
        { at: at(1, 3, 500), fire: 1, ops: [['crater', 691, 151, 2.5], ['crater', 690, 185, 2.5], ['scorch', 0.35]] },
        { at: at(2, 6, 1400, true), fire: 2, ops: [['cut', [685, 48, 159, 692, 51, 168]], ['cut', [686, 46, 141, 690, 56, 145]], ['erode', 0.2], ['rubble', 689, 164, 3, 1]] },
        { at: at(4, 10, 2800), fire: 2, ops: [['cut', [688, 49, 175, 692, 57, 179]], ['cut', [685, 46, 158, 692, 51, 169]], ['crater', 688, 171, 3], ['rubble', 689, 162, 4, 2], ['scorch', 0.6]] },
      ],
    },
    {
      // Conveyor gallery over the south narrows. The middle span is cut away clean, so
      // nothing lands in the lane below; the two ends stay up on their legs.
      id: 'gallery',
      box: [686, 38, 205, 690, 49, 224],
      anchor: [688, 46, 207],
      stages: [
        { at: at(1, 4, 500), fire: 1, ops: [['erode', 0.15], ['scorch', 0.3]] },
        { at: at(2, 7, 1500, true), fire: 2, ops: [['cut', [686, 46, 206, 690, 49, 224]], ['scorch', 0.55]] },
        { at: at(3, 9, 3000, true), fire: 2, ops: [['cut', [686, 40, 210, 690, 49, 222]], ['rubble', 694, 205, 2.5, 2], ['scorch', 0.7]] },
      ],
    },

    // --- pit -----------------------------------------------------------------------
    {
      // Command shelter behind the post.
      id: 'shelter',
      box: [620, 32, 170, 630, 40, 178],
      anchor: [625, 33, 174],
      stages: [
        { at: at(1, 5, 400), fire: 1, ops: [['erode', 0.2], ['scorch', 0.35], ['crater', 633, 177, 2.5]] },
        { at: at(3, 8, 1300, true), fire: 3, ops: [['cut', [620, 36, 170, 630, 40, 178]], ['scorch', 0.6]] },
        { at: at(4, 10, 2600, true), fire: 2, ops: [['cut', [620, 33, 170, 630, 40, 178]], ['rubble', 625, 174, 4, 2]] },
      ],
    },
    {
      // Powder house east of the ridge. The last stage is the powder going up.
      id: 'powder-house',
      box: [706, 32, 75, 714, 37, 82],
      anchor: [710, 32, 79],
      stages: [
        { at: at(2, 5, 300), fire: 1, ops: [['scorch', 0.45], ['erode', 0.1]] },
        { at: at(3, 7, 800, true), fire: 3, ops: [['cut', [706, 35, 75, 714, 37, 82]], ['crater', 704, 86, 3], ['scorch', 0.65]] },
        { at: at(4, 9, 1500, true), fire: 3, ops: [['cut', [705, 32, 74, 715, 38, 83]], ['crater', 710, 79, 6], ['rubble', 716, 87, 2.5, 1], ['scorch', 0.8]] },
      ],
    },
  ],
};
