// SANDBAGS: hip-high cover, 4 m. Loses bags stage by stage. A collapse leaves no voxels: at this
// height rubble is a full bag cell, and one of them would block building the row again.
import { rubbleHeap, voxelKind, wallLook } from './_voxel.js';

export default voxelKind('sandbags', {
  look: wallLook,
  collapse: (s, ctx) => rubbleHeap(s, ctx, { keep: 0, spill: 0 }),
});
