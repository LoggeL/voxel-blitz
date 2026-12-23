/**
 * How far apart two colours are for people with and without a colour vision deficiency.
 * Deficiencies: Machado, Oliveira and Fernandes 2009, severity 1.0 (protanopia, deuteranopia, tritanopia), applied to
 * linear sRGB. Distance: Euclidean in OKLab, times 100 (about 2 is just noticeable side by side).
 */
import { linearOf, oklab } from '../../public/js/ui/team-colors.js';

export const VISIONS = Object.freeze({
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.011820, 0.042940, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.303900]],
});

const apply = (m, v) => m.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

/** '#rrggbb' or 0xrrggbb. */
const linearRgb = color => linearOf(typeof color === 'number' ? color : Number.parseInt(color.slice(1), 16));

/** The linear colour as someone with that vision sees it, inside the display's gamut. */
export const seenAs = (color, vision) => apply(VISIONS[vision], linearRgb(color)).map(v => Math.min(1, Math.max(0, v)));

export function colorDistance(a, b, vision = 'normal') {
  const p = oklab(seenAs(a, vision)), q = oklab(seenAs(b, vision));
  return 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** WCAG contrast ratio, as seen with that vision. */
export function contrast(a, b, vision = 'normal') {
  const [x, y] = [a, b].map(c => { const [r, g, bl] = seenAs(c, vision); return 0.2126 * r + 0.7152 * g + 0.0722 * bl; }).sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
