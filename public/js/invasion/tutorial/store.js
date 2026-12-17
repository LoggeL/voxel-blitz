// Coaching progress in localStorage. Private windows and blocked storage fall back to memory.
export const TUTORIAL_KEY = 'vb-invasion-tutorial-v1';

export function loadProgress(storage) {
  let raw = null;
  try { raw = JSON.parse(storage?.getItem(TUTORIAL_KEY) ?? 'null'); } catch { /* unreadable: start over */ }
  return {
    done: Array.isArray(raw?.done) ? raw.done.filter(id => typeof id === 'string') : [],
    dismissed: raw?.dismissed === true,
    // The first match is over (or every step is ticked): stay hidden unless asked for.
    retired: raw?.retired === true,
  };
}

export function saveProgress(storage, progress) {
  try {
    storage?.setItem(TUTORIAL_KEY, JSON.stringify({ done: progress.done, dismissed: !!progress.dismissed, retired: !!progress.retired }));
  } catch { /* quota or blocked storage */ }
}

export function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}
