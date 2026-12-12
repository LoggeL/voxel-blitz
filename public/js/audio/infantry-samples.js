// Alternate takes and contact-aligned cuts built from the project sound bank.
// Round-robin is per weapon and decoded bank. DOPPLER's and QUARRY's .fire.2
// slots describe a different event, so they never enter this rotation.
const TAKES = Object.freeze({ rifle: 3, smg: 3, lmg: 3, shotgun: 2, sniper: 2, revolver: 2 });
const SINGLES = ['longarc', 'chargerifle', 'thunderbolt', 'kraber', 'bubble', 'stinger', 'archer'];
const cursors = new WeakMap();

export function infantrySampleFiles(root) {
  const files = {
    'rifle.reload.2': 'rifle-seat', 'smg.reload.2': 'smg-seat', 'lmg.reload.2': 'lmg-seat',
    'revolver.reload.2': 'revolver-seat', 'sniper.reload.3': 'sniper-close',
    'handling.pull': 'pull', 'handling.latch': 'latch', 'handling.trigger': 'trigger',
    'handling.cycle.1': 'bolt-open', 'handling.cycle.2': 'bolt-slide', 'handling.cycle.3': 'bolt-close',
  };
  for (let i = 1; i <= 3; i++) files[`shotgun.reload.${i}`] = `shell-${i}`;
  for (const id of [...Object.keys(TAKES), ...SINGLES]) {
    files[`${id}.fire`] = id;
    for (let n = 2; n <= TAKES[id]; n++) files[`${id}.fire.${n}`] = `${id}-${n}`;
  }
  return Object.fromEntries(Object.entries(files).map(([cue, name]) =>
    [`weapons.${cue}`, `${root}/weapons/infantry/${name}.ogg`]));
}

/** Skip failed downloads, including a missing primary take. */
export function infantryFireSlot(bank, id) {
  const slot = `weapons.${id}.fire`;
  const count = TAKES[id];
  if (!count) return slot;
  let next = cursors.get(bank);
  if (!next) { next = Object.create(null); cursors.set(bank, next); }
  for (let i = 0; i < count; i++) {
    const n = next[id] || 0;
    next[id] = (n + 1) % count;
    const candidate = n === 0 ? slot : `${slot}.${n + 1}`;
    if (bank.getBuffer(candidate)) return candidate;
  }
  return slot;
}
