import assert from 'node:assert/strict';
import { AdaptiveResolution, RESOLUTION_STEPS } from '../public/js/engine/adaptive-resolution.js';

const REFRESH = 1 / 60;
/** Play `seconds` of frames whose length depends on the current scale. */
function play(control, seconds, frame, options = {}) {
  let changes = 0;
  let level = control.level;
  for (let time = 0; time < seconds;) {
    const length = frame(control.scale);
    time += length;
    control.update(length, options);
    if (control.level !== level) { changes++; level = control.level; }
  }
  return changes;
}
// Pixel work scales with the area, the rest of the frame does not.
const gpuBound = (full, rest = 0.002) => (scale) => Math.max(REFRESH, rest + full * scale * scale);

{
  const control = new AdaptiveResolution();
  play(control, 3.5, gpuBound(0.03));
  assert.equal(control.scale, 1, 'a fresh match gets a grace period');
  play(control, 30, gpuBound(0.026));
  assert.ok(control.scale < 1 && control.scale >= 0.72, `a GPU-bound frame lowers the scale (${control.scale})`);
  assert.ok(gpuBound(0.026)(control.scale) < REFRESH * 1.2, 'and ends near the budget');
  play(control, 300, gpuBound(0.008));
  assert.equal(control.scale, 1, 'full resolution returns once the load is gone');
}
{
  // Display sync: frames only come in whole refreshes, one step alone shows no gain.
  const control = new AdaptiveResolution();
  const synced = (scale) => Math.ceil((0.03 * scale * scale) / REFRESH - 1e-9) * REFRESH;
  play(control, 30, synced);
  assert.equal(synced(control.scale), REFRESH, `two steps cross the refresh boundary (${control.scale})`);
}
{
  const control = new AdaptiveResolution();
  assert.equal(play(control, 60, () => 0.03, { cpuSeconds: 0.028 }), 0, 'script-bound frames keep full resolution');
}
{
  // The browser paces at 30 Hz whatever we draw: probe, undo, and back off.
  const control = new AdaptiveResolution();
  const early = play(control, 60, () => 1 / 30);
  assert.ok(early >= 3, 'it does try');
  play(control, 540, () => 1 / 30);
  const late = play(control, 600, () => 1 / 30);
  assert.ok(late <= 6, `useless probes become rare (${late} changes in ten minutes)`);
  play(control, 5, () => 1 / 30);
  assert.ok(RESOLUTION_STEPS.includes(control.scale));
}
{
  // A frame cap of 30 makes 33 ms frames on budget.
  const control = new AdaptiveResolution();
  assert.equal(play(control, 60, () => 1 / 30, { targetFps: 30 }), 0);
  for (const bad of [0, -1, NaN, 4, 30]) control.update(bad);
  assert.equal(control.scale, 1, 'pauses and nonsense intervals are ignored');
}
{
  // Single hitches (a shader compile, a garbage collection) are not a slow GPU.
  const control = new AdaptiveResolution();
  let frames = 0;
  const hitching = () => (++frames % 150 === 0 ? (frames % 300 === 0 ? 0.6 : 0.2) : REFRESH);
  assert.equal(play(control, 120, hitching), 0, 'hitches keep full resolution');
}
{
  // A very slow device: under 2 frames per second still counts.
  const control = new AdaptiveResolution();
  play(control, 120, (scale) => 0.8 * scale * scale);
  assert.equal(control.scale, 0.6, 'very long frames are still adapted to');
}

console.log('adaptive resolution: GPU-bound, display sync, script-bound, paced browser, frame cap, hitches and very slow frames passed');
