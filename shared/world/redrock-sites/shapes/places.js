// Shaped cells of Coyote Well, Juniper Post and Signal Butte:
// docs/voxel-shapes.md, "Authoring". Empty until its site package writes it.

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 0, y0: 1, z0: 0, x1: 767, y1: 79, z1: 767 });

export function shapeSite(pass, kit) {}
