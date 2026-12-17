// STEEL WALL: 4 x 4 m plate on steel ribs, hazard coping and a firing slit.
// Damaged plates rust through; a collapse leaves twisted plate on the ground.
import { rubbleHeap, voxelKind, wallLook } from './_voxel.js';

export default voxelKind('steelwall', { look: wallLook, collapse: rubbleHeap });
