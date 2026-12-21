// Field modules of the gun towers. Every tower takes one of two, bought with supply on the standing
// tower; the other one replaces it. The server merges `spec` over the tower's own numbers
// (structures/kinds/*.js), the client shows name, text and price and hangs the parts on the model
// (public/js/invasion/fx/defence-mods.js). Slot 0 is the bare tower, 1 and 2 are the modules.
import { BUILD_CATALOG } from './build.js';

const mod = (id, name, text, cost, spec) => Object.freeze({ id, name, text, cost, spec: Object.freeze(spec) });
const weights = (light, medium, heavy, siege) => Object.freeze({ light, medium, heavy, siege });

export const TOWER_MODS = Object.freeze({
  mgturret: Object.freeze([
    mod('twin', 'TWIN FEED', 'Second barrel, bursts twice as long', 300, { burst: 12, burstGapMs: 62, spread: 0.024 }),
    // Fewer, fused rounds: each one bursts, and the gun looks for flyers first.
    mod('flak', 'FLAK FUSE', 'Rounds burst in the air, flyers first', 300, {
      muzzle: 2.1, range: 62, burst: 4, burstGapMs: 170, intervalMs: 900, damage: 15, spread: 0.022, airWeight: 0.3,
      splash: Object.freeze({ radius: 3.2, damage: 18, style: 'flakshell' }),
    }),
  ]),
  atturret: Object.freeze([
    mod('sabot', 'SABOT', 'Faster, harder, further. No blast', 450, { muzzle: 4.2, range: 96, speed: 270, damage: 880, intervalMs: 2900, splash: null }),
    mod('he', 'HE SHELLS', 'Wide blast against packed infantry', 400, {
      damage: 300, intervalMs: 2500, weakFirst: false, splash: Object.freeze({ radius: 5.4, damage: 230, style: 'shell' }),
      weight: weights(1.3, 1, 0.7, 0.5), bossWeight: 0.6,
    }),
  ]),
  tesla: Object.freeze([
    mod('longcoil', 'LONG COIL', 'Reaches a third further and jumps wider', 300, { range: 41, jumpRange: 12.5, maxTargets: 10 }),
    mod('overload', 'OVERLOAD', 'Harder hit that locks up medium units too', 350, {
      damage: 230, maxTargets: 5, falloff: 0.92, intervalMs: 2500, slow: 0.12, slowMs: 1500, stunsMedium: true,
    }),
  ]),
  flame: Object.freeze([
    mod('pressure', 'HIGH PRESSURE', 'Narrow jet, half again the reach', 250, { range: 25, halfAngle: 0.28, damage: 26, fuelMs: 5000 }),
    mod('gel', 'NAPALM GEL', 'What it touches burns long and hot', 250, { burnMs: 7000, burnDamage: 30 }),
  ]),
  mortar: Object.freeze([
    mod('cluster', 'CLUSTER', 'Seven small shells over a wide field', 400, {
      shells: 7, gapMs: 210, scatter: 6, damage: 135, radius: 4.6, minValue: 2,
    }),
    mod('heavy', 'HEAVY SHELL', 'One big shell that flattens a formation', 450, {
      shells: 1, damage: 760, radius: 8.5, scatter: 0, intervalMs: 6800, minValue: 4, safety: 12,
    }),
  ]),
  railgun: Object.freeze([
    mod('fastcap', 'FAST CAPACITORS', 'Charges and fires almost twice as fast', 800, {
      intervalMs: 2800, chargeMs: 750, beam: Object.freeze({ weapon: 'railgun', damage: 1550, cls: 'at', range: 155, pierce: 3, falloff: 0.7, radius: 0.3 }),
    }),
    mod('overcharge', 'OVERCHARGE', 'Slower beam that runs through a column', 900, {
      intervalMs: 5800, chargeMs: 1700, beam: Object.freeze({ weapon: 'railgun', damage: 3000, cls: 'at', range: 170, pierce: 7, falloff: 0.88, radius: 0.55 }),
    }),
  ]),
});

/** The module in `slot` (1 or 2) of `kind`, or null. */
export const towerMod = (kind, slot) => (slot > 0 && Object.hasOwn(TOWER_MODS, kind) ? TOWER_MODS[kind][slot - 1] ?? null : null);

/** Supply that went into one finished structure: itself and its module. */
export const structureWorth = (kind, slot = 0) => (BUILD_CATALOG[kind]?.cost ?? 0) + (towerMod(kind, slot)?.cost ?? 0);

/** [bare, with module 1, with module 2] of a tower's numbers. */
export function towerSpecs(kind, base) {
  return [base, ...(TOWER_MODS[kind] ?? []).map(m => Object.freeze({ ...base, ...m.spec }))];
}
