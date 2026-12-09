// Shaped cells of Mesa Radar (flag D; the head column stays full):
// docs/voxel-shapes.md, "Authoring". Empty until its site package writes it.

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 482, y0: 1, z0: 194, x1: 592, y1: 79, z1: 290 });

export function shapeSite(pass, kit) {}
