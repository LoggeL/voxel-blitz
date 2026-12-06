// Shaped cells of Sulphur Railhead (flag E; rails stay full):
// docs/voxel-shapes.md, "Authoring". Empty until its site package writes it.

export const ENABLED = true;
/** Where this site writes: an inclusive voxel box. */
export const BOX = Object.freeze({ x0: 466, y0: 1, z0: 521, x1: 588, y1: 79, z1: 594 });

export function shapeSite(pass, kit) {}
