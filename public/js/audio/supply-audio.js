// Conquest infantry supply sounds for the local soldier (presentation only,
// docs/audio/conquest-sfx.md). Bandaging and resupply have no events, so they
// are read from the authoritative own state: the medkit's progress and, per
// snapshot, a rise within one life of the own reserve, grenades or FPV drones
// (ammunition) or bandages (medical). Crates and ammo pouches have events
// (combat/feedback.js plays those).
import { decodeSupplyCrates, inCrateReach } from '../../../shared/supply-crates.js';
import { inFlagCacheReach } from '../../../shared/flag-cache.js';

/** Bandage wrap swishes (progress 0..1) and the least seconds between two resupply sounds. */
export const SUPPLY_AUDIO = Object.freeze({ wraps: Object.freeze([0.25, 0.5, 0.75]), resupplyEvery: 1.2 });

const clock = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000;
const copy = value => (Array.isArray(value) ? value.slice() : null);
const rose = (before, after) => !!before && !!after && after.some((n, i) => Number(n) > Number(before[i]));

/** The own crate of `kind` or the flag cache in reach that a grant most likely came from ([x, y, z]), else null. */
function sourceOf(self, match, mapMeta, kind) {
  const crate = decodeSupplyCrates(match?.conquest?.crates)
    .find(c => c.kind === kind && c.team === self.team && inCrateReach(c, self));
  if (crate) return [crate.x, crate.y + 0.4, crate.z];
  const cache = mapMeta?.conquest?.flags?.find(f => f?.cache && inFlagCacheReach(f.cache, self))?.cache;
  return cache ? [cache.x, cache.y + 0.5, cache.z] : null;
}

export class SupplyAudio {
  constructor(sfx, { now = clock } = {}) {
    this.sfx = sfx;
    this.now = now;
    this.reset();
  }

  reset() {
    this.last = null;
    this.bandaging = false;
    this.wraps = 0;
    this.quietUntil = -Infinity;
  }

  /** Per consumed snapshot: the own player row, the match, the map metadata and the snapshot's events. */
  sync(self, { match = null, mapMeta = null, events = [] } = {}) {
    // Nothing is supplied outside a live round; a rematch refill must not sound.
    if (!self || (match?.phase && match.phase !== 'live')) { this.last = null; return; }
    const next = {
      alive: self.state === 'alive', deaths: self.deaths | 0, reserve: copy(self.reserve), grenades: copy(self.grenades),
      drones: Number.isInteger(self.cqf) ? self.cqf : null,
      bandages: Number.isFinite(self.medkit?.remaining) ? self.medkit.remaining : null,
    };
    const last = this.last;
    this.last = next;
    const now = this.now();
    const own = (kind, id) => Array.isArray(events) && events.some(e => e?.kind === kind && String(e[id]) === String(self.id));
    // A pouch has its own sound: the reserve it adds is not a second resupply.
    if (own('ammo_pouch', 'id')) this.quietUntil = now + SUPPLY_AUDIO.resupplyEvery;
    // A respawn or revive refills everything: only a rise within one life is a grant.
    if (!last?.alive || !next.alive || last.deaths !== next.deaths) return;
    const bandaged = last.bandages != null && next.bandages != null ? next.bandages - last.bandages : 0;
    // A bandage was spent: the dressing is on.
    if (bandaged < 0) this._cue('bandage_clip');
    const ammo = rose(last.reserve, next.reserve) || (last.drones != null && next.drones > last.drones);
    const grenades = rose(last.grenades, next.grenades);
    if (!(ammo || grenades || bandaged > 0) || now < this.quietUntil) return;
    // The Assault's ADRENALINE hands a bandage and a grenade back on an own kill: a reward, not a supply.
    if (!ammo && own('kill', 'killer')) return;
    this.quietUntil = now + SUPPLY_AUDIO.resupplyEvery;
    const medical = !ammo && !grenades;
    this._cue(medical ? 'bandage_restock' : 'resupply', sourceOf(self, match, mapMeta, medical ? 'medcrate' : 'ammocrate'));
  }

  /** Per frame: the local medkit (player/medkit-state.js): the wrapper tears open, then the wraps go round. */
  update(medkit) {
    const active = !!(medkit?.rules?.bandage && medkit.active);
    if (active && !this.bandaging) { this.wraps = 0; this._cue('bandage_wrapper'); }
    this.bandaging = active;
    if (!active) return;
    const passed = SUPPLY_AUDIO.wraps.filter(at => medkit.progress >= at).length;
    if (passed > this.wraps) { this.wraps = passed; this._cue('bandage_wrap'); }
  }

  _cue(kind, pos = null) { this.sfx?.fieldCue?.(kind, pos); }
}
