// Invasion units as targets of anti-air weapons: the STINGER lock and missile
// (vehicle-locks.js, projectiles.js) and the flak proximity fuse (flak-fuse.js).

/** A living flying unit body. A crashing unit takes no damage and is no target. */
export const isAirUnit = body => !!body?.unitBody && body.state === 'alive'
  && body.unitDef.nav === 'air' && !body.unit.motion?.invulnerable;

/** The living flying unit with this id in a simulation context's targets, or null. */
export function airUnitFor(ctx, id) {
  const body = ctx.targets?.get?.(id);
  return isAirUnit(body) ? body : null;
}

/** Aim point of a unit: the middle of its height over its feet. */
export const unitCenter = body => [body.x, body.y + body.unitDef.height / 2, body.z];
