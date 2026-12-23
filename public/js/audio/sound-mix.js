/**
 * The volume of a kind of sound, as a share of the overall effects volume. Each kind has one gain in front of the
 * master bus (AudioEngine.channel); at 100 percent that gain is 1 and the mix is what it was without it.
 * Guns, blasts, hits, steps, enemies and warning tones stay on the bus itself: they decide fights.
 */
export const SOUND_CHANNELS = Object.freeze([
  Object.freeze({ id: 'voice', key: 'vb-volume-voice', label: 'ANNOUNCER & RADIO' }),
  Object.freeze({ id: 'vehicles', key: 'vb-volume-vehicles', label: 'VEHICLES' }),
  Object.freeze({ id: 'ambience', key: 'vb-volume-ambience', label: 'AMBIENCE' }),
]);

const FULL = 100;
const percent = (value, fallback) => {
  if (value == null || value === '') return fallback;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(Math.min(FULL, Math.max(0, number))) : fallback;
};

function browserStorage() {
  try { return globalThis.localStorage || null; } catch { return null; }
}

export class SoundMixPreference {
  constructor(storage = browserStorage()) {
    this.listeners = new Set();
    this.configure(storage);
  }

  configure(storage) {
    this.storage = storage;
    this.values = {};
    for (const { id, key } of SOUND_CHANNELS) {
      let saved = null;
      try { saved = storage?.getItem(key); } catch { /* storage may be unavailable */ }
      this.values[id] = percent(saved, FULL);
      this.notify(id);
    }
  }

  /** 0 to 100. */
  get(id) { return this.values[id] ?? FULL; }

  set(id, value) {
    const channel = SOUND_CHANNELS.find(row => row.id === id);
    if (!channel) return FULL;
    const next = percent(value, this.values[id]);
    if (next === this.values[id]) return next;
    this.values[id] = next;
    try { this.storage?.setItem(channel.key, String(next)); } catch { /* still applies on this page */ }
    this.notify(id);
    return next;
  }

  /** Called with (id, level 0..1) now for every kind and again on each change. */
  subscribe(listener) {
    this.listeners.add(listener);
    for (const { id } of SOUND_CHANNELS) listener(id, this.get(id) / FULL);
    return () => this.listeners.delete(listener);
  }

  notify(id) {
    for (const listener of this.listeners) listener(id, this.get(id) / FULL);
  }
}

export const soundMix = new SoundMixPreference();

/** Where a sound of that kind goes. Previews and tests hand over plain engines without channels: the bus itself. */
export const channelBus = (engine, id) => engine?.channel?.(id) ?? engine?.bus ?? null;
