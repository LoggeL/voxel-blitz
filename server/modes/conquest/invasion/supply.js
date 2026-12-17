// Invasion supply: the shared grant (primary magazines, grenades, gadget round, bandages; shared/supply.js)
// plus the sidearm's reserve, which Conquest's resupply never refills. Every Invasion source (cores, the
// RESUPPLY crate, the AMMO CRATE) pays through this, so a crate tops up the whole belt.
import { WEAPON_IDS } from '../../../../shared/combatmath.js';
import { kitLoadout, reserveUnitsPerMagazine } from '../../../../shared/conquest-kits.js';

/** `opts` as shared/supply.js plus `sidearm`: sidearm magazines to give. Returns the grant with `sidearm` (reserve units given). */
export function supplyDefender(policy, p, opts = {}) {
  const given = policy.roles?.supply?.(p, opts) ?? { reserve: 0, grenades: 0, gadget: 0, bandages: 0, any: false };
  given.sidearm = 0;
  const issue = opts.sidearm > 0 && p.state === 'alive' && !p.vehicleId && Array.isArray(p.reserve) ? policy.roles?.loadoutOf?.(p) : null;
  if (!issue) return given;
  const loadout = kitLoadout(issue.kit, issue.variant, issue.gadget), slot = WEAPON_IDS.indexOf(loadout.sidearm);
  if (slot < 0) return given;
  const current = Math.max(0, Math.trunc(Number(p.reserve[slot]) || 0));
  const next = Math.min(loadout.reserve[slot], current + Math.trunc(opts.sidearm) * reserveUnitsPerMagazine(loadout.sidearm));
  if (next > current) { p.reserve[slot] = next; given.sidearm = next - current; given.any = true; }
  return given;
}
