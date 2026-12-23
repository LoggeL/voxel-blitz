// Coaching progress in localStorage. Private windows and blocked storage fall back to memory.
import { doneIds, readProgress, writeProgress } from '../../ui/coaching.js';

export { browserStorage } from '../../ui/coaching.js';
export const TUTORIAL_KEY = 'vb-invasion-tutorial-v1';

export function loadProgress(storage) {
  const raw = readProgress(storage, TUTORIAL_KEY);
  return {
    done: doneIds(raw?.done),
    dismissed: raw?.dismissed === true,
    // The first match is over (or every step is ticked): stay hidden unless asked for.
    retired: raw?.retired === true,
  };
}

export function saveProgress(storage, progress) {
  writeProgress(storage, TUTORIAL_KEY, { done: progress.done, dismissed: !!progress.dismissed, retired: !!progress.retired });
}
