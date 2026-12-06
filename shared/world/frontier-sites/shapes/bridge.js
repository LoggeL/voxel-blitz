// Shaped cells of the Iron Bridge (flag C; deck and bottom chord stay full):
// docs/voxel-shapes.md, "Authoring". Empty until its site package writes it.

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 336, y0: 1, z0: 336, x1: 432, y1: 79, z1: 432 });

export function shapeSite(pass, kit) {}
