/** The small arrows of the HUD: they turn towards a place in the world as seen from the camera. */
import { bearing } from './model.js';

export const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l8 18-8-5-8 5z" fill="currentColor"/></svg>';

/** Turns the arrow in `node` (ARROW is its markup) towards `target` { x, z }; the distance from `self` in whole metres. */
export function aimArrow(node, camera, self, target) {
  const e = camera.matrixWorld.elements;
  const deg = Math.round(bearing(self, -e[8], -e[10], target.x, target.z));
  if (node.firstElementChild && node.turn !== deg) { node.turn = deg; node.firstElementChild.style.transform = `rotate(${deg}deg)`; }
  return Math.round(Math.hypot(target.x - self.x, target.z - self.z));
}
